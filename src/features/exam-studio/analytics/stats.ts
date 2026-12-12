/**
 * Smart Exam Studio — Phase 11.11: the statistics behind "วิเคราะห์ผลสอบ". Pure functions, no I/O.
 *
 * Conventions (they are also printed on the page, "วิธีคำนวณ"):
 *  - Scores come in whole hundredths (see written-scores/model toCents), so every sum is exact.
 *    Means, deviations and indices are real numbers and are rounded only for display.
 *  - S.D. is the sample standard deviation (divide by n − 1), the one a teacher's calculator and
 *    Excel's STDEV.S give. KR-20 and Cronbach's alpha use population variances (divide by n) on both
 *    sides of the ratio, as the formulas are defined.
 *  - Upper and lower groups are the top and bottom 27 % of the examinees ranked by their score on the
 *    same part (group size = round(0.27 n), at least 1). Ties at the cut are broken by a fixed order, so
 *    the same data always gives the same groups.
 *  - P (difficulty) = proportion correct; for a written question = mean mark / full marks.
 *  - D (discrimination) = (mean of upper group − mean of lower group) / full marks of the item; for a
 *    right/wrong question this is (Ru − Rl) / g.
 *  - r (corrected point-biserial / item-rest) = Pearson correlation between the item and the part score
 *    without that item, so an item is not correlated with itself.
 *  - Small samples are not over-read: below MIN_N_INDICES examinees no D, r, KR-20 or alpha is given;
 *    below MIN_N_FLAGS no item is flagged or judged; below CAUTION_N the page says the sample is small.
 */

export const MIN_N_INDICES = 10
/** below this many examinees an item is not flagged or judged (D moves in coarse steps of 1/g) */
export const MIN_N_FLAGS = 20
export const CAUTION_N = 30
export const GROUP_FRACTION = 0.27
export const P_HARD = 0.2
export const P_EASY = 0.8
export const D_LOW = 0.2
export const DISTRACTOR_MIN_SHARE = 0.05
export const BLANK_SHARE = 0.2

export interface Summary {
  n: number
  mean: number
  /** sample standard deviation (n − 1); null when n < 2 */
  sd: number | null
  median: number
  min: number
  max: number
}

/** n, mean, sample S.D., median, min, max of hundredths; null when there is nobody */
export function summarize(values: readonly number[]): Summary | null {
  const n = values.length
  if (n === 0) return null
  let sum = 0
  let min = Infinity
  let max = -Infinity
  for (const v of values) {
    sum += v
    if (v < min) min = v
    if (v > max) max = v
  }
  const mean = sum / n
  let ss = 0
  for (const v of values) ss += (v - mean) * (v - mean)
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(n / 2)
  const median = n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return { n, mean, sd: n >= 2 ? Math.sqrt(ss / (n - 1)) : null, median, min, max }
}

/** population variance (divide by n); 0 for fewer than one value */
export function populationVariance(values: readonly number[]): number {
  const n = values.length
  if (n === 0) return 0
  let sum = 0
  for (const v of values) sum += v
  const mean = sum / n
  let ss = 0
  for (const v of values) ss += (v - mean) * (v - mean)
  return ss / n
}

export interface Bin {
  /** lower bound, percent of full marks (inclusive) */
  fromPct: number
  /** upper bound, percent of full marks (exclusive, except the last bin which includes 100 %) */
  toPct: number
  count: number
}

/**
 * Counts per band of the full marks: 0–10 %, 10–20 % … 90–100 % (bins = 10). A score equal to the full
 * marks falls into the last band. A score above full marks (should never happen) is put in the last band
 * too, a negative one in the first, so nobody is dropped from the count.
 */
export function distribution(values: readonly number[], maxScore: number, bins = 10): Bin[] {
  const width = 100 / bins
  const out: Bin[] = Array.from({ length: bins }, (_, i) => ({ fromPct: i * width, toPct: (i + 1) * width, count: 0 }))
  if (maxScore <= 0) return out
  for (const v of values) {
    // integer arithmetic on hundredths: band = floor(v * bins / max)
    let b = Math.floor((v * bins) / maxScore)
    if (b >= bins) b = bins - 1
    if (b < 0) b = 0
    out[b].count += 1
  }
  return out
}

export interface PassFail { pass: number; fail: number; passShare: number | null }

/** pass = score ≥ threshold (both in hundredths) */
export function passFail(values: readonly number[], threshold: number): PassFail {
  let pass = 0
  for (const v of values) if (v >= threshold) pass += 1
  const n = values.length
  return { pass, fail: n - pass, passShare: n > 0 ? pass / n : null }
}

/** pass mark in hundredths from a percentage of the full marks, rounded up to the hundredth */
export function passMark(maxScore: number, percent: number): number {
  return Math.ceil((maxScore * percent) / 100 - 1e-9)
}

