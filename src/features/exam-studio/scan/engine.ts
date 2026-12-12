/**
 * Smart Exam Studio — the OMR reader (Phase 11.5).
 *
 * Reads answer sheets printed by the Phase 11.2 designer. It never invents a layout: the corner
 * marks, the orientation bar and the QR position come from the shared geometry module, and the
 * bubbles of a sheet come from the stored geometry of the template version the sheet was printed
 * from. Image work is OpenCV (open source, WebAssembly); the QR is read with jsQR. No remote
 * service and no generative model is involved.
 *
 * Steps: quality → find corner marks → group marks into sheets (so two sheets on one A4 are found
 * by their own marks, not by cutting the page in half) → perspective correction → which way is up
 * → QR → bubbles → one classified answer per question. Anything the reader is not sure of is
 * reported as such; it never picks an answer for the teacher.
 */
import jsQR from 'jsqr'
import type cvNamespace from '@techstark/opencv-js'
import { buildGeometry, type SheetGeometry } from '../omr/geometry'
import { parseSheetQrPayload } from '../omr/sheet-code'
import type { ScanProfile } from './profiles'

export type CV = typeof cvNamespace
type Mat = cvNamespace.Mat

export interface RgbaImage { data: Uint8ClampedArray; width: number; height: number }
export interface Pt { x: number; y: number }

/** resolution of the straightened sheet the bubbles are measured on */
export const PX_PER_MM = 8
/** below this the bubbles are too few pixels wide to measure honestly (about 100 dpi) */
export const MIN_PX_PER_MM = 3.6

// the parts every sheet shares (marks, orientation bar, QR): taken from the designer's geometry
const FRAME = buildGeometry({ questionCount: 10, choiceCount: 4, choiceStyle: 'thai', setLabels: [], columns: 'auto' })
export const SHEET_W = FRAME.sheet.width
export const SHEET_H = FRAME.sheet.height
const MARK_LONG = FRAME.marks.tr.x - FRAME.marks.tl.x
const MARK_SHORT = FRAME.marks.bl.y - FRAME.marks.tl.y

export type QuestionClass = 'blank' | 'single' | 'multiple' | 'partial' | 'ambiguous'
export type Level = 'high' | 'review'
export interface BubbleRead { /** share of the bubble's inside that carries ink, 0–1 */ fill: number; /** mean darkness of the inside, 0–1 */ dark: number; /** quadrants of the bubble that carry ink, 0–4 */ spread: number }
export interface QuestionRead {
  q: number
  bubbles: BubbleRead[]
  cls: QuestionClass
  /** the choice (1-based) the ink points to; counted as the answer only when cls is 'single' and level is 'high' */
  detected: number | null
  /** how far the measurements are from the decision thresholds, 0–1 (not a probability) */
  conf: number
  level: Level
  /** where the row is on the straightened image, px */
  region: { x: number; y: number; w: number; h: number }
}
/** of one sheet: paper lightness (0–1), paper minus printed black (0–1), crispness, tilt; `warnings` ⊆ dark, bright, blurred */
export interface Quality { pxPerMm: number; brightness: number; contrast?: number; sharpness: number; skewDeg: number; warnings: string[] }
export type SheetProblem = 'no_qr' | 'bad_qr' | 'unknown_sheet' | 'frame' | 'low_resolution' | 'page'
export interface SheetRead {
  /** corner marks in the source image, top-left, top-right, bottom-right, bottom-left of the sheet as printed */
  corners: Pt[]
  quality: Quality
  code: string | null
  page: number | null
  preview: boolean
  problem: SheetProblem | null
  /** the set bubble the student marked, when the sheet has set bubbles */
  set: null | { label: string | null; cls: QuestionClass; level: Level; fills: number[] }
  questions: QuestionRead[]
  /** the straightened sheet, for the teacher to look at (and for 11.6) */
  image: RgbaImage
}
export interface PageRead {
  sheets: SheetRead[]
  quality: Pick<Quality, 'brightness' | 'sharpness' | 'warnings'>
  marksFound: number
  /** when no sheet was read: the first stage that lost it (null while sheets were read) */
  noSheet: 'no_marks' | 'no_quad' | 'verify' | null
}

export interface SheetLookup { /** geometry of the template version a sheet code was printed from; null when the code is not one of this exam's sheets */ (code: string): SheetGeometry | null }

const odd = (n: number) => { const r = Math.max(3, Math.round(n)); return r % 2 ? r : r + 1 }
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

/** deletes every OpenCV object made inside, whatever happens */
function scope<T>(run: (keep: <M extends { delete(): void }>(m: M) => M) => T): T {
  const made: { delete(): void }[] = []
  try { return run((m) => { made.push(m); return m }) } finally { for (const m of made) { try { m.delete() } catch { /* already gone */ } } }
}

interface Candidate extends Pt { side: number; /** 0 = a perfect solid square */ flaw: number }

/**
 * What every stage of one page's read saw — filled in when the caller passes a trace. This is the
 * diagnostic mode: it never changes what is read, it only records why each stage kept or rejected
 * what it had, so a failure can be named instead of guessed at.
 */
