import { describe, expect, it } from 'vitest'

import type { FieldMapping, JsonObject, RepeatableBlock } from '../core/index.ts'
import { detectDocumentProfile } from './analysis/profile.ts'
import { manifestFor, renderDataFor } from './binding.ts'
import { compareDocx } from './docx/compare.ts'
import { fillDocx } from './docx/fill.ts'
import { inspectDocx } from './docx/inspect.ts'
import { instrumentDocx, type AnchorSpec } from './docx/instrument.ts'
import { buildDocx, para, run, table } from './testing/docx-fixtures.ts'

/**
 * Engine flexibility case: a LESSON PLAN (invented content, shaped like a
 * real plan: numbered headings with sub-numbers, tick lists, an optional
 * local-curriculum section, teaching phases that depend on the learning
 * model, an assessment table). Nothing in the engine knows what a lesson
 * plan is — it is one more template: anchors + blocks + numbering.
 */

const P: string[] = [
  /* 0 */ para(run('แผนการจัดการเรียนรู้ที่ 8', { bold: true }), { align: 'center' }),
  /* 1 */ para(run('รหัสวิชา ส00000\tกลุ่มสาระการเรียนรู้ สังคมศึกษาจำลอง'), { tabs: [4500] }),
  /* 2 */ para(run('ภาคเรียนที่ 1\tชั้น มัธยมศึกษาปีที่ 6'), { tabs: [4500] }),
  /* 3 */ para(run('เรื่อง หัวข้อจำลองเพื่อทดสอบ\tเวลา 50 นาที'), { tabs: [4500] }),
  /* 4 */ para(run('ชื่อผู้สอน นายสมมติ ตัวอย่างดี\tวันที่ 22 กรกฎาคม พ.ศ. 2568'), { tabs: [4500] }),
  /* 5 */ para([run('1', { bold: true }), run('. มาตรฐานการเรียนรู้และตัวชี้วัด', { bold: true })]),
  /* 6 */ para([run('1.1', { bold: true }), run(' มาตรฐานการเรียนรู้', { bold: true })], { indent: 720 }),
  /* 7 */ para(run('ข้อความมาตรฐานจำลอง'), { firstLine: 720 }),
  /* 8 */ para([run('1.2', { bold: true }), run(' ตัวชี้วัด', { bold: true })], { indent: 720 }),
  /* 9 */ para(run('ข้อความตัวชี้วัดจำลอง'), { firstLine: 720 }),
  /* 10 */ para([run('2', { bold: true }), run('. สาระสำคัญ', { bold: true })]),
  /* 11 */ para(run('ข้อความสาระสำคัญจำลอง'), { firstLine: 720 }),
  /* 12 */ para([run('3', { bold: true }), run('. คุณลักษณะอันพึงประสงค์', { bold: true })]),
  /* 13 */ para([run('☑'), run(' มีวินัย')]),
  /* 14 */ para([run('☐'), run(' ใฝ่เรียนรู้')]),
  /* 15 */ para([run('☑'), run(' มุ่งมั่นในการทำงาน')]),
  /* 16 */ para([run('4', { bold: true }), run('. การบูรณาการหลักสูตรท้องถิ่น', { bold: true })]),
  /* 17 */ para([run('หัวข้อท้องถิ่น: '), run('หัวข้อท้องถิ่นจำลอง')], { firstLine: 720 }),
  /* 18 */ para([run('4.1'), run(' '), run('สมรรถนะท้องถิ่นจำลอง ก')], { indent: 720 }),
  /* 19 */ para([run('4.2'), run(' '), run('สมรรถนะท้องถิ่นจำลอง ข')], { indent: 720 }),
  /* 20 */ para([run('5', { bold: true }), run('. กระบวนการจัดการเรียนรู้ ', { bold: true }), run('วิธีการจัดการเรียนรู้ปัญหาเป็นฐาน (PBL)', { bold: true })]),
  /* 21 */ para(run('ขั้นนำเข้าสู่บทเรียน', { bold: true, underline: true })),
  /* 22 */ para([run('1'), run('. '), run('กิจกรรมนำจำลอง')], { indent: 720 }),
  /* 23 */ para([run('2'), run('. '), run('กิจกรรมนำจำลองข้อสอง')], { indent: 720 }),
  /* 24 */ para(run('ขั้นสอน', { bold: true, underline: true })),
  /* 25 */ para([run('1'), run('. '), run('กิจกรรมสอนจำลอง')], { indent: 720 }),
  /* 26 */ para([run('2'), run('. '), run('กิจกรรมสอนจำลองข้อสอง')], { indent: 720 }),
  /* 27 */ para([run('6', { bold: true }), run('. การวัดและประเมินผล', { bold: true })]),
  /* 28–36 */ table([['จุดประสงค์การเรียนรู้', 'กิจกรรมที่ใช้วัด', 'เครื่องมือ'], ['ด้านความรู้ (K) จำลอง', 'ใบงานจำลอง', 'แบบประเมินใบงาน'], ['ด้านทักษะ (P) จำลอง', 'ชิ้นงานจำลอง', 'แบบประเมินชิ้นงาน']], [4200, 2600, 2200], 'FFE699'),
  /* 37 */ para([run('เกณฑ์การผ่าน: '), run('ระดับดีขึ้นไป')]),
  /* 38 */ para(run('ลงชื่อ ........................................ ผู้สอน'), { align: 'center' }),
]

