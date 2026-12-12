/**
 * SIMULATED answer sheets for the OMR reader's tests — drawn from the shared geometry, marked by
 * program, then bent, rotated, blurred, lit and photographed "on a desk" by program.
 *
 * These are not scans of paper. Results on them say that the reader follows its rules on the
 * conditions drawn here; they say nothing certain about real pencils, pens, printers and cameras.
 * Not used by the app itself.
 */
import type { SheetGeometry } from '../omr/geometry'
import { labelBox } from '../omr/geometry'
import { qrMatrix, sheetQrPayload } from '../omr/sheet-code'
import type { CV, RgbaImage } from './engine'
import type cvNamespace from '@techstark/opencv-js'

type Mat = cvNamespace.Mat
export type FillKind = 'full' | 'light' | 'half' | 'dot' | 'tick' | 'erased' | 'overshoot'
export type Ink = 'pencil' | 'pencil_light' | 'blue' | 'blue_dark' | 'blue_light'
export interface SynthSheet {
  geometry: SheetGeometry; code: string; page?: number
  /** question → what is drawn in which choice (0-based) */
  fills: Record<number, { c: number; kind: FillKind }[]>
  setFill?: string
  ink: Ink
}
export interface Effects {
  layout: 'a5' | 'a4x2'
  rotate?: 0 | 90 | 180 | 270
  skewDeg?: number
  /** how strongly the page is seen at an angle: 1 shifts the far corners by 8%, 3 by 24% (a handheld phone) */
  perspective?: number
  blur?: number
  light?: 'normal' | 'dark' | 'bright' | 'gradient'
  noise?: number
  /** pixels per mm of the result (7.87 = 200 dpi, 11.8 = 300 dpi) */
  pxPerMm?: number
  /** a desk around the paper, as in a phone photo */
  desk?: boolean
  /** 0–1: a soft shadow band cast across part of the paper (a hand, the phone itself) */
  shadow?: number
  /** mm: the paper is not flat — its middle is pushed this far sideways while the corners stay put (a bowed or hand-held sheet) */
  curl?: number
  seed?: number
}
type QrCreate = Parameters<typeof qrMatrix>[0]

const INK: Record<Ink, [number, number, number]> = { pencil: [78, 78, 82], pencil_light: [128, 128, 132], blue: [36, 62, 168], blue_dark: [22, 30, 96], blue_light: [84, 124, 214] }
const S = 12 // drawing resolution, px per mm

export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 } }