export interface PageTrace {
  /** the scale the page was searched at (candidate coordinates are in source pixels) */
  scale: number
  candidates: Candidate[]
  /** why combinations of four candidates were rejected as a sheet, counted per check */
  quadRejected: { sides: number; aspect: number; sizeSpread: number; markSize: number; skew: number }
  /** the combinations that passed, in source pixels (not all become sheets) */
  quads: { pts: Pt[]; score: number }[]
  /** one entry per quad that was warped and verified */
  sheets: {
    corners: Pt[]
    /** the stage that ended the attempt ('ok' = the sheet was read) */
    stage: 'orientation' | 'marks' | 'quiet' | 'qr_region' | 'resolution' | 'qr' | 'qr_payload' | 'unknown_sheet' | 'frame' | 'page' | 'ok'
    /** dark share of the orientation bar at its printed place and at the 180°-flipped place */
    bar: { here: number; there: number }
    /** dark share inside each corner mark after straightening (tl, tr, br, bl); null until measured */
    marks: number[] | null
    pxPerMm: number
    code: string | null
  }[]
}
export const newPageTrace = (): PageTrace =>
  ({ scale: 1, candidates: [], quadRejected: { sides: 0, aspect: 0, sizeSpread: 0, markSize: 0, skew: 0 }, quads: [], sheets: [] })

/** the first stage that lost the sheet, for a page where nothing was read (null = sheets were found) */
export function noSheetStage(t: PageTrace): 'no_marks' | 'no_quad' | 'verify' | null {
  if (t.sheets.some((s) => s.stage === 'ok' || s.code)) return null
  if (t.sheets.length > 0) return 'verify'
  if (t.quads.length > 0) return 'verify' // quads existed but every one was rejected before a sheet entry — not expected
  return t.candidates.length < 4 ? 'no_marks' : 'no_quad'
}

/** dark, solid, roughly square blobs of a plausible size: the corner marks (and some impostors) */
function findMarkCandidates(cv: CV, graySmall: Mat): Candidate[] {
  return scope((keep) => {
    const blur = keep(new cv.Mat()); cv.GaussianBlur(graySmall, blur, new cv.Size(3, 3), 0)
    const bin = keep(new cv.Mat())
    cv.adaptiveThreshold(blur, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, odd(Math.max(graySmall.cols, graySmall.rows) / 12), 15)
    const contours = keep(new cv.MatVector()); const hierarchy = keep(new cv.Mat())
    cv.findContours(bin, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE)
    const long = Math.max(graySmall.cols, graySmall.rows)
    const minSide = Math.max(6, long * 0.006); const maxSide = long * 0.09
    const out: Candidate[] = []
    for (let i = 0; i < contours.size(); i++) {
      const c = contours.get(i)
      try {
        const r = cv.boundingRect(c)
        if (r.width < minSide || r.height < minSide || r.width > maxSide * 1.5 || r.height > maxSide * 1.5) continue
        const area = cv.contourArea(c)
        const side = Math.sqrt(area)
        if (side < minSide || side > maxSide) continue
        const box = cv.minAreaRect(c)
        const w = box.size.width; const h = box.size.height
        // a camera at an angle stretches the printed squares: what matters is that the blob is
        // solid and compact — whether it is really a corner mark is settled after the warp
        if (!w || !h || Math.max(w, h) / Math.min(w, h) > 1.75) continue
        if (area / (w * h) < 0.75) continue // a disc is 0.785, a square 1
        const roi = bin.roi(r)
        const ink = cv.countNonZero(roi); roi.delete()
        if (ink / area < 0.8) continue // a QR finder pattern is a ring: about 0.67
        out.push({ x: box.center.x, y: box.center.y, side, flaw: Math.abs(1 - area / (w * h)) + Math.abs(1 - ink / area) + (Math.max(w, h) / Math.min(w, h) - 1) })
      } finally { c.delete() }
    }
    // the most square, most solid blobs first: only the best are tried as corners
    return out.sort((x, y) => x.flaw - y.flaw).slice(0, 56)
  })
}

interface Quad { pts: Pt[]; score: number; ids: number[] }

/**
 * Four marks that stand in the designer's 193 × 131 mm rectangle. A handheld camera sees that
 * rectangle in perspective: the far edge measures shorter, the aspect shifts, the near marks are
 * larger. The gates here are therefore wide — they only sort out combinations that cannot be a
 * page at all; whether a combination truly is a sheet is decided AFTER the warp, on content (the
 * four marks, the orientation bar and the QR must all be where the print put them).
 */