const f = (name: string, index: number, text: string, occurrence = 0): AnchorSpec => ({ kind: 'field', name, paragraph: { index }, text, occurrence })
const ANCHORS: AnchorSpec[] = [
  f('sd_no', 0, '8'), f('sd_code', 1, 'ส00000'), f('sd_area', 1, 'สังคมศึกษาจำลอง'), f('sd_term', 2, '1'), f('sd_grade', 2, 'มัธยมศึกษาปีที่ 6'),
  f('sd_topic', 3, 'หัวข้อจำลองเพื่อทดสอบ'), f('sd_min', 3, '50'), f('sd_teacher', 4, 'นายสมมติ ตัวอย่างดี'), f('sd_date', 4, '22 กรกฎาคม พ.ศ. 2568'),
  { kind: 'block', name: 'sd_b_std', from: { index: 5 }, to: { index: 7 } }, f('sd_std_n', 5, '1'),
  { kind: 'block', name: 'sd_b_std_i', from: { index: 6 }, to: { index: 7 }, removeThrough: { index: 9 } }, f('sd_std_i_n', 6, '1.1'), f('sd_std_i_t', 6, 'มาตรฐานการเรียนรู้'), f('sd_std_i_x', 7, 'ข้อความมาตรฐานจำลอง'),
  { kind: 'block', name: 'sd_b_ess', from: { index: 10 }, to: { index: 11 } }, f('sd_ess_n', 10, '2'), f('sd_ess_x', 11, 'ข้อความสาระสำคัญจำลอง'),
  { kind: 'block', name: 'sd_b_chr', from: { index: 12 }, to: { index: 13 } }, f('sd_chr_n', 12, '3'),
  { kind: 'block', name: 'sd_b_chk', from: { index: 13 }, removeThrough: { index: 15 } }, f('sd_chk_m', 13, '☑'), f('sd_chk_l', 13, 'มีวินัย'),
  { kind: 'block', name: 'sd_b_loc', from: { index: 16 }, to: { index: 18 } }, f('sd_loc_n', 16, '4'), f('sd_loc_t', 17, 'หัวข้อท้องถิ่นจำลอง'),
  { kind: 'block', name: 'sd_b_cmp', from: { index: 18 }, removeThrough: { index: 19 } }, f('sd_cmp_n', 18, '4.1'), f('sd_cmp_x', 18, 'สมรรถนะท้องถิ่นจำลอง ก'),
  { kind: 'block', name: 'sd_b_prc', from: { index: 20 }, to: { index: 22 } }, f('sd_prc_n', 20, '5'), f('sd_prc_m', 20, 'วิธีการจัดการเรียนรู้ปัญหาเป็นฐาน (PBL)'),
  { kind: 'block', name: 'sd_b_ph', from: { index: 21 }, to: { index: 22 }, removeThrough: { index: 26 } }, f('sd_ph_t', 21, 'ขั้นนำเข้าสู่บทเรียน'),
  { kind: 'block', name: 'sd_b_st', from: { index: 22 }, removeThrough: { index: 23 } }, f('sd_st_n', 22, '1'), f('sd_st_x', 22, 'กิจกรรมนำจำลอง'),
  { kind: 'block', name: 'sd_b_asm', from: { index: 27 }, to: { index: 37 } }, f('sd_asm_n', 27, '6'), f('sd_asm_c', 37, 'ระดับดีขึ้นไป'),
  { kind: 'block', name: 'sd_b_row', from: { index: 31 }, to: { index: 33 }, removeThrough: { index: 36 } }, f('sd_row_o', 31, 'ด้านความรู้ (K) จำลอง'), f('sd_row_a', 32, 'ใบงานจำลอง'), f('sd_row_t', 33, 'แบบประเมินใบงาน'),
]

