/**
 * Manual framing: when auto detection fails, the teacher drags the four corners herself. The
 * marked quadrilateral is straightened here into a flat page image — and that image then goes
 * through the ordinary reader, which still has to find the corner marks, the QR and the template
 * geometry on it. Manual framing therefore never bypasses a single validation step: it only gives
 * the reader a better-framed photograph.
 */
import type { CV, Pt, RgbaImage } from '../engine'

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const MAX_OUT = 3200

/** order any four points as tl, tr, br, bl (the teacher may drag them past each other) */
export function orderCorners(pts: Pt[]): Pt[] {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y))
  const tl = bySum[0]; const br = bySum[3]
  const byDiff = [...pts].sort((a, b) => a.x - a.y - (b.x - b.y))
  const bl = byDiff[0]; const tr = byDiff[3]
  return [tl, tr, br, bl]
}

/** straighten the quadrilateral the teacher marked into a new page image (the input is untouched) */
export function warpQuad(cv: CV, image: RgbaImage, corners: Pt[]): RgbaImage {
  const [tl, tr, br, bl] = orderCorners(corners)
  let w = Math.round(Math.max(dist(tl, tr), dist(bl, br)))
  let h = Math.round(Math.max(dist(tl, bl), dist(tr, br)))
  if (w < 40 || h < 40) throw new Error('กรอบที่เลือกเล็กเกินไป ลองลากมุมใหม่')
  const k = Math.min(1, MAX_OUT / Math.max(w, h))
  w = Math.max(1, Math.round(w * k)); h = Math.max(1, Math.round(h * k))
  // matFromImageData only reads data/width/height, so an RgbaImage passes directly (same as the engine)
  const src = cv.matFromImageData(image as unknown as ImageData)
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y])
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h])
  const m = cv.getPerspectiveTransform(from, to)
  const out = new cv.Mat()
  try {
    cv.warpPerspective(src, out, m, new cv.Size(w, h), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
    return { data: new Uint8ClampedArray(out.data), width: w, height: h }
  } finally { src.delete(); from.delete(); to.delete(); m.delete(); out.delete() }
}