function quadOf(ids: number[], cs: Candidate[], rejected?: PageTrace['quadRejected']): Quad | null {
  const p = ids.map((i) => cs[i])
  const cx = (p[0].x + p[1].x + p[2].x + p[3].x) / 4; const cy = (p[0].y + p[1].y + p[2].y + p[3].y) / 4
  const order = [0, 1, 2, 3].sort((a, b) => Math.atan2(p[a].y - cy, p[a].x - cx) - Math.atan2(p[b].y - cy, p[b].x - cx))
  const q = order.map((i) => p[i])
  const s = [dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[3]), dist(q[3], q[0])]
  const a = (s[0] + s[2]) / 2; const b = (s[1] + s[3]) / 2
  // perspective makes opposite sides unequal (a far edge 1/3 shorter is a steep but usable photo)
  if (Math.abs(s[0] - s[2]) / a > 0.5 || Math.abs(s[1] - s[3]) / b > 0.5) { if (rejected) rejected.sides++; return null }
  const long = Math.max(a, b); const short = Math.min(a, b)
  const ratio = Math.abs(long / short / (MARK_LONG / MARK_SHORT) - 1)
  if (ratio > 0.35) { if (rejected) rejected.aspect++; return null }
  const sides = p.map((c) => c.side); const side = (sides[0] + sides[1] + sides[2] + sides[3]) / 4
  if (Math.max(...sides) / Math.min(...sides) > 2) { if (rejected) rejected.sizeSpread++; return null }
  // a pitched camera shrinks the far edge while the near marks grow, so this ratio drifts far
  // from 1 on real photos; printed question labels (solid squares a third smaller than the marks)
  // pass it too, and are sorted out after the warp by the quiet-zone and QR-region checks
  const size = Math.abs(side / long / (FRAME.marks.size / MARK_LONG) - 1)
  if (size > 0.45) { if (rejected) rejected.markSize++; return null }
  let skew = 0
  for (let i = 0; i < 4; i++) {
    const u = { x: q[(i + 1) % 4].x - q[i].x, y: q[(i + 1) % 4].y - q[i].y }; const v = { x: q[(i + 3) % 4].x - q[i].x, y: q[(i + 3) % 4].y - q[i].y }
    skew = Math.max(skew, Math.abs(u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)))
  }
  if (skew > 0.5) { if (rejected) rejected.skew++; return null }
  // start the cycle so that the first edge is a long one
  const pts = a >= b ? q : [q[1], q[2], q[3], q[0]]
  // perspective bends every shape measure at once, but it cannot make a text blob more solid:
  // candidate quality weighs as much as shape, so the printed marks are tried first
  const flaws = p.reduce((f, c) => f + c.flaw, 0)
  return { pts, score: ratio * 3 + size + skew + Math.abs(s[0] - s[2]) / a + Math.abs(s[1] - s[3]) / b + flaws * 2, ids }
}

/**
 * Every combination that could be a sheet, best-formed first. The caller verifies them in this
 * order and only a combination that PASSES verification consumes its four marks — so a plausible
 * but wrong grouping (three real marks and an impostor) costs one attempt, not the whole sheet.
 */
function groupSheets(cs: Candidate[], rejected?: PageTrace['quadRejected']): Quad[] {
  const n = cs.length
  const all: Quad[] = []
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = quadOf([a, b, c, d], cs, rejected); if (q) all.push(q)
  }
  return all.sort((x, y) => x.score - y.score)
}
/** warps cost real time: this many failed verifications end the search of one page */
const MAX_QUAD_TRIES = 48

const mm = (v: number) => v * PX_PER_MM
const W = Math.round(mm(SHEET_W)); const H = Math.round(mm(SHEET_H))

/** share of dark pixels (below `t`) in a rectangle of a normalised grey image */
function darkShare(norm: Mat, x: number, y: number, w: number, h: number, t = 128): number {
  const x0 = Math.max(0, Math.round(x)); const y0 = Math.max(0, Math.round(y)); const x1 = Math.min(norm.cols, Math.round(x + w)); const y1 = Math.min(norm.rows, Math.round(y + h))
  let dark = 0; let all = 0; const d = norm.data
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { all++; if (d[yy * norm.cols + xx] < t) dark++ }
  return all ? dark / all : 0
}

/** paper = 255 everywhere, whatever the lighting: grey divided by its own smoothed background */
function normalise(cv: CV, gray: Mat, keep: <M extends { delete(): void }>(m: M) => M): Mat {
  const small = keep(new cv.Mat()); cv.resize(gray, small, new cv.Size(Math.round(gray.cols / 4), Math.round(gray.rows / 4)), 0, 0, cv.INTER_AREA)
  const k = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(odd(mm(7) / 4), odd(mm(7) / 4))))
  const closed = keep(new cv.Mat()); cv.morphologyEx(small, closed, cv.MORPH_CLOSE, k)
  const smooth = keep(new cv.Mat()); cv.GaussianBlur(closed, smooth, new cv.Size(odd(mm(5) / 4), odd(mm(5) / 4)), 0)
  const bg = keep(new cv.Mat()); cv.resize(smooth, bg, new cv.Size(gray.cols, gray.rows), 0, 0, cv.INTER_LINEAR)
  const norm = keep(new cv.Mat()); cv.divide(gray, bg, norm, 255)
  return norm
}

function warp(cv: CV, src: Mat, from: Pt[], keep: <M extends { delete(): void }>(m: M) => M): Mat {
  const m = FRAME.marks
  const to = [m.tl, m.tr, m.br, m.bl]
  const a = keep(cv.matFromArray(4, 1, cv.CV_32FC2, from.flatMap((p) => [p.x, p.y])))
  const b = keep(cv.matFromArray(4, 1, cv.CV_32FC2, to.flatMap((p) => [mm(p.x), mm(p.y)])))
  const t = keep(cv.getPerspectiveTransform(a, b))
  const out = keep(new cv.Mat())
  cv.warpPerspective(src, out, t, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
  return out
}

function measure(norm: Mat, hsv: Mat | null, cx: number, cy: number, r: number, p: ScanProfile): BubbleRead {
  const d = norm.data; const cols = norm.cols; const hd = hsv?.data
  let ink = 0; let all = 0; let sum = 0; const quad = [0, 0, 0, 0]; const quadAll = [0, 0, 0, 0]
  const r2 = r * r; const x0 = Math.round(cx); const y0 = Math.round(cy); const R = Math.ceil(r)
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    if (dx * dx + dy * dy > r2) continue
    const x = x0 + dx; const y = y0 + dy
    if (x < 0 || y < 0 || x >= cols || y >= norm.rows) continue
    const i = y * cols + x; const v = d[i]
    let on = v < p.darkBelow
    if (!on && hd && p.blue) {
      // blue ink: the hue alone is not enough — it must also be saturated and visibly darker than paper
      const h = hd[i * 3]; const s = hd[i * 3 + 1]
      on = h >= p.blue.hueMin && h <= p.blue.hueMax && s >= p.blue.satMin && v < p.blue.lightBelow
    }
    const k = (dy < 0 ? 0 : 2) + (dx < 0 ? 0 : 1)
    all++; quadAll[k]++; sum += 255 - v
    if (on) { ink++; quad[k]++ }
  }
  return { fill: all ? ink / all : 0, dark: all ? sum / all / 255 : 0, spread: quad.filter((n, k) => quadAll[k] && n / quadAll[k] >= 0.3).length }
}