/** Pearson correlation; null when either side has no spread or fewer than two pairs */
export function pearson(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length)
  if (n < 2) return null
  let sx = 0
  let sy = 0
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i] }
  const mx = sx / n
  const my = sy / n
  let cov = 0
  let vx = 0
  let vy = 0
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx
    const dy = y[i] - my
    cov += dx * dy
    vx += dx * dx
    vy += dy * dy
  }
  if (vx <= 1e-12 || vy <= 1e-12) return null
  return cov / Math.sqrt(vx * vy)
}

export function groupSize(n: number): number {
  return Math.max(1, Math.round(GROUP_FRACTION * n))
}

/**
 * Indices of the upper and lower groups. `scores` is the ranking criterion per examinee; `tieKeys`
 * break ties in a fixed way (e.g. student ids). Returns empty groups when n < 2.
 */
export function upperLower(scores: readonly number[], tieKeys: readonly string[]): { upper: number[]; lower: number[] } {
  const n = scores.length
  if (n < 2) return { upper: [], lower: [] }
  const g = Math.min(groupSize(n), Math.floor(n / 2))
  const order = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || (tieKeys[a] < tieKeys[b] ? -1 : tieKeys[a] > tieKeys[b] ? 1 : a - b))
  return { upper: order.slice(0, g), lower: order.slice(n - g) }
}

const meanOf = (xs: readonly number[], idx: readonly number[]) => (idx.length === 0 ? 0 : idx.reduce((s, i) => s + xs[i], 0) / idx.length)

/** D = (mean upper − mean lower) / item full marks; null when groups are empty or full marks is 0 */
export function discrimination(item: readonly number[], groups: { upper: number[]; lower: number[] }, itemMax: number): number | null {
  if (groups.upper.length === 0 || groups.lower.length === 0 || itemMax <= 0) return null
  return (meanOf(item, groups.upper) - meanOf(item, groups.lower)) / itemMax
}

/** item-rest correlation: the item against the part score without that item */
export function itemRest(item: readonly number[], partScore: readonly number[]): number | null {
  return pearson(item, partScore.map((t, i) => t - item[i]))
}

/**
 * KR-20 for right/wrong items: k/(k−1) · (1 − Σ p·q / σ²), σ² the population variance of the number
 * correct. `matrix[s][i]` is 1 or 0. Null when k < 2, nobody, or the totals have no spread.
 */
export function kr20(matrix: readonly (readonly number[])[]): number | null {
  const n = matrix.length
  if (n === 0) return null
  const k = matrix[0].length
  if (k < 2) return null
  let pq = 0
  for (let i = 0; i < k; i++) {
    let c = 0
    for (const row of matrix) c += row[i]
    const p = c / n
    pq += p * (1 - p)
  }
  const v = populationVariance(matrix.map((row) => row.reduce((s, x) => s + x, 0)))
  if (v <= 1e-12) return null
  return (k / (k - 1)) * (1 - pq / v)
}

/** Cronbach's alpha: k/(k−1) · (1 − Σ σᵢ² / σₜ²), population variances. Null as for KR-20. */
export function cronbachAlpha(matrix: readonly (readonly number[])[]): number | null {
  const n = matrix.length
  if (n === 0) return null
  const k = matrix[0].length
  if (k < 2) return null
  let items = 0
  for (let i = 0; i < k; i++) items += populationVariance(matrix.map((row) => row[i]))
  const v = populationVariance(matrix.map((row) => row.reduce((s, x) => s + x, 0)))
  if (v <= 1e-12) return null
  return (k / (k - 1)) * (1 - items / v)
}

// ---------------------------------------------------------------------------------------------
// Right/wrong (multiple choice) items
// ---------------------------------------------------------------------------------------------

/** a response: 1..5 = the choice, 0 = blank, -1 = more than one mark (as the scan review stores it) */
export interface ChoiceResponse {
  /** the examinee (for tie-breaking only) */
  key: string
  choice: number
  correct: boolean
}

export interface ChoiceShare { choice: number; count: number; share: number; upper: number; lower: number; isKey: boolean }

export type ItemFlag =
  | 'very_hard' | 'very_easy' | 'low_disc' | 'negative_disc'
  | 'dead_distractor' | 'attractive_distractor' | 'often_blank' | 'key_changed'

export type ItemVerdict = 'good' | 'review' | 'improve' | 'insufficient'

export interface ChoiceItemStats {
  question: number
  correctChoice: number | null
  n: number
  correct: number
  p: number | null
  d: number | null
  r: number | null
  blank: number
  multiple: number
  choices: ChoiceShare[]
  flags: ItemFlag[]
  verdict: ItemVerdict
}

/**
 * Statistics of one right/wrong item. `responses` holds every examinee who answered this item (void
 * items for a student are left out by the caller); `partScore` is each examinee's number correct on the
 * part, in the same order, used to rank the groups and for the item-rest correlation.
 */
