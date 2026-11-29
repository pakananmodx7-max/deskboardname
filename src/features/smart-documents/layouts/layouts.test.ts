import { describe, expect, it } from 'vitest'

import type { FieldSchema, JsonObject } from '../core/index.ts'
import { exportLayoutDocx, STYLE_IDS } from '../export/layout-docx.ts'
import { buildDocumentDocx, layoutOf } from '../export/build-document.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { BUILT_IN_TEMPLATES, builtInTemplate } from '../templates/built-in.ts'
import { resolveParagraph, type Block, type LayoutDocument, type ParagraphBlock } from './model.ts'
import { layoutKeyOf, NATIVE_LAYOUTS, nativeLayoutFor } from './registry.ts'
import { OFFICIAL_STYLE, resolveStyle } from './style.ts'
import { EXAM_SAMPLES, LESSON_SAMPLES, LETTER_SAMPLES, MEMO_SAMPLES, ORDER_SAMPLES, SAMPLE_SCHOOL } from './testing/samples.ts'
import { keepTailTogether, visibleText } from './typography.ts'

/**
 * Native Document Layouts (ADR-0020). Invented data only. These tests pin
 * what a page must and must not contain; how it LOOKS is checked by
 * rendering (npm run layout:lab), not here.
 */

const SAMPLES = { order: ORDER_SAMPLES, memo: MEMO_SAMPLES, letter: LETTER_SAMPLES, exam: EXAM_SAMPLES, lesson_plan: LESSON_SAMPLES } as const
type Level = 'p10' | 'p50' | 'p100'

const build = (key: keyof typeof SAMPLES, data: JsonObject, schema?: FieldSchema): LayoutDocument => {
  const template = builtInTemplate(key)!
  return NATIVE_LAYOUTS[layoutKeyOf(template.schema)!].build({ data, schema: schema ?? template.schema, formatters: template.formatters, numeralStyle: 'thai', school: SAMPLE_SCHOOL, status: 'draft' })
}
const paragraphs = (blocks: Block[]): ParagraphBlock[] =>
  blocks.flatMap((b) => (b.kind === 'paragraph' ? [b] : b.kind === 'table' ? b.rows.flatMap((r) => r.cells.flatMap((c) => c.blocks.filter((x): x is ParagraphBlock => x.kind === 'paragraph'))) : []))