/** one row of bubbles → what the student did there. No answer is chosen when the ink is not clear. */
export function classify(bubbles: BubbleRead[], p: ScanProfile): Pick<QuestionRead, 'cls' | 'detected' | 'conf' | 'level'> {
  const fills = bubbles.map((b) => b.fill)
  const order = fills.map((f, i) => ({ f, i })).sort((a, b) => b.f - a.f)
  const top = order[0]; const second = order[1]?.f ?? 0
  const marked = fills.filter((f) => f >= p.markAt).length
  const partial = fills.filter((f) => f > p.blankBelow && f < p.markAt).length
  const done = (cls: QuestionClass, detected: number | null, conf: number): Pick<QuestionRead, 'cls' | 'detected' | 'conf' | 'level'> =>
    ({ cls, detected, conf: Math.round(clamp01(conf) * 100) / 100, level: (cls === 'single' || cls === 'blank') && conf >= p.highConfidence ? 'high' : 'review' })
  if (marked >= 2) return done('multiple', null, (order[1].f - p.markAt) / (1 - p.markAt))
  if (marked === 1) {
    // a second bubble with a lot of ink (an erasure that still shows, a slip of the pencil): not ours to decide
    if (second >= p.ambiguousAt) return done('ambiguous', top.i + 1, 0)
    return done('single', top.i + 1, Math.min((top.f - p.markAt) / p.confidenceSpan, (p.ambiguousAt - second) / p.ambiguousAt))
  }
  if (partial >= 1) return done(partial === 1 ? 'partial' : 'ambiguous', partial === 1 ? top.i + 1 : null, 0)
  return done('blank', null, (p.blankBelow - top.f) / (p.blankBelow / 2))
}

function toRgba(m: Mat): RgbaImage { return { data: new Uint8ClampedArray(m.data), width: m.cols, height: m.rows } }

function readQr(cv: CV, rgba: Mat, keep: <M extends { delete(): void }>(m: M) => M): string | null {
  const q = FRAME.qr; const pad = q.quiet + 1.5
  const x = Math.max(0, Math.round(mm(q.x - pad))); const y = Math.max(0, Math.round(mm(q.y - pad)))
  const w = Math.min(W - x, Math.round(mm(q.size + pad * 2))); const h = Math.min(H - y, Math.round(mm(q.size + pad * 2)))
  const crop = keep(rgba.roi(new cv.Rect(x, y, w, h)))
  for (const scale of [2, 3, 1]) {
    const big = keep(new cv.Mat()); cv.resize(crop, big, new cv.Size(w * scale, h * scale), 0, 0, scale === 1 ? cv.INTER_LINEAR : cv.INTER_CUBIC)
    const found = jsQR(new Uint8ClampedArray(big.data), big.cols, big.rows, { inversionAttempts: 'dontInvert' })
    if (found?.data) return found.data
  }
  return null
}

/** quality of ONE straightened sheet: how light its paper is, how black its printed corner marks are, how crisp it is */
function sheetQuality(cv: CV, gray: Mat, norm: Mat, profile: ScanProfile, keep: <M extends { delete(): void }>(m: M) => M): Pick<Quality, 'brightness' | 'contrast' | 'sharpness' | 'warnings'> {
  const m = FRAME.marks
  const paperMask = keep(new cv.Mat()); cv.threshold(norm, paperMask, 200, 255, cv.THRESH_BINARY)
  const paper = cv.mean(gray, paperMask)[0] / 255
  let ink = 0
  for (const c of [m.tl, m.tr, m.br, m.bl]) { const roi = gray.roi(new cv.Rect(Math.round(mm(c.x - m.size * 0.3)), Math.round(mm(c.y - m.size * 0.3)), Math.round(mm(m.size * 0.6)), Math.round(mm(m.size * 0.6)))); ink += cv.mean(roi)[0] / 255 / 4; roi.delete() }
  const lap = keep(new cv.Mat()); cv.Laplacian(gray, lap, cv.CV_64F)
  const mean = keep(new cv.Mat()); const sd = keep(new cv.Mat()); cv.meanStdDev(lap, mean, sd)
  const contrast = Math.round((paper - ink) * 1000) / 1000; const sharpness = Math.round(sd.data64F[0] ** 2 * 10) / 10
  const warnings: string[] = []
  if (paper < profile.minBrightness) warnings.push('dark')
  else if (contrast < profile.minContrast) warnings.push(paper > 0.75 ? 'bright' : 'dark')
  if (sharpness < profile.minSharpness) warnings.push('blurred')
  return { brightness: Math.round(paper * 1000) / 1000, contrast, sharpness, warnings }
}