export function choiceItem(
  question: number,
  correctChoice: number | null,
  choiceCount: number,
  responses: readonly ChoiceResponse[],
  partScore: readonly number[],
  opts: { rest?: readonly number[]; keyChanged?: boolean; keyKnown?: boolean } = {},
): ChoiceItemStats {
  const n = responses.length
  const item: number[] = responses.map((r) => (r.correct ? 1 : 0))
  const correct = item.reduce((s, x) => s + x, 0)
  const keyKnown = opts.keyKnown ?? true
  // an item scored against two different keys is two items: its indices would blend them
  const enough = n >= MIN_N_INDICES && !opts.keyChanged
  const judged = n >= MIN_N_FLAGS
  const groups = upperLower(partScore, responses.map((r) => r.key))
  const upperSet = new Set(groups.upper)
  const lowerSet = new Set(groups.lower)
  const choices: ChoiceShare[] = []
  for (let c = 1; c <= choiceCount; c++) {
    let count = 0
    let upper = 0
    let lower = 0
    responses.forEach((r, i) => {
      if (r.choice !== c) return
      count += 1
      if (upperSet.has(i)) upper += 1
      if (lowerSet.has(i)) lower += 1
    })
    choices.push({ choice: c, count, share: n > 0 ? count / n : 0, upper, lower, isKey: c === correctChoice })
  }
  const blank = responses.filter((r) => r.choice === 0).length
  const multiple = responses.filter((r) => r.choice < 0).length
  const p = n > 0 && !opts.keyChanged ? correct / n : null
  const d = enough ? discrimination(item, groups, 1) : null
  const r = enough ? (opts.rest ? pearson(item, opts.rest) : itemRest(item, partScore)) : null

  const flags: ItemFlag[] = []
  if (opts.keyChanged) {
    flags.push('key_changed')
    return { question, correctChoice, n, correct, p, d, r, blank: responses.filter((x) => x.choice === 0).length, multiple: responses.filter((x) => x.choice < 0).length, choices, flags, verdict: 'review' }
  }
  if (enough && judged && p !== null) {
    if (p < P_HARD) flags.push('very_hard')
    if (p > P_EASY) flags.push('very_easy')
    if (d !== null && d < 0) flags.push('negative_disc')
    else if (d !== null && d < D_LOW) flags.push('low_disc')
    const distractors = choices.filter((c) => !c.isKey)
    if (keyKnown && correctChoice !== null && distractors.some((c) => c.share < DISTRACTOR_MIN_SHARE)) flags.push('dead_distractor')
    // at least two more picks in the upper group, so one stray answer does not raise a flag
    if (correctChoice !== null && distractors.some((c) => c.upper - c.lower >= 2)) flags.push('attractive_distractor')
    if ((blank + multiple) / n >= BLANK_SHARE) flags.push('often_blank')
  }
  return { question, correctChoice, n, correct, p, d, r, blank, multiple, choices, flags, verdict: verdictOf(enough && judged, flags) }
}

const IMPROVE: ItemFlag[] = ['negative_disc', 'low_disc', 'very_hard']

export function verdictOf(enough: boolean, flags: readonly ItemFlag[]): ItemVerdict {
  if (!enough) return 'insufficient'
  if (flags.some((f) => IMPROVE.includes(f))) return 'improve'
  if (flags.length > 0) return 'review'
  return 'good'
}

// ---------------------------------------------------------------------------------------------
// Written (marked) items
// ---------------------------------------------------------------------------------------------

export interface MarkedItemStats {
  key: string
  label: string
  max: number
  n: number
  mean: number | null
  sd: number | null
  p: number | null
  d: number | null
  r: number | null
  flags: ItemFlag[]
  verdict: ItemVerdict
}

/** a written question: marks (hundredths) per examinee and their written total, in the same order */
export function markedItem(key: string, label: string, max: number, marks: readonly number[], partScore: readonly number[], tieKeys: readonly string[]): MarkedItemStats {
  const n = marks.length
  const s = summarize(marks)
  const enough = n >= MIN_N_INDICES
  const p = s && max > 0 ? s.mean / max : null
  const d = enough ? discrimination(marks, upperLower(partScore, tieKeys), max) : null
  const r = enough ? itemRest(marks, partScore) : null
  const judged = n >= MIN_N_FLAGS
  const flags: ItemFlag[] = []
  if (enough && judged && p !== null) {
    if (p < P_HARD) flags.push('very_hard')
    if (p > P_EASY) flags.push('very_easy')
    if (d !== null && d < 0) flags.push('negative_disc')
    else if (d !== null && d < D_LOW) flags.push('low_disc')
  }
  return { key, label, max, n, mean: s?.mean ?? null, sd: s?.sd ?? null, p, d, r, flags, verdict: verdictOf(enough && judged, flags) }
}
