/**
 * Smart OMR Scanner 2.0 — the capture gate, the two-readings comparison and the "what if the
 * reader were given an enhanced picture" measurement. Every image here is SIMULATED
 * (scan/synth.ts); nothing in this file is evidence about real paper or a real camera.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import QRCode from 'qrcode'

import { readPage, type CV, type PageRead, type RgbaImage } from '../engine'
import { codeOf, geometryOf, truthSheet, type TruthSheet } from '../dataset'
import { nodeCv } from '../node-cv'
import { profileFor, type InkMode } from '../profiles'
import { capture, drawSheet, type Effects, type Ink } from '../synth'
import { captureCheck, crossCheck, disagreements, mergeDiffers, SentLedger, startCorners, summarise, type CaptureCheck, type SheetSummary } from './capture-check'
import { backgroundMap } from './enhance'
import { warpQuad } from './manual'
import { renderMode, rotateQuarter } from './modes'
import { countdownNumber, COUNTDOWN_MS, frameVerdict } from './verdict'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
vi.setConfig({ testTimeout: 90000 })

const g = geometryOf(20, 4)
const qr = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
const TWO_UP: Effects = { layout: 'a4x2', pxPerMm: 7, desk: true, noise: 4, blur: 0.4, light: 'normal', perspective: 0.4, skewDeg: 2, seed: 32 }
const phone: Effects = { layout: 'a5', desk: true, skewDeg: 3, perspective: 1.5, pxPerMm: 9, blur: 0.6, noise: 3, seed: 11 }

function photo(ink: Ink, fx: Effects, n = 1, awkward = false): { image: RgbaImage; ts: TruthSheet[] } {
  const ts = Array.from({ length: n }, (_, i) => truthSheet(g, codeOf(500 + i), ink, 7000 + i, awkward))
  const mats = ts.map((t) => drawSheet(cv, t.sheet, qr))
  try { return { image: capture(cv, mats, fx), ts } } finally { mats.forEach((m) => m.delete()) }
}
const read = (image: RgbaImage, ts: TruthSheet[], mode: InkMode): PageRead =>
  readPage(cv, { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height }, (code) => (ts.some((t) => t.sheet.code === code) ? g : null), profileFor(mode, 'camera'))
const truthAnswers = (t: TruthSheet) => Object.keys(t.truth).map(Number).sort((a, b) => a - b).map((q) => { const m = t.truth[q].mark; return typeof m === 'number' ? m : m === 'blank' ? 0 : m === 'multiple' ? -1 : -2 })
/** decided answers that contradict the truth (unclear never counts: it goes to the teacher) */
const wrong = (s: SheetSummary, t: TruthSheet) => { const truth = truthAnswers(t); return s.answers.filter((a, i) => a !== -2 && a !== truth[i]).length }