/** every answer row (and the set bubbles) of one page of a template, measured on a straightened sheet */
function readMarks(cv: CV, rgba: Mat, norm: Mat, g: SheetGeometry, gp: SheetGeometry['pages'][number], profile: ScanProfile, keep: <M extends { delete(): void }>(m: M) => M): Pick<SheetRead, 'questions' | 'set'> {
  let hsv: Mat | null = null
  if (profile.blue) { const rgb = keep(new cv.Mat()); cv.cvtColor(rgba, rgb, cv.COLOR_RGBA2RGB); hsv = keep(new cv.Mat()); cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV) }
  const r = mm(g.bubbleRadius) * profile.innerRadius
  const questions: QuestionRead[] = []
  for (let q = gp.firstQuestion; q <= gp.lastQuestion; q++) {
    const row = gp.bubbles.filter((b) => b.q === q).sort((a, b) => a.c - b.c)
    if (!row.length) continue
    const bubbles = row.map((b) => measure(norm, hsv, mm(b.x), mm(b.y), r, profile))
    const pad = g.bubbleRadius + 1
    const x0 = mm(row[0].x - pad - 7); const y0 = mm(row[0].y - pad)
    questions.push({ q, bubbles, ...classify(bubbles, profile), region: { x: Math.max(0, Math.round(x0)), y: Math.max(0, Math.round(y0)), w: Math.round(mm(row[row.length - 1].x + pad) - x0), h: Math.round(mm(pad * 2)) } })
  }
  let set: SheetRead['set'] = null
  if (g.variant && gp.page === 1) {
    const bs = g.variant.bubbles.map((b) => measure(norm, hsv, mm(b.x), mm(b.y), r, profile))
    const c = classify(bs, profile)
    set = { label: c.cls === 'single' && c.level === 'high' && c.detected ? g.variant.bubbles[c.detected - 1].label : null, cls: c.cls, level: c.level, fills: bs.map((b) => Math.round(b.fill * 1000) / 1000) }
  }
  return { questions, set }
}

export type RereadProblem = 'frame' | 'page'
export interface SheetReread { quality: Quality; problem: RereadProblem | null; set: SheetRead['set']; questions: QuestionRead[] }

/**
 * Reads a picture that already IS a straightened sheet (the one a scan stored) with the geometry
 * of a template the teacher named — for a sheet whose QR could not be read. Nothing is guessed
 * about whose sheet it is: that is the teacher's statement, checked by the server.
 */
export function rereadSheet(cv: CV, image: RgbaImage, g: SheetGeometry, pageNo: number, profile: ScanProfile): SheetReread {
  return scope((keep) => {
    const src = keep(cv.matFromImageData(image as unknown as ImageData))
    let rgba = src
    if (src.cols !== W || src.rows !== H) { rgba = keep(new cv.Mat()); cv.resize(src, rgba, new cv.Size(W, H), 0, 0, cv.INTER_LINEAR) }
    const gray = keep(new cv.Mat()); cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
    const norm = normalise(cv, gray, keep)
    const quality: Quality = { pxPerMm: Math.round((image.width / SHEET_W) * 100) / 100, skewDeg: 0, ...sheetQuality(cv, gray, norm, profile, keep) }
    const m = FRAME.marks
    const bar = m.orientation
    const marksOk = [m.tl, m.tr, m.br, m.bl].every((c) => darkShare(norm, mm(c.x - m.size * 0.3), mm(c.y - m.size * 0.3), mm(m.size * 0.6), mm(m.size * 0.6)) > 0.7)
      && darkShare(norm, mm(bar.x + bar.w * 0.15), mm(bar.y + bar.h * 0.15), mm(bar.w * 0.7), mm(bar.h * 0.7)) > 0.6
    const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01
    // the picture must be a sheet of this frame, the right way up, and the template must share that frame
    if (!marksOk || Math.abs(image.width / image.height - SHEET_W / SHEET_H) > 0.02 || !same(g.marks.tl, m.tl) || !same(g.marks.br, m.br)) return { quality, problem: 'frame', set: null, questions: [] }
    if (quality.pxPerMm < MIN_PX_PER_MM) return { quality, problem: 'frame', set: null, questions: [] }
    const gp = g.pages.find((x) => x.page === pageNo)
    if (!gp) return { quality, problem: 'page', set: null, questions: [] }
    return { quality, problem: null, ...readMarks(cv, rgba, norm, g, gp, profile, keep) }
  })
}

