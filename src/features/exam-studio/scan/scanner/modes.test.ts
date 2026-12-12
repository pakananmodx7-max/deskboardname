import { describe, expect, it } from 'vitest'

import type { RgbaImage } from '../engine'
import { hsvOf, median3, NO_ADJUST, paperTint, renderMode, rotateQuarter, shrink, unsharp, VIEW_MODES } from './modes'

const rgba = (w: number, h: number, paint: (x: number, y: number) => [number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = paint(x, y); const i = (y * w + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255
  }
  return { data, width: w, height: h }
}
const at = (img: RgbaImage, x: number, y: number) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]] }

// a page under warm room light, lit from the left (paper 236 → 118), with: a full pencil mark,
// a LIGHT pencil mark, a blue-pen mark, an erased smudge and a printed empty bubble outline
const W = 256; const H = 256
const inBox = (x: number, y: number, bx: number, by: number) => x >= bx && x < bx + 16 && y >= by && y < by + 16
const page = rgba(W, H, (x, y) => {
  const k = 1 - (x / W) * 0.5
  const paper: [number, number, number] = [Math.round(236 * k), Math.round(226 * k), Math.round(204 * k)] // yellowish
  if (inBox(x, y, 180, 30)) return [40, 40, 40] // full pencil
  if (inBox(x, y, 180, 70)) return [Math.round(150 * k), Math.round(146 * k), Math.round(135 * k)] // light pencil
  if (inBox(x, y, 180, 110)) return [30, 50, 150] // blue pen
  if (inBox(x, y, 180, 150)) return [Math.round(215 * k), Math.round(206 * k), Math.round(187 * k)] // erased smudge
  const d = Math.hypot(x - 188, y - 198)
  if (d > 6.5 && d < 8) return [70, 70, 70] // printed outline of an EMPTY bubble
  return paper
})
const lum = ([r, g, b]: number[]) => (r * 299 + g * 587 + b * 114) / 1000

describe('picture modes (display only)', () => {
  it('lists the five modes the review screen offers', () => {
    expect(VIEW_MODES.map((m) => m.key)).toEqual(['original', 'document', 'omr_safe', 'high_contrast', 'blue_pen'])
  })
  it('ORIGINAL with no adjustment is the captured pixels, byte for byte — in a new buffer', () => {
    const out = renderMode(page, 'original')
    expect(out.kind).toBe('display')
    expect(Array.from(out.pixels.data)).toEqual(Array.from(page.data))
    expect(out.pixels.data).not.toBe(page.data)
  })
  it('never touches the input, in any mode', () => {
    const before = Array.from(page.data)
    for (const m of VIEW_MODES) renderMode(page, m.key, { brightness: 0.4, contrast: 0.5, sharpness: 0.6, shadow: 1 })
    expect(Array.from(page.data)).toEqual(before)
  })

  for (const mode of ['document', 'omr_safe', 'high_contrast'] as const) {
    describe(mode, () => {
      const out = renderMode(page, mode).pixels
      it('evens the lighting: shaded paper comes up to the lit side', () => {
        expect(lum(at(page, 8, 230)) - lum(at(page, 248, 230))).toBeGreaterThan(80)
        expect(Math.abs(lum(at(out, 8, 230)) - lum(at(out, 248, 230)))).toBeLessThan(30)
      })
      it('keeps a full pencil mark dark and a light pencil mark visibly darker than paper', () => {
        expect(lum(at(out, 188, 38))).toBeLessThan(110)
        expect(lum(at(out, 240, 78)) - lum(at(out, 188, 78))).toBeGreaterThan(35)
      })
      it('does not turn an empty bubble into a mark: its inside stays as light as the paper around it', () => {
        expect(lum(at(out, 188, 198))).toBeGreaterThan(200)
        expect(Math.abs(lum(at(out, 188, 198)) - lum(at(out, 210, 198)))).toBeLessThan(14)
      })
      it('does not blow an erased smudge up into ink', () => {
        expect(lum(at(out, 188, 158))).toBeGreaterThan(165)
      })
    })
  }

  it('dense print (a QR, a corner mark) stays black: it is not lifted into grey by the lighting correction', () => {
    // a block of solid print as wide as the sheet's QR is (about a tenth of the sheet), on evenly lit paper
    const solid = rgba(W, H, (x, y) => (x >= 116 && x < 140 && y >= 116 && y < 140 ? [20, 20, 20] : [225, 225, 225]))
    for (const mode of ['document', 'omr_safe', 'high_contrast'] as const) {
      const out = renderMode(solid, mode).pixels
      expect(lum(at(out, 128, 128))).toBeLessThan(40)
      expect(lum(at(out, 118, 118))).toBeLessThan(40)
    }
  })
  it('DOCUMENT removes the room-light cast: paper becomes near neutral', () => {
    const [r, g, b] = at(renderMode(page, 'document').pixels, 20, 230)
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(14)
    const tint = paperTint(page)
    expect(tint[0] - tint[2]).toBeGreaterThan(20) // the input really was yellowish
  })
  it('DOCUMENT and OMR SAFE keep blue ink blue', () => {
    for (const mode of ['document', 'omr_safe'] as const) {
      const [r, g, b] = at(renderMode(page, mode).pixels, 188, 118)
      const [h, s] = hsvOf(r, g, b)
      expect(h).toBeGreaterThanOrEqual(95); expect(h).toBeLessThanOrEqual(135)
      expect(s).toBeGreaterThan(120)
      expect(b).toBeGreaterThan(r * 2)
    }
  })
  it('OMR SAFE applies one gain to the three channels: the hue of every sampled pixel is unchanged', () => {
    const out = renderMode(page, 'omr_safe').pixels
    for (const [x, y] of [[188, 38], [188, 78], [188, 118], [60, 60], [230, 220]]) {
      const a = at(page, x, y); const b = at(out, x, y)
      if (Math.max(...b) >= 250) continue // clipped white carries no hue
      expect(Math.abs(hsvOf(a[0], a[1], a[2])[0] - hsvOf(b[0], b[1], b[2])[0])).toBeLessThan(4)
    }
  })
  it('BLUE PEN leaves blue pixels exactly as captured and fades everything else to light grey', () => {
    const out = renderMode(page, 'blue_pen').pixels
    expect(at(out, 188, 118)).toEqual(at(page, 188, 118))
    const [r, g, b] = at(out, 188, 38) // the pencil mark: grey, lighter than it was
    expect(r).toBe(g); expect(g).toBe(b)
    expect(r).toBeGreaterThan(at(page, 188, 38)[0])
  })
  it('HIGH CONTRAST is grey and steeper than DOCUMENT', () => {
    const hc = renderMode(page, 'high_contrast').pixels; const doc = renderMode(page, 'document').pixels
    const [r, g, b] = at(hc, 188, 78)
    expect(r).toBe(g); expect(g).toBe(b)
    expect(lum(at(hc, 188, 78))).toBeLessThan(lum(at(doc, 188, 78)))
  })
})

