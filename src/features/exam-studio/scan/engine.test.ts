import { beforeAll, describe, expect, it } from 'vitest'
import { classify, markOf, readPage, rereadSheet, type BubbleRead, type CV } from './engine'
import { buildDataset, codeOf, emptyTally, geometryOf, renderCase, runCase, score, truthSheet, type Case } from './dataset'
import { nodeCv } from './node-cv'
import { calibrate, profileFor, PROFILES } from './profiles'

// Every image here is SIMULATED (scan/synth.ts). Passing says the reader follows its rules on the
// drawn conditions; it is not evidence about real paper.
let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)

const b = (...fills: number[]): BubbleRead[] => fills.map((fill) => ({ fill, dark: fill, spread: fill > 0.5 ? 4 : 0 }))
const p = PROFILES['pencil-scanner']

describe('classify: one row of bubbles', () => {
  it('reads one clear mark as that answer', () => expect(classify(b(0.02, 0.98, 0.01, 0), p)).toMatchObject({ cls: 'single', detected: 2, level: 'high' }))
  it('reads an untouched row as blank', () => expect(classify(b(0, 0.01, 0, 0.02), p)).toMatchObject({ cls: 'blank', detected: null, level: 'high' }))
  it('does not take a small dot for an answer', () => expect(classify(b(0, 0.1, 0, 0), p)).toMatchObject({ cls: 'blank', detected: null }))
  it('reports two marks as multiple and picks neither', () => expect(classify(b(0.95, 0, 0.9, 0), p)).toMatchObject({ cls: 'multiple', detected: null, level: 'review' }))
  it('sends a half-filled bubble to review', () => expect(classify(b(0, 0.5, 0, 0), p)).toMatchObject({ cls: 'partial', level: 'review' }))
  it('sends a mark beside a heavy smudge to review', () => expect(classify(b(0.95, 0.4, 0, 0), p)).toMatchObject({ cls: 'ambiguous', level: 'review' }))
  it('accepts a mark beside a faint erasure', () => expect(classify(b(0.95, 0.05, 0, 0), p)).toMatchObject({ cls: 'single', detected: 1, level: 'high' }))
  it('sends a mark that barely passes the threshold to review instead of counting it', () => {
    const r = classify(b(p.markAt + 0.02, 0, 0, 0), p)
    expect(r).toMatchObject({ cls: 'single', level: 'review' })
    expect(markOf({ q: 1, bubbles: [], region: { x: 0, y: 0, w: 0, h: 0 }, ...r })).toBe('unclear')
  })
  it('only a clear single answer becomes an answer for the key', () => {
    const mk = (...f: number[]) => markOf({ q: 1, bubbles: [], region: { x: 0, y: 0, w: 0, h: 0 }, ...classify(b(...f), p) })
    expect([mk(0, 0, 1, 0), mk(0, 0, 0, 0), mk(1, 1, 0, 0), mk(0.4, 0, 0, 0), mk(1, 0.5, 0, 0)]).toEqual([3, 'blank', 'multiple', 'unclear', 'unclear'])
  })
})

describe('calibrate', () => {
  const sample = (n: number, at: number, truth: 'marked' | 'blank') => Array.from({ length: n }, (_, i) => ({ fill: at + (i % 10) * 0.004, truth }))
  it('places the thresholds inside the gap between empty and filled bubbles', () => {
    const r = calibrate([...sample(60, 0.02, 'blank'), ...sample(60, 0.8, 'marked')], p)
    expect(r.separable).toBe(true)
    expect(r.profile.blankBelow).toBeGreaterThan(r.highestBlank); expect(r.profile.markAt).toBeLessThan(r.lowestMarked)
    expect(r.profile.markAt - r.profile.blankBelow).toBeGreaterThan(0.2)
  })
  it('changes nothing with too few samples or groups that overlap', () => {
    expect(calibrate(sample(5, 0.9, 'marked'), p)).toMatchObject({ separable: false, profile: p })
    expect(calibrate([...sample(60, 0.5, 'blank'), ...sample(60, 0.55, 'marked')], p)).toMatchObject({ separable: false, profile: p })
  })
})

describe('reading simulated sheets against their ground truth', () => {
  const cases = buildDataset(1)
  it('covers pencil and blue pen, scanner and phone, A5 and two sheets on an A4, rotation, skew, blur and light', () => {
    expect(new Set(cases.map((c) => c.ink))).toEqual(new Set(['pencil', 'blue_pen']))
    expect(cases.some((c) => c.fx.layout === 'a4x2') && cases.some((c) => c.fx.rotate === 270) && cases.some((c) => c.fx.blur && c.fx.blur > 2) && cases.some((c) => c.fx.light === 'dark')).toBe(true)
  })
  for (const c of cases) {
    it(c.group, () => {
      const { read } = runCase(cv, c)
      const t = score(c, read)
      expect(read.sheets.length, 'sheets found').toBe(c.sheets.length)
      expect(t.identified, 'sheets identified by their QR').toBe(c.sheets.length)
      expect(t.falsePositive, 'wrong answers accepted').toBe(0)
      expect(t.falseNegative, 'clean answers read as blank').toBe(0)
      expect(t.exact / t.questions).toBeGreaterThanOrEqual(0.97)
    }, 30000)
  }
})

