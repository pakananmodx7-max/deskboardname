/**
 * Smart OMR Scanner 2.0 — picture modes of the review screen.
 *
 * Everything here is DISPLAY ONLY. A mode returns a `DisplayImage`, a wrapper the reader's entry
 * points do not accept, so an enhanced picture cannot be handed to the OMR engine by accident: the
 * engine always reads the captured pixels through its own calibrated pipeline.
 *
 * No operation invents detail: each is a per-pixel gain / curve, a small fixed-kernel sharpen or a
 * 3×3 median. No generative step, no hard binarisation.
 */
import type { RgbaImage } from '../engine'
import { backgroundMap } from './enhance'

export type ViewMode = 'original' | 'document' | 'omr_safe' | 'high_contrast' | 'blue_pen'
export const VIEW_MODES: { key: ViewMode; label: string; note: string }[] = [
  { key: 'original', label: 'ต้นฉบับ', note: 'ภาพตามที่ถ่าย ไม่ปรับอะไร' },
  { key: 'document', label: 'เอกสาร', note: 'พื้นกระดาษขาวเรียบ สำหรับดูและพิมพ์' },
  { key: 'omr_safe', label: 'OMR Safe', note: 'ปรับแสงให้เสมอกันอย่างเดียว รอยฝนและตำแหน่งวงคงเดิม' },
  { key: 'high_contrast', label: 'คมชัดสูง', note: 'ช่วยตรวจด้วยตา ไม่ใช้อ่านคำตอบ' },
  { key: 'blue_pen', label: 'ปากกาน้ำเงิน', note: 'เน้นหมึกน้ำเงิน ส่วนอื่นจางลง' },
]

/** teacher's sliders, each −1…1 (0 = untouched) except shadow 0…1 */
export interface Adjust { brightness: number; contrast: number; sharpness: number; shadow: number }
export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, sharpness: 0, shadow: 0 }

/** a picture for the teacher's eyes only — never an input of the reader */
export interface DisplayImage { readonly kind: 'display'; readonly mode: ViewMode; readonly pixels: RgbaImage }

const lumOf = (r: number, g: number, b: number) => (r * 299 + g * 587 + b * 114) / 1000
const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

/** the paper's local background at every pixel, sampled bilinearly from the small map */
function backgroundAt(image: RgbaImage): (x: number, y: number) => number {
  const { map: blocks, w: mw, h: mh } = backgroundMap(image)
  // a block that is all ink (inside the QR, a corner mark, a row of filled bubbles) has no paper in it:
  // take the lightest value of its neighbourhood, so dense print is not "lifted" into grey
  const wide = new Float32Array(blocks.length)
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    let max = 0
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const yy = y + dy; const xx = x + dx
      if (yy >= 0 && yy < mh && xx >= 0 && xx < mw && blocks[yy * mw + xx] > max) max = blocks[yy * mw + xx]
    }
    wide[y * mw + x] = max
  }
  const map = new Float32Array(blocks.length)
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) {
    let sum = 0; let n = 0
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const yy = y + dy; const xx = x + dx
      if (yy >= 0 && yy < mh && xx >= 0 && xx < mw) { sum += wide[yy * mw + xx]; n++ }
    }
    map[y * mw + x] = sum / n
  }
  const sx = (mw - 1) / Math.max(1, image.width - 1); const sy = (mh - 1) / Math.max(1, image.height - 1)
  return (x, y) => {
    const fx = x * sx; const x0 = Math.floor(fx); const x1 = Math.min(mw - 1, x0 + 1); const kx = fx - x0
    const fy = y * sy; const y0 = Math.floor(fy); const y1 = Math.min(mh - 1, y0 + 1); const ky = fy - y0
    return (map[y0 * mw + x0] * (1 - kx) + map[y0 * mw + x1] * kx) * (1 - ky) + (map[y1 * mw + x0] * (1 - kx) + map[y1 * mw + x1] * kx) * ky
  }
}