describe('adjustments', () => {
  it('brightness and contrast move the picture the way the slider says', () => {
    const base = lum(at(renderMode(page, 'original', NO_ADJUST).pixels, 60, 60))
    expect(lum(at(renderMode(page, 'original', { ...NO_ADJUST, brightness: 0.5 }).pixels, 60, 60))).toBeGreaterThan(base + 15)
    expect(lum(at(renderMode(page, 'original', { ...NO_ADJUST, brightness: -0.5 }).pixels, 60, 60))).toBeLessThan(base - 15)
    const markBase = lum(at(page, 188, 78))
    expect(lum(at(renderMode(page, 'original', { ...NO_ADJUST, contrast: 0.8 }).pixels, 188, 78))).toBeLessThan(markBase)
  })
  it('shadow reduction is gradual: 0 leaves the shadow, 1 removes most of it', () => {
    const gap = (shadow: number) => { const o = renderMode(page, 'original', { ...NO_ADJUST, shadow }).pixels; return lum(at(o, 8, 230)) - lum(at(o, 248, 230)) }
    expect(gap(0)).toBeGreaterThan(80)
    expect(gap(0.5)).toBeLessThan(gap(0)); expect(gap(1)).toBeLessThan(gap(0.5)); expect(gap(1)).toBeLessThan(30)
  })
  it('sharpening steepens an edge without creating marks on flat paper', () => {
    const edge = rgba(40, 40, (x) => (x < 20 ? [200, 200, 200] : [80, 80, 80]))
    const s = unsharp(edge, 1)
    expect(at(s, 19, 20)[0]).toBeGreaterThan(200); expect(at(s, 20, 20)[0]).toBeLessThan(80)
    expect(at(s, 5, 20)[0]).toBe(200); expect(at(s, 35, 20)[0]).toBe(80)
  })
  it('denoising removes a single noisy pixel and keeps an edge where it is', () => {
    const noisy = rgba(40, 40, (x, y) => (x === 10 && y === 10 ? [0, 0, 0] : x < 20 ? [220, 220, 220] : [60, 60, 60]))
    const d = median3(noisy)
    expect(at(d, 10, 10)[0]).toBe(220)
    expect(at(d, 19, 20)[0]).toBe(220); expect(at(d, 20, 20)[0]).toBe(60)
  })
})

describe('rotation and preview size', () => {
  const img = rgba(6, 4, (x, y) => [x * 10, y * 10, 0])
  it('quarter turns are lossless and four of them give the picture back', () => {
    const r1 = rotateQuarter(img, 1)
    expect([r1.width, r1.height]).toEqual([4, 6])
    expect(at(r1, 3, 0)).toEqual(at(img, 0, 0)) // top-left goes to top-right
    const r2 = rotateQuarter(img, 2)
    expect(at(r2, 5, 3)).toEqual(at(img, 0, 0))
    const r3 = rotateQuarter(img, 3)
    expect(at(r3, 0, 5)).toEqual(at(img, 0, 0))
    const back = rotateQuarter(rotateQuarter(rotateQuarter(rotateQuarter(img, 1), 1), 1), 1)
    expect(Array.from(back.data)).toEqual(Array.from(img.data))
    expect(Array.from(rotateQuarter(r1, 3).data)).toEqual(Array.from(img.data))
  })
  it('shrink keeps the aspect and never enlarges', () => {
    const big = rgba(400, 200, () => [100, 150, 200])
    const s = shrink(big, 100)
    expect([s.width, s.height]).toEqual([100, 50])
    expect(at(s, 50, 25)).toEqual([100, 150, 200])
    expect(shrink(big, 1000)).toBe(big)
  })
})
