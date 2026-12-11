/**
 * The ground-truth set of SIMULATED sheets the reader is measured on (tests, the benchmark and
 * the report use the same cases). Every case knows what each question should be read as.
 */
import QRCode from 'qrcode'
import { buildGeometry, type SheetGeometry } from '../omr/geometry'
import { markOf, readPage, type CV, type PageRead, type QuestionClass, type ReadMark, type RgbaImage } from './engine'
import { profileFor, type InkMode, type ScanProfile, type SourceKind } from './profiles'
import { capture, drawSheet, rng, type Effects, type FillKind, type Ink, type SynthSheet } from './synth'

export interface Truth { cls: QuestionClass; mark: ReadMark }
export interface TruthSheet { sheet: SynthSheet; truth: Record<number, Truth> }
export interface Case { name: string; group: string; ink: InkMode; source: SourceKind; sheets: TruthSheet[]; fx: Effects }

const qrCreate = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
export const geometryOf = (questions: number, choices: number, sets: string[] = []): SheetGeometry =>
  buildGeometry({ questionCount: questions, choiceCount: choices, choiceStyle: 'thai', setLabels: sets, columns: 'auto' })
export const codeOf = (n: number) => n.toString(16).toUpperCase().padStart(20, 'A')

/** a marked sheet: mostly clean single answers, with the awkward cases mixed in at a known rate */
export function truthSheet(g: SheetGeometry, code: string, ink: Ink, seed: number, awkward = true): TruthSheet {
  const rand = rng(seed); const fills: SynthSheet['fills'] = {}; const truth: Record<number, Truth> = {}
  const pick = () => Math.floor(rand() * g.choiceCount)
  const other = (c: number) => (c + 1 + Math.floor(rand() * (g.choiceCount - 1))) % g.choiceCount
  for (let q = 1; q <= g.questionCount; q++) {
    const c = pick(); const r = awkward ? rand() : 1
    const one = (kind: FillKind, t: Truth) => { fills[q] = [{ c, kind }]; truth[q] = t }
    if (r < 0.06) { truth[q] = { cls: 'blank', mark: 'blank' } }
    else if (r < 0.11) { fills[q] = [{ c, kind: 'full' }, { c: other(c), kind: 'full' }]; truth[q] = { cls: 'multiple', mark: 'multiple' } }
    else if (r < 0.15) one('half', { cls: 'partial', mark: 'unclear' })
    else if (r < 0.18) one('tick', { cls: 'partial', mark: 'unclear' })
    else if (r < 0.21) one('dot', { cls: 'blank', mark: 'blank' })
    else if (r < 0.26) { fills[q] = [{ c, kind: 'full' }, { c: other(c), kind: 'erased' }]; truth[q] = { cls: 'single', mark: c + 1 } }
    else if (r < 0.3) one('overshoot', { cls: 'single', mark: c + 1 })
    else one('full', { cls: 'single', mark: c + 1 })
  }
  return { sheet: { geometry: g, code, fills, ink, setFill: g.variant ? g.variant.labels[seed % g.variant.labels.length] : undefined }, truth }
}

export function renderCase(cv: CV, c: Case): RgbaImage {
  const mats = c.sheets.map((s) => drawSheet(cv, s.sheet, qrCreate))
  try { return capture(cv, mats, c.fx) } finally { mats.forEach((m) => m.delete()) }
}

export function runCase(cv: CV, c: Case, profile: ScanProfile = profileFor(c.ink, c.source)): { read: PageRead; image: RgbaImage } {
  const image = renderCase(cv, c)
  const byCode = new Map(c.sheets.map((s) => [s.sheet.code, s.sheet.geometry]))
  return { read: readPage(cv, image, (code) => byCode.get(code) ?? null, profile), image }
}

export interface Tally {
  sheets: number; sheetsFound: number; identified: number
  questions: number; exact: number
  /** a wrong answer was accepted as an answer: the dangerous kind of error */
  falsePositive: number
  /** a clean single answer was read as blank */
  falseNegative: number
  /** sent to the teacher although the truth was a clean answer or a clean blank */
  needlessReview: number
  review: number
  sheetsAllExact: number
}
export const emptyTally = (): Tally => ({ sheets: 0, sheetsFound: 0, identified: 0, questions: 0, exact: 0, falsePositive: 0, falseNegative: 0, needlessReview: 0, review: 0, sheetsAllExact: 0 })

