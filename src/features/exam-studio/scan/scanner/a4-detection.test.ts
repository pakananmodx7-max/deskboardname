/**
 * Smart OMR Vision 3.0 — the paper edge and the OMR marks, found separately, on the sheet the school
 * actually prints: an A4 page (portrait) with ONE answer sheet in its top half and the bottom half
 * empty. The four black squares surround the OMR zone (the top half), not the A4 page.
 *
 * Simulation only (software-made phone photos). These tests are not evidence of accuracy on real paper.
 */
import { beforeAll, describe, expect, it } from 'vitest'
import QRCode from 'qrcode'
import { newPageTrace, readPage, type CV, type Pt, type RgbaImage } from '../engine'
import { codeOf, geometryOf, truthSheet } from '../dataset'
import { nodeCv } from '../node-cv'
import { profileFor } from '../profiles'
import { capture, drawSheet, type Effects } from '../synth'
import { findPaper, insideQuad } from './paper'
import { frameVerdict } from './verdict'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
const qrCreate = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
const g = geometryOf(20, 4)
const code = codeOf(900)
const lookup = (c: string) => (c === code ? g : null)

/** the synthetic photo puts a desk border of 12% of the drawn sheet width (210 mm) around the page */
const PAD_MM = Math.round(210 * 12 * 0.12) / 12

function a4OneSheet(fx: Partial<Effects> = {}): RgbaImage {
  const t = truthSheet(g, code, 'pencil', 4200, false)
  const m = drawSheet(cv, t.sheet, qrCreate)
  try { return capture(cv, [m], { layout: 'a4x2', desk: true, noise: 4, blur: 0.5, ...fx }) } finally { m.delete() }
}
/** a downscaled copy, longest side `side` — what the live probe looks at */
function scaled(img: RgbaImage, side: number): RgbaImage {
  const src = cv.matFromImageData(img as unknown as ImageData); const out = new cv.Mat()
  try {
    const k = side / Math.max(img.width, img.height)
    cv.resize(src, out, new cv.Size(Math.round(img.width * k), Math.round(img.height * k)), 0, 0, cv.INTER_AREA)
    return { data: new Uint8ClampedArray(out.data), width: out.cols, height: out.rows }
  } finally { src.delete(); out.delete() }
}
/** black squares painted onto the picture (decoys), each `sizePx` wide, centred on the given points */
function paintSquares(img: RgbaImage, centres: Pt[], sizePx: number): RgbaImage {
  const data = new Uint8ClampedArray(img.data)
  for (const c of centres) {
    for (let y = Math.round(c.y - sizePx / 2); y < c.y + sizePx / 2; y++) for (let x = Math.round(c.x - sizePx / 2); x < c.x + sizePx / 2; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue
      const i = (y * img.width + x) * 4; data[i] = data[i + 1] = data[i + 2] = 10
    }
  }
  return { ...img, data }
}
/** where the template puts the four OMR mark centres, in picture pixels (no tilt, no perspective) */
function markCentres(pxPerMm: number): Pt[] {
  const at = (q: Pt) => ({ x: (PAD_MM + q.x) * pxPerMm, y: (PAD_MM + q.y) * pxPerMm })
  return [at(g.marks.tl), at(g.marks.tr), at(g.marks.br), at(g.marks.bl)]
}
const near = (a: Pt[], b: Pt[], tol: number) => a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) <= tol)

