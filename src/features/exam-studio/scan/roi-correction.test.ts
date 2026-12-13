/**
 * Measuring where the printed bubbles really are, on paper that is gently bowed. The template is
 * not changed and no ink threshold is changed: the measuring circles follow one smooth movement of
 * the printed outlines, and the geometry gate is run again at the moved positions.
 * All images here are simulated (scan/synth.ts); nothing in this file is evidence about real paper.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest'
import QRCode from 'qrcode'
import { GEOMETRY_GATE, ROI_CORRECTION, fitMovement, markOf, readPage, rereadSheet, type CV, type GeometryCheck, type SheetRead } from './engine'
import { codeOf, geometryOf, truthSheet, type TruthSheet } from './dataset'
import { nodeCv } from './node-cv'
import { profileFor, type InkMode } from './profiles'
import { capture, drawSheet, type Effects, type Ink } from './synth'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
vi.setConfig({ testTimeout: 120000 })

const g = geometryOf(20, 4)
const qr = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
const camera: Effects = { layout: 'a5', desk: true, skewDeg: 3, perspective: 1.5, pxPerMm: 9, blur: 0.6, noise: 3, seed: 11 }

function shoot(ink: Ink, mode: InkMode, fx: Effects, awkward = false, seed = 5151): { sheet: SheetRead; t: TruthSheet } {
  const t = truthSheet(g, codeOf(321), ink, seed, awkward)
  const m = drawSheet(cv, t.sheet, qr)
  let image
  try { image = capture(cv, [m], fx) } finally { m.delete() }
  const page = readPage(cv, image, (code) => (code === t.sheet.code ? g : null), profileFor(mode, 'camera'))
  expect(page.sheets.length).toBe(1)
  return { sheet: page.sheets[0], t }
}
const marks = (s: SheetRead) => s.questions.map((q) => markOf(q))
const wrong = (s: SheetRead, t: TruthSheet) => s.questions.filter((q) => { const m = markOf(q); return m !== 'unclear' && m !== t.truth[q.q].mark })

describe('gently bowed paper: the circles follow the printed bubbles', () => {
  for (const [ink, mode] of [['blue', 'blue_pen'], ['pencil', 'pencil'], ['pencil_light', 'pencil']] as [Ink, InkMode][]) for (const curl of [1, 2]) it(`${ink} · middle pushed ${curl} mm · read exactly as the flat sheet`, () => {
    const flat = shoot(ink, mode, camera)
    const bowed = shoot(ink, mode, { ...camera, curl })
    const geo = bowed.sheet.geometry!
    expect(bowed.sheet.problem).toBeNull()
    expect(geo.correction?.rule).toBe(ROI_CORRECTION.id)
    // what the template positions alone gave is kept, and it was past the tolerance
    expect(geo.correction!.before.maxMm).toBeGreaterThan(geo.toleranceMm)
    expect(geo.correction!.maxShiftMm).toBeLessThanOrEqual(ROI_CORRECTION.maxShiftMm)
    // the SAME gate, run at the moved positions, passes with the same tolerance
    expect(geo.gate).toBe(GEOMETRY_GATE.id)
    expect(geo.verdict).toBe('ok')
    expect(geo.p95Mm).toBeLessThanOrEqual(geo.toleranceMm)
    // nothing wrong, and nothing more or less decided than on the flat sheet
    expect(wrong(bowed.sheet, bowed.t)).toEqual([])
    expect(marks(bowed.sheet)).toEqual(marks(flat.sheet))
  })

  it('smears, ticks, erasures and double marks on a bowed sheet: no wrong answer, the same questions left to the teacher', () => {
    for (const seed of [9001, 9002, 9003]) {
      const flat = shoot('pencil', 'pencil', camera, true, seed)
      const bowed = shoot('pencil', 'pencil', { ...camera, curl: 1.5 }, true, seed)
      expect(bowed.sheet.geometry?.correction).toBeTruthy()
      expect(wrong(bowed.sheet, bowed.t)).toEqual([])
      expect(marks(bowed.sheet)).toEqual(marks(flat.sheet))
    }
  })

  it('an empty bubble is not turned into an answer and a filled one is not turned into a blank', () => {
    const { sheet, t } = shoot('blue', 'blue_pen', { ...camera, curl: 2 })
    for (const q of sheet.questions) {
      const m = markOf(q); const truth = t.truth[q.q].mark
      if (m === 'blank') expect(truth).toBe('blank')
      if (typeof m === 'number') expect(truth).toBe(m)
    }
  })

  it('a stored straightened picture of a gently bowed sheet is read the same way on re-read', () => {
    const { sheet, t } = shoot('blue', 'blue_pen', { ...camera, curl: 1.5 })
    const again = rereadSheet(cv, sheet.image, g, 1, profileFor('blue_pen', 'camera'))
    expect(again.problem).toBeNull()
    expect(again.geometry?.correction).toBeTruthy()
    expect(again.questions.filter((q) => { const m = markOf(q); return m !== 'unclear' && m !== t.truth[q.q].mark })).toEqual([])
  })
})

describe('the move is refused when it cannot be trusted', () => {
  for (const curl of [3, 4, 5]) it(`middle pushed ${curl} mm: past the limit — refused whole, as before`, () => {
    const { sheet } = shoot('blue', 'blue_pen', { ...camera, curl })
    expect(sheet.geometry?.verdict).toBe('retake')
    expect(sheet.geometry?.correction).toBeUndefined()
    expect(sheet.problem).toBe('frame')
    expect(sheet.questions.every((q) => markOf(q) === 'unclear')).toBe(true)
  })

  const base = (): GeometryCheck => {
    const { sheet } = shoot('pencil', 'pencil', camera)
    return sheet.geometry!
  }
  it('outlines that do not move as one smooth surface (a crease): no move', () => {
    const c = base()
    // left half moved 1.5 mm right, right half 1.5 mm left: a fold, not a bow
    const offsets = c.offsets.map((o) => ({ ...o, dx: o.x < 110 ? 1.5 : -1.5, dy: 0 }))
    expect(fitMovement({ ...c, offsets })).toBeNull()
  })
  it('a neighbouring bubble mistaken for the bubble (a jump of one pitch in part of the sheet): no move', () => {
    const c = base()
    const offsets = c.offsets.map((o, i) => ({ ...o, dx: i % 3 === 0 ? -3 : 2.2, dy: 0 }))
    expect(fitMovement({ ...c, offsets })).toBeNull()
  })
  it('too few outlines found to describe the movement: no move', () => {
    const c = base()
    const offsets = c.offsets.map((o, i) => (i % 2 ? { ...o, dx: null, dy: null } : { ...o, dx: 1, dy: 0.5 }))
    expect(fitMovement({ ...c, offsets })).toBeNull()
  })
  it('a smooth movement larger than the limit: no move', () => {
    const c = base()
    const offsets = c.offsets.map((o) => ({ ...o, dx: 2.6, dy: 0 }))
    expect(fitMovement({ ...c, offsets })).toBeNull()
  })
  it('a plain shift inside the limit is followed', () => {
    const c = base()
    const offsets = c.offsets.map((o) => ({ ...o, dx: 1.2, dy: -0.8 }))
    const m = fitMovement({ ...c, offsets })!
    expect(m.maxShiftMm).toBeCloseTo(Math.hypot(1.2, 0.8), 2)
    const p = m.at(100, 80)
    expect(p.x).toBeCloseTo(101.2, 2); expect(p.y).toBeCloseTo(79.2, 2)
  })
})

describe('nothing else moved', () => {
  it('ink thresholds and the gate tolerance are what they were', () => {
    for (const mode of ['pencil', 'blue_pen'] as InkMode[]) {
      const p = profileFor(mode, 'camera')
      expect([p.markAt, p.blankBelow, p.ambiguousAt, p.highConfidence, p.innerRadius]).toEqual([0.7, 0.15, 0.3, 0.5, 0.72])
    }
    expect([GEOMETRY_GATE.toleranceOfRadius, GEOMETRY_GATE.sheetShare, GEOMETRY_GATE.minLocated]).toEqual([0.28, 0.05, 0.5])
  })
  it('a flat sheet is read at the template positions, with no move recorded', () => {
    const { sheet } = shoot('blue', 'blue_pen', camera)
    expect(sheet.geometry?.verdict).toBe('ok')
    expect(sheet.geometry?.correction).toBeUndefined()
  })
})