/** the paper's colour cast: mean R, G, B of the lightest tenth of a coarse sample */
export function paperTint(image: RgbaImage): [number, number, number] {
  const step = Math.max(1, Math.floor(Math.min(image.width, image.height) / 160))
  const samples: [number, number, number, number][] = []
  for (let y = 0; y < image.height; y += step) for (let x = 0; x < image.width; x += step) {
    const i = (y * image.width + x) * 4
    samples.push([lumOf(image.data[i], image.data[i + 1], image.data[i + 2]), image.data[i], image.data[i + 1], image.data[i + 2]])
  }
  samples.sort((a, b) => b[0] - a[0])
  const top = samples.slice(0, Math.max(1, Math.floor(samples.length / 10)))
  const sum = [0, 0, 0]
  for (const s of top) { sum[0] += s[1]; sum[1] += s[2]; sum[2] += s[3] }
  return [sum[0] / top.length, sum[1] / top.length, sum[2] / top.length]
}

/** OpenCV-scale hue (0–180), saturation and value (0–255) of one pixel */
export function hsvOf(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 30
    if (h < 0) h += 180
  }
  return [h, max === 0 ? 0 : (d / max) * 255, max]
}
/** blue ink as the blue-pen profile sees it (hue 95–135, some saturation) — display uses the same window */
const isBlue = (r: number, g: number, b: number) => { const [h, s] = hsvOf(r, g, b); return h >= 95 && h <= 135 && s >= 45 }

const PAPER = 240

/**
 * Renders one mode with the teacher's adjustments. `shadow` blends between the photo's own
 * lighting (0) and fully evened lighting (1); modes that are about clean paper start from 1.
 */
export function renderMode(image: RgbaImage, mode: ViewMode, adjust: Adjust = NO_ADJUST): DisplayImage {
  const out = new Uint8ClampedArray(image.data.length)
  const n = image.width * image.height
  const plain = mode === 'original' && adjust.brightness === 0 && adjust.contrast === 0 && adjust.shadow === 0
  if (plain) out.set(image.data)
  else {
    const bg = backgroundAt(image)
    const even = mode === 'original' ? adjust.shadow : Math.max(adjust.shadow, mode === 'omr_safe' ? 0.85 : 1)
    const tint = mode === 'document' ? paperTint(image) : null
    const tintMean = tint ? (tint[0] + tint[1] + tint[2]) / 3 : 0
    // one gain per channel that makes the paper neutral (document mode only), bounded so ink colours survive
    const wb = tint ? tint.map((c) => Math.min(1.25, Math.max(0.8, tintMean / Math.max(1, c)))) : [1, 1, 1]
    const bright = adjust.brightness * 50
    // contrast: a line through the paper white, so paper stays put and ink deepens (or eases)
    const base = mode === 'document' ? 1.15 : mode === 'high_contrast' ? 2.2 : 1
    const slope = base * (1 + adjust.contrast * 0.6)
    for (let p = 0; p < n; p++) {
      const i = p * 4; const x = p % image.width; const y = (p - x) / image.width
      let r = image.data[i]; let g = image.data[i + 1]; let b = image.data[i + 2]
      // blue-pen view: blue ink is shown exactly as captured — nothing here may shift or clip its colour
      if (mode === 'blue_pen' && isBlue(r, g, b)) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = 255; continue }
      if (even > 0) {
        // the SAME gain on the three channels keeps hue: blue ink stays blue, grey graphite stays grey
        const full = Math.min(2.4, Math.max(0.7, PAPER / Math.max(40, bg(x, y))))
        const gain = 1 + (full - 1) * even
        r *= gain; g *= gain; b *= gain
      }
      r *= wb[0]; g *= wb[1]; b *= wb[2]
      if (mode === 'high_contrast') { const l = lumOf(r, g, b); r = g = b = l }
      else if (mode === 'blue_pen') {
        // everything that is not blue ink is drawn grey and lighter, so the ink stands out
        const l = lumOf(r, g, b); r = g = b = l + (255 - l) * 0.45
      }
      if (slope !== 1) { r = PAPER + (r - PAPER) * slope; g = PAPER + (g - PAPER) * slope; b = PAPER + (b - PAPER) * slope }
      out[i] = clamp(r + bright); out[i + 1] = clamp(g + bright); out[i + 2] = clamp(b + bright); out[i + 3] = 255
    }
  }
  let pixels: RgbaImage = { data: out, width: image.width, height: image.height }
  const sharpen = adjust.sharpness + (mode === 'document' ? 0.25 : mode === 'high_contrast' ? 0.35 : 0)
  if (sharpen < 0) pixels = median3(pixels)
  else if (sharpen > 0) pixels = unsharp(pixels, Math.min(1, sharpen))
  return { kind: 'display', mode, pixels }
}

