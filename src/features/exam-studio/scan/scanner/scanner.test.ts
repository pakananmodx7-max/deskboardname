import { beforeAll, describe, expect, it } from 'vitest'

import QRCode from 'qrcode'

import { newPageTrace, readPage, type CV, type PageRead, type RgbaImage } from '../engine'
import { codeOf, geometryOf, truthSheet } from '../dataset'
import { nodeCv } from '../node-cv'
import { profileFor } from '../profiles'
import { capture, drawSheet, type Effects } from '../synth'
import { backgroundMap, enhanceForDisplay } from './enhance'
import { orderCorners, warpQuad } from './manual'
import { motionBetween, STILL_BELOW, thumbnailOf } from './stability'
import { AUTO_START, COUNTDOWN_MS, frameVerdict, nextAuto } from './verdict'

const rgba = (w: number, h: number, paint: (x: number, y: number) => [number, number, number]): RgbaImage => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b] = paint(x, y); const i = (y * w + x) * 4
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255
  }
  return { data, width: w, height: h }
}

// engine scales: brightness is 0–1; per-sheet warnings are the engine's own tokens
const pageRead = (over: Partial<PageRead>): PageRead => ({ sheets: [], quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 0, noSheet: 'no_marks', ...over })
const sheet = (warnings: string[] = [], skewDeg = 2): PageRead['sheets'][0] => ({
  corners: [{ x: 10, y: 10 }, { x: 400, y: 12 }, { x: 398, y: 600 }, { x: 8, y: 598 }],
  quality: { pxPerMm: 5, brightness: 0.8, sharpness: 60, skewDeg, warnings },
  code: 'C1', page: 1, preview: false, problem: null, set: null, questions: [], image: rgba(4, 4, () => [255, 255, 255]),
})

describe('stability', () => {
  it('a still pair of frames measures below the stillness bar; a shifted pair above it', () => {
    const a = thumbnailOf(rgba(200, 280, (x, y) => (((x / 20) | 0) + ((y / 20) | 0)) % 2 ? [250, 250, 250] : [40, 40, 40]))
    const b = thumbnailOf(rgba(200, 280, (x, y) => (((x / 20) | 0) + ((y / 20) | 0)) % 2 ? [250, 250, 250] : [40, 40, 40]))
    const moved = thumbnailOf(rgba(200, 280, (x, y) => ((((x + 12) / 20) | 0) + ((y / 20) | 0)) % 2 ? [250, 250, 250] : [40, 40, 40]))
    expect(motionBetween(a, b)).toBeLessThan(STILL_BELOW)
    expect(motionBetween(a, moved)).toBeGreaterThan(STILL_BELOW)
    expect(motionBetween(null, b)).toBe(255)
  })
})

describe('frame verdict', () => {
  it('no sheet → searching, with the stage named in the first advice', () => {
    const v = frameVerdict(pageRead({ noSheet: 'no_marks' }), null)
    expect(v.status).toBe('searching')
    // nothing found at all: the reason names both searches, never a bare "no paper"
    expect(v.code).toBe('A4_NOT_FOUND')
    expect(v.tips[0]).toContain('ขอบกระดาษ'); expect(v.tips[0]).toContain('เครื่องหมาย OMR')
  })
  it('a dark frame asks for light before anything else', () => {
    const v = frameVerdict(pageRead({ quality: { brightness: 0.2, sharpness: 60, warnings: ['dark'] } }), null)
    expect(v.code).toBe('LOW_LIGHT')
    expect(v.tips[0]).toContain('แสงไม่พอ')
  })
  it('a good sheet → ready, with its outline', () => {
    const v = frameVerdict(pageRead({ sheets: [sheet()], noSheet: null }), null)
    expect(v.status).toBe('ready')
    expect(v.outlines).toHaveLength(1)
    expect(v.sheets).toBe(1)
  })
  it('a sheet read at too low a resolution → adjust: move closer', () => {
    const v = frameVerdict(pageRead({ sheets: [{ ...sheet(), problem: 'low_resolution' }], noSheet: null }), null)
    expect(v.status).toBe('adjust')
    expect(v.tips[0]).toContain('เข้าใกล้')
  })
  it("the engine's own warnings become advice: blurred → hold still, bright → move the glare", () => {
    const blurred = frameVerdict(pageRead({ sheets: [sheet(['blurred'])], noSheet: null }), null)
    expect(blurred.status).toBe('adjust')
    expect(blurred.tips.join()).toContain('นิ่ง')
    const glare = frameVerdict(pageRead({ sheets: [sheet(['bright'])], noSheet: null }), null)
    expect(glare.tips.join()).toContain('สะท้อน')
  })
  it('a strongly tilted sheet → adjust: hold the camera square to the paper', () => {
    const v = frameVerdict(pageRead({ sheets: [sheet([], 18)], noSheet: null }), null)
    expect(v.status).toBe('adjust')
    expect(v.tips.join()).toContain('ตรงกับกระดาษ')
  })
  it('an A4 with two sheets counts both', () => {
    const v = frameVerdict(pageRead({ sheets: [sheet(), sheet()], noSheet: null }), null)
    expect(v.sheets).toBe(2)
    expect(v.tips[0]).toContain('2 ชุด')
  })
})

