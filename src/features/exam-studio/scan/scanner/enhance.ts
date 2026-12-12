/**
 * Conservative, display-only lighting correction. It evens out shadows and dim corners so the
 * teacher can check a capture comfortably. The OMR reader NEVER reads this output: it reads the
 * original pixels through its own calibrated pipeline, so nothing here can turn an empty bubble
 * into a mark or move a bubble off the template geometry.
 *
 * Method: the paper's local background is estimated from a small max-of-blocks map (paper is the
 * lightest thing on an answer sheet), smoothed, upsampled, and each pixel's three channels are
 * multiplied by the SAME bounded gain — equal gains keep hue, so blue ink stays blue. No detail
 * is invented: a gain is the only operation.
 */
import type { RgbaImage } from '../engine'

const MAP_W = 64
const GAIN_MIN = 0.75
const GAIN_MAX = 1.7
const PAPER_TARGET = 232

/** background (paper) luminance map, MAP_W wide: block maxima, then a small blur */
export function backgroundMap(image: RgbaImage): { map: Float32Array; w: number; h: number } {
  const w = MAP_W
  const h = Math.max(1, Math.round((image.height / image.width) * w))
  const map = new Float32Array(w * h)
  const bw = image.width / w; const bh = image.height / h
  for (let ty = 0; ty < h; ty++) {
    const y0 = Math.floor(ty * bh); const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((ty + 1) * bh)))
    for (let tx = 0; tx < w; tx++) {
      const x0 = Math.floor(tx * bw); const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((tx + 1) * bw)))
      let max = 0
      for (let y = y0; y < y1; y++) {
        let i = (y * image.width + x0) * 4
        for (let x = x0; x < x1; x++, i += 4) {
          const lum = (image.data[i] * 299 + image.data[i + 1] * 587 + image.data[i + 2] * 114) / 1000
          if (lum > max) max = lum
        }
      }
      map[ty * w + tx] = max
    }
  }
  // three passes of a 3×3 box blur smooth block edges without flattening a real shadow gradient
  const tmp = new Float32Array(map.length)
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0; let n = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = y + dy; const xx = x + dx
        if (yy >= 0 && yy < h && xx >= 0 && xx < w) { sum += map[yy * w + xx]; n++ }
      }
      tmp[y * w + x] = sum / n
    }
    map.set(tmp)
  }
  return { map, w, h }
}

/** a new image with lighting evened out; the input is never touched */
export function enhanceForDisplay(image: RgbaImage): RgbaImage {
  const { map, w: mw, h: mh } = backgroundMap(image)
  const out = new Uint8ClampedArray(image.data.length)
  const sx = (mw - 1) / Math.max(1, image.width - 1)
  const sy = (mh - 1) / Math.max(1, image.height - 1)
  for (let y = 0; y < image.height; y++) {
    const fy = y * sy; const y0 = Math.floor(fy); const y1 = Math.min(mh - 1, y0 + 1); const ky = fy - y0
    for (let x = 0; x < image.width; x++) {
      const fx = x * sx; const x0 = Math.floor(fx); const x1 = Math.min(mw - 1, x0 + 1); const kx = fx - x0
      const bg = (map[y0 * mw + x0] * (1 - kx) + map[y0 * mw + x1] * kx) * (1 - ky)
        + (map[y1 * mw + x0] * (1 - kx) + map[y1 * mw + x1] * kx) * ky
      const gain = Math.min(GAIN_MAX, Math.max(GAIN_MIN, PAPER_TARGET / Math.max(40, bg)))
      const i = (y * image.width + x) * 4
      out[i] = image.data[i] * gain
      out[i + 1] = image.data[i + 1] * gain
      out[i + 2] = image.data[i + 2] * gain
      out[i + 3] = image.data[i + 3]
    }
  }
  return { data: out, width: image.width, height: image.height }
}