describe('capture gate — statuses', () => {
  for (const [name, ink, mode] of [['pencil 2B', 'pencil', 'pencil'], ['blue pen', 'blue', 'blue_pen']] as [string, Ink, InkMode][]) {
    it(`a good phone photo, ${name}: READY, may be confirmed, every gate line passes, no wrong answer`, () => {
      const { image, ts } = photo(ink, phone)
      const check = captureCheck(read(image, ts, mode))
      expect(check.status).toBe('ready'); expect(check.canConfirm).toBe(true)
      expect(check.gate.every((l) => l.ok === true)).toBe(true)
      expect(check.sheets[0].code).toBe(ts[0].sheet.code)
      expect(check.sheets[0].answers.length).toBe(20)
      expect(wrong(check.sheets[0], ts[0])).toBe(0)
    })
  }
  it('an empty desk: nothing to read — not confirmable, and never called ready', () => {
    const blank: RgbaImage = { data: new Uint8ClampedArray(1200 * 900 * 4).fill(190), width: 1200, height: 900 }
    const check = captureCheck(read(blank, [], 'pencil'))
    expect(check.sheets.length).toBe(0)
    expect(['unreadable', 'adjust']).toContain(check.status)
    expect(check.canConfirm).toBe(false)
    expect(check.reasons[0]).toMatch(/สี่เหลี่ยมดำ|มุมกระดาษ/)
  })
  it('bowed paper: RETAKE and NOT confirmable — the reason names the paper, not the ink', () => {
    const { image, ts } = photo('blue', { ...phone, curl: 4 })
    const check = captureCheck(read(image, ts, 'blue_pen'))
    expect(check.status).toBe('retake'); expect(check.canConfirm).toBe(false)
    expect(check.reasons.join(' ')).toMatch(/โค้งหรืองอ/)
    expect(check.gate.find((l) => l.key === 'bubbles')!.ok).toBe(false)
    // and not one question of that sheet is decided
    expect(check.sheets[0].answers.every((a) => a === -2)).toBe(true)
  })
  it('awkward marks (light, half, tick, erased): readable; what the machine is unsure of is counted for the teacher, never decided wrongly', () => {
    const { image, ts } = photo('pencil', phone, 1, true)
    const check = captureCheck(read(image, ts, 'pencil'))
    expect(check.canConfirm).toBe(true)
    expect(wrong(check.sheets[0], ts[0])).toBe(0)
    if (check.sheets[0].reviewQuestions > 0) { expect(check.status).toBe('review'); expect(check.reasons.join(' ')).toMatch(/ตรวจทาน/) }
  })
  it('an A4 with two sheets: both are summarised separately, each with its own code and answers', () => {
    const { image, ts } = photo('pencil', TWO_UP, 2)
    const check = captureCheck(read(image, ts, 'pencil'))
    expect(check.sheets.length).toBe(2)
    expect(new Set(check.sheets.map((s) => s.code))).toEqual(new Set(ts.map((t) => t.sheet.code)))
    for (const s of check.sheets) expect(wrong(s, ts.find((t) => t.sheet.code === s.code)!)).toBe(0)
    expect(check.gate.find((l) => l.key === 'paper')!.detail).toMatch(/2 ชุด/)
  })
  it('the gate maps reader warnings to a soft retake (confirmable, goes to review) — from stub reads', () => {
    const { image, ts } = photo('pencil', phone)
    const base = read(image, ts, 'pencil')
    const blurred: PageRead = { ...base, sheets: base.sheets.map((s) => ({ ...s, quality: { ...s.quality, warnings: ['blurred'] } })) }
    const c1 = captureCheck(blurred)
    expect(c1.status).toBe('retake'); expect(c1.canConfirm).toBe(true); expect(c1.gate.find((l) => l.key === 'sharp')!.ok).toBe(false)
    const noQr: PageRead = { ...base, sheets: base.sheets.map((s) => ({ ...s, problem: 'no_qr' as const, code: null })) }
    const c2 = captureCheck(noQr)
    expect(c2.status).toBe('review'); expect(c2.gate.find((l) => l.key === 'qr')!.ok).toBe(false); expect(c2.reasons.join(' ')).toMatch(/QR/)
    const small: PageRead = { ...base, sheets: base.sheets.map((s) => ({ ...s, problem: 'low_resolution' as const })) }
    const c3 = captureCheck(small)
    expect(c3.status).toBe('retake'); expect(c3.canConfirm).toBe(false)
  })
})

describe('turning and re-framing keep the reading', () => {
  it('a picture turned 90°, 180°, 270° reads the same sheet and the same answers', () => {
    const { image, ts } = photo('blue', phone)
    const upright = summarise(read(image, ts, 'blue_pen').sheets[0])
    for (const turns of [1, 2, 3]) {
      const turned = read(rotateQuarter(image, turns), ts, 'blue_pen')
      expect(turned.sheets.length).toBe(1)
      const s = summarise(turned.sheets[0])
      expect(s.code).toBe(upright.code)
      expect(disagreements([upright], [s])).toEqual([])
      expect(wrong(s, ts[0])).toBe(0)
    }
  })
  it('re-framing by hand from the suggested corners: still finds the marks and the QR, same answers, no disagreement', () => {
    const { image, ts } = photo('pencil', phone)
    const asCaptured = captureCheck(read(image, ts, 'pencil'))
    const shares = startCorners(asCaptured.sheets, image.width, image.height)!
    expect(shares.length).toBe(4)
    const framed = warpQuad(cv, image, shares.map((p) => ({ x: p.x * image.width, y: p.y * image.height })))
    const after = captureCheck(read(framed, ts, 'pencil'))
    expect(after.sheets.length).toBe(1)
    expect(after.sheets[0].code).toBe(ts[0].sheet.code)
    expect(after.gate.find((l) => l.key === 'qr')!.ok).toBe(true)
    expect(disagreements(asCaptured.sheets, after.sheets)).toEqual([])
    expect(wrong(after.sheets[0], ts[0])).toBe(0)
  })
  it('a frame that cuts the corner marks off is caught: no sheet, not confirmable', () => {
    const { image, ts } = photo('pencil', phone)
    const tight = warpQuad(cv, image, [{ x: image.width * 0.35, y: image.height * 0.35 }, { x: image.width * 0.65, y: image.height * 0.35 }, { x: image.width * 0.65, y: image.height * 0.65 }, { x: image.width * 0.35, y: image.height * 0.65 }])
    const check = captureCheck(read(tight, ts, 'pencil'))
    expect(check.sheets.length).toBe(0); expect(check.canConfirm).toBe(false)
  })
  it('startCorners only suggests a frame for a single sheet', () => {
    const { image, ts } = photo('pencil', TWO_UP, 2)
    expect(startCorners(captureCheck(read(image, ts, 'pencil')).sheets, image.width, image.height)).toBeNull()
  })
})