describe('auto capture', () => {
  it('fires only after consecutive ready-and-still probes and a full countdown', () => {
    let s = AUTO_START
    let r = nextAuto(s, 'ready', true, 1000); s = r.state
    expect(r.fire).toBe(false) // first ready probe: streak only
    r = nextAuto(s, 'ready', true, 1400); s = r.state
    expect(r.fire).toBe(false) // countdown starts
    expect(r.countdownLeft).toBe(COUNTDOWN_MS)
    r = nextAuto(s, 'ready', true, 1400 + COUNTDOWN_MS); s = r.state
    expect(r.fire).toBe(true)
  })
  it('a bad or moving frame resets the countdown — a half-good frame is never captured', () => {
    let s = AUTO_START
    s = nextAuto(s, 'ready', true, 0).state
    s = nextAuto(s, 'ready', true, 300).state
    expect(s.readyAt).not.toBeNull()
    expect(nextAuto(s, 'adjust', true, 600).state).toEqual(AUTO_START)
    expect(nextAuto(s, 'ready', false, 600).state).toEqual(AUTO_START)
    expect(nextAuto(s, 'searching', true, 600).fire).toBe(false)
  })
})

describe('display enhancement (never read by the OMR engine)', () => {
  // a page lit from one side: paper 240 on the left fading to 120 on the right, with one dark
  // pencil mark and one blue-pen mark inside the shadowed half
  const w = 256; const h = 256
  const shaded = rgba(w, h, (x, y) => {
    const paper = Math.round(240 - (x / w) * 120)
    if (x > 180 && x < 196 && y > 60 && y < 76) return [40, 40, 40] // pencil mark in the shadow
    if (x > 180 && x < 196 && y > 140 && y < 156) return [30, 50, 150] // blue pen in the shadow
    return [paper, paper, paper]
  })
  const out = enhanceForDisplay(shaded)
  const at = (img: RgbaImage, x: number, y: number) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]] }

  it('evens the shadow: shaded paper is lifted toward the lit side', () => {
    const [litBefore] = at(shaded, 10, 200)
    const [shadedBefore] = at(shaded, 245, 200)
    const [litAfter] = at(out, 10, 200)
    const [shadedAfter] = at(out, 245, 200)
    expect(litBefore - shadedBefore).toBeGreaterThan(80)
    expect(Math.abs(litAfter - shadedAfter)).toBeLessThan(35)
  })
  it('does not erase a real mark: the pencil mark stays dark', () => {
    const [r] = at(out, 188, 68)
    expect(r).toBeLessThan(110)
  })
  it('keeps blue ink blue (equal channel gains preserve hue)', () => {
    const [r, g, b] = at(out, 188, 148)
    expect(b).toBeGreaterThan(r * 2)
    expect(b).toBeGreaterThan(g * 1.8)
  })
  it('does not invent a mark: clean paper stays far above any ink threshold', () => {
    let min = 255
    for (let y = 10; y < h - 10; y += 7) for (let x = 10; x < w - 10; x += 7) {
      const inkZone = x > 170 && x < 206 && ((y > 50 && y < 86) || (y > 130 && y < 166))
      if (!inkZone) min = Math.min(min, at(out, x, y)[0])
    }
    expect(min).toBeGreaterThan(150)
  })
  it('background map tracks the paper, not the ink', () => {
    const { map, w: mw } = backgroundMap(shaded)
    expect(map[Math.floor(mw * 0.2)]).toBeGreaterThan(190)
  })
  it('leaves the input untouched', () => {
    expect(at(shaded, 245, 200)[0]).toBeLessThan(140)
  })
})