/** Reads every answer sheet found in one image (a photo, a scan, or a page of a PDF). */
export function readPage(cv: CV, image: RgbaImage, lookup: SheetLookup, profile: ScanProfile, outerTrace?: PageTrace): PageRead {
  // a trace is always kept, so a page where nothing was read can say WHICH stage lost it
  const trace = outerTrace ?? newPageTrace()
  return scope((keep) => {
    const src = keep(cv.matFromImageData(image as unknown as ImageData))
    const gray = keep(new cv.Mat()); cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY)
    const scale = Math.min(1, 1500 / Math.max(gray.cols, gray.rows))
    const small = keep(new cv.Mat()); cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA)

    const warnings: string[] = []
    const brightness = cv.mean(small)[0] / 255
    const lap = keep(new cv.Mat()); cv.Laplacian(small, lap, cv.CV_64F)
    const mean = keep(new cv.Mat()); const sd = keep(new cv.Mat()); cv.meanStdDev(lap, mean, sd)
    const sharpness = sd.data64F[0] ** 2
    // Page-wide numbers are only a description (a clean page that is half empty is bright and
    // has little detail, and that is fine). Whether a SHEET is too dark, washed out or blurred is
    // measured on the sheet itself, in readSheet.
    if (brightness < profile.minBrightness) warnings.push('dark')

    const cands = findMarkCandidates(cv, small)
    const quads = groupSheets(cands, trace?.quadRejected)
    if (trace) {
      trace.scale = scale
      trace.candidates = cands.map((c) => ({ ...c, x: c.x / scale, y: c.y / scale, side: c.side / scale }))
    }
    const used = new Set<number>()
    const sheets: SheetRead[] = []
    // a read that could not name itself (its QR did not decode) is held back: on a page with two
    // sheets, four REAL marks of two DIFFERENT sheets form a convincing impostor, and reporting it
    // at once would both add a ghost row and eat the marks the true second sheet still needs
    const unnamed: { s: SheetRead; ids: number[] }[] = []
    let tried = 0
    let lastNamed = -1
    for (const quad of quads) {
      if (quad.ids.some((i) => used.has(i))) continue
      // a page that already gave up a named sheet rarely hides another beyond the next few
      // combinations — stop warping leftovers (the rectified pass below still looks once more)
      if (tried >= MAX_QUAD_TRIES || (lastNamed >= 0 && tried - lastNamed >= 16)) break
      tried++
      trace?.quads.push({ pts: quad.pts.map((p) => ({ x: p.x / scale, y: p.y / scale })), score: quad.score })
      const s = readSheet(cv, src, quad.pts.map((p) => ({ x: p.x / scale, y: p.y / scale })), lookup, profile, { brightness, sharpness, warnings }, trace)
      // four blobs that looked like corners but are not a sheet (no marks or no bar where they must
      // be after straightening) are not reported, and their marks stay free for the next grouping
      if (s.problem === 'frame' && !s.code) continue
      if (s.code) { quad.ids.forEach((i) => used.add(i)); sheets.push(s); lastNamed = tried }
      else unnamed.push({ s, ids: quad.ids })
    }
    // what remains of the held-back reads once the named sheets have claimed their marks: a real
    // sheet whose QR is unreadable lies BESIDE the named sheets and keeps its report; an impostor
    // spanning the page loses its corners to them, or is caught lying ACROSS a named sheet
    const mid = (pts: Pt[]) => ({ x: (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4, y: (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4 })
    const inside = (pts: Pt[], p: Pt) => {
      let sign = 0
      for (let i = 0; i < 4; i++) {
        const a = pts[i]; const b = pts[(i + 1) % 4]
        const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        if (c === 0) continue
        if (sign === 0) sign = Math.sign(c)
        else if (Math.sign(c) !== sign) return false
      }
      return true
    }
    for (const u of unnamed) {
      if (u.ids.some((i) => used.has(i))) continue
      if (sheets.some((x) => inside(u.s.corners, mid(x.corners)) || inside(x.corners, mid(u.s.corners)))) continue
      u.ids.forEach((i) => used.add(i))
      sheets.push(u.s)
    }
    // Two sheets printed on one A4 lie on the SAME plane, so a photo that shows the first sheet at
    // an angle shows the second at that angle too. Straightening the whole page with the plane of a
    // sheet that verified makes the rest of the page nearly flat — a second look there finds a
    // sheet the angle hid, with the same verification as always.
    if (sheets.length > 0) {
      for (const found of rectifiedPass(cv, src, sheets, lookup, profile, { brightness, sharpness, warnings }, trace, keep)) sheets.push(found)
    }
    // reading order: top to bottom, then left to right
    sheets.sort((x, y) => (x.corners[0].y + x.corners[2].y) - (y.corners[0].y + y.corners[2].y) || x.corners[0].x - y.corners[0].x)
    return { sheets, quality: { brightness, sharpness, warnings }, marksFound: cands.length, noSheet: noSheetStage(trace) }
  })
}