/** one sheet as the printer would print it, with the student's marks on it */
export function drawSheet(cv: CV, sheet: SynthSheet, create: QrCreate): Mat {
  const g = sheet.geometry; const page = sheet.page ?? 1
  const px = (v: number) => Math.round(v * S)
  const m = new cv.Mat(px(g.sheet.height), px(g.sheet.width), cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255))
  const black = new cv.Scalar(20, 20, 20, 255)
  const box = (x: number, y: number, w: number, h: number, c = black) => cv.rectangle(m, new cv.Point(px(x), px(y)), new cv.Point(px(x + w) - 1, px(y + h) - 1), c, -1)
  for (const c of [g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br]) box(c.x - g.marks.size / 2, c.y - g.marks.size / 2, g.marks.size, g.marks.size)
  const o = g.marks.orientation; box(o.x, o.y, o.w, o.h)
  const qr = qrMatrix(create, sheetQrPayload(sheet.code, page)); const mod = g.qr.size / g.qr.modules
  qr.forEach((row, r) => row.forEach((on, c) => { if (on) box(g.qr.x + c * mod, g.qr.y + r * mod, mod, mod) }))
  // printed text is only dark clutter to the reader: a few header lines and the question numbers
  for (let i = 0; i < 4; i++) box(40, 12 + i * 5, 90 - i * 12, 1.6, new cv.Scalar(60, 60, 60, 255))
  const gp = g.pages.find((p) => p.page === page) ?? g.pages[0]
  for (const l of gp.labels) { const b = labelBox(l); box(b.x + b.w * 0.4, b.y + 0.6, b.w * 0.5, b.h - 1.2, new cv.Scalar(50, 50, 50, 255)) }
  const ink = new cv.Scalar(...INK[sheet.ink], 255)
  const mark = (x: number, y: number, kind: FillKind) => {
    const c = new cv.Point(px(x), px(y)); const R = g.bubbleRadius
    if (kind === 'full') cv.circle(m, c, px(R * 0.95), ink, -1, cv.LINE_AA)
    else if (kind === 'light') cv.circle(m, c, px(R * 0.95), new cv.Scalar(150, 150, 154, 255), -1, cv.LINE_AA)
    else if (kind === 'overshoot') cv.circle(m, c, px(R * 1.45), ink, -1, cv.LINE_AA)
    else if (kind === 'half') cv.ellipse(m, c, new cv.Size(px(R * 0.95), px(R * 0.95)), 0, 90, 270, ink, -1, cv.LINE_AA)
    else if (kind === 'dot') cv.circle(m, c, px(0.45), ink, -1, cv.LINE_AA)
    else if (kind === 'erased') cv.circle(m, c, px(R * 0.9), new cv.Scalar(226, 226, 228, 255), -1, cv.LINE_AA)
    else { cv.line(m, new cv.Point(px(x - 1.3), px(y)), new cv.Point(px(x - 0.3), px(y + 1.2)), ink, px(0.45), cv.LINE_AA); cv.line(m, new cv.Point(px(x - 0.3), px(y + 1.2)), new cv.Point(px(x + 1.5), px(y - 1.3)), ink, px(0.45), cv.LINE_AA) }
  }
  for (const b of gp.bubbles) for (const f of sheet.fills[b.q] ?? []) if (f.c === b.c) mark(b.x, b.y, f.kind)
  if (g.variant && sheet.setFill && page === 1) { const vb = g.variant.bubbles.find((b) => b.label === sheet.setFill); if (vb) mark(vb.x, vb.y, 'full') }
  const line = new cv.Scalar(40, 40, 40, 255)
  for (const b of gp.bubbles) cv.circle(m, new cv.Point(px(b.x), px(b.y)), px(g.bubbleRadius), line, Math.max(1, px(0.25)), cv.LINE_AA)
  for (const b of page === 1 ? g.variant?.bubbles ?? [] : []) cv.circle(m, new cv.Point(px(b.x), px(b.y)), px(g.bubbleRadius), line, Math.max(1, px(0.25)), cv.LINE_AA)
  return m
}