const section = { counter: 'section', restart: 'document' as const }
const repeatableBlocks: RepeatableBlock[] = [
  { key: 'std', path: 'standards', anchor: { name: 'sd_b_std' }, numbering: section },
  { key: 'stdItems', path: 'standards[].items', anchor: { name: 'sd_b_std_i' } },
  { key: 'ess', path: 'essence', anchor: { name: 'sd_b_ess' }, numbering: section },
  { key: 'chr', path: 'characteristics', anchor: { name: 'sd_b_chr' }, numbering: section },
  { key: 'chk', path: 'characteristics[].checks', anchor: { name: 'sd_b_chk' } },
  { key: 'loc', path: 'local', anchor: { name: 'sd_b_loc' }, numbering: section },
  { key: 'cmp', path: 'local[].competencies', anchor: { name: 'sd_b_cmp' } },
  { key: 'prc', path: 'process', anchor: { name: 'sd_b_prc' }, numbering: section },
  { key: 'ph', path: 'process[].phases', anchor: { name: 'sd_b_ph' } },
  { key: 'st', path: 'process[].phases[].steps', anchor: { name: 'sd_b_st' } },
  { key: 'asm', path: 'assessment', anchor: { name: 'sd_b_asm' }, numbering: section },
  { key: 'row', path: 'assessment[].rows', anchor: { name: 'sd_b_row', unit: 'row' } },
]
const m = (name: string, fieldKey: string, formatter: string | null = null): FieldMapping => ({ id: name, fieldKey, targetKind: 'docx_bookmark', locator: { name }, formatter, blockKey: null, sortOrder: 0 })
const mappings: FieldMapping[] = [
  m('sd_no', 'planNo'), m('sd_code', 'subjectCode'), m('sd_area', 'learningArea'), m('sd_term', 'semester'), m('sd_grade', 'grade'), m('sd_topic', 'topic'), m('sd_min', 'minutes'), m('sd_teacher', 'teacher'), m('sd_date', 'date', 'date-official'),
  m('sd_std_n', 'standards[]', 'seq'), m('sd_std_i_n', 'standards[].items[]', 'seq-path'), m('sd_std_i_t', 'standards[].items[].title'), m('sd_std_i_x', 'standards[].items[].text'),
  m('sd_ess_n', 'essence[]', 'seq'), m('sd_ess_x', 'essence[].text'),
  m('sd_chr_n', 'characteristics[]', 'seq'), m('sd_chk_m', 'characteristics[].checks[].mark'), m('sd_chk_l', 'characteristics[].checks[].label'),
  m('sd_loc_n', 'local[]', 'seq'), m('sd_loc_t', 'local[].topic'), m('sd_cmp_n', 'local[].competencies[]', 'seq-path'), m('sd_cmp_x', 'local[].competencies[].name'),
  m('sd_prc_n', 'process[]', 'seq'), m('sd_prc_m', 'process[].model'), m('sd_ph_t', 'process[].phases[].name'), m('sd_st_n', 'process[].phases[].steps[]', 'seq'), m('sd_st_x', 'process[].phases[].steps[].text'),
  m('sd_asm_n', 'assessment[]', 'seq'), m('sd_asm_c', 'assessment[].criteria'), m('sd_row_o', 'assessment[].rows[].objective'), m('sd_row_a', 'assessment[].rows[].activity'), m('sd_row_t', 'assessment[].rows[].tool'),
]
const version = { repeatableBlocks, mappings }