/** mild unsharp mask: pixel + amount × (pixel − 3×3 mean). Bounded amount; nothing is invented, edges are only steepened */
export function unsharp(image: RgbaImage, amount: number): RgbaImage {
  const { width: w, height: h, data } = image
  const out = new Uint8ClampedArray(data.length); out.set(data)
  const k = amount * 0.9
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += data[i + (dy * w + dx) * 4 + c]
      out[i + c] = clamp(data[i + c] + k * (data[i + c] - sum / 9))
    }
  }
  return { data: out, width: w, height: h }
}

/** conservative denoise: 3×3 median per channel (removes single-pixel noise, keeps edges) */
export function median3(image: RgbaImage): RgbaImage {
  const { width: w, height: h, data } = image
  const out = new Uint8ClampedArray(data.length); out.set(data)
  const win = new Uint8Array(9)
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4
    for (let c = 0; c < 3; c++) {
      let n = 0
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) win[n++] = data[i + (dy * w + dx) * 4 + c]
      win.sort()
      out[i + c] = win[4]
    }
  }
  return { data: out, width: w, height: h }
}

/** a lossless quarter-turn copy (turns = 1, 2 or 3 → 90°, 180°, 270° clockwise); the input is untouched */
export function rotateQuarter(image: RgbaImage, turns: number): RgbaImage {
  const t = ((turns % 4) + 4) % 4
  if (t === 0) return { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height }
  const { width: w, height: h, data } = image
  const ow = t === 2 ? w : h; const oh = t === 2 ? h : w
  const out = new Uint8ClampedArray(data.length)
  const src = new Uint32Array(data.buffer, data.byteOffset, w * h); const dst = new Uint32Array(out.buffer)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const nx = t === 1 ? h - 1 - y : t === 2 ? w - 1 - x : y
    const ny = t === 1 ? x : t === 2 ? h - 1 - y : w - 1 - x
    dst[ny * ow + nx] = src[y * w + x]
  }
  return { data: out, width: ow, height: oh }
}

/** a smaller copy for on-screen previews (box sampling); never used for reading */
export function shrink(image: RgbaImage, maxSide: number): RgbaImage {
  const k = Math.min(1, maxSide / Math.max(image.width, image.height))
  if (k === 1) return image
  const w = Math.max(1, Math.round(image.width * k)); const h = Math.max(1, Math.round(image.height * k))
  const out = new Uint8ClampedArray(w * h * 4)
  const bw = image.width / w; const bh = image.height / h
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * bh); const y1 = Math.min(image.height, Math.max(y0 + 1, Math.floor((y + 1) * bh)))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * bw); const x1 = Math.min(image.width, Math.max(x0 + 1, Math.floor((x + 1) * bw)))
      let r = 0; let g = 0; let b = 0
      for (let yy = y0; yy < y1; yy++) { let i = (yy * image.width + x0) * 4; for (let xx = x0; xx < x1; xx++, i += 4) { r += image.data[i]; g += image.data[i + 1]; b += image.data[i + 2] } }
      const c = (y1 - y0) * (x1 - x0); const o = (y * w + x) * 4
      out[o] = r / c; out[o + 1] = g / c; out[o + 2] = b / c; out[o + 3] = 255
    }
  }
  return { data: out, width: w, height: h }
}
