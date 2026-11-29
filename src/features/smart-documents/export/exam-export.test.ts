import { describe, expect, it } from 'vitest'

import type { JsonObject } from '../core/index.ts'
import { examItems } from '../exam/model.ts'
import { variantData } from '../exam/variants.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { EXAM_SAMPLES, SAMPLE_SCHOOL } from '../layouts/testing/samples.ts'
import { EXAM_TEMPLATE } from '../templates/exam-template.ts'
import { buildDocumentDocx, layoutOf, type OutputOptions } from './build-document.ts'

/** a 1×1 PNG */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const version = { fieldSchema: EXAM_TEMPLATE.schema, formatters: EXAM_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: EXAM_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }
const WITH_B: JsonObject = { ...EXAM_SAMPLES.p100, variants: [{ label: 'B', seed: 424242, shuffleQuestions: true, shuffleChoices: true }] }

const docx = async (data: JsonObject, options: OutputOptions = {}) => {
  const { bytes, kind } = await buildDocumentDocx({ data, numeralStyle: 'arabic', status: 'final', title: 'ข้อสอบ' }, version, SAMPLE_SCHOOL, undefined, options)
  expect(kind).toBe('native-layout')
  const pkg = await openPackage(bytes)
  return { pkg, xml: readPart(pkg, 'word/document.xml'), text: readPart(pkg, 'word/document.xml').replace(/<[^>]+>/g, '') }
}