/** straightens the whole page with the plane of a found sheet, then searches the rest of it */
function rectifiedPass(
  cv: CV, src: Mat, sheets: SheetRead[], lookup: SheetLookup, profile: ScanProfile,
  page: { brightness: number; sharpness: number; warnings: string[] }, trace: PageTrace | undefined,
  keep: <M extends { delete(): void }>(m: M) => M,
): SheetRead[] {
  const ref = sheets.find((s) => !s.problem) ?? sheets[0]
  const m = FRAME.marks
  const PXM = 4 // detection only: bubbles are measured later, from the source image as usual
  const marginMm = 25
  const ox = marginMm; const oy = SHEET_H + marginMm // the found sheet sits in the middle band
  const w2 = Math.round((SHEET_W + marginMm * 2) * PXM); const h2 = Math.round((SHEET_H * 3 + marginMm * 2) * PXM)
  const a = keep(cv.matFromArray(4, 1, cv.CV_32FC2, ref.corners.flatMap((p) => [p.x, p.y])))
  const b = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [m.tl, m.tr, m.br, m.bl].flatMap((p) => [(p.x + ox) * PXM, (p.y + oy) * PXM])))
  const fwd = keep(cv.getPerspectiveTransform(a, b))
  const flat = keep(new cv.Mat())
  cv.warpPerspective(src, flat, fwd, new cv.Size(w2, h2), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
  const inv = keep(cv.getPerspectiveTransform(b, a))
  const gray = keep(new cv.Mat()); cv.cvtColor(flat, gray, cv.COLOR_RGBA2GRAY)
  const cands = findMarkCandidates(cv, gray)
  const quads = groupSheets(cands)
  const centerOf = (pts: Pt[]) => ({ x: (pts[0].x + pts[2].x) / 2, y: (pts[0].y + pts[2].y) / 2 })
  const back = (p: Pt): Pt => {
    const d = inv.data64F
    const z = d[6] * p.x + d[7] * p.y + d[8]
    return { x: (d[0] * p.x + d[1] * p.y + d[2]) / z, y: (d[3] * p.x + d[4] * p.y + d[5]) / z }
  }
  const out: SheetRead[] = []
  let tried = 0
  for (const quad of quads) {
    if (tried >= 8) break
    const c = centerOf(quad.pts)
    // only the parts of the page that no accepted sheet covers yet
    const mine = { x0: ox * PXM, y0: oy * PXM, x1: (ox + SHEET_W) * PXM, y1: (oy + SHEET_H) * PXM }
    if (c.x > mine.x0 && c.x < mine.x1 && c.y > mine.y0 && c.y < mine.y1) continue
    const srcPts = quad.pts.map(back)
    if (out.some((s) => dist(centerOf(s.corners), centerOf(srcPts)) < dist(srcPts[0], srcPts[2]) / 3)) continue
    tried++
    const s = readSheet(cv, src, srcPts, lookup, profile, page, trace)
    // only a sheet that names itself (its QR decodes) counts here: the first pass already reported
    // everything else, and a half-read from this pass would double-report or add junk
    if (!s.code) continue
    // the same sheet seen twice (its own marks found again) is not a second sheet
    if (sheets.some((x) => dist(centerOf(x.corners), centerOf(srcPts)) < dist(srcPts[0], srcPts[2]) / 3)) continue
    out.push(s)
  }
  return out
}