describe('two readings of one paper', () => {
  const s = (code: string | null, answers: number[]): SheetSummary => ({ corners: [], code, problem: null, pxPerMm: 9, warnings: [], geometry: null, questions: answers.length, reviewQuestions: 0, answers })
  it('questions both readings decided differently are listed', () => {
    expect(disagreements([s('A', [1, 2, 3, 0])], [s('A', [1, 4, 3, 2])])).toEqual([{ code: 'A', questions: [2, 4] }])
  })
  it('an unclear or multiple reading on either side is not a disagreement — it already goes to the teacher', () => {
    expect(disagreements([s('A', [1, -2, -1, 3])], [s('A', [-2, 2, 2, 3])])).toEqual([])
  })
  it('sheets are matched by their code; unnamed or unmatched sheets are not compared', () => {
    expect(disagreements([s('A', [1]), s('B', [2])], [s('B', [3]), s(null, [9]), s('C', [1])])).toEqual([{ code: 'B', questions: [1] }])
  })
})

describe('the picture as it is, and the same picture evenly lit', () => {
  const s = (code: string | null, answers: number[]): SheetSummary => ({ corners: [], code, problem: null, pxPerMm: 9, warnings: [], geometry: null, questions: answers.length, reviewQuestions: 0, answers })
  const ready = (sheets: SheetSummary[]): CaptureCheck => ({ status: 'ready', reasons: ['อ่านได้ครบทุกข้อ'], canConfirm: true, sheets, gate: [] })
  it('both agree: the check is unchanged, and the comparison is recorded', () => {
    const c = crossCheck(ready([s('A', [1, 2, 0, 3])]), [s('A', [1, 2, 0, 3])])
    expect(c.status).toBe('ready')
    expect(c.cross).toEqual({ differs: [], onlyLit: 0, onlyRaw: 0, compared: 4 })
  })
  it('both decided a question differently: the sheet goes to the teacher — neither reading is preferred', () => {
    const c = crossCheck(ready([s('A', [1, 2, 0, 3])]), [s('A', [1, 4, 0, 3])])
    expect(c.status).toBe('review')
    expect(c.canConfirm).toBe(true)
    expect(c.cross!.differs).toEqual([{ code: 'A', questions: [2] }])
    expect(c.reasons.join(' ')).toContain('ไม่ตรงกัน 1 ข้อ')
    // the answers of the check are still the first reading's: nothing was swapped in
    expect(c.sheets[0].answers).toEqual([1, 2, 0, 3])
  })
  it('a question only the evenly lit picture could decide is counted as evidence, and changes nothing', () => {
    const c = crossCheck(ready([s('A', [1, -2, 0, 3])]), [s('A', [1, 2, -2, 3])])
    expect(c.status).toBe('ready')
    expect(c.cross).toEqual({ differs: [], onlyLit: 1, onlyRaw: 1, compared: 4 })
    expect(c.sheets[0].answers).toEqual([1, -2, 0, 3])
  })
  it('a picture that may not be confirmed stays that way', () => {
    const blocked: CaptureCheck = { status: 'retake', reasons: ['x'], canConfirm: false, sheets: [s('A', [1])], gate: [] }
    const c = crossCheck(blocked, [s('A', [2])])
    expect(c.status).toBe('retake'); expect(c.canConfirm).toBe(false); expect(c.reasons).toEqual(['x'])
  })
  it('disagreements from re-framing and from lighting are joined per sheet', () => {
    expect(mergeDiffers([{ code: 'A', questions: [2, 5] }], [{ code: 'A', questions: [5, 1] }, { code: 'B', questions: [3] }])).toEqual([{ code: 'A', questions: [1, 2, 5] }, { code: 'B', questions: [3] }])
  })
  it('a bowed sheet that was followed says so in the gate line', () => {
    const { image, ts } = photo('blue', { ...phone, curl: 1.5 })
    const check = captureCheck(read(image, ts, 'blue_pen'))
    expect(check.canConfirm).toBe(true)
    expect(check.sheets[0].geometry?.movedMm).toBeGreaterThan(1)
    expect(check.gate.find((g) => g.key === 'bubbles')?.detail).toContain('ย้ายวงวัด')
    expect(wrong(check.sheets[0], ts[0])).toBe(0)
  })
})