const lines = (doc: LayoutDocument): string[] => paragraphs(doc.blocks).map((p) => visibleText(p.runs.map((r) => r.text).join('')))
const text = (doc: LayoutDocument) => lines(doc).join('\n')
/** no-break space, zero-width space / non-joiner / joiner, word joiner, BOM, soft hyphen */
const INVISIBLE = ['\u00A0', '\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF', '\u00AD']
/** an exam joins a label ("๑." "ก." "๑)") to its text with a no-break space (layouts/exam.ts LABEL_JOIN) — the one place it is allowed */
const withoutLabelJoins = (value: string) => value.replace(/([0-9๐-๙]+[.)]|[ก-ฮ]\.)\u00A0/g, '$1 ')
const invisibleIn = (value: string) => INVISIBLE.filter((ch) => value.includes(ch)).map((ch) => `U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)

/** every title that appears anywhere in a schema */
function titles(schema: FieldSchema, out: string[] = []): string[] {
  if (schema.title) out.push(schema.title)
  Object.values(schema.properties ?? {}).forEach((child) => titles(child, out))
  if (schema.items) titles(schema.items, out)
  return out
}

describe('every built-in document type has its own layout', () => {
  it('names a layout in its schema and resolves it', () => {
    expect(BUILT_IN_TEMPLATES.map((t) => [t.key, layoutKeyOf(t.schema)])).toEqual([
      ['order', 'official-order'], ['memo', 'memo'], ['letter', 'official-letter'], ['exam', 'exam'], ['lesson_plan', 'lesson-plan'],
    ])
    for (const t of BUILT_IN_TEMPLATES) expect(nativeLayoutFor({ fieldSchema: t.schema, renderStrategy: 'native' })).not.toBeNull()
  })

  it('a template without a layout has none (it is exported as a field listing and labelled so)', () => {
    expect(nativeLayoutFor({ fieldSchema: { type: 'object', properties: {} }, renderStrategy: 'native' })).toBeNull()
    expect(layoutOf({ data: {}, numeralStyle: 'thai', status: 'draft' }, { fieldSchema: { type: 'object', properties: {} }, formatters: {}, renderStrategy: 'native' }, SAMPLE_SCHOOL)).toBeNull()
  })
})

describe('official order — the page is right from the first keystroke', () => {
  it('10 %: emblem, school, numbered blanks, the composed opening, the signer — and no field title as a heading', () => {
    const doc = build('order', ORDER_SAMPLES.p10)
    expect(doc.blocks[0]).toMatchObject({ kind: 'image', asset: 'garuda', heightCm: 3, align: 'center' })
    const all = lines(doc)
    expect(all[0]).toBe('คำสั่งโรงเรียนตัวอย่างวิทยา')
    expect(all[1]).toMatch(/^ที่ \.+\/๒๕๖๙$/)
    expect(all[2]).toMatch(/^เรื่อง แต่งตั้งคณะกรรมการ\.+$/)
    expect(text(doc)).toContain('ด้วยโรงเรียนตัวอย่างวิทยา กำหนดจัดกิจกรรม')
    expect(text(doc)).toContain('จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้')
    // a paragraph that still has a gap is not justified (a gap is unbreakable and would stretch the line)
    const withGap = paragraphs(doc.blocks).find((p) => p.role === 'body' && p.runs.some((r) => r.blank))!
    expect(resolveParagraph(withGap, doc.style).align).toBe('left')
    expect(text(doc)).toMatch(/สั่ง ณ วันที่ \.+ เดือน \.+ พ\.ศ\. ๒๕๖๙/)
    expect(all.at(-2)).toBe('(นายสมมติ ใจดี)')
    expect(all.at(-1)).toBe('ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')
    // what is missing is listed, so the form can point at it
    expect(doc.blanks).toEqual(expect.arrayContaining(['เลขที่คำสั่ง', 'เรื่อง', 'ชื่อกิจกรรม', 'วัตถุประสงค์', 'คณะกรรมการ', 'วันที่ออกคำสั่ง']))
    // form labels that are NOT part of an order never reach the page
    for (const label of ['ชื่อกิจกรรม', 'วัตถุประสงค์', 'ผู้ได้รับแต่งตั้ง', 'ชื่อฝ่าย', 'หน้าที่ของฝ่าย', 'ผู้ลงนาม', 'เลขที่คำสั่ง', 'ข้อความปิดท้าย', 'บทบาทในคณะกรรมการ']) {
      expect(all.some((line) => line.trim() === label || line.startsWith(`${label} `) || line.startsWith(`${label}:`)), label).toBe(false)
    }
  })

  it('50 % keeps the same skeleton and fills what is known', () => {
    const doc = build('order', ORDER_SAMPLES.p50)
    const all = lines(doc)
    expect(all[1]).toBe('ที่ ๘๘/๒๕๖๙')
    expect(all[2]).toBe('เรื่อง แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันวิทยาศาสตร์')
    expect(text(doc)).toContain('๑. คณะกรรมการอำนวยการ')
    expect(text(doc)).toContain('๑.๑ นายสมมติ')
    // the second member has no role yet: a gap in the role column, not a missing row
    expect(doc.blanks).toEqual(expect.arrayContaining(['บทบาทในคณะกรรมการ', 'หน้าที่ของฝ่าย', 'วันที่ออกคำสั่ง']))
    expect(doc.blanks).not.toContain('เรื่อง')
  })

  it('100 %: names in aligned columns, position and standing from the directory, sub-committees numbered n.n.n', () => {
    const doc = build('order', ORDER_SAMPLES.p100)
    const member = doc.blocks.find((b) => b.kind === 'table')!
    expect(member.kind === 'table' && member.border).toBe('none')
    expect(member.kind === 'table' && member.widthsCm).toHaveLength(4)
    const all = text(doc)
    expect(all).toContain('๑.๓ นางจำลอง')
    expect(all).toContain('ครูชำนาญการพิเศษ')
    expect(all).toContain('๒.๑ ฝ่ายสถานที่และโสตทัศนูปกรณ์')
    expect(all).toContain('๒.๑.๒ นางจำลอง')
    expect(all).toContain('สั่ง ณ วันที่ ๓ สิงหาคม พ.ศ. ๒๕๖๙')
    expect(all).toContain('โดยมีวัตถุประสงค์ ดังนี้')
    expect(doc.blanks).toEqual([])
  })

  it('the position column and the คศ. / วิทยฐานะ are two separate switches of the document', () => {
    const both = text(build('order', ORDER_SAMPLES.p100))
    expect(both).toContain('ครูชำนาญการพิเศษ')
    expect(both).toContain('ครู คศ.1')
    // position only: the standing and the grade disappear, the column stays
    const positionOnly = build('order', { ...ORDER_SAMPLES.p100, showStanding: false })
    expect(text(positionOnly)).not.toMatch(/ชำนาญการ|คศ\./)
    expect(lines(positionOnly)).toContain('ครู')
    expect(positionOnly.blocks.find((b) => b.kind === 'table')).toMatchObject({ widthsCm: { length: 4 } })
    // standing only
    const standingOnly = text(build('order', { ...ORDER_SAMPLES.p100, showPositions: false }))
    expect(standingOnly).toContain('ชำนาญการพิเศษ')
    expect(standingOnly).not.toContain('ผู้อำนวยการโรงเรียน\n')
    // neither: three columns, like the school's own orders
    const none = build('order', { ...ORDER_SAMPLES.p100, showPositions: false, showStanding: false })
    const member = none.blocks.find((b) => b.kind === 'table')!
    expect(member.kind === 'table' && member.widthsCm).toHaveLength(3)
    expect(text(none)).not.toMatch(/ชำนาญการ|คศ\./)
  })

  it('the widths of the name-list columns are a template setting', () => {
    const template = builtInTemplate('order')!
    const widths = (schema?: FieldSchema) => {
      const table = build('order', ORDER_SAMPLES.p100, schema).blocks.find((b) => b.kind === 'table')!
      return table.kind === 'table' ? table.widthsCm : []
    }
    const standard = widths()
    const custom = widths({ ...template.schema, 'x-style': { memberColumns: [3, 2, 2, 3] } })
    expect(custom[0] / custom[2]).toBeCloseTo(1.5)
    expect(custom.reduce((a, w) => a + w, 0)).toBeCloseTo(standard.reduce((a, w) => a + w, 0))
    // a setting that would crush a column is ignored
    expect(widths({ ...template.schema, 'x-style': { memberColumns: [10, 0.1, 1, 1] } })).toEqual(standard)
    expect(widths({ ...template.schema, 'x-style': { memberColumns: 'wide' } })).toEqual(standard)
  })

  it('the opening is built from separate parts: rationale, activity + date + place, objectives, optional legal basis', () => {
    const all = text(build('order', ORDER_SAMPLES.p100))
    // 1. the rationale, exactly as written
    expect(all).toContain('ด้วยวิทยาศาสตร์และเทคโนโลยีเป็นพื้นฐานสำคัญ')
    // 2. then the activity sentence, introduced by "ในการนี้" because a rationale precedes it
    expect(all).toContain('ในการนี้ โรงเรียนตัวอย่างวิทยา กำหนดจัดกิจกรรมสัปดาห์วิทยาศาสตร์แห่งชาติ')
    expect(all).toContain('ณ หอประชุมโรงเรียนตัวอย่างวิทยา')
    expect(all).toContain('โดยมีวัตถุประสงค์ ดังนี้')
    // 3. no legal basis was entered, so none is printed
    expect(all).toContain('เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้')
  })

  it('a legal basis is printed only when the user wrote one — the system never supplies a law', () => {
    const basis = 'อาศัยอำนาจตามระเบียบของโรงเรียนตัวอย่างวิทยา ว่าด้วยการจัดกิจกรรม ข้อ 5'
    expect(text(build('order', { ...ORDER_SAMPLES.p100, legalBasis: basis }))).toContain(`เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย ${basis} จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้`)
    // no template, sample or default of any order carries an Act, a section number or curriculum policy wording
    const template = builtInTemplate('order')!
    const defaults = JSON.stringify([template.sample, Object.values(template.schema.properties ?? {}).map((p) => p.default ?? null)])
    for (const level of ['p10', 'p50', 'p100'] as Level[]) {
      expect(`${text(build('order', ORDER_SAMPLES[level]))}${defaults}`).not.toMatch(/พระราชบัญญัติ|มาตรา|อาศัยอำนาจ|หลักสูตรแกนกลาง/)
    }
    expect(template.schema.properties!.legalBasis.default).toBeUndefined()
    expect(template.schema.properties!.rationale.default).toBeUndefined()
  })

  it('without a rationale the order opens with the activity itself; with only a rationale no activity sentence is forced', () => {
    const noRationale = text(build('order', { ...ORDER_SAMPLES.p100, rationale: '' }))
    expect(noRationale).toContain('ด้วยโรงเรียนตัวอย่างวิทยา กำหนดจัดกิจกรรมสัปดาห์วิทยาศาสตร์แห่งชาติ')
    expect(noRationale).not.toContain('ในการนี้')
    const onlyRationale = build('order', { ...ORDER_SAMPLES.p10, rationale: 'ตามที่โรงเรียนได้รับมอบหมายให้ดำเนินงานตัวอย่าง' })
    expect(text(onlyRationale)).toContain('ตามที่โรงเรียนได้รับมอบหมายให้ดำเนินงานตัวอย่าง')
    expect(text(onlyRationale)).not.toContain('กำหนดจัด')
    expect(onlyRationale.blanks).not.toContain('ชื่อกิจกรรม')
  })

  it('never invents a school: without a profile the name is a gap', () => {
    const template = builtInTemplate('order')!
    const doc = NATIVE_LAYOUTS['official-order'].build({ data: {}, schema: template.schema, formatters: template.formatters, numeralStyle: 'thai', school: { name: null }, status: 'draft' })
    expect(lines(doc)[0]).toMatch(/^คำสั่ง\.+$/)
    expect(doc.blanks).toContain('ชื่อโรงเรียน (School Profile)')
  })
})

describe('memo, official letter, exam and lesson plan each look like themselves', () => {
  it('memo: small emblem beside the title, the three header lines, sign-off chain in boxes', () => {
    const doc = build('memo', MEMO_SAMPLES.p100)
    const head = doc.blocks[0]
    expect(head.kind === 'table' && head.rows[0].cells[0].blocks[0]).toMatchObject({ kind: 'image', asset: 'garuda', heightCm: 1.5 })
    const all = text(doc)
    for (const part of ['บันทึกข้อความ', 'ส่วนราชการ โรงเรียนตัวอย่างวิทยา', 'ที่ วก 12/2569', 'วันที่ ๑ ธันวาคม พ.ศ. ๒๕๖๙', 'เรียน ผู้อำนวยการโรงเรียนตัวอย่างวิทยา', 'จึงเรียนมาเพื่อโปรดทราบ', '(นางสาวสมมติลักษณ์ ตัวอย่างพรรณ์)', 'ตำแหน่ง ครู']) {
      expect(all, part).toContain(part)
    }
    const chain = doc.blocks.at(-1)!
    expect(chain.kind === 'table' && chain.border).toBe('box')
    expect(chain.kind === 'table' && chain.rows).toHaveLength(2)
  })

  it('letter: emblem between the number and the address, labelled lines on tab stops, closing and contact', () => {
    const doc = build('letter', LETTER_SAMPLES.p100)
    const head = doc.blocks[0]
    expect(head.kind === 'table' && head.rows[0].cells[1].blocks[0]).toMatchObject({ kind: 'image', asset: 'garuda', heightCm: 3 })
    const subject = paragraphs(doc.blocks).find((p) => p.runs[0]?.text === 'เรื่อง\t')!
    expect(subject.tabsCm).toEqual([1.5])
    const all = text(doc)
    for (const part of ['ที่ ศธ 04311.49/123', 'โรงเรียนตัวอย่างวิทยา', 'อ้างถึง', 'สิ่งที่ส่งมาด้วย', 'ขอแสดงความนับถือ', '(นายสมมติ ใจดี)', 'ฝ่ายบริหารวิชาการ', 'โทร.']) expect(all, part).toContain(part)
  })

  it('exam: centred header, questions numbered across both parts, the answer key never printed', () => {
    const doc = build('exam', EXAM_SAMPLES.p100)
    const all = text(doc)
    expect(all).toContain('แบบทดสอบวัดผลกลางภาคเรียน')
    expect(all).toContain('ตอนที่ ๑ ปรนัย')
    // the passage is printed above its first question, with the range of questions it serves
    expect(all).toContain('อ่านข้อความต่อไปนี้ แล้วตอบคำถาม (ใช้ตอบคำถามข้อ ๓–๔)')
    expect(all).toContain('๓. ธาตุประกอบด้วยอะตอมกี่ชนิด')
    expect(all).toContain('๘. จงอธิบายความแตกต่างระหว่างธาตุและสารประกอบ')
    expect(all).toContain('ก. ออกซิเจน')
    // count and full score are computed from the questions, and the instruction tokens are filled
    expect(all).toContain('๘ ข้อ · คะแนนเต็ม ๑๔')
    expect(all).toContain('ข้อสอบมีทั้งหมด ๘ ข้อ คะแนนเต็ม ๑๔ คะแนน')
    // nothing of the key reaches the paper
    expect(all).not.toMatch(/เฉลย|เซลล์|ตัวอย่างละ 1 คะแนน/)
    expect(doc.pageNumbers).toBe(true)
  })

  it('lesson plan: sections renumber when optional ones are switched off, and no code is invented', () => {
    const on = text(build('lesson_plan', LESSON_SAMPLES.p100))
    expect(on).toContain('๗. การบูรณาการหลักสูตรท้องถิ่น (ข้อมูลฉบับร่าง)')
    expect(on).toContain('๘. กระบวนการจัดการเรียนรู้')
    const off = text(build('lesson_plan', { ...LESSON_SAMPLES.p100, local: null }))
    expect(off).not.toContain('หลักสูตรท้องถิ่น')
    expect(off).toContain('๗. กระบวนการจัดการเรียนรู้')
    // with nothing entered there is no standard or indicator code anywhere on the page
    const empty = text(build('lesson_plan', LESSON_SAMPLES.p10))
    expect(empty).not.toMatch(/[ก-ฮ] \d\.\d|ม\.\d\/\d/)
  })

  it.each(Object.keys(SAMPLES) as (keyof typeof SAMPLES)[])('%s: 10 %%, 50 %% and 100 %% all produce a page; fewer blanks as the form fills up', (key) => {
    const blanks = (['p10', 'p50', 'p100'] as Level[]).map((level) => {
      const doc = build(key, SAMPLES[key][level])
      // blocks inside table cells count too (an exam's questions sit in its two-column table)
      const count = (blocks: Block[]): number => blocks.reduce((n, x) => n + 1 + (x.kind === 'table' ? x.rows.reduce((m, rw) => m + rw.cells.reduce((k, c) => k + count(c.blocks), 0), 0) : 0), 0)
      expect(count(doc.blocks)).toBeGreaterThan(5)
      return doc.blanks.length
    })
    expect(blanks[0]).toBeGreaterThan(blanks[2])
    expect(blanks[1]).toBeGreaterThanOrEqual(blanks[2])
  })

  it.each(Object.keys(SAMPLES) as (keyof typeof SAMPLES)[])('%s: positions are never made with runs of spaces or empty paragraphs', (key) => {
    for (const level of ['p10', 'p50', 'p100'] as Level[]) {
      const doc = build(key, SAMPLES[key][level])
      for (const block of doc.blocks) if (block.kind === 'paragraph') expect(block.runs.some((r) => r.text !== ''), 'no empty paragraph used as a spacer (a ruled line is a border, not an Enter)').toBe(block.ruleBelow ? block.runs.some((r) => r.text !== '') : true)
      for (const line of lines(doc)) expect(line, line).not.toMatch(/ {2,}/)
    }
  })

  it('the titles of form fields that are not part of the document never become headings (all five types)', () => {
    // headings a real document of that type does carry
    const real = new Set(['เรื่อง', 'เรียน', 'ที่', 'วันที่', 'ส่วนราชการ', 'อ้างถึง', 'สิ่งที่ส่งมาด้วย', 'คำชี้แจง', 'รายวิชา', 'รหัสวิชา', 'ระดับชั้น', 'ปีการศึกษา', 'ผู้สอน', 'หน่วยการเรียนรู้', 'กลุ่มสาระการเรียนรู้', 'ภาคเรียนที่', 'มาตรฐานการเรียนรู้', 'ตัวชี้วัด / ผลการเรียนรู้', 'สาระสำคัญ', 'สาระการเรียนรู้', 'ด้านความรู้ (K)', 'ด้านทักษะและกระบวนการ (P)', 'ด้านคุณลักษณะและเจตคติ (A)', 'จุดประสงค์', 'วิธีวัด', 'เครื่องมือ', 'เกณฑ์การผ่าน', 'ประเด็น', 'คุณลักษณะอันพึงประสงค์', 'สมรรถนะสำคัญของผู้เรียน', 'สื่อและแหล่งเรียนรู้', 'การวัดและประเมินผล', 'เกณฑ์การให้คะแนน (Rubric)', 'บันทึกหลังการสอน', 'รูปแบบการสอน', 'อาชีพที่เชื่อมโยง', 'หัวข้อท้องถิ่น', 'แหล่งเรียนรู้ในชุมชน', 'ดีมาก (4)', 'รายการประเมิน', 'รายชื่อนักเรียน', 'คะแนนรวม', 'ระดับคุณภาพ', 'เกณฑ์การวัด', 'สมรรถนะท้องถิ่น', 'พฤติกรรมบ่งชี้', 'ตัวชี้วัดการประเมิน', 'ใบงาน', 'ใบความรู้', 'เอกสารแนบ', 'ดี (3)', 'พอใช้ (2)', 'ปรับปรุง (1)'])
    for (const key of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) {
      const template = builtInTemplate(key)!
      const page = lines(build(key, SAMPLES[key].p100)).map((l) => l.trim())
      // the labels of the fields; the root title is the document type's own name
      for (const title of Object.values(template.schema.properties ?? {}).flatMap((child) => titles(child))) {
        if (real.has(title)) continue
        expect(page.includes(title), `${key}: "${title}" is a form label, not part of the document`).toBe(false)
      }
    }
  })
})

describe('Default Style of official documents, and the template\'s own settings', () => {
  it('TH SarabunPSK 16 pt, line spacing 1.0, 0 pt around paragraphs, 2.5 cm first line, A4 margins 3/2/1.5/2', () => {
    expect(OFFICIAL_STYLE).toMatchObject({ fontFamily: 'TH SarabunPSK', fontSizePt: 16, lineSpacing: 1, paragraphBeforePt: 0, paragraphAfterPt: 0, firstLineCm: 2.5, justify: 'both', orphanControl: false, marginsCm: { top: 1.5, right: 2, bottom: 2, left: 3 } })
    const doc = build('order', ORDER_SAMPLES.p100)
    expect(doc.style).toEqual(OFFICIAL_STYLE)
    expect(doc.page.marginsCm).toEqual(OFFICIAL_STYLE.marginsCm)
  })

  it('"x-style" in the template changes spacing, indent and margins without touching code', () => {
    const template = builtInTemplate('order')!
    const schema: FieldSchema = { ...template.schema, 'x-style': { lineSpacing: 1.15, paragraphAfterPt: 6, firstLineCm: 2, marginsCm: { left: 2.5 }, orphanControl: false } }
    const doc = build('order', ORDER_SAMPLES.p100, schema)
    expect(doc.style).toMatchObject({ lineSpacing: 1.15, paragraphAfterPt: 6, firstLineCm: 2, orphanControl: false, fontSizePt: 16 })
    expect(doc.page.marginsCm).toEqual({ top: 1.5, right: 2, bottom: 2, left: 2.5 })
  })

  it('a bad setting can never make an unprintable page: values are clamped, nonsense falls back', () => {
    const style = resolveStyle({ type: 'object', 'x-style': { lineSpacing: 99, fontSizePt: 'huge', marginsCm: { left: -3, top: 40 }, firstLineCm: null } })
    expect(style.lineSpacing).toBe(3)
    expect(style.fontSizePt).toBe(16)
    expect(style.marginsCm).toMatchObject({ left: 0.5, top: 6 })
    expect(style.firstLineCm).toBe(2.5)
  })
})

describe('orphan control: a short last word is never alone on a line', () => {
  const sentence = 'เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้'

  it('ties the tail together with no-break marks and changes nothing a reader can see', () => {
    const glued = keepTailTogether(sentence)
    expect(visibleText(glued)).toBe(sentence)
    expect(glued).toContain('\u00A0')
    expect(glued).toContain('\u2060')
    // the head of the paragraph is untouched, so normal line breaking still applies there
    expect(glued.startsWith('เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้ง')).toBe(true)
  })

  it('never separates a consonant from its vowel or tone mark', () => {
    const glued = keepTailTogether('การจัดกิจกรรมให้เป็นไปด้วยความเรียบร้อยและบรรลุตามวัตถุประสงค์ที่กำหนดไว้ทุกประการนั้นน้ำใจ')
    expect(glued).not.toMatch(/(?:\u200D|\u2060)[\u0E31\u0E33-\u0E3A\u0E47-\u0E4E]/)
  })

  it('is OFF by default — a new document carries no invisible character — and a template may opt in', async () => {
    const template = builtInTemplate('order')!
    const raw = (schema: FieldSchema) => paragraphs(NATIVE_LAYOUTS['official-order'].build({ data: ORDER_SAMPLES.p100, schema, formatters: template.formatters, numeralStyle: 'thai', school: SAMPLE_SCHOOL, status: 'final' }).blocks).map((p) => p.runs.map((r) => r.text).join('')).join('\n')
    expect(OFFICIAL_STYLE.orphanControl).toBe(false)
    expect(invisibleIn(raw(template.schema))).toEqual([])
    expect(raw({ ...template.schema, 'x-style': { orphanControl: true } })).toContain('\u2060')
    // and the Word file of every type is free of them, so search, copy and editing in Word behave normally
    for (const key of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) {
      const pkg = await openPackage(await exportLayoutDocx(build(key, SAMPLES[key].p100)))
      expect(invisibleIn(withoutLabelJoins(readPart(pkg, 'word/document.xml'))), key).toEqual([])
    }
  })
})

describe('the Word file', () => {
  const xmlOf = async (doc: LayoutDocument) => {
    const pkg = await openPackage(await exportLayoutDocx(doc))
    return { document: readPart(pkg, 'word/document.xml'), styles: readPart(pkg, 'word/styles.xml'), parts: [...pkg.parts.keys()] }
  }

  it('A4, the layout margins, the emblem embedded once, TH SarabunPSK 16 pt', async () => {
    const { document, parts } = await xmlOf(build('order', ORDER_SAMPLES.p100))
    expect(document).toContain('w:w="11906" w:h="16838"')
    expect(document).toMatch(/w:pgMar w:top="851" w:right="1134" w:bottom="1134" w:left="1701"/)
    expect(parts.filter((p) => p.startsWith('word/media/'))).toHaveLength(1)
    expect(document).toContain('w:ascii="TH SarabunPSK"')
    expect(document).toContain('<w:sz w:val="32"/>')
  })

  it('named paragraph styles carry the spacing and the indent; paragraphs only carry their exceptions', async () => {
    const { document, styles } = await xmlOf(build('order', ORDER_SAMPLES.p100))
    for (const id of Object.values(STYLE_IDS)) expect(styles).toContain(`w:styleId="${id}"`)
    const bodyStyle = styles.slice(styles.indexOf(`w:styleId="${STYLE_IDS.body}"`))
    expect(bodyStyle).toMatch(/w:firstLine="1418"/) // 2.5 cm
    // body text is Justify; Thai Distributed (which spreads the LETTERS of a line apart in Word) is not used
    expect(bodyStyle).toMatch(/<w:jc w:val="both"\/>/)
    expect(styles).toMatch(/<w:pPrDefault><w:pPr><w:spacing w:after="0" w:before="0" w:line="240" w:lineRule="auto"\/>/)
    expect(document).toContain(`<w:pStyle w:val="${STYLE_IDS.body}"/>`)
    // a body paragraph with no exception repeats nothing: just its style
    expect(document).toMatch(new RegExp(`<w:pPr><w:pStyle w:val="${STYLE_IDS.body}"/></w:pPr>`))
  })

  it('no empty paragraph and no run of spaces is used to place the signature or anything else', async () => {
    for (const key of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) {
      const { document } = await xmlOf(build(key, SAMPLES[key].p100))
      expect(document, key).not.toMatch(/<w:t[^>]*> {2,}/)
      expect(document, key).not.toMatch(/ {3,}</)
    }
    const { document } = await xmlOf(build('order', ORDER_SAMPLES.p100))
    // the room for the signature is paragraph spacing (54 pt = 1080 twentieths)
    expect(document).toContain('w:before="1080"')
  })

  it('tab stops are real tab stops', async () => {
    const { document } = await xmlOf(build('letter', LETTER_SAMPLES.p100))
    expect(document).toMatch(/<w:tabs><w:tab w:val="left" w:pos="851"\/><\/w:tabs>/)
    expect(document).toContain('<w:tab/>')
  })

  it('text is tagged as Thai, so Word breaks lines with its Thai dictionary (standard OOXML, nothing inserted)', async () => {
    const { styles } = await xmlOf(build('order', ORDER_SAMPLES.p100))
    expect(styles).toMatch(/<w:lang [^>]*w:bidi="th-TH"/)
  })

  it('Word typography: no Thai Distributed, no character spacing or scaling, no manual line break, no invisible character (all five types)', async () => {
    for (const key of Object.keys(SAMPLES) as (keyof typeof SAMPLES)[]) {
      for (const level of ['p10', 'p50', 'p100'] as Level[]) {
        const { document, styles } = await xmlOf(build(key, SAMPLES[key][level]))
        const where = `${key} ${level}`
        expect(`${document}${styles}`, where).not.toMatch(/w:val="(thaiDistribute|distribute|lowKashida|mediumKashida|highKashida)"/)
        // a manual line break never; a page break (between the school's exam tables) is not one
        expect(document.replace(/<w:br w:type="page"\/>/g, ''), where).not.toContain('<w:br')
        expect(invisibleIn(withoutLabelJoins(document)), where).toEqual([])
        // inside run properties: no expanded/condensed spacing, no scaling, no fit-text, no kerning override
        for (const rPr of document.match(/<w:rPr>.*?<\/w:rPr>/g) ?? []) expect(rPr, where).not.toMatch(/<w:spacing|<w:w |<w:fitText|<w:kern|<w:position/)
        // every alignment in the file is one of: left, center, right, both
        for (const [, value] of `${document}${styles}`.matchAll(/<w:jc w:val="(\w+)"/g)) expect(['left', 'center', 'right', 'both'], where).toContain(value)
      }
    }
    // the defaults: scale 100 % written out, and no character spacing element anywhere (= Normal)
    const { styles } = await xmlOf(build('order', ORDER_SAMPLES.p100))
    const defaults = styles.slice(styles.indexOf('<w:rPrDefault>'), styles.indexOf('</w:rPrDefault>'))
    expect(defaults).toContain('<w:w w:val="100"/>')
    expect(defaults).not.toContain('<w:spacing')
    for (const rPr of styles.match(/<w:rPr>.*?<\/w:rPr>/g) ?? []) expect(rPr).not.toMatch(/<w:spacing|<w:fitText|<w:kern/)
  })

  it('short and long Thai paragraphs are plain justified text: one run each, the text exactly as written', async () => {
    const template = builtInTemplate('order')!
    const short = 'เพื่อให้เป็นไปด้วยความเรียบร้อย'
    const long = 'ด้วยวิทยาศาสตร์และเทคโนโลยีเป็นพื้นฐานสำคัญของการพัฒนาผู้เรียน '.repeat(12).trim()
    for (const rationale of [short, long]) {
      const { document } = await xmlOf(build('order', { ...ORDER_SAMPLES.p100, rationale }, template.schema))
      expect(document).toContain(`<w:pPr><w:pStyle w:val="${STYLE_IDS.body}"/></w:pPr><w:r><w:rPr>`)
      expect(document).toContain(`>${rationale}</w:t>`)
    }
  })

  it('Thai Distributed remains available, but only when a template asks for it', async () => {
    const template = builtInTemplate('order')!
    const { styles } = await xmlOf(build('order', ORDER_SAMPLES.p100, { ...template.schema, 'x-style': { justify: 'thai-distribute' } }))
    expect(styles).toContain('<w:jc w:val="thaiDistribute"/>')
  })

  it('the template settings reach the file', async () => {
    const template = builtInTemplate('order')!
    const { document, styles } = await xmlOf(build('order', ORDER_SAMPLES.p100, { ...template.schema, 'x-style': { lineSpacing: 1.5, marginsCm: { left: 2.5 } } }))
    expect(styles).toContain('w:line="360"')
    expect(document).toContain('w:left="1418"')
  })

  it('buildDocumentDocx uses the native layout for a built-in type and says which kind it produced', async () => {
    const template = builtInTemplate('memo')!
    const version = { fieldSchema: template.schema, formatters: template.formatters, renderStrategy: 'native' as const, repeatableBlocks: [], mappings: [], sourceFileId: null, instrumentedFileId: null }
    const built = await buildDocumentDocx({ data: MEMO_SAMPLES.p100, numeralStyle: 'thai', status: 'final', title: 'บันทึก' }, version, SAMPLE_SCHOOL)
    expect(built.kind).toBe('native-layout')
    expect(readPart(await openPackage(built.bytes), 'word/document.xml')).toContain('บันทึกข้อความ')
    const generic = await buildDocumentDocx({ data: {}, numeralStyle: 'thai', status: 'draft', title: 'แบบฟอร์มทั่วไป' }, { ...version, fieldSchema: { type: 'object', properties: {} } }, SAMPLE_SCHOOL)
    expect(generic.kind).toBe('generic')
  })
})
