import { describe, expect, it } from 'vitest'

import type { JsonObject } from '../core/index.ts'
import { buildDocumentDocx, layoutOf } from '../export/build-document.ts'
import { examSpacing } from '../exam/model.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { EXAM_TEMPLATE } from '../templates/exam-template.ts'
import { planColumns } from './exam-columns.ts'
import type { Block, ParagraphBlock, TableBlock } from './model.ts'
import { EXAM_SAMPLES, SAMPLE_SCHOOL } from './testing/samples.ts'

const version = { fieldSchema: EXAM_TEMPLATE.schema, formatters: EXAM_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: EXAM_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }
const school = (extra: JsonObject = {}) => ({ ...EXAM_SAMPLES.p100, examLayout: 'school-table', ...extra })
/** the sample's questions six times over: a paper of several pages */
const long = (): JsonObject => {
  const data = JSON.parse(JSON.stringify(school())) as JsonObject
  const parts = data.parts as JsonObject[]
  parts[0].items = Array.from({ length: 6 }, () => parts[0].items as JsonObject[]).flat()
  return data
}
const layout = (data: JsonObject) => layoutOf({ data, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
const questionTables = (blocks: Block[]) => blocks.filter((b): b is TableBlock => b.kind === 'table').slice(1)
const cellParagraphs = (blocks: Block[]): ParagraphBlock[] => questionTables(blocks).flatMap((t) => t.rows[0].cells.flatMap((c) => c.blocks.filter((b): b is ParagraphBlock => b.kind === 'paragraph')))
const allRuns = (blocks: Block[]): { sizePt?: number }[] => blocks.flatMap((b) => (b.kind === 'paragraph' ? b.runs : b.kind === 'table' ? b.rows.flatMap((r) => r.cells.flatMap((c) => allRuns(c.blocks))) : []))
const textOf = (p: ParagraphBlock) => p.runs.map((r) => r.text).join('')

describe('planColumns: which question goes in which column', () => {
  it('fills a column while the next question fits, and keeps reading order', () => {
    const plan = planColumns([4, 4, 4, 4, 4, 4, 4, 4, 4, 4], () => 10)
    expect(plan.flatMap(([l, r]) => [...l, ...r])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    // 10 cm columns hold two 4 cm questions each; a third would not fit
    expect(plan[0]).toEqual([[0, 1], [2, 3]])
  })

  it('never ends a column early: a question that fits in what is left stays in the column', () => {
    const plan = planColumns([6, 3.9, 5, 5, 5, 5], () => 10)
    expect(plan[0][0]).toEqual([0, 1]) // 6 + 3.9 = 9.9 fits in 10
  })

  it('a question taller than a column goes alone in a column of its own', () => {
    const plan = planColumns([3, 12, 3], () => 10)
    expect(plan[0]).toEqual([[0], [1]])
    expect(plan[1][0]).toEqual([2])
  })

  it('balances the last page instead of a full left column beside an almost empty right one', () => {
    // greedy would give the last page [[6, 7], []]; balanced it is one and one
    const plan = planColumns([3, 3, 3, 3, 3, 3, 3, 3], () => 9.5)
    expect(plan[0]).toEqual([[0, 1, 2], [3, 4, 5]])
    expect(plan[1]).toEqual([[6], [7]])
    // three left over: the left column takes the extra one
    expect(planColumns([3, 3, 3, 3, 3, 3, 3, 3, 3], () => 9.5)[1]).toEqual([[6, 7], [8]])
  })

  it('every question of the school paper is in exactly one column, in order', () => {
    const doc = layout(long())
    expect(questionTables(doc.blocks).length).toBeGreaterThan(1)
    const numbers = cellParagraphs(doc.blocks).map((p) => p.runs.find((r) => /^\d+\.\u00A0$/.test(r.text))?.text).filter(Boolean).map((t) => parseInt(t!, 10))
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
  })
})

describe('density: compact, standard, spacious — never the font size', () => {
  it('reads the preset, the indent and the cell margin from the template settings', () => {
    expect(examSpacing({}).density).toBe('standard')
    expect(examSpacing({ examDensity: 'nonsense' }).density).toBe('standard')
    expect(examSpacing(school()).indentCm).toBe(0.6)
    expect(examSpacing({ ...school(), questionIndentCm: 0.9 }).indentCm).toBe(0.9)
    expect(examSpacing({ ...school(), questionIndentCm: 9 }).indentCm).toBe(1.5)
    expect(examSpacing({ ...school(), cellPaddingPt: 6 }).cellPaddingPt).toEqual({ top: 2, right: 6, bottom: 2, left: 6 })
    expect(examSpacing({ ...school(), examDensity: 'compact' }).cellPaddingPt.left).toBeLessThan(examSpacing(school()).cellPaddingPt.left)
    expect(examSpacing({ ...school(), examDensity: 'spacious' }).cellPaddingPt.left).toBeGreaterThan(examSpacing(school()).cellPaddingPt.left)
  })

  it('the font size is the same in all three', () => {
    for (const examDensity of ['compact', 'standard', 'spacious']) {
      const doc = layout(school({ examDensity }))
      expect(new Set(allRuns(questionTables(doc.blocks)).map((r) => r.sizePt ?? 'style'))).toEqual(new Set(['style']))
      expect(doc.blocks.length).toBeGreaterThan(0)
    }
  })

  it('standard: no space between questions, one choice to a line', () => {
    const ps = cellParagraphs(layout(school()).blocks)
    const question = ps.find((p) => textOf(p).startsWith('1.'))!
    expect(question.beforePt ?? 0).toBe(0)
    expect(ps.some((p) => p.runs.some((r) => r.text === '\t'))).toBe(false)
  })

  it('compact: short choices two to a line on a tab stop, long ones alone; the number still joined to its question', () => {
    const ps = cellParagraphs(layout(school({ examDensity: 'compact' })).blocks)
    const paired = ps.filter((p) => p.runs.some((r) => r.text === '\t'))
    expect(paired.length).toBeGreaterThan(0)
    for (const p of paired) {
      expect(p.tabsCm).toHaveLength(1)
      expect(textOf(p)).toMatch(/^[ก-ฮ]\.\u00A0.+\t[ก-ฮ]\.\u00A0.+$/)
    }
    // a long choice is never paired
    const long = ps.find((p) => textOf(p).includes('สปาร์ตาได้รับชัยชนะ') || textOf(p).length > 40 && /^[ก-ฮ]\./.test(textOf(p)))
    if (long) expect(long.runs.some((r) => r.text === '\t')).toBe(false)
    expect(ps.find((p) => textOf(p).startsWith('1.'))!.runs.find((r) => r.text.startsWith('1.'))!.text).toBe('1.\u00A0')
  })

  it('spacious: space before every question and after its last line, wider cell margins, more essay lines', () => {
    const standard = layout(school())
    const spacious = layout(school({ examDensity: 'spacious' }))
    const ps = cellParagraphs(spacious.blocks)
    expect(ps.find((p) => textOf(p).startsWith('1.'))!.beforePt).toBe(4)
    expect(ps.some((p) => (p.afterPt ?? 0) >= 2)).toBe(true)
    expect(questionTables(spacious.blocks)[0].paddingPt).toEqual({ top: 4, right: 8, bottom: 4, left: 8 })
    const dotted = (blocks: Block[]) => cellParagraphs(blocks).filter((p) => p.runs.length === 1 && p.runs[0].blank).length
    expect(dotted(spacious.blocks)).toBeGreaterThan(dotted(standard.blocks))
    // more room, so at least as many pages
    expect(questionTables(spacious.blocks).length).toBeGreaterThanOrEqual(questionTables(standard.blocks).length)
  })

  it('the indent from the settings is the hanging indent of questions and choices', () => {
    const ps = cellParagraphs(layout(school({ questionIndentCm: 0.8 })).blocks)
    const question = ps.find((p) => textOf(p).startsWith('1.'))!
    expect(question.leftCm).toBe(0.8)
    expect(question.hangingCm).toBe(0.8)
  })

  it('the Word file carries the cell margins and starts each next page without a paragraph that could spill', async () => {
    const { bytes } = await buildDocumentDocx({ data: { ...long(), examDensity: 'compact' }, numeralStyle: 'arabic', status: 'final', title: 'ข้อสอบ' }, version, SAMPLE_SCHOOL)
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    // compact margins 1 pt top/bottom, 3 pt left/right (in twentieths of a point)
    expect(xml).toMatch(/<w:tblCellMar><w:top w:type="dxa" w:w="20"\/><w:left w:type="dxa" w:w="60"\/><w:bottom w:type="dxa" w:w="20"\/><w:right w:type="dxa" w:w="60"\/><\/w:tblCellMar>/)
    expect(xml).toContain('<w:pageBreakBefore/>')
    expect(xml).not.toContain('<w:br w:type="page"/>')
    // a tab stop for the paired choices
    expect(xml).toMatch(/<w:tabs><w:tab w:val="left" w:pos="\d+"\/><\/w:tabs>/)
  })
})
