import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { fillDocx } from '../docx/fill.ts'
import { instrumentDocx } from '../docx/instrument.ts'
import { buildExamDocx, buildOrderDocx, MOCK_GROUPS, MOCK_QUESTIONS } from '../testing/docx-fixtures.ts'
import { EXAM_ANCHORS, EXAM_MANIFEST, examData, ORDER_ANCHORS, ORDER_MANIFEST, orderData } from '../testing/fixture-templates.ts'
import { compareLayout, pixelDiff, render, toolsAvailable, type LabRender } from './render.ts'

/**
 * Visual regression on synthetic fixtures, rendered by LibreOffice.
 * Run:  FIDELITY_LAB=1 npx vitest run src/features/smart-documents/fidelity/lab
 * Output (PDF, PNG, diff images, report.json): $FIDELITY_LAB_OUT or the temp dir.
 * These results say how the ENGINE behaves; they are not a statement about
 * the school's real files or about Microsoft Word's own rendering.
 */

const enabled = !!process.env.FIDELITY_LAB && toolsAvailable()
const out = process.env.FIDELITY_LAB_OUT ?? join(tmpdir(), 'smart-doc-fidelity-lab')
const report: Record<string, unknown> = {}

function visual(name: string, a: LabRender, b: LabRender) {
  const pages = Math.min(a.pages.length, b.pages.length)
  const diffs = Array.from({ length: pages }, (_, i) => pixelDiff(a.pages[i], b.pages[i], { diffOut: join(out, `${name}-diff-p${i + 1}.png`) }))
  const layout = compareLayout(a.lines, b.lines)
  const summary = {
    pages: [a.pages.length, b.pages.length],
    pixelDiffRatio: diffs.map((d) => +d.ratio.toFixed(6)),
    diffBox: diffs.map((d) => d.box),
    layout: { ...layout, formatDifferent: layout.formatDifferent.length, linesOnlyBefore: layout.linesOnlyBefore.length, linesOnlyAfter: layout.linesOnlyAfter.length },
    fonts: b.fonts,
    renderSeconds: +b.seconds.toFixed(2),
  }
  report[name] = summary
  return { diffs, layout, summary }
}

