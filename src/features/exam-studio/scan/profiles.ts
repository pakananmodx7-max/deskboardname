/**
 * Calibration profiles of the OMR reader: one per kind of ink and kind of image. The numbers are
 * thresholds on measured quantities (share of a bubble's inside that carries ink), not opinions;
 * `calibrate` re-derives the two that matter from sheets whose true answers are known.
 *
 * The starting values below come from simulated images (see scan/synth.ts). They have NOT been
 * tuned on printed, hand-marked paper yet — that needs a printer, pencils, pens and a scanner.
 */
export type InkMode = 'pencil' | 'blue_pen'
export type SourceKind = 'scanner' | 'camera'

export interface ScanProfile {
  id: string
  ink: InkMode
  source: SourceKind
  /** a pixel darker than this (paper = 255 after lighting is evened out) is ink */
  darkBelow: number
  /** blue ink is found by hue AND saturation AND being darker than paper; null in pencil mode */
  blue: null | { hueMin: number; hueMax: number; satMin: number; lightBelow: number }
  /** share of the bubble's inside: at or above = marked, at or below `blankBelow` = empty, between = partial */
  markAt: number
  blankBelow: number
  /** a second bubble with at least this much ink beside a marked one makes the question ambiguous */
  ambiguousAt: number
  /** how far above `markAt` a mark has to be for full confidence */
  confidenceSpan: number
  /** below this the reader does not decide by itself */
  highConfidence: number
  /** part of the bubble radius that is measured (the printed outline is left out) */
  innerRadius: number
  /** paper darker than this (0–1) is too dark */
  minBrightness: number
  /** paper minus printed black (0–1) below this: the image is washed out or murky */
  minContrast: number
  minSharpness: number
}

// a half-filled bubble measures about 0.5–0.65 once the image is blurred or seen at an angle: it must stay below `markAt`
const base = { markAt: 0.7, blankBelow: 0.15, ambiguousAt: 0.3, confidenceSpan: 0.15, highConfidence: 0.5, innerRadius: 0.72, minBrightness: 0.35, minContrast: 0.35 }
const BLUE = { hueMin: 95, hueMax: 135, satMin: 55, lightBelow: 228 }

export const PROFILES: Record<`${InkMode}-${SourceKind}`, ScanProfile> = {
  'pencil-scanner': { id: 'pencil-scanner/1', ink: 'pencil', source: 'scanner', darkBelow: 178, blue: null, ...base, minSharpness: 40 },
  'pencil-camera': { id: 'pencil-camera/1', ink: 'pencil', source: 'camera', darkBelow: 168, blue: null, ...base, minSharpness: 25 },
  'blue_pen-scanner': { id: 'blue_pen-scanner/1', ink: 'blue_pen', source: 'scanner', darkBelow: 120, blue: BLUE, ...base, minSharpness: 40 },
  'blue_pen-camera': { id: 'blue_pen-camera/1', ink: 'blue_pen', source: 'camera', darkBelow: 110, blue: { ...BLUE, satMin: 45 }, ...base, minSharpness: 25 },
}
export const profileFor = (ink: InkMode, source: SourceKind): ScanProfile => PROFILES[`${ink}-${source}`]

export interface CalibrationSample { fill: number; truth: 'marked' | 'blank' }
export interface CalibrationResult { profile: ScanProfile; marked: number; blank: number; lowestMarked: number; highestBlank: number; separable: boolean; note: string }

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))]

/**
 * Sets `markAt` and `blankBelow` from bubbles whose truth is known (a filled bubble / an empty one).
 * The thresholds are placed inside the gap between the two groups, a third of the way in from each
 * side, so that what falls in the middle third is sent to review. With too few samples, or groups
 * that overlap, the profile is returned unchanged and says so.
 */
export function calibrate(samples: CalibrationSample[], start: ScanProfile): CalibrationResult {
  const marked = samples.filter((s) => s.truth === 'marked').map((s) => s.fill).sort((a, b) => a - b)
  const blank = samples.filter((s) => s.truth === 'blank').map((s) => s.fill).sort((a, b) => a - b)
  const lowestMarked = marked.length ? quantile(marked, 0.01) : NaN
  const highestBlank = blank.length ? quantile(blank, 0.99) : NaN
  const out = (profile: ScanProfile, separable: boolean, note: string): CalibrationResult => ({ profile, marked: marked.length, blank: blank.length, lowestMarked, highestBlank, separable, note })
  if (marked.length < 30 || blank.length < 30) return out(start, false, 'too few samples (30 of each are needed)')
  const gap = lowestMarked - highestBlank
  if (gap < 0.15) return out(start, false, 'filled and empty bubbles are not far enough apart in these images')
  const r = (n: number) => Math.round(n * 1000) / 1000
  const blankBelow = r(highestBlank + gap / 3); const markAt = r(lowestMarked - gap / 3)
  return out({ ...start, id: `${start.id.split('/')[0]}/calibrated`, blankBelow, markAt, ambiguousAt: r(Math.min(start.ambiguousAt, (blankBelow + markAt) / 2)) }, true, 'thresholds placed inside the gap between empty and filled bubbles')
}
