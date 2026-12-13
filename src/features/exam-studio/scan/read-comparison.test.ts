/**
 * The same sheets read from three inputs and scored against known answers, question by question:
 *   A  the picture as captured
 *   B  the picture straightened to the page first (the scanner's crop), then read
 *   C  the picture with its lighting evened out (OMR Safe, colour kept), then read
 * The reader itself already straightens and evens out the paper before it measures, so this is a
 * check that feeding it a prepared picture changes nothing for the worse — and a record of where
 * the three differ. Simulated images only: nothing here is evidence about real paper.
 * Set COMPARE_OUT to a file path to get the table.
 */
import { appendFileSync } from 'node:fs'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { readPage, type CV, type PageRead, type RgbaImage } from './engine'
import { buildDataset, emptyTally, renderCase, score, type Case, type Tally } from './dataset'
import { nodeCv } from './node-cv'
import { profileFor } from './profiles'
import { disagreements, startCorners, summarise } from './scanner/capture-check'
import { warpQuad } from './scanner/manual'
import { NO_ADJUST, renderMode } from './scanner/modes'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
vi.setConfig({ testTimeout: 900000 })

const phone = { layout: 'a5' as const, pxPerMm: 9, desk: true, perspective: 0.5, skewDeg: 3, noise: 6, blur: 0.6 }
function cases(): Case[] {
  const base = buildDataset(2)
  // the conditions the scanner exists for: a shadow across the paper, uneven light, with both inks
  const extra: Case[] = []
  for (const c of base.filter((x) => x.group === 'pencil · phone photo' || x.group === 'blue pen · phone photo')) {
    extra.push({ ...c, name: `${c.name} · shadow`, group: `${c.group} · shadow`, fx: { ...c.fx, ...phone, light: 'normal', shadow: 0.55 } })
    extra.push({ ...c, name: `${c.name} · dim + shadow`, group: `${c.group} · dim + shadow`, fx: { ...c.fx, ...phone, light: 'dark', shadow: 0.4 } })
  }
  return [...base, ...extra]
}

describe('one sheet, three inputs, scored against the truth', () => {
  it('no input turns a wrong answer into an accepted one; disagreements are counted', () => {
    const tally: Record<'A' | 'B' | 'C', Record<string, Tally>> = { A: {}, B: {}, C: {} }
    let differAB = 0; let differAC = 0; let compared = 0
    for (const c of cases()) {
      const lookup = (code: string) => c.sheets.find((s) => s.sheet.code === code)?.sheet.geometry ?? null
      const profile = profileFor(c.ink, c.source)
      const image = renderCase(cv, c)
      const a = readPage(cv, image, lookup, profile)
      // B: only where one sheet was found (the corner editor's starting frame); two sheets on a page are not cropped
      let b: PageRead = a
      const start = startCorners(a.sheets.map(summarise), image.width, image.height)
      if (start) { const flat: RgbaImage = warpQuad(cv, image, start.map((p) => ({ x: p.x * image.width, y: p.y * image.height }))); b = readPage(cv, flat, lookup, profile) }
      const cRead = readPage(cv, renderMode(image, 'omr_safe', NO_ADJUST).pixels, lookup, profile)
      const key = c.ink
      for (const [k, r] of [['A', a], ['B', b], ['C', cRead]] as ['A' | 'B' | 'C', PageRead][]) tally[k][key] = score(c, r, tally[k][key] ?? emptyTally())
      const sa = a.sheets.map(summarise)
      differAB += disagreements(sa, b.sheets.map(summarise)).reduce((n, d) => n + d.questions.length, 0)
      differAC += disagreements(sa, cRead.sheets.map(summarise)).reduce((n, d) => n + d.questions.length, 0)
      compared += c.sheets.reduce((n, s) => n + s.sheet.geometry.questionCount, 0)
    }
    const out = process.env.COMPARE_OUT
    for (const k of ['A', 'B', 'C'] as const) for (const ink of Object.keys(tally[k])) {
      const t = tally[k][ink]
      if (out) appendFileSync(out, `${k} ${ink} sheets ${t.identified}/${t.sheets} questions ${t.questions} exact ${t.exact} wrongAccepted ${t.falsePositive} falseBlank ${t.falseNegative} needlessReview ${t.needlessReview} review ${t.review}\n`)
      // the dangerous errors: a wrong answer accepted, or a marked bubble read as a confident blank
      expect(t.falsePositive, `${k} ${ink} wrong answers accepted`).toBe(0)
      expect(t.falseNegative, `${k} ${ink} marks read as blank`).toBe(0)
    }
    if (out) appendFileSync(out, `questions compared ${compared} · A≠B (both decided) ${differAB} · A≠C (both decided) ${differAC}\n`)
    // B and C must not lose sheets the plain picture gave
    for (const ink of Object.keys(tally.A)) { expect(tally.B[ink].identified).toBe(tally.A[ink].identified); expect(tally.C[ink].identified).toBe(tally.A[ink].identified) }
  })
})
