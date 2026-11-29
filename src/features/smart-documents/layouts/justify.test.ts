import { describe, expect, it } from 'vitest'

import { applyCommands } from '../core/index.ts'
import { markCommand } from '../editor/page-format.ts'
import { exportLayoutDocx } from '../export/layout-docx.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { body, center, gap, p, t } from './helpers.ts'
import { CELL_PADDING_PT, justifies, paragraphMeasure, resolveParagraph, type ParagraphBlock } from './model.ts'
import { NATIVE_LAYOUTS } from './registry.ts'
import { OFFICIAL_STYLE } from './style.ts'
import { ORDER_SAMPLES, SAMPLE_SCHOOL } from './testing/samples.ts'

const LONG = 'ด้วยวิทยาศาสตร์และเทคโนโลยีเป็นพื้นฐานสำคัญ ของการพัฒนาผู้เรียน ให้มีทักษะการคิดวิเคราะห์ และการแก้ปัญหา อย่างเป็นระบบ โรงเรียนจึงเห็นควร จัดกิจกรรมส่งเสริมการเรียนรู้ ทางวิทยาศาสตร์ ให้แก่นักเรียนทุกระดับชั้น อย่างต่อเนื่อง เป็นประจำทุกปี เพื่อให้นักเรียนได้เรียนรู้ จากการลงมือปฏิบัติจริง'
const order = BUILT_IN_TEMPLATES.find((x) => x.key === 'order')!
const build = (data: typeof ORDER_SAMPLES.p100) => NATIVE_LAYOUTS['official-order'].build({ data, schema: order.schema, formatters: order.formatters, numeralStyle: 'arabic', school: SAMPLE_SCHOOL, status: 'final' })
const alignOf = (block: ParagraphBlock) => resolveParagraph(block, OFFICIAL_STYLE).align

describe('one justification rule for the page and the Word file', () => {
  it('a long body paragraph with enough spaces is justified', () => {
    expect(paragraphMeasure(body(LONG), OFFICIAL_STYLE).lines).toBeGreaterThan(2)
    expect(alignOf(body(LONG))).toBe('justify')
  })

  it('a short paragraph, or one still being written, is flush left', () => {
    expect(alignOf(body('ด้วยโรงเรียนกำหนดจัดกิจกรรมวันวิทยาศาสตร์'))).toBe('left')
    expect(alignOf(p('1) วางแผนและจัดกิจกรรมตามกำหนดการ', { align: 'justify', leftCm: 3, hangingCm: 0.75 }))).toBe('left')
    expect(alignOf(body([t('โดยมีวัตถุประสงค์เพื่อ'), gap(34)]))).toBe('left')
  })

  it('a long paragraph with almost no spaces is not justified: one gap would take the whole slack', () => {
    const noSpaces = body(LONG.replace(/\s/g, ''))
    expect(justifies(noSpaces, OFFICIAL_STYLE)).toBe(false)
    // Thai Distributed shares the slack between letters, so it does not depend on spaces
    expect(justifies(noSpaces, { ...OFFICIAL_STYLE, justify: 'thai-distribute' })).toBe(true)
    expect(justifies(body(LONG), { ...OFFICIAL_STYLE, justify: 'left' })).toBe(false)
  })

  it('headings and centred titles are never justified, however long', () => {
    const subject = `เรื่อง ${LONG}`
    expect(alignOf(center(subject))).toBe('center')
    const data = applyCommands({ ...ORDER_SAMPLES.p100, subject: LONG }, [markCommand(ORDER_SAMPLES.p100, 'subject', { align: 'justify' })], order.schema)
    const block = build(data).blocks.find((b): b is ParagraphBlock => b.kind === 'paragraph' && b.runs.some((r) => r.field === 'subject'))!
    expect(alignOf(block)).toBe('justify') // long enough: the user's explicit choice is honoured
    const short = applyCommands(ORDER_SAMPLES.p100, [markCommand(ORDER_SAMPLES.p100, 'subject', { align: 'justify' })], order.schema)
    const shortBlock = build(short).blocks.find((b): b is ParagraphBlock => b.kind === 'paragraph' && b.runs.some((r) => r.field === 'subject'))!
    expect(alignOf(shortBlock)).toBe('center') // a title that fits a line or two keeps the template's centring
  })

  it('the Word file carries the same decision: jc is written only where the rule justifies', async () => {
    const xml = readPart(await openPackage(await exportLayoutDocx(build({ ...ORDER_SAMPLES.p100, rationale: 'ด้วยโรงเรียนกำหนดจัดกิจกรรม' }))), 'word/document.xml')
    const at = xml.indexOf('ด้วยโรงเรียนกำหนดจัดกิจกรรม')
    const paragraph = xml.slice(xml.lastIndexOf('<w:p>', at), at)
    expect(paragraph).toContain('<w:jc w:val="left"/>')
    expect(xml).not.toContain('thaiDistribute')
    expect(xml).not.toMatch(/​|‍|⁠|﻿|<w:br\/>/)
  })

  it('cell padding is one value for both writers', async () => {
    const xml = readPart(await openPackage(await exportLayoutDocx(build(ORDER_SAMPLES.p100))), 'word/document.xml')
    expect(xml).toContain(`w:w="${CELL_PADDING_PT.plain.right * 20}"`)
  })
})