describe('what the reader refuses', () => {
  const g = geometryOf(40, 4)
  const one = (over: Partial<Case['fx']> = {}, code = codeOf(900)): Case => ({ name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets: [truthSheet(g, code, 'pencil', 5, false)], fx: { layout: 'a5', pxPerMm: 11.8, ...over } })
  it('a sheet whose code is not one of this exam\'s: no answers are read', () => {
    const c = one(); const page = readPage(cv, renderCase(cv, c), () => null, p)
    expect(page.sheets).toHaveLength(1)
    expect(page.sheets[0]).toMatchObject({ problem: 'unknown_sheet', code: codeOf(900), questions: [] })
  })
  it('a designer preview (not an issued sheet): refused', () => {
    const c = one({}, '00000000000000000000'); const page = readPage(cv, renderCase(cv, c), () => g, p)
    expect(page.sheets[0]).toMatchObject({ problem: 'unknown_sheet', preview: true, questions: [] })
  })
  it('an image too small to measure bubbles: refused, not guessed', () => {
    const { read } = runCase(cv, one({ pxPerMm: 3 }))
    expect(read.sheets.every((s) => s.problem !== null)).toBe(true)
  }, 30000) // same limit as the other image reads: a busy runner took 6 s, the check itself is unchanged
  it('a page with no answer sheet on it: nothing found', () => {
    const blank = { data: new Uint8ClampedArray(800 * 600 * 4).fill(255), width: 800, height: 600 }
    expect(readPage(cv, blank, () => g, p).sheets).toHaveLength(0)
  })
  it('the two sheets on an A4 are found by their own marks, also when the page is upside down', () => {
    const sheets = [truthSheet(g, codeOf(901), 'pencil', 11), truthSheet(g, codeOf(902), 'pencil', 12)]
    const c: Case = { name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets, fx: { layout: 'a4x2', pxPerMm: 9, rotate: 180, skewDeg: 2 } }
    const { read } = runCase(cv, c)
    expect(read.sheets.map((s) => s.code).sort()).toEqual([codeOf(901), codeOf(902)])
    expect(score(c, read)).toMatchObject({ falsePositive: 0, identified: 2 })
  })
  it('one sheet alone on an A4 page (the other half empty) is clean: quality is judged on the sheet, not on the page', () => {
    const c: Case = { name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets: [truthSheet(g, codeOf(903), 'pencil', 13, false)], fx: { layout: 'a4x2', pxPerMm: 9 } }
    const { read } = runCase(cv, c)
    expect(read.sheets).toHaveLength(1)
    expect(read.sheets[0].quality.warnings).toEqual([])
    expect(read.sheets[0].quality.contrast).toBeGreaterThan(0.6)
  })
  it('reads the set bubble, and only when exactly one is marked', () => {
    const gs = geometryOf(40, 4, ['A', 'B']); const s = truthSheet(gs, codeOf(903), 'pencil', 3, false)
    const c: Case = { name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets: [s], fx: { layout: 'a5', pxPerMm: 11.8 } }
    expect(runCase(cv, c).read.sheets[0].set).toMatchObject({ label: s.sheet.setFill, cls: 'single' })
    s.sheet.setFill = undefined
    expect(runCase(cv, c).read.sheets[0].set).toMatchObject({ label: null, cls: 'blank' })
  })
  it('a blue-pen sheet read in pencil mode never yields a wrong answer', () => {
    const s = truthSheet(g, codeOf(904), 'blue_light', 9)
    const c: Case = { name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets: [s], fx: { layout: 'a5', pxPerMm: 11.8 } }
    expect(score(c, runCase(cv, c, profileFor('pencil', 'scanner')).read).falsePositive).toBe(0)
  })
  it('totals', () => { expect(emptyTally().questions).toBe(0) })
})

// Phase 11.6: a sheet whose QR could not be read is read again from its stored, straightened
// picture once the teacher has named the student (and with that, the template).
describe('reading a stored sheet again', () => {
  const g = geometryOf(40, 4)
  const first = () => {
    const c: Case = { name: 'x', group: 'x', ink: 'pencil', source: 'scanner', sheets: [truthSheet(g, codeOf(910), 'pencil', 21)], fx: { layout: 'a5', pxPerMm: 11.8, skewDeg: 2 } }
    return runCase(cv, c).read.sheets[0]
  }
  it('gives the same marks as the first read, from the picture alone', () => {
    const sheet = first()
    expect(sheet.problem).toBeNull()
    const again = rereadSheet(cv, sheet.image, g, 1, p)
    expect(again.problem).toBeNull()
    expect(again.questions).toHaveLength(40)
    expect(again.questions.map(markOf)).toEqual(sheet.questions.map(markOf))
  })
  it('refuses a picture that is not a whole sheet of this frame', () => {
    const blank = { data: new Uint8ClampedArray(1680 * 1188 * 4).fill(255), width: 1680, height: 1188 }
    expect(rereadSheet(cv, blank, g, 1, p)).toMatchObject({ problem: 'frame', questions: [] })
    const sheet = first()
    const half = { data: sheet.image.data.slice(0, sheet.image.width * 600 * 4), width: sheet.image.width, height: 600 }
    expect(rereadSheet(cv, half, g, 1, p)).toMatchObject({ problem: 'frame', questions: [] })
  })
  it('refuses a page the template does not have', () => {
    expect(rereadSheet(cv, first().image, g, 2, p)).toMatchObject({ problem: 'page', questions: [] })
  })
})