/** puts one or two drawn sheets on a page and "captures" it */
export function capture(cv: CV, sheets: Mat[], fx: Effects): RgbaImage {
  const rand = rng(fx.seed ?? 7)
  const made: Mat[] = []
  const keep = (x: Mat) => { made.push(x); return x }
  try {
    const sw = sheets[0].cols; const sh = sheets[0].rows
    const ph = fx.layout === 'a4x2' ? Math.round(297 * S) : sh
    let page = keep(new cv.Mat(ph, sw, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255)))
    sheets.slice(0, fx.layout === 'a4x2' ? 2 : 1).forEach((s, i) => { const roi = page.roi(new cv.Rect(0, i * sh, sw, sh)); s.copyTo(roi); roi.delete() })
    if (fx.layout === 'a4x2') cv.line(page, new cv.Point(0, sh), new cv.Point(sw, sh), new cv.Scalar(150, 150, 150, 255), 2)
    if (fx.curl) {
      // a smooth bump: nothing moves at the edges, the middle moves by `curl` mm (mostly along the long side)
      const w = page.cols; const h = page.rows; const A = fx.curl * S
      const mx = new Float32Array(w * h); const my = new Float32Array(w * h)
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const b = Math.sin((Math.PI * x) / w) * Math.sin((Math.PI * y) / h); mx[y * w + x] = x - A * 0.8 * b; my[y * w + x] = y - A * 0.6 * b }
      const m1 = keep(cv.matFromArray(h, w, cv.CV_32FC1, mx as unknown as number[])); const m2 = keep(cv.matFromArray(h, w, cv.CV_32FC1, my as unknown as number[])); const out = keep(new cv.Mat())
      cv.remap(page, out, m1, m2, cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255)); page = out
    }
    const desk = fx.desk ? new cv.Scalar(96, 84, 70, 255) : new cv.Scalar(255, 255, 255, 255)
    const pad = fx.desk || fx.skewDeg || fx.perspective ? Math.round(sw * 0.12) : 0
    if (pad) { const big = keep(new cv.Mat()); cv.copyMakeBorder(page, big, pad, pad, pad, pad, cv.BORDER_CONSTANT, desk); page = big }
    if (fx.skewDeg) {
      const t = keep(cv.getRotationMatrix2D(new cv.Point(page.cols / 2, page.rows / 2), fx.skewDeg, 1)); const out = keep(new cv.Mat())
      cv.warpAffine(page, out, t, new cv.Size(page.cols, page.rows), cv.INTER_LINEAR, cv.BORDER_CONSTANT, desk); page = out
    }
    if (fx.perspective) {
      const w = page.cols; const h = page.rows; const d = fx.perspective * 0.08
      const a = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]))
      const b = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [w * d, h * d * 0.6, w * (1 - d * 0.4), 0, w, h, 0, h * (1 - d * 0.5)]))
      const t = keep(cv.getPerspectiveTransform(a, b)); const out = keep(new cv.Mat())
      cv.warpPerspective(page, out, t, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_CONSTANT, desk); page = out
    }
    if (fx.rotate) { const out = keep(new cv.Mat()); cv.rotate(page, out, fx.rotate === 90 ? cv.ROTATE_90_CLOCKWISE : fx.rotate === 180 ? cv.ROTATE_180 : cv.ROTATE_90_COUNTERCLOCKWISE); page = out }
    const k = (fx.pxPerMm ?? 7.87) / S
    { const out = keep(new cv.Mat()); cv.resize(page, out, new cv.Size(Math.round(page.cols * k), Math.round(page.rows * k)), 0, 0, cv.INTER_AREA); page = out }
    if (fx.blur) { const out = keep(new cv.Mat()); const n = Math.max(3, Math.round(fx.blur) * 2 + 1); cv.GaussianBlur(page, out, new cv.Size(n, n), fx.blur); page = out }
    const data = new Uint8ClampedArray(page.data); const w = page.cols; const h = page.rows
    const light = fx.light ?? 'normal'; const noise = fx.noise ?? 0; const shadow = fx.shadow ?? 0
    if (light !== 'normal' || noise || shadow) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let gain = light === 'dark' ? 0.55 : light === 'bright' ? 1.18 : light === 'gradient' ? 0.55 + 0.5 * (x / w) * (0.6 + 0.4 * (y / h)) : 1
      if (shadow) {
        // a soft diagonal band over the lower-left part of the page, the way a hand or the phone shades it
        const d = (x / w) * 0.7 + (1 - y / h) * 0.9 - 0.55
        const inShadow = d < 0 ? 1 : Math.max(0, 1 - d / 0.18)
        gain *= 1 - shadow * 0.45 * inShadow
      }
      const lift = light === 'bright' ? 26 : 0
      const n = noise ? (rand() - 0.5) * 2 * noise : 0
      const i = (y * w + x) * 4
      data[i] = data[i] * gain + lift + n; data[i + 1] = data[i + 1] * gain + lift + n; data[i + 2] = data[i + 2] * gain + lift + n
    }
    return { data, width: w, height: h }
  } finally { for (const x of made) x.delete() }
}