describe('live probe at preview size (the same engine the capture goes through)', () => {
  let cv: CV
  beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)

  /** box-average RGBA downscale to the probe width, as the hook does with a canvas */
  const downTo = (img: RgbaImage, maxW: number): RgbaImage => {
    const k = Math.min(1, maxW / img.width)
    if (k === 1) return img
    const w = Math.round(img.width * k); const h = Math.round(img.height * k)
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.round(x / k)); const sy = Math.min(img.height - 1, Math.round(y / k))
      const s = (sy * img.width + sx) * 4; const d = (y * w + x) * 4
      data[d] = img.data[s]; data[d + 1] = img.data[s + 1]; data[d + 2] = img.data[s + 2]; data[d + 3] = 255
    }
    return { data, width: w, height: h }
  }
  const qrCreate = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
  const g = geometryOf(40, 4)
  const probe = (fx: Effects, sheets: number) => {
    const ts = Array.from({ length: sheets }, (_, i) => truthSheet(g, codeOf(700 + i), 'pencil', 9100 + i, false))
    const mats = ts.map((t) => drawSheet(cv, t.sheet, qrCreate))
    let image: RgbaImage
    try { image = capture(cv, mats, fx) } finally { mats.forEach((m) => m.delete()) }
    const small = downTo(image, 1100)
    const trace = newPageTrace()
    const read = readPage(cv, small, (code) => (ts.some((t) => t.sheet.code === code) ? g : null), profileFor('pencil', 'camera'), trace)
    return frameVerdict(read, trace)
  }

  it('a decent phone frame of an A5 sheet probes READY with one outline', () => {
    const v = probe({ layout: 'a5', pxPerMm: 9, desk: true, noise: 4, blur: 0.4, light: 'normal', perspective: 0.5, skewDeg: 3, seed: 31 }, 1)
    expect(v.status).toBe('ready')
    expect(v.outlines).toHaveLength(1)
  }, 30000)
  it('an A4 two-up frame probes both sheets, never a fixed half-split', () => {
    const v = probe({ layout: 'a4x2', pxPerMm: 7, desk: true, noise: 4, blur: 0.4, light: 'normal', perspective: 0.4, skewDeg: 2, seed: 32 }, 2)
    expect(v.sheets).toBe(2)
    expect(v.outlines).toHaveLength(2)
  }, 30000)
  it('an empty desk probes SEARCHING with advice, not a false sheet', () => {
    const img: RgbaImage = { data: new Uint8ClampedArray(1100 * 800 * 4).fill(120), width: 1100, height: 800 }
    const trace = newPageTrace()
    const read = readPage(cv, img, () => null, profileFor('pencil', 'camera'), trace)
    const v = frameVerdict(read, trace)
    expect(v.status).toBe('searching')
    expect(v.sheets).toBe(0)
    expect(v.tips.length).toBeGreaterThan(0)
  }, 30000)
})

describe('manual framing', () => {
  let cv: CV
  beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)

  it('orders dragged corners as tl, tr, br, bl', () => {
    const [tl, tr, br, bl] = orderCorners([{ x: 90, y: 100 }, { x: 10, y: 8 }, { x: 12, y: 102 }, { x: 88, y: 10 }])
    expect(tl).toEqual({ x: 10, y: 8 }); expect(tr).toEqual({ x: 88, y: 10 })
    expect(br).toEqual({ x: 90, y: 100 }); expect(bl).toEqual({ x: 12, y: 102 })
  })
  it('straightens a tilted quad: the warped page is the quad content, upright', () => {
    // a dark rectangle rotated 20° inside a light image; after warping its own corners, the
    // output should be almost entirely dark
    const th = 0.35; const cos = Math.cos(th); const sin = Math.sin(th); const cx = 150; const cy = 150
    const img = rgba(300, 300, (x, y) => {
      const u = (x - cx) * cos + (y - cy) * sin; const v = -(x - cx) * sin + (y - cy) * cos
      return Math.abs(u) <= 90 && Math.abs(v) <= 60 ? [30, 30, 30] : [250, 250, 250]
    })
    const corner = (u: number, v: number) => ({ x: cx + u * cos - v * sin, y: cy + u * sin + v * cos })
    const corners = [corner(-88, -58), corner(88, -58), corner(88, 58), corner(-88, 58)]
    const out = warpQuad(cv, img, corners)
    let dark = 0; let n = 0
    for (let i = 0; i < out.data.length; i += 4 * 97) { n++; if (out.data[i] < 128) dark++ }
    expect(dark / n).toBeGreaterThan(0.75)
  })
  it('refuses a tiny frame with advice in Thai', () => {
    const img = rgba(60, 60, () => [255, 255, 255])
    expect(() => warpQuad(cv, img, [{ x: 1, y: 1 }, { x: 12, y: 1 }, { x: 12, y: 12 }, { x: 1, y: 12 }])).toThrow('เล็กเกินไป')
  })
})