describe('the paper edge is found on its own, and never invented', () => {
  it('an A4 page on a desk: a valid edge at the page corners, with the A4 ratio', () => {
    const px = 5
    const img = a4OneSheet({ pxPerMm: px })
    const p = findPaper(cv, img)
    expect(p).not.toBeNull()
    expect(p!.valid).toBe(true)
    expect(p!.touches).toBe(false)
    expect(Math.abs(p!.aspect - Math.SQRT2)).toBeLessThan(0.06)
    const page = [{ x: PAD_MM, y: PAD_MM }, { x: PAD_MM + 210, y: PAD_MM }, { x: PAD_MM + 210, y: PAD_MM + 297 }, { x: PAD_MM, y: PAD_MM + 297 }].map((q) => ({ x: q.x * px, y: q.y * px }))
    expect(near(p!.corners, page, 4 * px)).toBe(true) // within 4 mm of the true page corners
  }, 30000)
  it('the same page seen at an angle (handheld) is still found', () => {
    const p = findPaper(cv, a4OneSheet({ pxPerMm: 4, perspective: 1.5, skewDeg: 6 }))
    expect(p?.valid).toBe(true)
  }, 30000)
  it('no desk around the paper (white on white): no green edge is drawn', () => {
    const t = truthSheet(g, code, 'pencil', 4200, false); const m = drawSheet(cv, t.sheet, qrCreate)
    let img: RgbaImage
    try { img = capture(cv, [m], { layout: 'a4x2', pxPerMm: 4 }) } finally { m.delete() }
    expect(findPaper(cv, img)?.valid ?? false).toBe(false)
  }, 30000)
  it('a page cut off by the frame is reported as touching the border, never valid', () => {
    const img = a4OneSheet({ pxPerMm: 4 })
    const cut: RgbaImage = { width: img.width, height: Math.round(img.height * 0.7), data: img.data.slice(0, img.width * Math.round(img.height * 0.7) * 4) }
    const p = findPaper(cv, cut)
    expect(p?.valid ?? false).toBe(false)
  }, 30000)
})

describe('the live probe on an A4 page with one sheet (the reported failure)', () => {
  // a phone held upright over the whole A4 page: the picture is about 1.24 × the page in each direction
  const still = () => a4OneSheet({ pxPerMm: 9, perspective: 0.8, skewDeg: 3, light: 'gradient' })
  it('at the OLD probe size (1100 px) the sheet cannot be confirmed — the root cause, kept as a regression record', () => {
    const img = scaled(still(), 1100)
    const read = readPage(cv, img, lookup, profileFor('pencil', 'camera'), newPageTrace())
    expect(read.sheets.filter((s) => !s.problem)).toHaveLength(0)
    const v = frameVerdict(read, null, img, findPaper(cv, img))
    expect(v.status).not.toBe('ready')
  }, 30000)
  it('at the NEW probe size (1800 px) the four OMR marks are matched and the view is READY', () => {
    const img = scaled(still(), 1800)
    const trace = newPageTrace()
    const read = readPage(cv, img, lookup, profileFor('pencil', 'camera'), trace)
    const paper = findPaper(cv, img)
    const v = frameVerdict(read, trace, img, paper)
    expect(v.status).toBe('ready')
    expect(v.code).toBe('READY_TO_SCAN')
    expect(v.outlines).toHaveLength(1)
    expect(read.sheets[0].code).toBe(code)
    // the OMR zone sits inside the paper, in its top half: the marks are not the page corners
    expect(v.paper?.valid).toBe(true)
    expect(insideQuad(v.paper!.corners, v.outlines[0])).toBe(true)
    const pageH = Math.hypot(v.paper!.corners[3].x - v.paper!.corners[0].x, v.paper!.corners[3].y - v.paper!.corners[0].y)
    const zoneH = Math.hypot(v.outlines[0][3].x - v.outlines[0][0].x, v.outlines[0][3].y - v.outlines[0][0].y)
    expect(zoneH / pageH).toBeGreaterThan(0.38); expect(zoneH / pageH).toBeLessThan(0.52)
  }, 30000)
})