const tick = (on: boolean, label: string) => ({ mark: on ? '☑' : '☐', label })
const DATA: JsonObject = {
  planNo: '8', subjectCode: 'ส00000', learningArea: 'สังคมศึกษาจำลอง', semester: '1', grade: 'มัธยมศึกษาปีที่ 6', topic: 'หัวข้อจำลองเพื่อทดสอบ', minutes: '50', teacher: 'นายสมมติ ตัวอย่างดี', date: '2025-07-22',
  standards: [{ items: [{ title: 'มาตรฐานการเรียนรู้', text: 'ข้อความมาตรฐานจำลอง' }, { title: 'ตัวชี้วัด', text: 'ข้อความตัวชี้วัดจำลอง' }] }],
  essence: [{ text: 'ข้อความสาระสำคัญจำลอง' }],
  characteristics: [{ checks: [tick(true, 'มีวินัย'), tick(false, 'ใฝ่เรียนรู้'), tick(true, 'มุ่งมั่นในการทำงาน')] }],
  local: [{ topic: 'หัวข้อท้องถิ่นจำลอง', competencies: [{ name: 'สมรรถนะท้องถิ่นจำลอง ก' }, { name: 'สมรรถนะท้องถิ่นจำลอง ข' }] }],
  process: [{ model: 'วิธีการจัดการเรียนรู้ปัญหาเป็นฐาน (PBL)', phases: [
    { name: 'ขั้นนำเข้าสู่บทเรียน', steps: [{ text: 'กิจกรรมนำจำลอง' }, { text: 'กิจกรรมนำจำลองข้อสอง' }] },
    { name: 'ขั้นสอน', steps: [{ text: 'กิจกรรมสอนจำลอง' }, { text: 'กิจกรรมสอนจำลองข้อสอง' }] },
  ] }],
  assessment: [{ criteria: 'ระดับดีขึ้นไป', rows: [{ objective: 'ด้านความรู้ (K) จำลอง', activity: 'ใบงานจำลอง', tool: 'แบบประเมินใบงาน' }, { objective: 'ด้านทักษะ (P) จำลอง', activity: 'ชิ้นงานจำลอง', tool: 'แบบประเมินชิ้นงาน' }] }],
}

const produce = async (data: JsonObject) => {
  const original = await buildDocx(P.join(''))
  const instrumented = (await instrumentDocx(original, ANCHORS)).bytes
  const out = await fillDocx(instrumented, manifestFor(version), renderDataFor(version, data, 'arabic'))
  expect(out.report.missing).toEqual([])
  return { original, bytes: out.bytes, texts: (await inspectDocx(out.bytes)).paragraphs.map((p) => p.text), cmp: await compareDocx(original, out.bytes) }
}
const headings = (texts: string[]) => texts.filter((t) => /^\d+\. [ก-ฮ]/.test(t) && !/กิจกรรม/.test(t)).map((t) => t.replace(/ วิธี.*$/, '').replace(/ รูปแบบ.*$/, '').trim())