function readSheet(cv: CV, src: Mat, cyc: Pt[], lookup: SheetLookup, profile: ScanProfile, page: { brightness: number; sharpness: number; warnings: string[] }, trace?: PageTrace, depth = 0): SheetRead {
  return scope((keep) => {
    const pxPerMm = (dist(cyc[0], cyc[1]) + dist(cyc[2], cyc[3])) / 2 / MARK_LONG
    const top = cyc[0].y + cyc[1].y <= cyc[2].y + cyc[3].y ? [cyc[0], cyc[1]] : [cyc[3], cyc[2]]
    let skewDeg = Math.atan2(top[1].y - top[0].y, top[1].x - top[0].x) * 180 / Math.PI
    skewDeg = ((skewDeg + 45) % 90 + 90) % 90 - 45
    const quality: Quality = { pxPerMm: Math.round(pxPerMm * 100) / 100, brightness: page.brightness, sharpness: page.sharpness, skewDeg: Math.round(skewDeg * 10) / 10, warnings: [...page.warnings] }

    // which way is up: the bar beside the top-left mark is printed on one side only
    let corners = cyc
    let rgba = warp(cv, src, corners, keep)
    let gray = keep(new cv.Mat()); cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
    let norm = normalise(cv, gray, keep)
    const bar = FRAME.marks.orientation
    const barAt = (n: Mat, flipped: boolean) => {
      const x = flipped ? SHEET_W - bar.x - bar.w : bar.x; const y = flipped ? SHEET_H - bar.y - bar.h : bar.y
      return darkShare(n, mm(x + bar.w * 0.15), mm(y + bar.h * 0.15), mm(bar.w * 0.7), mm(bar.h * 0.7))
    }
    const here = barAt(norm, false); const there = barAt(norm, true)
    const t: PageTrace['sheets'][number] = { corners: cyc, stage: 'ok', bar: { here: round3(here), there: round3(there) }, marks: null, pxPerMm: quality.pxPerMm, code: null }
    trace?.sheets.push(t)
    const empty = (problem: SheetProblem, stage: typeof t.stage, code: string | null = null, pageNo: number | null = null, preview = false): SheetRead =>
      ((t.stage = stage), { corners, quality, code, page: pageNo, preview, problem, set: null, questions: [], image: toRgba(rgba) })
    // the bar is printed on one side only, so which side is DARKER decides which way is up; the
    // darker side must still clearly carry ink and clearly beat the other (an imperfect warp or a
    // shadow lowers both numbers together, which is why this is relative, not two fixed thresholds)
    const hi = Math.max(here, there); const lo = Math.min(here, there)
    if (hi < 0.4 || lo > Math.max(0.25, hi * 0.55)) return empty('frame', 'orientation')
    if (there > here) {
      corners = [cyc[2], cyc[3], cyc[0], cyc[1]]
      rgba = warp(cv, src, corners, keep)
      gray = keep(new cv.Mat()); cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
      norm = normalise(cv, gray, keep)
    }
    const m = FRAME.marks
    const markShares = [m.tl, m.tr, m.br, m.bl].map((c) => darkShare(norm, mm(c.x - m.size * 0.3), mm(c.y - m.size * 0.3), mm(m.size * 0.6), mm(m.size * 0.6)))
    t.marks = markShares.map(round3)
    if (!markShares.every((s) => s > 0.7)) {
      // Three clean marks and one weak one usually means the fourth candidate's centroid sits a
      // little off under strong perspective. Its ink is still there: find where it actually is,
      // move that one corner, and read once more — refinement, not a lower bar.
      const weak = markShares.map((s, i) => ({ s, i })).filter((x) => x.s <= 0.7)
      if (depth === 0 && weak.length === 1 && markShares.filter((s) => s > 0.85).length === 3 && weak[0].s > 0.2) {
        const mk = [m.tl, m.tr, m.br, m.bl][weak[0].i]
        const found = darkCentroid(norm, mm(mk.x), mm(mk.y), mm(m.size) * 1.6)
        if (found) {
          const a2 = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [m.tl, m.tr, m.br, m.bl].flatMap((p) => [mm(p.x), mm(p.y)])))
          const b2 = keep(cv.matFromArray(4, 1, cv.CV_32FC2, corners.flatMap((p) => [p.x, p.y])))
          const inv = keep(cv.getPerspectiveTransform(a2, b2))
          const d = inv.data64F
          const z = d[6] * found.x + d[7] * found.y + d[8]
          const fixedPt = { x: (d[0] * found.x + d[1] * found.y + d[2]) / z, y: (d[3] * found.x + d[4] * found.y + d[5]) / z }
          const fixed = corners.map((c, i) => (i === weak[0].i ? fixedPt : c))
          return readSheet(cv, src, fixed, lookup, profile, page, trace, depth + 1)
        }
      }
      return empty('frame', 'marks')
    }
    // a printed corner mark stands in empty paper (the designer enforces its quiet zone); a solid
    // blob from text or a bubble row does not — its surroundings carry ink
    const quietOk = [m.tl, m.tr, m.br, m.bl].every((c) => {
      const inner = mm(m.size) * 0.65; const outer = mm(m.size) * 1.15
      const box = (x: number, y: number, w: number, h: number) => { const x0 = Math.round(x); const y0 = Math.round(y); const x1 = Math.round(x + w); const y1 = Math.round(y + h); return { share: darkShare(norm, x0, y0, x1 - x0, y1 - y0), area: Math.max(0, x1 - x0) * Math.max(0, y1 - y0) } }
      const o = box(mm(c.x) - outer, mm(c.y) - outer, outer * 2, outer * 2)
      const i = box(mm(c.x) - inner, mm(c.y) - inner, inner * 2, inner * 2)
      const ringArea = o.area - i.area
      return ringArea <= 0 || (o.share * o.area - i.share * i.area) / ringArea < 0.22
    })
    if (!quietOk) return empty('frame', 'quiet')
    // a sheet has a QR where the print put it — a region that is partly dark, partly light. A warp
    // that passed the bar, the marks and the quiet rings but has nothing QR-like there is most
    // often a REAL sheet whose QR is covered or torn, so it is reported as "no QR" (an unnamed
    // read: the caller holds it back and drops it if it crosses a sheet that named itself)
    const qrInk = darkShare(norm, mm(FRAME.qr.x), mm(FRAME.qr.y), mm(FRAME.qr.size), mm(FRAME.qr.size))
    if (qrInk < 0.15 || qrInk > 0.75) return empty('no_qr', 'qr_region')
    Object.assign(quality, sheetQuality(cv, gray, norm, profile, keep))
    if (pxPerMm < MIN_PX_PER_MM) return empty('low_resolution', 'resolution')

    const text = readQr(cv, rgba, keep)
    if (!text) return empty('no_qr', 'qr')
    const ref = parseSheetQrPayload(text)
    if (!ref) return empty('bad_qr', 'qr_payload')
    t.code = ref.code ?? null
    const g = ref.preview ? null : lookup(ref.code)
    if (!g) return empty('unknown_sheet', 'unknown_sheet', ref.code, ref.page, ref.preview)
    const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01
    if (!same(g.marks.tl, m.tl) || !same(g.marks.br, m.br) || g.sheet.width !== SHEET_W || g.sheet.height !== SHEET_H) return empty('frame', 'frame', ref.code, ref.page)
    const gp = g.pages.find((x) => x.page === ref.page)
    if (!gp) return empty('page', 'page', ref.code, ref.page)

    const { questions, set } = readMarks(cv, rgba, norm, g, gp, profile, keep)
    return { corners, quality, code: ref.code, page: ref.page, preview: false, problem: null, set, questions, image: toRgba(rgba) }
  })
}
const round3 = (n: number) => Math.round(n * 1000) / 1000

/** centre of the dark pixels in a square window — where a corner mark's ink actually sits */
function darkCentroid(norm: Mat, cx: number, cy: number, half: number): Pt | null {
  const d = norm.data; const cols = norm.cols; const rows = norm.rows
  const x0 = Math.max(0, Math.round(cx - half)); const x1 = Math.min(cols, Math.round(cx + half))
  const y0 = Math.max(0, Math.round(cy - half)); const y1 = Math.min(rows, Math.round(cy + half))
  let n = 0; let sx = 0; let sy = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (d[y * cols + x] < 128) { n++; sx += x; sy += y }
  return n < 9 ? null : { x: sx / n, y: sy / n }
}

/** the mark handed to the answer key: only a clear single answer counts as one */
export type ReadMark = number | 'blank' | 'multiple' | 'unclear'
export const markOf = (q: QuestionRead): ReadMark =>
  q.cls === 'single' && q.level === 'high' && q.detected ? q.detected : q.cls === 'blank' && q.level === 'high' ? 'blank' : q.cls === 'multiple' ? 'multiple' : 'unclear'

let ready: Promise<CV> | null = null
/** OpenCV (WebAssembly) — loaded once, only when a scan starts */
export function loadCv(): Promise<CV> {
  ready ??= import('./cv-loader').then((m) => m.initCv()).then((box) => box.cv)
  return ready
}
