/**
 * The geometry validation gate: before an answer is decided, the printed bubbles have to be where
 * the template says — over the whole sheet, not only at its corners. All images here are simulated
 * (scan/synth.ts); nothing in this file is evidence about real paper.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import QRCode from 'qrcode'
import { GEOMETRY_GATE, classify, markOf, readPage, rereadSheet, type CV, type SheetRead } from './engine'
import { codeOf, geometryOf, truthSheet, type TruthSheet } from './dataset'
import { nodeCv } from './node-cv'
import { profileFor, type InkMode, type SourceKind } from './profiles'
import { capture, drawSheet, type Effects, type Ink } from './synth'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
// several full reads per test: slow on a shared CI runner
vi.setConfig({ testTimeout: 60000 })

const g = geometryOf(20, 4)
const qr = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
const camera: Effects = { layout: 'a5', desk: true, skewDeg: 3, perspective: 1.5, pxPerMm: 9, blur: 0.6, noise: 3, seed: 11 }
const scanner: Effects = { layout: 'a5', pxPerMm: 11.8, seed: 11 }

function shoot(ink: Ink, mode: InkMode, source: SourceKind, fx: Effects, awkward = false, seed = 5151): { sheet: SheetRead; t: TruthSheet } {
  const t = truthSheet(g, codeOf(321), ink, seed, awkward)
  const m = drawSheet(cv, t.sheet, qr)
  let image
  try { image = capture(cv, [m], fx) } finally { m.delete() }
  const page = readPage(cv, image, (code) => (code === t.sheet.code ? g : null), profileFor(mode, source))
  expect(page.sheets.length).toBe(1)
  return { sheet: page.sheets[0], t }
}
const decided = (s: SheetRead) => s.questions.filter((q) => markOf(q) !== 'unclear')
const wrong = (s: SheetRead, t: TruthSheet) => s.questions.filter((q) => { const m = markOf(q); return m !== 'unclear' && m !== t.truth[q.q].mark })

describe('geometry gate — flat paper passes and is read as before', () => {
  const cases: [string, Ink, InkMode, SourceKind, Effects][] = [
    ['pencil · scanner', 'pencil', 'pencil', 'scanner', scanner],
    ['blue pen · scanner', 'blue', 'blue_pen', 'scanner', scanner],
    ['pencil · camera, tilted and seen at an angle', 'pencil', 'pencil', 'camera', camera],
    ['blue pen · camera, tilted and seen at an angle', 'blue', 'blue_pen', 'camera', camera],
    ['blue pen · camera, more tilt and perspective', 'blue', 'blue_pen', 'camera', { ...camera, perspective: 2, skewDeg: 5 }],
  ]
  for (const [name, ink, mode, source, fx] of cases) it(name, () => {
    const { sheet, t } = shoot(ink, mode, source, fx)
    expect(sheet.problem).toBeNull()
    expect(sheet.geometry?.verdict).toBe('ok')
    expect(sheet.geometry!.located).toBeGreaterThanOrEqual(sheet.geometry!.bubbles * 0.95)
    expect(sheet.geometry!.p95Mm).toBeLessThanOrEqual(sheet.geometry!.toleranceMm)
    expect(decided(sheet).length).toBe(20)
    expect(wrong(sheet, t)).toEqual([])
  })

  it('smears, ticks, erasures and overshoot do not look like a geometry error', () => {
    for (const seed of [1, 2, 3, 4]) {
      const { sheet, t } = shoot('pencil', 'pencil', 'camera', camera, true, 9000 + seed)
      expect(sheet.geometry?.verdict).toBe('ok')
      expect(wrong(sheet, t)).toEqual([])
    }
  })

  it('a slightly uneven sheet (0.3 mm) still passes', () => {
    const { sheet, t } = shoot('blue', 'blue_pen', 'camera', { ...camera, curl: 0.3 })
    expect(sheet.geometry?.verdict).toBe('ok')
    expect(wrong(sheet, t)).toEqual([])
  })
})

describe('geometry gate — paper that is not flat is refused, whole sheet', () => {
  for (const [ink, mode] of [['blue', 'blue_pen'], ['pencil', 'pencil']] as [Ink, InkMode][]) for (const curl of [3, 3.5, 5]) it(`${mode} · camera · middle pushed ${curl} mm`, () => {
    const { sheet } = shoot(ink, mode, 'camera', { ...camera, curl })
    const geo = sheet.geometry!
    expect(geo.verdict).toBe('retake')
    expect(geo.reason).toBe('offset')
    expect(sheet.problem).toBe('frame')
    // reported in millimetres, over the whole sheet, and recognised as a bend (not a plain shift)
    expect(geo.maxMm).toBeGreaterThan(geo.toleranceMm)
    expect(geo.outside).toBeGreaterThan(geo.located * GEOMETRY_GATE.sheetShare)
    // no question of the sheet is decided: not an answer, and never "blank"
    expect(decided(sheet)).toEqual([])
    expect(sheet.questions.every((q) => q.level === 'review' && q.geo?.off)).toBe(true)
    expect(sheet.set).toBeNull()
    // the measurements themselves are kept as read
    expect(sheet.questions.length).toBe(20)
    expect(sheet.questions.every((q) => q.bubbles.length === 4 && q.bubbles.every((b) => b.fill >= 0 && b.fill <= 1))).toBe(true)
  })

  it('the bend left after the best flat fit grows with how far the paper is bowed, and is small on flat paper', () => {
    const bend = (curl: number) => shoot('blue', 'blue_pen', 'camera', curl ? { ...camera, curl } : camera).sheet.geometry!.bendMm
    // (a bow of 2 mm or less is now followed by the measuring circles — see roi-correction.test.ts — so the refused range starts above it)
    const [flat, b2, b35, b5] = [0, 3, 3.5, 5].map(bend)
    expect(flat).toBeLessThan(b2)
    expect(b2).toBeLessThan(b35)
    expect(b35).toBeLessThan(b5)
    expect(b5).toBeGreaterThan(flat * 3)
  })

  it('the case that started this: without the gate a marked question reads as a confident blank; with it, nothing is decided', () => {
    const { sheet, t } = shoot('blue', 'blue_pen', 'camera', { ...camera, curl: 5 })
    const p = profileFor('blue_pen', 'camera')
    // what the bubble rule alone says about the same measurements (the behaviour before the gate)
    const before = sheet.questions.map((q) => ({ q: q.q, ...classify(q.bubbles, p) }))
    const falseBlank = before.filter((b) => b.cls === 'blank' && b.level === 'high' && t.truth[b.q].mark !== 'blank')
    expect(falseBlank.length).toBeGreaterThan(0)
    for (const b of falseBlank) expect(markOf(sheet.questions.find((q) => q.q === b.q)!)).toBe('unclear')
    expect(decided(sheet)).toEqual([])
  })

  it('first scan flat, second scan bowed: the first is read, the second is refused — neither is altered', () => {
    const first = shoot('blue', 'blue_pen', 'scanner', scanner)
    const second = shoot('blue', 'blue_pen', 'camera', { ...camera, curl: 4 })
    expect(decided(first.sheet).length).toBe(20)
    expect(wrong(first.sheet, first.t)).toEqual([])
    expect(second.sheet.geometry?.verdict).toBe('retake')
    expect(decided(second.sheet)).toEqual([])
  })

  it('a stored straightened picture of a bowed sheet is refused on re-read too', () => {
    const { sheet } = shoot('blue', 'blue_pen', 'camera', { ...camera, curl: 4 })
    const again = rereadSheet(cv, sheet.image, g, 1, profileFor('blue_pen', 'camera'))
    expect(again.problem).toBe('frame')
    expect(again.geometry?.verdict).toBe('retake')
    expect(again.questions.every((q) => markOf(q) === 'unclear')).toBe(true)
  })
})

describe('geometry gate — it is a geometry check, not a bubble-confidence check', () => {
  it('thresholds of the ink profiles are untouched', () => {
    for (const mode of ['pencil', 'blue_pen'] as InkMode[]) for (const source of ['scanner', 'camera'] as SourceKind[]) {
      const p = profileFor(mode, source)
      expect([p.markAt, p.blankBelow, p.ambiguousAt, p.highConfidence, p.innerRadius]).toEqual([0.7, 0.15, 0.3, 0.5, 0.72])
    }
  })
  it('a flat sheet with faint or half marks is a confidence matter: geometry ok, questions sent to review one by one', () => {
    const { sheet } = shoot('pencil_light', 'pencil', 'camera', camera)
    expect(sheet.geometry?.verdict).toBe('ok')
    expect(sheet.problem).toBeNull()
    expect(sheet.questions.every((q) => !q.geo)).toBe(true)
  })
  it('tolerance is tied to the bubble: the measured circle must stay inside the printed outline', () => {
    const { sheet } = shoot('pencil', 'pencil', 'scanner', scanner)
    expect(sheet.geometry!.toleranceMm).toBeCloseTo(g.bubbleRadius * (1 - profileFor('pencil', 'scanner').innerRadius), 3)
  })
})