describe('why the reader is never given an enhanced picture (measurement on simulated sheets)', () => {
  // The review screen's modes are display only. This measures what WOULD happen if a mode were read:
  // any decided answer that differs from the captured picture's reading would be a silent error.
  it('OMR SAFE (one gain on all channels) read back: no decided answer differs from the captured picture, pencil and blue pen', () => {
    for (const [ink, mode] of [['pencil', 'pencil'], ['blue', 'blue_pen']] as [Ink, InkMode][]) {
      const { image, ts } = photo(ink, phone, 1, true)
      const a = read(image, ts, mode).sheets.map(summarise)
      const b = read(renderMode(image, 'omr_safe').pixels, ts, mode).sheets.map(summarise)
      expect(b.length).toBe(1)
      expect(disagreements(a, b)).toEqual([])
      expect(wrong(b[0], ts[0])).toBe(0)
    }
  })
  it('a shadow across the paper: DOCUMENT and OMR SAFE even the straightened sheet out, and the marks read from the captured picture stay right', () => {
    const { image, ts } = photo('blue', { ...phone, shadow: 0.7, light: 'gradient' })
    const page = read(image, ts, 'blue_pen')
    expect(page.sheets.length).toBe(1)
    expect(wrong(summarise(page.sheets[0]), ts[0])).toBe(0)
    const sheet = page.sheets[0].image
    const spread = (img: RgbaImage) => { const { map } = backgroundMap(img); let lo = 255; let hi = 0; for (const v of map) { if (v < lo) lo = v; if (v > hi) hi = v } return hi - lo }
    const before = spread(sheet)
    expect(before).toBeGreaterThan(25) // the simulated photo really is unevenly lit
    expect(spread(renderMode(sheet, 'document').pixels)).toBeLessThan(before * 0.6)
    expect(spread(renderMode(sheet, 'omr_safe').pixels)).toBeLessThan(before * 0.7)
  })
})

describe('live view details', () => {
  const sheet = (corners: { x: number; y: number }[]): PageRead['sheets'][0] => ({ corners, quality: { pxPerMm: 5, brightness: 0.8, sharpness: 60, skewDeg: 1, warnings: [] }, code: 'C', page: 1, preview: false, problem: null, set: null, questions: [], image: { data: new Uint8ClampedArray(4), width: 1, height: 1 } })
  const page = (sheets: PageRead['sheets']): PageRead => ({ sheets, quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 4, noSheet: null })
  it('a sheet touching the frame edge is not READY: step back', () => {
    const v = frameVerdict(page([sheet([{ x: 2, y: 40 }, { x: 900, y: 40 }, { x: 900, y: 600 }, { x: 2, y: 600 }])]), null, { width: 1000, height: 700 })
    expect(v.status).toBe('adjust'); expect(v.code).toBe('OUT_OF_FRAME'); expect(v.tips[0]).toMatch(/ไม่อยู่ในกรอบ/)
  })
  it('a sheet well inside the frame is READY, with light and focus indicators from the same read', () => {
    const v = frameVerdict(page([sheet([{ x: 100, y: 80 }, { x: 900, y: 80 }, { x: 900, y: 620 }, { x: 100, y: 620 }])]), null, { width: 1000, height: 700 })
    expect(v.status).toBe('ready'); expect(v.light).toBe('ok'); expect(v.sharp).toBe(true)
  })
  it('no sheet: never ready; focus is unknown; a dim frame reports the light', () => {
    const v = frameVerdict({ sheets: [], quality: { brightness: 0.2, sharpness: 5, warnings: ['dark'] }, marksFound: 0, noSheet: 'no_marks' }, null, { width: 1000, height: 700 })
    expect(v.status).toBe('searching'); expect(v.sharp).toBeNull(); expect(v.light).toBe('dark')
    expect(v.tips.join(' ')).toMatch(/พื้นหลัง/)
  })
  it('the countdown shows 3, 2, 1', () => {
    expect(countdownNumber(COUNTDOWN_MS)).toBe(3); expect(countdownNumber(COUNTDOWN_MS * 0.5)).toBe(2); expect(countdownNumber(1)).toBe(1)
  })
})

describe('sending once', () => {
  it('the same capture or the same chosen file is marked once', () => {
    const l = new SentLedger()
    expect(l.mark('shot-1')).toBe(true); expect(l.mark('shot-1')).toBe(false); expect(l.has('shot-1')).toBe(true)
    const key = SentLedger.keyOfFile({ name: 'a.jpg', size: 10, lastModified: 5 })
    expect(l.has(key)).toBe(false); expect(l.mark(key)).toBe(true)
    expect(SentLedger.keyOfFile({ name: 'a.jpg', size: 11, lastModified: 5 })).not.toBe(key)
  })
})
