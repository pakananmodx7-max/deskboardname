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
export interface PageRead { sheets: SheetRead[]; quality: Pick<Quality, 'brightness' | 'sharpness' | 'warnings'>; marksFound: number }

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
        if (!w || !h || Math.max(w, h) / Math.min(w, h) > 1.45) continue
        if (area / (w * h) < 0.82) continue // a disc is 0.785, a square 1
        const roi = bin.roi(r)
        const ink = cv.countNonZero(roi); roi.delete()
        if (ink / area < 0.86) continue // a QR finder pattern is a ring: about 0.67
        out.push({ x: box.center.x, y: box.center.y, side, flaw: Math.abs(1 - area / (w * h)) + Math.abs(1 - ink / area) + (Math.max(w, h) / Math.min(w, h) - 1) })
      } finally { c.delete() }
    }
    // the most square, most solid blobs first: only the best are tried as corners
    return out.sort((x, y) => x.flaw - y.flaw).slice(0, 44)
  })
}

interface Quad { pts: Pt[]; score: number; ids: number[] }

/** four marks that stand in the designer's 193 × 131 mm rectangle */
function quadOf(ids: number[], cs: Candidate[]): Quad | null {
  const p = ids.map((i) => cs[i])
  const cx = (p[0].x + p[1].x + p[2].x + p[3].x) / 4; const cy = (p[0].y + p[1].y + p[2].y + p[3].y) / 4
  const order = [0, 1, 2, 3].sort((a, b) => Math.atan2(p[a].y - cy, p[a].x - cx) - Math.atan2(p[b].y - cy, p[b].x - cx))
  const q = order.map((i) => p[i])
  const s = [dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[3]), dist(q[3], q[0])]
  const a = (s[0] + s[2]) / 2; const b = (s[1] + s[3]) / 2
  if (Math.abs(s[0] - s[2]) / a > 0.22 || Math.abs(s[1] - s[3]) / b > 0.22) return null
  const long = Math.max(a, b); const short = Math.min(a, b)
  const ratio = Math.abs(long / short / (MARK_LONG / MARK_SHORT) - 1)
  if (ratio > 0.1) return null
  const sides = p.map((c) => c.side); const side = (sides[0] + sides[1] + sides[2] + sides[3]) / 4
  if (Math.max(...sides) / Math.min(...sides) > 1.6) return null
  const size = Math.abs(side / long / (FRAME.marks.size / MARK_LONG) - 1)
  if (size > 0.22) return null
  let skew = 0
  for (let i = 0; i < 4; i++) {
    const u = { x: q[(i + 1) % 4].x - q[i].x, y: q[(i + 1) % 4].y - q[i].y }; const v = { x: q[(i + 3) % 4].x - q[i].x, y: q[(i + 3) % 4].y - q[i].y }
    skew = Math.max(skew, Math.abs(u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)))
  }
  if (skew > 0.3) return null
  // start the cycle so that the first edge is a long one
  const pts = a >= b ? q : [q[1], q[2], q[3], q[0]]
  return { pts, score: ratio * 3 + size + skew + Math.abs(s[0] - s[2]) / a + Math.abs(s[1] - s[3]) / b, ids }
}

function groupSheets(cs: Candidate[]): Quad[] {
  const n = cs.length
  const all: Quad[] = []
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = quadOf([a, b, c, d], cs); if (q) all.push(q)
  }
  all.sort((x, y) => x.score - y.score)
  const used = new Set<number>(); const out: Quad[] = []
  for (const q of all) { if (q.ids.some((i) => used.has(i))) continue; q.ids.forEach((i) => used.add(i)); out.push(q) }
  // reading order: top to bottom, then left to right
  return out.sort((x, y) => (x.pts[0].y + x.pts[2].y) - (y.pts[0].y + y.pts[2].y) || x.pts[0].x - y.pts[0].x)
}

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
export function readPage(cv: CV, image: RgbaImage, lookup: SheetLookup, profile: ScanProfile): PageRead {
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
    const quads = groupSheets(cands)
    const all = quads.map((quad) => readSheet(cv, src, quad.pts.map((p) => ({ x: p.x / scale, y: p.y / scale })), lookup, profile, { brightness, sharpness, warnings }))
    // four blobs that looked like corners but are not a sheet (no marks or no bar where they must be) are not reported
    const sheets = all.filter((s) => !(s.problem === 'frame' && !s.code))
    return { sheets, quality: { brightness, sharpness, warnings }, marksFound: cands.length }
  })
}

function readSheet(cv: CV, src: Mat, cyc: Pt[], lookup: SheetLookup, profile: ScanProfile, page: { brightness: number; sharpness: number; warnings: string[] }): SheetRead {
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
    const empty = (problem: SheetProblem, code: string | null = null, pageNo: number | null = null, preview = false): SheetRead =>
      ({ corners, quality, code, page: pageNo, preview, problem, set: null, questions: [], image: toRgba(rgba) })
    if (there > 0.6 && here < 0.3) {
      corners = [cyc[2], cyc[3], cyc[0], cyc[1]]
      rgba = warp(cv, src, corners, keep)
      gray = keep(new cv.Mat()); cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY)
      norm = normalise(cv, gray, keep)
    } else if (!(here > 0.6 && there < 0.3)) return empty('frame')
    const m = FRAME.marks
    const marksOk = [m.tl, m.tr, m.br, m.bl].every((c) => darkShare(norm, mm(c.x - m.size * 0.3), mm(c.y - m.size * 0.3), mm(m.size * 0.6), mm(m.size * 0.6)) > 0.7)
    if (!marksOk) return empty('frame')
    Object.assign(quality, sheetQuality(cv, gray, norm, profile, keep))
    if (pxPerMm < MIN_PX_PER_MM) return empty('low_resolution')

    const text = readQr(cv, rgba, keep)
    if (!text) return empty('no_qr')
    const ref = parseSheetQrPayload(text)
    if (!ref) return empty('bad_qr')
    const g = ref.preview ? null : lookup(ref.code)
    if (!g) return empty('unknown_sheet', ref.code, ref.page, ref.preview)
    const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01
    if (!same(g.marks.tl, m.tl) || !same(g.marks.br, m.br) || g.sheet.width !== SHEET_W || g.sheet.height !== SHEET_H) return empty('frame', ref.code, ref.page)
    const gp = g.pages.find((x) => x.page === ref.page)
    if (!gp) return empty('page', ref.code, ref.page)

    const { questions, set } = readMarks(cv, rgba, norm, g, gp, profile, keep)
    return { corners, quality, code: ref.code, page: ref.page, preview: false, problem: null, set, questions, image: toRgba(rgba) }
  })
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