describe('only the four printed OMR marks are taken as marks', () => {
  const px = 6
  it('flat page: the matched marks sit on the template mark centres (not a bubble, the QR, the orientation bar or the page corner)', () => {
    const img = a4OneSheet({ pxPerMm: px })
    const read = readPage(cv, img, lookup, profileFor('pencil', 'scanner'), newPageTrace())
    expect(read.sheets).toHaveLength(1)
    expect(read.sheets[0].problem).toBeNull()
    expect(near(read.sheets[0].corners, markCentres(px), 1.5 * px)).toBe(true) // within 1.5 mm
  }, 30000)
  it('a decoy group of four mark-sized squares in the empty bottom half is refused; the real sheet is still read', () => {
    const img = a4OneSheet({ pxPerMm: px })
    const s = g.marks.size * px
    const decoys = [{ x: 40, y: 200 }, { x: 170, y: 200 }, { x: 170, y: 270 }, { x: 40, y: 270 }].map((q) => ({ x: (PAD_MM + q.x) * px, y: (PAD_MM + q.y) * px }))
    const trace = newPageTrace()
    const read = readPage(cv, paintSquares(img, decoys, s), lookup, profileFor('pencil', 'scanner'), trace)
    expect(read.sheets.filter((x) => !x.problem)).toHaveLength(1)
    expect(read.sheets.filter((x) => !x.problem)[0].code).toBe(code)
    expect(near(read.sheets.filter((x) => !x.problem)[0].corners, markCentres(px), 1.5 * px)).toBe(true)
  }, 30000)
  it('decoy squares on the desk around the paper (a dark object, a screen edge) do not move the matched marks', () => {
    const img = a4OneSheet({ pxPerMm: px })
    const s = g.marks.size * px
    const decoys = [{ x: -15, y: -15 }, { x: 225, y: -15 }, { x: 225, y: 160 }, { x: -15, y: 160 }].map((q) => ({ x: (PAD_MM + q.x) * px, y: (PAD_MM + q.y) * px }))
    const read = readPage(cv, paintSquares(img, decoys, s), lookup, profileFor('pencil', 'scanner'), newPageTrace())
    const ok = read.sheets.filter((x) => !x.problem)
    expect(ok).toHaveLength(1)
    expect(near(ok[0].corners, markCentres(px), 1.5 * px)).toBe(true)
  }, 30000)
  it('the empty bottom half alone (sheet covered) gives no sheet: nothing is guessed', () => {
    const img = a4OneSheet({ pxPerMm: px })
    // cover the whole OMR zone with paper-white
    const cover = new Uint8ClampedArray(img.data)
    const y1 = Math.round((PAD_MM + 150) * px)
    for (let y = Math.round(PAD_MM * px) - 4; y < y1; y++) for (let x = Math.round(PAD_MM * px) - 4; x < Math.round((PAD_MM + 211) * px); x++) { const i = (y * img.width + x) * 4; cover[i] = cover[i + 1] = cover[i + 2] = 245 }
    const read = readPage(cv, { ...img, data: cover }, lookup, profileFor('pencil', 'scanner'), newPageTrace())
    expect(read.sheets.filter((x) => !x.problem)).toHaveLength(0)
  }, 30000)
})

describe('the live status names what was found, separately', () => {
  it('paper edge found but no OMR marks → OMR_MARKS_NOT_FOUND, not "no paper"', () => {
    const img = a4OneSheet({ pxPerMm: 4 })
    const read = { sheets: [], quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 0, noSheet: 'no_marks' as const }
    const v = frameVerdict(read, null, img, findPaper(cv, img))
    expect(v.code).toBe('OMR_MARKS_NOT_FOUND')
    expect(v.tips[0]).toContain('พบกระดาษ')
    expect(v.paper?.valid).toBe(true)
  }, 30000)
  it('a paper edge that does not contain the marks read is dropped (a screen, a book)', () => {
    const sheet = { corners: [{ x: 500, y: 500 }, { x: 900, y: 500 }, { x: 900, y: 800 }, { x: 500, y: 800 }], quality: { brightness: 0.8, contrast: 0.8, sharpness: 60, pxPerMm: 6, skewDeg: 0, warnings: [] }, code, page: 1, preview: false, problem: null, set: null, questions: [], image: { data: new Uint8ClampedArray(4), width: 1, height: 1 } }
    const paper = { corners: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 400 }, { x: 0, y: 400 }], aspect: 1.33, support: 1, area: 0.3, touches: false, valid: true }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const v = frameVerdict({ sheets: [sheet as any], quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 4, noSheet: null }, null, { width: 1200, height: 1000 }, paper)
    expect(v.paper).toBeNull()
    expect(v.outlines).toHaveLength(1)
  })
})