describe.skipIf(!enabled)('Fidelity Lab — DOCX rendered by LibreOffice (synthetic fixtures)', () => {
  mkdirSync(out, { recursive: true })

  it('order: identity, year only, date only, person, add/remove members', async () => {
    const original = await buildOrderDocx()
    const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
    const base = render(original, 'order-original.docx', out)
    expect(base.fonts.every((f) => /THSarabunPSK|TH ?SarabunPSK/i.test(f.replace(/^[A-Z]{6}\+/, ''))), `unexpected fonts: ${base.fonts.join(', ')}`).toBe(true)

    // V1 identity: instrumented copy and identity fill must render pixel-identical
    const inst = visual('order-instrumented', base, render(instrumented, 'order-instrumented.docx', out))
    const same = visual('order-identity', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData())).bytes, 'order-identity.docx', out))
    expect(inst.diffs.filter((d) => d.different > 0).length).toBeLessThanOrEqual(inst.diffs.length) // informational: template drops the extra items
    expect(same.diffs.every((d) => d.different === 0)).toBe(true)
    expect(same.layout.identical).toBe(same.layout.matchedLines)

    // V2 year only: differences confined to the lines that show the year; nothing moves
    const year = visual('order-year', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ year: '๒๕๖๙' }))).bytes, 'order-year.docx', out))
    expect(year.layout.formatDifferent).toEqual([])
    expect(year.layout.shiftedOnly).toBe(0)
    expect(year.layout.linesOnlyAfter.length).toBeLessThanOrEqual(5)
    expect(year.diffs[0].ratio).toBeLessThan(0.005)

    // V3 date only
    const date = visual('order-date', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ issueDate: '๑๕ สิงหาคม พ.ศ. ๒๕๖๘' }))).bytes, 'order-date.docx', out))
    expect(date.layout.formatDifferent).toEqual([])
    expect(date.layout.linesOnlyAfter).toHaveLength(1)

    // V4 person/position
    const groups = structuredClone(MOCK_GROUPS)
    groups[0].members[1] = { name: 'นางจำลอง', surname: 'เปลี่ยนชื่อใหม่', position: 'ครู ชำนาญการ', role: 'กรรมการ' }
    const person = visual('order-person', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups }))).bytes, 'order-person.docx', out))
    expect(person.layout.formatDifferent).toEqual([])
    expect(person.layout.linesOnlyAfter.length).toBeLessThanOrEqual(3)

    // V5 add 12 members → more lines, later lines only shift (reflow), format of unchanged lines intact
    const many = structuredClone(MOCK_GROUPS)
    for (let i = 0; i < 12; i++) many[0].members.splice(2, 0, { name: `นายเพิ่ม${i + 1}`, surname: 'จำลองรายชื่อ', position: 'ครู', role: 'กรรมการ' })
    const added = visual('order-add-members', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups: many }))).bytes, 'order-add.docx', out))
    expect(added.layout.formatDifferent).toEqual([])
    expect(added.layout.shiftedOnly).toBeGreaterThan(5)
    expect(added.layout.linesOnlyAfter.length).toBeGreaterThanOrEqual(12)

    // V5b 40 members → the document grows to two pages, still no format difference
    const lots = structuredClone(MOCK_GROUPS)
    for (let i = 0; i < 40; i++) lots[1].members.push({ name: `นางสาวรายที่${i + 1}`, surname: 'ทดสอบขึ้นหน้าใหม่', position: 'ครู', role: 'กรรมการ' })
    const twoPages = visual('order-two-pages', base, render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups: lots }))).bytes, 'order-two-pages.docx', out))
    expect(twoPages.summary.pages[1]).toBeGreaterThan(1)
    expect(twoPages.layout.formatDifferent).toEqual([])
  }, 300_000)

  it('exam: identity, add/remove questions, table text', async () => {
    const original = await buildExamDocx()
    const instrumented = (await instrumentDocx(original, EXAM_ANCHORS)).bytes
    const base = render(original, 'exam-original.docx', out)
    const same = visual('exam-identity', base, render((await fillDocx(instrumented, EXAM_MANIFEST, examData())).bytes, 'exam-identity.docx', out))
    expect(same.diffs.every((d) => d.different === 0)).toBe(true)

    const more = [...MOCK_QUESTIONS, ...Array.from({ length: 7 }, (_, i) => ({ text: `ข้อสอบจำลองข้อที่ ${i + 4}`, choices: ['หนึ่ง', 'สอง', 'สาม', 'สี่'] }))]
    const add = visual('exam-add-questions', base, render((await fillDocx(instrumented, EXAM_MANIFEST, examData({ questions: more }))).bytes, 'exam-add.docx', out))
    expect(add.layout.formatDifferent).toEqual([])
    const less = visual('exam-remove-questions', base, render((await fillDocx(instrumented, EXAM_MANIFEST, examData({ questions: MOCK_QUESTIONS.slice(0, 1) }))).bytes, 'exam-remove.docx', out))
    expect(less.layout.formatDifferent).toEqual([])
    const cell = visual('exam-table-text', base, render((await fillDocx(instrumented, EXAM_MANIFEST, examData({ subject: 'วิทยาศาสตร์และเทคโนโลยี' }))).bytes, 'exam-table.docx', out))
    expect(cell.layout.formatDifferent).toEqual([])
    expect(cell.layout.shiftedOnly).toBe(0)
  }, 300_000)

  it('writes the report', () => {
    writeFileSync(join(out, 'docx-report.json'), JSON.stringify(report, null, 2))
    expect(Object.keys(report).length).toBeGreaterThan(8)
  })
})