describe('exam export', () => {
  it('the paper carries no answer; the key carries every answer', async () => {
    const paper = await docx(EXAM_SAMPLES.p100)
    expect(paper.text).not.toMatch(/เฉลย|เซลล์|ห้ามเผยแพร่/)
    const key = await docx(EXAM_SAMPLES.p100, { output: 'key' })
    expect(key.text).toContain('เฉลยแบบทดสอบวัดผลกลางภาคเรียน')
    expect(key.text).toContain('เอกสารสำหรับครู — ห้ามเผยแพร่ให้นักเรียน')
    expect(key.text).toContain('ข. น้ำ') // question 1
    expect(key.text).toContain('เซลล์') // fill-in
    expect(key.text).toContain('ถูก') // true/false
    expect(key.text).toContain('แนวคำตอบข้อสอบอัตนัย')
  })

  it('set B is its own paper and its own key, each answer the same choice text as in set A', async () => {
    const b = await docx(WITH_B, { set: 'B' })
    expect(b.text).toContain('แบบทดสอบวัดผลกลางภาคเรียน ชุด B')
    const key = await docx(WITH_B, { set: 'B', output: 'key' })
    expect(key.text).toContain('ตรงกับชุด A')
    // the key of B names, for every question, the same right answer as A does
    const derived = variantData(WITH_B, { label: 'B', seed: 424242, shuffleQuestions: true, shuffleChoices: true }).data
    for (const q of examItems(derived).filter((x) => x.kind === 'choice')) {
      const right = String(((q.item.choices as JsonObject[])[(q.item.answer as number) - 1]).text)
      expect(key.text).toContain(right)
    }
    await expect(docx(WITH_B, { set: 'Z' })).rejects.toThrow('ไม่พบข้อสอบชุด Z')
  })

  it('Letter paper and two columns under a full-width header', async () => {
    const { xml } = await docx({ ...EXAM_SAMPLES.p100, paperSize: 'Letter', columns: 2 })
    expect(xml).toContain('w:w="12240" w:h="15840"')
    expect(xml).toMatch(/<w:type w:val="continuous"\/>/)
    expect(xml).toMatch(/<w:cols [^>]*w:num="2"/)
    const layout = layoutOf({ data: { ...EXAM_SAMPLES.p100, columns: 2 }, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
    expect(layout.columns?.count).toBe(2)
    // the header and the instructions stay full width
    expect(layout.blocks.slice(0, layout.columns!.fromBlock).some((b) => b.kind === 'table')).toBe(true)
  })

  it('a question picture is embedded as PNG and shown in its column', async () => {
    const data = JSON.parse(JSON.stringify(EXAM_SAMPLES.p100)) as JsonObject
    ;((data.parts as JsonObject[])[0].items as JsonObject[])[0].image = { name: 'graph.png', mime: 'image/png', data: PNG }
    const { pkg, xml } = await docx(data)
    expect(pkg.order.some((name) => /^word\/media\/.+\.png$/.test(name))).toBe(true)
    expect(xml).toContain('<w:drawing>')
  })

  it('a WebP picture is not written into the file (Word may not show it)', async () => {
    const data = JSON.parse(JSON.stringify(EXAM_SAMPLES.p100)) as JsonObject
    ;((data.parts as JsonObject[])[0].items as JsonObject[])[0].image = { name: 'x.webp', mime: 'image/webp', data: 'UklGRhIAAABXRUJQVlA4TAYAAAAvAAAAAAA=' }
    const { pkg } = await docx(data)
    expect(pkg.order.some((name) => name.startsWith('word/media/'))).toBe(false)
  })

  it('school layout: a real Word table per page, two cells in one row, bold questions, normal choices', async () => {
    const data = { ...EXAM_SAMPLES.p100, examLayout: 'school-table' }
    const layout = layoutOf({ data, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
    const tables = layout.blocks.filter((b): b is Extract<typeof b, { kind: 'table' }> => b.kind === 'table').slice(1) // the first is the header facts
    expect(tables.length).toBeGreaterThan(0)
    for (const tbl of tables) {
      expect(tbl.rows).toHaveLength(1)
      expect(tbl.rows[0].cells).toHaveLength(2)
      expect(tbl.border).toBe('grid')
      expect(tbl.widthsCm[0]).toBeCloseTo(tbl.widthsCm[1], 5)
    }
    // pages are separated by a page break, never by a table running on
    expect(layout.blocks.filter((b) => b.kind === 'page-break')).toHaveLength(tables.length - 1)
    const firstCell = tables[0].rows[0].cells[0].blocks.filter((b) => b.kind === 'paragraph') as Extract<(typeof tables)[number]['rows'][number]['cells'][number]['blocks'][number], { kind: 'paragraph' }>[]
    const question = firstCell.find((p) => p.runs.some((r) => r.text.includes('ข้อใดเป็นสารประกอบ')))!
    const choice = firstCell.find((p) => p.runs.some((r) => r.text === 'ออกซิเจน'))!
    expect(question.runs.filter((r) => !r.blank).every((r) => r.bold)).toBe(true)
    expect(choice.runs.some((r) => r.bold)).toBe(false)
    const { xml } = await docx(data)
    expect(xml).toContain('<w:insideV w:val="single"')
  })

  it('school layout: borders off, and the column split from the settings', async () => {
    const layout = layoutOf({ data: { ...EXAM_SAMPLES.p100, examLayout: 'school-table', tableBorders: false, leftColumnPercent: 60 }, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
    const tbl = layout.blocks.filter((b) => b.kind === 'table')[1] as Extract<(typeof layout.blocks)[number], { kind: 'table' }>
    expect(tbl.border).toBe('open')
    expect(tbl.widthsCm[0] / (tbl.widthsCm[0] + tbl.widthsCm[1])).toBeCloseTo(0.6, 5)
  })

  it('layout options: single column and newspaper columns still available', () => {
    const single = layoutOf({ data: { ...EXAM_SAMPLES.p100, examLayout: 'single' }, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
    expect(single.columns).toBeUndefined()
    expect(single.blocks.some((b) => b.kind === 'page-break')).toBe(false)
    const columns = layoutOf({ data: { ...EXAM_SAMPLES.p100, examLayout: 'columns' }, numeralStyle: 'arabic', status: 'final' }, version, SAMPLE_SCHOOL)!
    expect(columns.columns?.count).toBe(2)
  })

  it('school layout: a question number and its question start the same line — one paragraph, joined, no tab, 0 pt before', async () => {
    const long = 'ปัจจัยทางภูมิศาสตร์ใดมีความสำคัญต่อการกำเนิดอารยธรรมอียิปต์โบราณมากที่สุดเมื่อพิจารณาจากหลักฐานทางโบราณคดีและเอกสารร่วมสมัย'
    const data = JSON.parse(JSON.stringify(EXAM_SAMPLES.p100)) as JsonObject
    ;((data.parts as JsonObject[])[0].items as JsonObject[])[0].text = long
    const { xml, pkg } = await docx({ ...data, examLayout: 'school-table' })
    expect(readPart(pkg, 'word/styles.xml')).toMatch(/w:styleId="ClassNNormal".*?<w:spacing w:after="0" w:before="0" w:line="240" w:lineRule="auto"\/>/s)
    const paragraphs: string[] = xml.match(/<w:p>.*?<\/w:p>|<w:p [^>]*>.*?<\/w:p>/g) ?? []
    const question = paragraphs.find((p) => p.includes(long))!
    // the number is in the same paragraph as the question, bold, followed by a no-break space (never a tab or a separate paragraph)
    expect(question).toMatch(/<w:b\/>.*<w:t xml:space="preserve">1\. <\/w:t>.*<w:b\/>/s)
    expect(question).not.toContain('<w:tab/>')
    // 0 pt before and after: the paragraph style's own spacing, not overridden
    expect(question).not.toMatch(/w:before="[1-9]|w:after="[1-9]/)
    expect(question).toMatch(/<w:ind w:left="340" w:hanging="340"\/>/)
    expect(paragraphs.some((p) => /<w:t[^>]*>1\.\s*<\/w:t><\/w:r><\/w:p>/.test(p))).toBe(false) // never a number alone in a paragraph
    // choices: normal weight, the same hanging indent, no empty paragraph between them
    const choice = paragraphs.find((p) => p.includes('>ออกซิเจน<'))!
    expect(choice).not.toContain('<w:b/>')
    expect(choice).toMatch(/<w:ind w:left="340" w:hanging="340"\/>/)
    const i = paragraphs.indexOf(choice)
    expect(paragraphs.slice(i, i + 4).every((p) => /<w:t[^>]*>[ก-ง]\. <\/w:t>/.test(p))).toBe(true)
    // every no-break space in the paper joins a label to its text, nothing else
    const joins = (xml.match(/ /g) ?? []).length
    const labels = (xml.match(/(?:[0-9]+[.)]|[ก-ฮ]\.) /g) ?? []).length
    expect(joins).toBe(labels)
  })
})