describe('lesson plan as one more template of the same engine', () => {
  it('is recognised as a lesson plan (profile only selects checks; the engine does not care)', async () => {
    const { original } = await produce(DATA)
    expect(detectDocumentProfile((await inspectDocx(original)).paragraphs.map((p) => p.text)).profile).toBe('lesson_plan')
  })

  it('identity: the same data reproduces the plan — headings, sub-numbers, ticks, phases and table', async () => {
    const { cmp, texts } = await produce(DATA)
    expect(cmp.textChanged).toEqual([])
    expect(cmp.added.length + cmp.removed.length + cmp.formatChanged.length).toBe(0)
    expect(cmp.formatPreserved).toBe(true)
    expect(headings(texts)).toEqual(['1. มาตรฐานการเรียนรู้และตัวชี้วัด', '2. สาระสำคัญ', '3. คุณลักษณะอันพึงประสงค์', '4. การบูรณาการหลักสูตรท้องถิ่น', '5. กระบวนการจัดการเรียนรู้', '6. การวัดและประเมินผล'])
    expect(texts[4]).toBe('ชื่อผู้สอน นายสมมติ ตัวอย่างดี\tวันที่ 22 กรกฎาคม พ.ศ. 2568')
  })

  it('an optional section switched off disappears and every later heading is renumbered by itself', async () => {
    const { texts, cmp } = await produce({ ...DATA, local: [] })
    expect(headings(texts)).toEqual(['1. มาตรฐานการเรียนรู้และตัวชี้วัด', '2. สาระสำคัญ', '3. คุณลักษณะอันพึงประสงค์', '4. กระบวนการจัดการเรียนรู้', '5. การวัดและประเมินผล'])
    expect(texts.join('\n')).not.toContain('ท้องถิ่น')
    expect(cmp.formatPreserved).toBe(true)
    const two = await produce({ ...DATA, local: [], essence: [] })
    expect(headings(two.texts)).toEqual(['1. มาตรฐานการเรียนรู้และตัวชี้วัด', '2. คุณลักษณะอันพึงประสงค์', '3. กระบวนการจัดการเรียนรู้', '4. การวัดและประเมินผล'])
  })

  it('sub-numbers follow their section (4.1, 4.2 → 3.1, 3.2 when a section before it is switched off)', async () => {
    const { texts } = await produce({ ...DATA, essence: [], local: [{ topic: 'หัวข้อใหม่', competencies: [{ name: 'ก' }, { name: 'ข' }, { name: 'ค' }] }] })
    expect(texts.filter((t) => /^\d+\.\d+ /.test(t))).toEqual(['1.1 มาตรฐานการเรียนรู้', '1.2 ตัวชี้วัด', '3.1 ก', '3.2 ข', '3.3 ค'])
  })

  it('a different learning model = different phases and steps; no fixed structure', async () => {
    const fiveE = ['Engage', 'Explore', 'Explain', 'Elaborate', 'Evaluate'].map((name, i) => ({ name: `ขั้น ${name}`, steps: Array.from({ length: i === 1 ? 3 : 1 }, (_, k) => ({ text: `กิจกรรม ${name} ${k + 1}` })) }))
    const { texts, cmp } = await produce({ ...DATA, process: [{ model: 'สืบเสาะหาความรู้ 5E', phases: fiveE }] })
    const at = texts.indexOf('ขั้น Explore')
    expect(texts.slice(at, at + 4)).toEqual(['ขั้น Explore', '1. กิจกรรม Explore 1', '2. กิจกรรม Explore 2', '3. กิจกรรม Explore 3'])
    expect(texts.filter((t) => t.startsWith('ขั้น '))).toHaveLength(5)
    expect(texts).toContain('5. กระบวนการจัดการเรียนรู้ สืบเสาะหาความรู้ 5E')
    expect(cmp.formatPreserved).toBe(true)
  })

  it('tick lists and the assessment table grow and shrink; the table keeps its structure', async () => {
    const checks = [tick(false, 'มีวินัย'), tick(true, 'ใฝ่เรียนรู้'), tick(true, 'มีจิตสาธารณะ'), tick(false, 'อยู่อย่างพอเพียง')]
    const rows = ['K', 'P', 'A', 'สมรรถนะท้องถิ่น'].map((k) => ({ objective: `ด้าน ${k}`, activity: `กิจกรรม ${k}`, tool: `เครื่องมือ ${k}` }))
    const { texts, cmp, bytes, original } = await produce({ ...DATA, characteristics: [{ checks }], assessment: [{ criteria: 'ร้อยละ 70 ขึ้นไป', rows }] })
    expect(texts.filter((t) => /^[☑☐] /.test(t))).toEqual(['☐ มีวินัย', '☑ ใฝ่เรียนรู้', '☑ มีจิตสาธารณะ', '☐ อยู่อย่างพอเพียง'])
    expect(texts).toContain('เครื่องมือ สมรรถนะท้องถิ่น')
    expect(texts).toContain('เกณฑ์การผ่าน: ร้อยละ 70 ขึ้นไป')
    expect((await inspectDocx(bytes)).tables).toBe((await inspectDocx(original)).tables)
    expect(cmp.formatPreserved).toBe(true)
  })
})
