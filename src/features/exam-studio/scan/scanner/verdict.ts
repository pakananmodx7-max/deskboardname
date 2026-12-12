/**
 * Turns one probed preview frame (a full engine read of a downscaled frame, with its trace) into
 * what the scanner UI needs: a status, the sheet outlines to draw, and concrete Thai advice. It
 * never changes what was read — it only names what the engine saw, stage by stage, reusing the
 * engine's own calibrated warnings ('dark' | 'bright' | 'blurred') instead of inventing a second
 * set of thresholds.
 */
import type { PageRead, PageTrace, Pt } from '../engine'

export type FrameStatus =
  /** no sheet in the frame yet */
  | 'searching'
  /** a sheet is outlined but the image is not good enough to capture */
  | 'adjust'
  /** sheet found, image good — hold still for the countdown */
  | 'ready'

export interface FrameVerdict {
  status: FrameStatus
  /** outlines to draw over the preview, one per sheet read (source-frame pixels) */
  outlines: Pt[][]
  /** candidate corner marks worth hinting at while searching (source-frame pixels) */
  marks: Pt[]
  /** how many answer sheets the frame holds (an A4 two-up page reads as 2) */
  sheets: number
  /** the first advice is the one the UI shows big; the rest go in a list */
  tips: string[]
  /** the small indicators of the live view, from the same read */
  light: 'ok' | 'dark' | 'bright'
  /** null while no sheet is read (sharpness is judged on the sheet itself) */
  sharp: boolean | null
}

/** page brightness (0–1) below this: ask for light even before a sheet is found */
const DIM_BELOW = 0.3
/** a sheet more tilted than this reads worse — ask for a straighter hold before capturing */
const SKEW_DEG_MAX = 12

const stageTip: Record<string, string> = {
  no_marks: 'ให้เห็นสี่เหลี่ยมดำทั้งสี่มุมของกระดาษในภาพ แล้วขยับกล้องเข้าใกล้อีกนิด',
  no_quad: 'ถือกล้องให้ขนานกับกระดาษ และวางกระดาษให้เรียบ ไม่พับหรือม้วน',
  verify: 'จัดกระดาษให้เต็มกรอบและเห็น QR ชัด ๆ แล้วลองใหม่',
}
const warningTip: Record<string, string> = {
  dark: 'ภาพมืดหรือจาง เพิ่มแสงหรือเปิดไฟ',
  bright: 'แสงจ้าหรือสะท้อนบนกระดาษ ลองเอียงกระดาษหนีแสงหรือขยับเงาออก',
  blurred: 'ภาพไม่ชัด ถือกล้องให้นิ่ง',
}

/** share of the frame's shorter side: an outline closer to the edge than this is probably cut off */
const EDGE_SHARE = 0.012