export function score(c: Case, read: PageRead, t: Tally = emptyTally()): Tally {
  t.sheets += c.sheets.length; t.sheetsFound += Math.min(read.sheets.length, c.sheets.length)
  for (const s of c.sheets) {
    const got = read.sheets.find((r) => r.code === s.sheet.code && !r.problem)
    const n = s.sheet.geometry.questionCount
    t.questions += n
    if (!got) continue
    t.identified++
    let all = true
    for (let q = 1; q <= n; q++) {
      const want = s.truth[q]; const row = got.questions.find((x) => x.q === q)
      const mark = row ? markOf(row) : 'unclear'
      if (mark === want.mark) t.exact++; else all = false
      if (mark === 'unclear' || mark === 'multiple') t.review++
      if (typeof mark === 'number' && mark !== want.mark) t.falsePositive++
      if (mark === 'blank' && typeof want.mark === 'number') t.falseNegative++
      if (mark === 'unclear' && (typeof want.mark === 'number' || want.mark === 'blank')) t.needlessReview++
    }
    if (all) t.sheetsAllExact++
  }
  return t
}

const g40 = geometryOf(40, 4); const g50 = geometryOf(50, 5); const g40s = geometryOf(40, 4, ['A', 'B'])

/** the conditions asked for in the Phase 11.5 specification, each with several sheets */
export function buildDataset(perGroup = 3): Case[] {
  const out: Case[] = []; let n = 1
  const add = (group: string, ink: InkMode, source: SourceKind, inkKind: Ink, fx: Effects, g = g40, awkward = true) => {
    for (let i = 0; i < perGroup; i++) {
      const sheets = Array.from({ length: fx.layout === 'a4x2' ? 2 : 1 }, () => truthSheet(g, codeOf(n), inkKind, 1000 + n++, awkward))
      out.push({ name: `${group} #${i + 1}`, group, ink, source, sheets, fx: { ...fx, seed: 50 + n } })
    }
  }
  const scan: Effects = { layout: 'a5', pxPerMm: 11.8, noise: 3 }
  const phone: Effects = { layout: 'a5', pxPerMm: 9, desk: true, perspective: 0.5, skewDeg: 3, noise: 6, light: 'gradient', blur: 0.6 }
  add('pencil 2B · scanner 300 dpi', 'pencil', 'scanner', 'pencil', scan)
  add('pencil 2B · scanner 200 dpi', 'pencil', 'scanner', 'pencil', { ...scan, pxPerMm: 7.87 })
  add('pencil, light hand · scanner', 'pencil', 'scanner', 'pencil_light', scan)
  add('pencil · 50 questions, 5 choices', 'pencil', 'scanner', 'pencil', scan, g50)
  add('pencil · sets A/B', 'pencil', 'scanner', 'pencil', scan, g40s)
  add('pencil · A4 with two sheets', 'pencil', 'scanner', 'pencil', { ...scan, layout: 'a4x2' })
  add('pencil · skewed 4°', 'pencil', 'scanner', 'pencil', { ...scan, skewDeg: 4 })
  add('pencil · rotated 90°', 'pencil', 'scanner', 'pencil', { ...scan, rotate: 90 })
  add('pencil · rotated 180°', 'pencil', 'scanner', 'pencil', { ...scan, rotate: 180 })
  add('pencil · rotated 270°', 'pencil', 'scanner', 'pencil', { ...scan, rotate: 270 })
  add('pencil · phone photo', 'pencil', 'camera', 'pencil', phone)
  add('pencil · phone, A4 with two sheets', 'pencil', 'camera', 'pencil', { ...phone, layout: 'a4x2', pxPerMm: 8 })
  add('pencil · phone, dim light', 'pencil', 'camera', 'pencil', { ...phone, light: 'dark' })
  add('pencil · phone, bright light', 'pencil', 'camera', 'pencil', { ...phone, light: 'bright' })
  add('pencil · phone, blurred', 'pencil', 'camera', 'pencil', { ...phone, blur: 2.2 })
  add('blue pen · scanner', 'blue_pen', 'scanner', 'blue', scan)
  add('blue pen, dark ink · scanner', 'blue_pen', 'scanner', 'blue_dark', scan)
  add('blue pen, light ink · scanner', 'blue_pen', 'scanner', 'blue_light', scan)
  add('blue pen · phone photo', 'blue_pen', 'camera', 'blue', phone)
  add('blue pen, light ink · phone, dim light', 'blue_pen', 'camera', 'blue_light', { ...phone, light: 'dark' })
  return out
}
