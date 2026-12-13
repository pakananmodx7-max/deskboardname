/**
 * The edge of the PAPER, found on its own — separate from the OMR registration marks.
 *
 * The four black squares printed on an answer sheet surround the OMR zone only; on an A4 page that
 * holds one sheet they enclose the top half of the page, not the page. So "is there a sheet of paper
 * in the picture" and "are the four OMR marks found" are two different questions, answered by two
 * different searches, and shown to the teacher separately.
 *
 * This search never reads anything and is never used to straighten a picture for reading: the reader
 * only trusts the marks it finds itself. It exists so the live view can say "paper found, marks not
 * yet" instead of a blanket "no paper", and so the green outline is only drawn around a real edge.
 *
 * Method (all local OpenCV): grey → blur → two edge maps (Canny with thresholds from the frame's own
 * median, and Otsu's bright-paper-on-darker-desk split) → outer contours → four-cornered convex
 * polygons → each side must actually run along edge pixels (continuity), the corners must not sit
 * on the frame border (paper cut off), and the shape must be a plausible sheet of paper. The A4
 * ratio (√2) is only a prior that orders the candidates, never the only test.
 */
import type { CV, Pt, RgbaImage } from '../engine'

export interface PaperFound {
  /** top-left, top-right, bottom-right, bottom-left, in source pixels */
  corners: Pt[]
  /** long side ÷ short side, averaged over opposite sides (A4 and A5 are both ≈ 1.414) */
  aspect: number
  /** share of each side's length that runs along edge pixels (the weakest side) */
  support: number
  /** share of the frame the paper covers */
  area: number
  /** a corner lies on the frame border: the paper is probably cut off */
  touches: boolean
  /** every check passed: draw it green */
  valid: boolean
}

/** the search works on a small copy of the frame: the paper is the biggest thing in it */
const WORK_SIDE = 480
/** the paper must cover at least this share of the frame */
const MIN_AREA = 0.1
/** each side must run along edges for at least this share of its length */
const MIN_SUPPORT = 0.55
/** plausible paper: ratio between these (a strongly tilted A4 still lands inside) */
const ASPECT_MIN = 1.12
const ASPECT_MAX = 1.85
const A4 = Math.SQRT2
/** a corner closer to the frame border than this share of the short side counts as touching it */
const BORDER_SHARE = 0.015

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** the four points ordered top-left, top-right, bottom-right, bottom-left (by sums and differences) */
export function orderCorners(p: Pt[]): Pt[] {
  const bySum = [...p].sort((a, b) => a.x + a.y - (b.x + b.y))
  const byDiff = [...p].sort((a, b) => a.x - a.y - (b.x - b.y))
  return [bySum[0], byDiff[3], bySum[3], byDiff[0]]
}

export function aspectOf(c: Pt[]): number {
  const w = (dist(c[0], c[1]) + dist(c[3], c[2])) / 2
  const h = (dist(c[0], c[3]) + dist(c[1], c[2])) / 2
  return Math.max(w, h) / Math.max(1e-6, Math.min(w, h))
}

/** share of the segment a→b whose sample points land on a set pixel of `edges` (a 3×3 neighbourhood) */
function sideSupport(edges: { data: Uint8Array; cols: number; rows: number }, a: Pt, b: Pt): number {
  const n = Math.max(8, Math.round(dist(a, b) / 2))
  let hit = 0; let seen = 0
  for (let i = 1; i < n; i++) {
    const x = Math.round(a.x + ((b.x - a.x) * i) / n); const y = Math.round(a.y + ((b.y - a.y) * i) / n)
    if (x < 1 || y < 1 || x >= edges.cols - 1 || y >= edges.rows - 1) continue
    seen++
    let on = false
    for (let dy = -1; dy <= 1 && !on; dy++) for (let dx = -1; dx <= 1 && !on; dx++) if (edges.data[(y + dy) * edges.cols + x + dx]) on = true
    if (on) hit++
  }
  return seen ? hit / seen : 0
}