export function frameVerdict(read: PageRead, trace: PageTrace | null, frame?: { width: number; height: number }): FrameVerdict {
  const tips: string[] = []
  const has = (token: string) => read.sheets.some((s) => s.quality.warnings.includes(token))
  const light: FrameVerdict['light'] = has('dark') || (read.sheets.length === 0 && read.quality.brightness < DIM_BELOW) ? 'dark' : has('bright') ? 'bright' : 'ok'
  const sharp = read.sheets.length === 0 ? null : !has('blurred')
  const outlines = read.sheets.map((s) => s.corners)
  // while nothing was read, the trace's passed quads are still worth outlining faintly
  const nearly = outlines.length === 0 && trace ? trace.quads.slice(0, 2).map((q) => q.pts) : []
  const marks = outlines.length === 0 && trace ? trace.candidates.slice(0, 12).map((c) => ({ x: c.x, y: c.y })) : []

  if (read.sheets.length === 0) {
    if (read.quality.brightness < DIM_BELOW) tips.push(warningTip.dark)
    tips.push(stageTip[read.noSheet ?? 'no_marks'] ?? stageTip.no_marks)
    if ((read.noSheet ?? 'no_marks') === 'no_marks') tips.push('วางกระดาษบนพื้นหลังที่ตัดกับสีของกระดาษ')
    return { status: 'searching', outlines: nearly, marks, sheets: 0, tips, light, sharp }
  }

  // a sheet (or two) was read on the preview frame — judge whether a capture now would be good,
  // from the engine's own per-sheet warnings
  for (const token of ['dark', 'bright', 'blurred']) {
    if (read.sheets.some((s) => s.quality.warnings.includes(token))) tips.push(warningTip[token])
  }
  if (read.sheets.some((s) => s.problem === 'low_resolution')) tips.unshift('ขยับกล้องเข้าใกล้กระดาษอีก ให้กระดาษเต็มกรอบ')
  if (read.sheets.some((s) => Math.abs(s.quality.skewDeg) > SKEW_DEG_MAX)) tips.push('ถือกล้องให้ตรงกับกระดาษมากขึ้น')
  // the corners are found but the bubbles inside are not where the template puts them: the paper is not flat
  if (read.sheets.some((s) => s.geometry?.verdict === 'retake' && s.geometry.reason === 'offset')) tips.unshift('กระดาษไม่เรียบ วางกระดาษบนโต๊ะให้แบน ไม่โค้งหรืองอ')

  if (frame) {
    const edge = Math.min(frame.width, frame.height) * EDGE_SHARE
    const cut = outlines.some((o) => o.some((p) => p.x < edge || p.y < edge || p.x > frame.width - edge || p.y > frame.height - edge))
    if (cut) tips.push('มองเห็นกระดาษไม่ครบ ถอยกล้องออกเล็กน้อยให้เห็นขอบกระดาษทั้งสี่ด้าน')
  }

  if (tips.length > 0) return { status: 'adjust', outlines, marks: [], sheets: read.sheets.length, tips, light, sharp }
  return {
    status: 'ready', outlines, marks: [], sheets: read.sheets.length, light, sharp,
    tips: [read.sheets.length > 1 ? `พบกระดาษ ${read.sheets.length} ชุดในภาพ ถือนิ่ง ๆ` : 'พบกระดาษแล้ว ถือนิ่ง ๆ'],
  }
}

// ── auto capture ─────────────────────────────────────────────────────────────
/**
 * The auto-capture rule, as a pure reducer over probe results: a frame may fire the shutter only
 * after the sheet has been READY on consecutive probes with the camera still, and then only after
 * a short visible countdown. A frame that goes bad resets the countdown — a half-good frame is
 * never captured automatically.
 */
export interface AutoState {
  /** consecutive ready-and-still probes so far */
  streak: number
  /** when the countdown ends and the shutter may fire (ms epoch); null = no countdown */
  readyAt: number | null
}
export const AUTO_START: AutoState = { streak: 0, readyAt: null }
/** ready probes needed before the countdown starts */
export const STREAK_NEEDED = 2
/** visible countdown before the shutter, ms — shown as 3 · 2 · 1 */
export const COUNTDOWN_MS = 1800
/** the number the countdown shows for the time left */
export const countdownNumber = (leftMs: number) => Math.max(1, Math.min(3, Math.ceil(leftMs / (COUNTDOWN_MS / 3))))

export function nextAuto(prev: AutoState, status: FrameStatus, still: boolean, now: number): { state: AutoState; fire: boolean; countdownLeft: number | null } {
  if (status !== 'ready' || !still) return { state: AUTO_START, fire: false, countdownLeft: null }
  const streak = prev.streak + 1
  if (streak < STREAK_NEEDED) return { state: { streak, readyAt: null }, fire: false, countdownLeft: null }
  const readyAt = prev.readyAt ?? now + COUNTDOWN_MS
  if (now >= readyAt) return { state: AUTO_START, fire: true, countdownLeft: 0 }
  return { state: { streak, readyAt }, fire: false, countdownLeft: readyAt - now }
}