// ── before / after pictures for the report (opt-in, not a gate) ─────────────────────────────────
// V3_OVERLAY_OUT=/path npx vitest run src/features/exam-studio/scan/scanner/a4-detection.test.ts
describe.runIf(!!process.env.V3_OVERLAY_OUT)('overlay pictures (simulation)', () => {
  it('writes before/after overlays of the live view on an A4 one-sheet page', async () => {
    const { PNG } = await import('pngjs')
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const out = process.env.V3_OVERLAY_OUT!; mkdirSync(out, { recursive: true })
    const save = (img: RgbaImage, draw: (m: InstanceType<CV['Mat']>) => void, name: string) => {
      const m = cv.matFromImageData(img as unknown as ImageData)
      try { draw(m); const png = new PNG({ width: m.cols, height: m.rows }); png.data = Buffer.from(m.data); writeFileSync(`${out}/${name}.png`, PNG.sync.write(png)) } finally { m.delete() }
    }
    const col = (hex: string) => new cv.Scalar(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255)
    const poly = (m: InstanceType<CV['Mat']>, pts: Pt[], c: string, w: number) => pts.forEach((p, i) => cv.line(m, new cv.Point(p.x, p.y), new cv.Point(pts[(i + 1) % pts.length].x, pts[(i + 1) % pts.length].y), col(c), w))
    const still = a4OneSheet({ pxPerMm: 9, perspective: 0.8, skewDeg: 3, light: 'gradient' })

    // BEFORE: 1100 px probe, drawn as the old view did: an amber outline when a sheet was found but
    // could not be read; otherwise red corner guides plus the first 12 raw candidates in orange
    const before = scaled(still, 1100); const tb = newPageTrace()
    const rb = readPage(cv, before, lookup, profileFor('pencil', 'camera'), tb)
    save(before, (m) => {
      if (rb.sheets.length > 0) { rb.sheets.forEach((s) => poly(m, s.corners, '#D97706', 4)); return }
      const L = Math.min(m.cols, m.rows) * 0.12; const M = Math.min(m.cols, m.rows) * 0.07
      for (const [x, y, sx, sy] of [[M, M, 1, 1], [m.cols - M, M, -1, 1], [m.cols - M, m.rows - M, -1, -1], [M, m.rows - M, 1, -1]]) { cv.line(m, new cv.Point(x, y), new cv.Point(x + sx * L, y), col('#DC2626'), 5); cv.line(m, new cv.Point(x, y), new cv.Point(x, y + sy * L), col('#DC2626'), 5) }
      if (rb.sheets.filter((s) => !s.problem).length === 0) tb.candidates.slice(0, 12).forEach((c) => cv.circle(m, new cv.Point(c.x, c.y), 9, col('#D97706'), 2))
    }, 'before-1100-probe')

    // AFTER: 1800 px probe, the new overlay (green paper, cyan marks, orange pending, red refused)
    const after = scaled(still, 1800); const ta = newPageTrace()
    const ra = readPage(cv, after, lookup, profileFor('pencil', 'camera'), ta)
    const v = frameVerdict(ra, ta, after, findPaper(cv, after))
    save(after, (m) => {
      if (v.paper?.valid) poly(m, v.paper.corners, '#16A34A', 5)
      v.outlines.forEach((o) => { poly(m, o, '#06B6D4', 5); o.forEach((p) => cv.rectangle(m, new cv.Point(p.x - 12, p.y - 12), new cv.Point(p.x + 12, p.y + 12), col('#06B6D4'), -1)) })
      v.rejected.forEach((q) => poly(m, q, '#DC2626', 3))
      v.marks.forEach((p) => cv.circle(m, new cv.Point(p.x, p.y), 12, col('#F59E0B'), 3))
    }, 'after-1800-probe')
    writeFileSync(`${out}/summary.txt`, [
      `before: probe ${before.width}x${before.height}, sheets ok ${rb.sheets.filter((s) => !s.problem).length}, problems ${rb.sheets.map((s) => s.problem).join(',') || '-'}, noSheet ${rb.noSheet ?? '-'}, raw candidates ${tb.candidates.length}`,
      `after: probe ${after.width}x${after.height}, status ${v.status}, code ${v.code}, paper valid ${v.paper?.valid ?? false}, marks matched ${v.outlines.length}, tip: ${v.tips[0]}`,
    ].join('\n') + '\n')
  }, 120000)
})
