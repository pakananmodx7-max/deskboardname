/**
 * Is the camera still? A tiny grayscale thumbnail of each live frame is kept and compared with the
 * previous one; the mean absolute difference is the motion score. Pure arithmetic — no OpenCV, so
 * it can run on every preview frame without cost.
 */
import type { RgbaImage } from '../engine'

export const THUMB_W = 48

/** grayscale thumbnail by block averaging (box filter), THUMB_W wide */
export function thumbnailOf(image: RgbaImage): Uint8Array {
  const w = THUMB_W
  const h = Math.max(1, Math.round((image.height / image.width) * w))
  const out = new Uint8Array(w * h)
  const bw = image.width / w
  const bh = image.height / h
  for (let ty = 0; ty < h; ty++) {
    const y0 = Math.floor(ty * bh); const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((ty + 1) * bh)))
    for (let tx = 0; tx < w; tx++) {
      const x0 = Math.floor(tx * bw); const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((tx + 1) * bw)))
      let sum = 0
      for (let y = y0; y < y1; y++) {
        let i = (y * image.width + x0) * 4
        for (let x = x0; x < x1; x++, i += 4) sum += (image.data[i] * 299 + image.data[i + 1] * 587 + image.data[i + 2] * 114) / 1000
      }
      out[ty * w + tx] = Math.round(sum / ((y1 - y0) * (x1 - x0)))
    }
  }
  return out
}

/** mean absolute difference between two thumbnails, 0–255 (255 when sizes differ: treat as motion) */
export function motionBetween(a: Uint8Array | null, b: Uint8Array): number {
  if (!a || a.length !== b.length) return 255
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length
}

/** below this mean difference the camera is considered still */
export const STILL_BELOW = 3.5