export function findPaper(cv: CV, image: RgbaImage): PaperFound | null {
  const made: { delete(): void }[] = []
  const keep = <T extends { delete(): void }>(m: T) => { made.push(m); return m }
  try {
    const k = Math.min(1, WORK_SIDE / Math.max(image.width, image.height))
    const src = keep(cv.matFromImageData({ data: image.data, width: image.width, height: image.height } as ImageData))
    const small = keep(new cv.Mat())
    cv.resize(src, small, new cv.Size(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k))), 0, 0, cv.INTER_AREA)
    const grey = keep(new cv.Mat()); cv.cvtColor(small, grey, cv.COLOR_RGBA2GRAY)
    const blur = keep(new cv.Mat()); cv.GaussianBlur(grey, blur, new cv.Size(5, 5), 0)

    // Canny thresholds from the frame's own median brightness (no fixed numbers for every light)
    const hist = new Uint32Array(256)
    const g = blur.data as Uint8Array
    for (let i = 0; i < g.length; i++) hist[g[i]]++
    let acc = 0; let median = 128
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= g.length / 2) { median = v; break } }
    const canny = keep(new cv.Mat()); cv.Canny(blur, canny, Math.max(10, 0.5 * median), Math.min(255, Math.max(40, 1.2 * median)))
    const edges = keep(new cv.Mat()); cv.dilate(canny, edges, keep(cv.Mat.ones(3, 3, cv.CV_8U)))
    const otsu = keep(new cv.Mat()); cv.threshold(blur, otsu, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
    const otsuClosed = keep(new cv.Mat()); cv.morphologyEx(otsu, otsuClosed, cv.MORPH_CLOSE, keep(cv.Mat.ones(7, 7, cv.CV_8U)))

    const W = small.cols; const H = small.rows; const frameArea = W * H
    const edgeView = { data: canny.data as Uint8Array, cols: canny.cols, rows: canny.rows }
    const border = Math.min(W, H) * BORDER_SHARE
    let best: (PaperFound & { score: number }) | null = null

    for (const map of [edges, otsuClosed]) {
      const contours = keep(new cv.MatVector()); const hierarchy = keep(new cv.Mat())
      cv.findContours(map, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
      for (let i = 0; i < contours.size(); i++) {
        const c = contours.get(i)
        try {
          const area = cv.contourArea(c)
          if (area < frameArea * MIN_AREA) continue
          const approx = new cv.Mat()
          try {
            cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true)
            if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue
            const d = approx.data32S as Int32Array
            const pts = orderCorners([0, 1, 2, 3].map((j) => ({ x: d[j * 2], y: d[j * 2 + 1] })))
            const aspect = aspectOf(pts)
            const support = Math.min(...pts.map((p, j) => sideSupport(edgeView, p, pts[(j + 1) % 4])))
            const touches = pts.some((p) => p.x < border || p.y < border || p.x > W - 1 - border || p.y > H - 1 - border)
            const plausible = aspect >= ASPECT_MIN && aspect <= ASPECT_MAX
            const valid = plausible && support >= MIN_SUPPORT && !touches
            // ordering only: valid first, then edge support, then closeness to the A4 ratio, then size
            const score = (valid ? 10 : 0) + support * 3 - Math.abs(aspect - A4) + (area / frameArea)
            if (!best || score > best.score) best = { corners: pts.map((p) => ({ x: p.x / k, y: p.y / k })), aspect, support, area: area / frameArea, touches, valid, score }
          } finally { approx.delete() }
        } finally { c.delete() }
      }
    }
    if (!best) return null
    const { score: _score, ...found } = best
    return found
  } finally {
    made.forEach((m) => m.delete())
  }
}

/** is every point inside the (convex) quadrilateral `q`? */
export function insideQuad(q: Pt[], pts: Pt[]): boolean {
  const cross = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
  return pts.every((p) => {
    const s = q.map((a, i) => cross(a, q[(i + 1) % 4], p))
    return s.every((v) => v >= 0) || s.every((v) => v <= 0)
  })
}
