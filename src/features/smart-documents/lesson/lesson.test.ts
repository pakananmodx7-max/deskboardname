import { describe, expect, it } from 'vitest'

import { applyCommands, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { buildDocumentDocx, layoutOf } from '../export/build-document.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { SAMPLE_SCHOOL, LESSON_SAMPLES } from '../layouts/testing/samples.ts'
import { LESSON_TEMPLATE } from '../templates/lesson-template.ts'
import { LEARNING_MODELS } from '../templates/shared.ts'
import { addToListCommand, parseCurriculumList, pickCommand, previousPlanEntries } from './curriculum.ts'
import { compileLessonIntent, LESSON_INTENTS } from './hermes.ts'
import { lessonImportCommand } from './import.ts'
import {
  addStepCommand, applyModelCommand, assessmentFromObjectives, defaultBands, instrumentsOf, moveStepCommand, newInstrument, phasesOf, setScaleCommand, setStudentsCommand, stageNumbers, toggleSectionCommand,
} from './model.ts'
import { parseLessonText, thaiDate } from './parse.ts'
import { validateLesson } from './validate.ts'

const schema = LESSON_TEMPLATE.schema
const apply = (data: JsonObject, ...commands: (DocumentCommand | null)[]) => applyCommands(data, commands.filter((c): c is DocumentCommand => !!c), schema)
const version = { fieldSchema: schema, formatters: LESSON_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: LESSON_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }
const seq = () => { let n = 0; return () => ((n += 0.137) % 1) }

/** an invented plan in the school's format, as a PDF's text keeps it: two labels on a header line, wrapped lines, checklist marks */
const PDF_LIKE = [
  '                         แผนการจัดการเรียนรู้ที่ 3',
  'รหัสวิชา ว21102                                  กลุ่มสาระการเรียนรู้ วิทยาศาสตร์และเทคโนโลยี',
  'ภาคเรียนที่ 2                                                      ชั้น มัธยมศึกษาปีที่ 1',
  'เรื่อง ธาตุและสารประกอบในชีวิตประจำวัน                                    เวลา 2 ชั่วโมง',
  'ชื่อผู้สอน ครูสมมติ ตัวอย่าง                                     วันที่ 8 ธันวาคม พ.ศ. 2569',
  '-------------------------------------------------------------',
  '1. มาตรฐานการเรียนรู้และตัวชี้วัด',
  '     1.1 มาตรฐานการเรียนรู้',
  '      มาตรฐาน ว 2.1 เข้าใจสมบัติของสสาร องค์ประกอบของสสาร และความสัมพันธ์ระหว่าง',
  'สมบัติของสสารกับโครงสร้าง',
  '     1.2 ตัวชี้วัด',
  '     ว 2.1 ม.1/1 อธิบายสมบัติทางกายภาพของธาตุโลหะ อโลหะ',
  '     จำแนกสารในชีวิตประจำวันเป็นธาตุหรือสารประกอบ',
  '2. สาระสำคัญ',
  '      สารบริสุทธิ์แบ่งเป็นธาตุและสารประกอบ ซึ่งมีองค์ประกอบ',
  'และสมบัติแตกต่างกัน',
  '3. สาระการเรียนรู้',
  '      3.1 ความหมายของธาตุและสารประกอบ',
  '      3.2 สมบัติของธาตุโลหะและอโลหะ',
  '4. จุดประสงค์การเรียนรู้',
  '      4.1 ด้านความรู้',
  '      นักเรียนอธิบายความแตกต่างของธาตุและสารประกอบได้',
  '      4.2 ด้านทักษะและกระบวนการ',
  '      นักเรียนจำแนกสารตัวอย่างได้ถูกต้อง',
  '      4.3 ด้านคุณลักษณะและเจตคติ',
  '      นักเรียนทำงานร่วมกับผู้อื่นได้',
  '5. คุณลักษณะอันพึงประสงค์',
  '☑ ใฝ่เรียนรู้                      ☐ รักความเป็นไทย',
  '☑ มุ่งมั่นในการทำงาน',
  '6. สมรรถนะสำคัญของผู้เรียน',
  '☑ ความสามารถในการคิด',
  '☐ ความสามารถในการสื่อสาร',
  '7. กระบวนการจัดการเรียนรู้ วิธีการจัดการเรียนรู้แบบสืบเสาะหาความรู้ (5E)',
  'ขั้นนำเข้าสู่บทเรียน',
  '    1. ครูนำสารตัวอย่างมาให้นักเรียนสังเกต',
  '    2. นักเรียนตอบคำถามว่าสารใดเป็นธาตุ',
  '       ตัวอย่างคำตอบ ทองแดง เหล็ก',
  'ขั้นสอน',
  'ขั้นที่ 1 สำรวจและค้นหา',
  'กิจกรรม “นักสืบสาร”',
  '    1. นักเรียนแบ่งกลุ่มทดลองแยกสาร',
  '          o บันทึกสีของสาร',
  '          o บันทึกการนำไฟฟ้า',
  'ขั้นที่ 2 อธิบายและลงข้อสรุป',
  '    1. ตัวแทนกลุ่มนำเสนอผล',
  'ขั้นสรุป',
  '    1. ครูและนักเรียนร่วมกันสรุป',
  '8. สื่อและแหล่งการเรียนรู้',
  '      8.1 ชุดทดลองแยกสาร',
  '      8.2 ใบงานที่ 1 จำแนกสาร',
  '9. การวัดและประเมินผล',
  'จุดประสงค์\tวิธีการ\tเครื่องมือ\tเกณฑ์',
  'ด้านความรู้ (K)\tตรวจใบงาน\tใบงานที่ 1\tร้อยละ 70',
  '                   แบบประเมินใบงานจำแนกสาร',
  'เกณฑ์การวัด',
  '  10–12 คะแนน   ดีมาก',
  '  8–9 คะแนน      ดี',
  '                  แบบประเมินคุณลักษณะอันพึงประสงค์',
  'เกณฑ์ ผ่าน: ได้รวม 4 คะแนน ขึ้นไป',
  'ใบงานที่ 1 จำแนกสาร',
  'คำชี้แจง ให้นักเรียนตอบคำถาม',
  '1. น้ำเป็นธาตุหรือสารประกอบ',
  '..........................................',
  '2. ยกตัวอย่างธาตุโลหะ 2 ชนิด',
].join('\n')

describe('parse a pasted lesson plan', () => {
  const parsed = parseLessonText(PDF_LIKE)

  it('reads the header, two labels on a line, the date and the time', () => {
    expect(parsed.fields).toMatchObject({ planNo: '3', subjectCode: 'ว21102', learningArea: 'วิทยาศาสตร์และเทคโนโลยี', semester: '2', classroom: 'มัธยมศึกษาปีที่ 1', topic: 'ธาตุและสารประกอบในชีวิตประจำวัน', minutes: 120, teacher: 'ครูสมมติ ตัวอย่าง', teachDate: '2026-12-08' })
    expect(thaiDate('๒๒ กรกฎาคม พ.ศ.๒๕๖๙')).toBe('2026-07-22')
    expect(thaiDate('ไม่ใช่วันที่')).toBeNull()
  })

  it('takes a code only when it is written, and joins wrapped lines', () => {
    expect(parsed.standards).toEqual([{ code: 'ว 2.1', text: 'เข้าใจสมบัติของสสาร องค์ประกอบของสสาร และความสัมพันธ์ระหว่างสมบัติของสสารกับโครงสร้าง' }])
    expect(parsed.indicators[0]).toEqual({ code: 'ว 2.1 ม.1/1', text: 'อธิบายสมบัติทางกายภาพของธาตุโลหะ อโลหะ' })
    // the second indicator has no code in the text: none is made up
    expect(parsed.indicators[1]).toEqual({ code: '', text: 'จำแนกสารในชีวิตประจำวันเป็นธาตุหรือสารประกอบ' })
    expect(parsed.issues.some((i) => i.includes('ระบบไม่สร้างรหัสให้'))).toBe(true)
    expect(parsed.fields.essence).toBe('สารบริสุทธิ์แบ่งเป็นธาตุและสารประกอบ ซึ่งมีองค์ประกอบและสมบัติแตกต่างกัน')
    expect(parsed.fields.content).toBe('- ความหมายของธาตุและสารประกอบ\n- สมบัติของธาตุโลหะและอโลหะ')
  })

  it('splits K, P and A; takes only the ticked items of a two-column checklist', () => {
    expect(parsed.fields).toMatchObject({ objectiveK: 'นักเรียนอธิบายความแตกต่างของธาตุและสารประกอบได้', objectiveP: 'นักเรียนจำแนกสารตัวอย่างได้ถูกต้อง', objectiveA: 'นักเรียนทำงานร่วมกับผู้อื่นได้' })
    expect(parsed.characteristics).toEqual(['ใฝ่เรียนรู้', 'มุ่งมั่นในการทำงาน'])
    expect(parsed.competencies).toEqual(['ความสามารถในการคิด'])
  })

  it('reads the model, the opening, the numbered stages under "ขั้นสอน", activities, bullets and example answers', () => {
    expect(parsed.model).toBe(LEARNING_MODELS[2])
    expect(parsed.phases.map((p) => [p.name, p.numbered])).toEqual([['ขั้นนำเข้าสู่บทเรียน', false], ['สำรวจและค้นหา', true], ['อธิบายและลงข้อสรุป', true], ['ขั้นสรุป', false]])
    expect(parsed.phases[0].steps[1]).toEqual({ text: 'นักเรียนตอบคำถามว่าสารใดเป็นธาตุ', note: 'ทองแดง เหล็ก' })
    expect(parsed.phases[1].activity).toBe('กิจกรรม “นักสืบสาร”')
    expect(parsed.phases[1].steps[0].text).toBe('นักเรียนแบ่งกลุ่มทดลองแยกสาร\n- บันทึกสีของสาร\n- บันทึกการนำไฟฟ้า')
  })

  it('media items stay items (a numbered "ใบงาน" in the list is not a sheet), the tab table is read, forms and sheets are found', () => {
    expect(parsed.media).toEqual(['ชุดทดลองแยกสาร', 'ใบงานที่ 1 จำแนกสาร'])
    expect(parsed.assessment).toEqual([{ objective: 'ด้านความรู้ (K)', method: 'ตรวจใบงาน', tool: 'ใบงานที่ 1', criteria: 'ร้อยละ 70' }])
    expect(parsed.instruments.map((i) => [i.title, i.kind, i.bands.length, i.pass])).toEqual([['แบบประเมินใบงานจำแนกสาร', 'score-sheet', 2, ''], ['แบบประเมินคุณลักษณะอันพึงประสงค์', 'checklist', 0, 'ได้รวม 4 คะแนน ขึ้นไป']])
    expect(parsed.sheets).toEqual([{ kind: 'worksheet', title: 'ใบงานที่ 1 จำแนกสาร', instructions: 'คำชี้แจง ให้นักเรียนตอบคำถาม', content: '', questions: [{ text: 'น้ำเป็นธาตุหรือสารประกอบ', lines: 3 }, { text: 'ยกตัวอย่างธาตุโลหะ 2 ชนิด', lines: 3 }] }])
    expect(parsed.sections.map((s) => s.label)).toContain('กระบวนการจัดการเรียนรู้')
    expect(parsed.unread).toEqual([])
  })

  it('a plan typed in Word (one paragraph per line, no indents) splits the same way', () => {
    const word = parseLessonText(['แผนการจัดการเรียนรู้ที่ 1', 'เรื่อง แรงและการเคลื่อนที่', 'สาระสำคัญ', 'แรงทำให้วัตถุเปลี่ยนสภาพการเคลื่อนที่', 'วัตถุหยุดนิ่งเมื่อแรงลัพธ์เป็นศูนย์', 'จุดประสงค์การเรียนรู้', '1. อธิบายแรงลัพธ์ได้', 'คุณลักษณะอันพึงประสงค์', 'มีวินัย', 'ใฝ่เรียนรู้'].join('\n'))
    // two paragraphs stay two paragraphs; K/P/A not given → K, and said so
    expect(word.fields.essence).toBe('แรงทำให้วัตถุเปลี่ยนสภาพการเคลื่อนที่\nวัตถุหยุดนิ่งเมื่อแรงลัพธ์เป็นศูนย์')
    expect(word.fields.objectiveK).toBe('อธิบายแรงลัพธ์ได้')
    expect(word.issues.some((i) => i.includes('ไม่ได้แยกด้าน K P A'))).toBe(true)
    expect(word.characteristics).toEqual(['มีวินัย', 'ใฝ่เรียนรู้'])
    expect(word.issues.some((i) => i.includes('ไม่พบเครื่องหมายเลือก'))).toBe(true)
  })
})

describe('import: one command, one undo', () => {
  const parsed = parseLessonText(PDF_LIKE)

  it('into an empty plan everything lands, valid against the schema, as a single command', () => {
    const { command, applied } = lessonImportCommand(LESSON_TEMPLATE.sample, parsed, 'fill-empty', seq())
    expect(command?.type).toBe('batch')
    const data = apply(LESSON_TEMPLATE.sample, command)
    expect(data.topic).toBe('ธาตุและสารประกอบในชีวิตประจำวัน')
    expect(phasesOf(data).map((p) => p.name)).toEqual(['ขั้นนำเข้าสู่บทเรียน', 'สำรวจและค้นหา', 'อธิบายและลงข้อสรุป', 'ขั้นสรุป'])
    expect(instrumentsOf(data).length).toBe(2)
    expect(applied).toContain('กระบวนการจัดการเรียนรู้')
  })

  it('fill-empty keeps what the teacher wrote; replace takes the text', () => {
    const mine = { ...LESSON_TEMPLATE.sample, topic: 'หัวข้อของครู', essence: 'สาระของครู' }
    const kept = lessonImportCommand(mine, parsed, 'fill-empty', seq())
    const a = apply(mine, kept.command)
    expect([a.topic, a.essence]).toEqual(['หัวข้อของครู', 'สาระของครู'])
    expect(kept.kept).toEqual(expect.arrayContaining(['เรื่อง', 'สาระสำคัญ']))
    const b = apply(mine, lessonImportCommand(mine, parsed, 'replace', seq()).command)
    expect(b.topic).toBe('ธาตุและสารประกอบในชีวิตประจำวัน')
  })
})

describe('activities, models and sections', () => {
  const base = apply(LESSON_TEMPLATE.sample, lessonImportCommand(LESSON_TEMPLATE.sample, parseLessonText(PDF_LIKE), 'fill-empty', seq()).command)

  it('a new model brings its stages and keeps the activities of a stage with the same name', () => {
    const pbl = apply(base, applyModelCommand(base, LEARNING_MODELS[0]))
    const phases = phasesOf(pbl)
    expect(phases[0].name).toBe('ขั้นนำเข้าสู่บทเรียน')
    expect(phases[0].steps.length).toBe(2)
    // stages the new model has no stage for keep their activities, at the end
    expect(phases.some((p) => p.name === 'สำรวจและค้นหา' && p.steps.length === 1)).toBe(true)
    // the PBL's five numbered stages, then the two 5E stages kept with their activities (numbered on)
    expect(stageNumbers(phases).filter((n) => n !== null)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(phases.slice(-2).map((p) => p.name)).toEqual(['สำรวจและค้นหา', 'อธิบายและลงข้อสรุป'])
  })

  it('an activity moves up and down, and on into the next stage past the last one', () => {
    const moved = apply(base, moveStepCommand(base, 0, 1, 1))
    expect(phasesOf(moved)[0].steps.length).toBe(1)
    expect(phasesOf(moved)[1].steps[0].text).toBe('นักเรียนตอบคำถามว่าสารใดเป็นธาตุ')
    expect(moveStepCommand(base, 3, 0, 1)).toBeNull()
  })

  it('optional sections switch on and off; the plan renumbers', () => {
    const on = apply(base, toggleSectionCommand(base, 'career', true))
    const page = (d: JsonObject) => layoutOf({ data: d, numeralStyle: 'arabic', status: 'draft' }, version, SAMPLE_SCHOOL)!.blocks.flatMap((b) => (b.kind === 'paragraph' ? [b.runs.map((r) => r.text).join('')] : []))
    expect(page(on).some((l) => l.startsWith('7. การบูรณาการอาชีพ'))).toBe(true)
    expect(page(on).some((l) => l.startsWith('8. กระบวนการจัดการเรียนรู้'))).toBe(true)
    const off = apply(on, toggleSectionCommand(on, 'career', false))
    expect(page(off).some((l) => l.startsWith('7. กระบวนการจัดการเรียนรู้'))).toBe(true)
  })
})

describe('assessment forms and the class list', () => {
  it('score bands from criteria × levels (3 × 4 → 10–12 ดีมาก … 3–5 ควรพัฒนา)', () => {
    expect(defaultBands(3, 4)).toEqual([{ range: '10–12 คะแนน', quality: 'ดีมาก' }, { range: '8–9 คะแนน', quality: 'ดี' }, { range: '6–7 คะแนน', quality: 'พอใช้' }, { range: '3–5 คะแนน', quality: 'ควรพัฒนา' }])
  })

  it('a characteristics form lists only what the plan selected; nothing selected = an empty form', () => {
    const chosen = newInstrument({ characteristics: ['ใฝ่เรียนรู้', 'มีวินัย'] }, 'characteristics', seq())
    expect((chosen.criteria as JsonObject[]).map((c) => c.name)).toEqual(['ใฝ่เรียนรู้', 'มีวินัย'])
    expect(newInstrument({}, 'competencies', seq()).criteria).toEqual([])
  })

  it('a new number of levels resizes every rubric row', () => {
    const data = apply(LESSON_TEMPLATE.sample, { type: 'add_block_item', path: ['instruments'], item: newInstrument({}, 'rubric', seq()) })
    const three = apply(data, setScaleCommand(data, 0, 3))
    expect(instrumentsOf(three)[0].criteria.every((c) => c.levels.length === 3)).toBe(true)
  })

  it('the class list is a snapshot from Class N, by number; the score sheet prints it', () => {
    const records = [{ id: 's2', value: { number: 2, name: 'เด็กหญิงสมมติ สอง' } }, { id: 's1', value: { number: 1, name: 'เด็กชายสมมติ หนึ่ง' } }]
    const data = apply({ ...LESSON_SAMPLES.p100, students: [] }, setStudentsCommand(records, 'ม.1/1'))
    expect((data.students as JsonObject[]).map((s) => s.name)).toEqual(['เด็กชายสมมติ หนึ่ง', 'เด็กหญิงสมมติ สอง'])
    const forms = layoutOf({ data, numeralStyle: 'arabic', status: 'draft' }, version, SAMPLE_SCHOOL, { part: 'forms' })!
    const cells = JSON.stringify(forms.blocks)
    expect(cells).toContain('1. เด็กชายสมมติ หนึ่ง')
    expect(cells).toContain('"mergeUp":true')
  })

  it('assessment rows for every objective that has none', () => {
    const data = { objectiveK: 'อธิบายได้', objectiveP: 'จำแนกได้', assessment: [] }
    const rows = apply({ ...LESSON_TEMPLATE.sample, ...data }, assessmentFromObjectives(data)).assessment as JsonObject[]
    expect(rows.map((r) => r.objective)).toEqual(['ด้านความรู้ (K) อธิบายได้', 'ด้านทักษะและกระบวนการ (P) จำแนกได้'])
  })
})

describe('curriculum list: import, reuse, pick — no code invented', () => {
  it('reads codes only when written; lines under a heading take its kind', () => {
    const { entries, skipped } = parseCurriculumList(['ข้อความลอย ๆ', 'มาตรฐาน ส 4.2 เข้าใจพัฒนาการของมนุษยชาติ', 'ส 4.2 ม.4-6/1 วิเคราะห์อิทธิพลของอารยธรรมโบราณ', 'สมรรถนะท้องถิ่น', 'รู้จักภูมิปัญญาชุมชน', 'พฤติกรรมบ่งชี้', 'บอกภูมิปัญญาในชุมชนได้'].join('\n'))
    expect(entries.map((e) => [e.kind, e.code])).toEqual([['standard', 'ส 4.2'], ['indicator', 'ส 4.2 ม.4-6/1'], ['local-competency', ''], ['behavior', '']])
    expect(skipped).toEqual(['ข้อความลอย ๆ'])
  })

  it('picked entries go where they belong, once; a local entry switches the local section on', () => {
    const { entries } = parseCurriculumList('ว 2.1 เข้าใจสมบัติของสสาร\nสมรรถนะท้องถิ่น\nรู้จักภูมิปัญญาชุมชน')
    const listed = apply(LESSON_TEMPLATE.sample, addToListCommand(LESSON_TEMPLATE.sample, entries))
    expect((listed.curriculumList as JsonObject[]).length).toBe(2)
    const picked = apply(listed, pickCommand(listed, entries))
    expect(picked.standards).toEqual([{ code: 'ว 2.1', text: 'เข้าใจสมบัติของสสาร', origin: 'นำเข้า' }])
    expect((picked.local as JsonObject).competencies).toEqual([{ code: '', name: 'รู้จักภูมิปัญญาชุมชน', behaviors: [] }])
    expect(pickCommand(picked, entries)).toEqual({ type: 'set_field', path: ['local'], value: picked.local })
  })

  it('entries the teacher used in other plans are offered, newest first, without repeats', () => {
    const docs: { id: string; title: string; updatedAt: string; data: JsonObject }[] = [
      { id: 'a', title: 'แผน 1', updatedAt: '2026-01-01', data: { phases: [], indicators: [{ code: 'ว 2.1 ม.1/1', text: 'อธิบายสมบัติ' }] } },
      { id: 'b', title: 'แผน 2', updatedAt: '2026-02-01', data: { phases: [], indicators: [{ code: 'ว 2.1 ม.1/1', text: 'อธิบายสมบัติ' }], standards: [{ code: 'ว 2.1', text: 'เข้าใจสมบัติ' }] } },
      { id: 'c', title: 'คำสั่ง', updatedAt: '2026-03-01', data: { groups: [] } },
    ]
    const entries = previousPlanEntries(docs, 'x')
    expect(entries.map((e) => [e.kind, e.source])).toEqual([['standard', 'แผนเดิม: แผน 2'], ['indicator', 'แผนเดิม: แผน 2']])
  })
})

describe('checks and Hermes intents (no model called)', () => {
  it('an empty plan lists what is missing; a full sample has no errors about codes it does not have', () => {
    const findings = validateLesson(LESSON_TEMPLATE.sample)
    expect(findings.filter((f) => f.severity === 'error').map((f) => f.rule)).toEqual(expect.arrayContaining(['header', 'standards', 'indicators', 'objectives', 'assessment']))
    expect(validateLesson(LESSON_SAMPLES.p100).filter((f) => f.severity === 'error')).toEqual([])
  })

  it('every intent compiles to commands that apply; only the drafting one would need a model', () => {
    expect(LESSON_INTENTS.filter((i) => i.llm).map((i) => i.name)).toEqual(['lesson.structure_activities', 'lesson.draft_section'])
    const data = LESSON_SAMPLES.p100
    for (const [name, params] of [['lesson.apply_model', { model: LEARNING_MODELS[0] }], ['lesson.add_activity', { phase: 0, text: 'ทบทวน' }], ['lesson.add_instrument', { preset: 'characteristics' }], ['lesson.add_sheet', { kind: 'knowledge' }], ['lesson.toggle_section', { section: 'career', on: true }], ['lesson.import_text', { text: PDF_LIKE }]] as [string, JsonObject][]) {
      const proposal = compileLessonIntent(name, params, data)
      expect(proposal.commands.length, name).toBeGreaterThan(0)
      expect(() => apply(data, ...proposal.commands), name).not.toThrow()
    }
    expect(compileLessonIntent('lesson.draft_section', { section: 'essence' }, data).commands).toEqual([])
    expect(compileLessonIntent('lesson.check', {}, LESSON_TEMPLATE.sample).open.length).toBeGreaterThan(3)
  })
})

describe('the package in Word', () => {
  it('plan, forms and sheets as one file or each on its own; merged header cells; A4 TH SarabunPSK 16 pt', async () => {
    const doc = { data: LESSON_SAMPLES.p100, numeralStyle: 'arabic' as const, status: 'final' as const, title: 'แผน' }
    const xmlOf = async (options = {}) => readPart(await openPackage((await buildDocumentDocx(doc, version, SAMPLE_SCHOOL, undefined, options)).bytes), 'word/document.xml')
    const all = await xmlOf()
    expect(all).toContain('w:w="11906" w:h="16838"')
    expect(all).toMatch(/<w:vMerge w:val="restart"\/>/)
    expect(all).toMatch(/<w:vMerge\/>|<w:vMerge w:val="continue"\/>/)
    expect(all).toContain('ใบงานที่ 1 เรื่อง ธาตุและสารประกอบ')
    expect(all).not.toContain('<w:br w:type="page"/>')
    const plan = await xmlOf({ part: 'plan' })
    expect(plan).not.toContain('เกณฑ์การวัด')
    expect(plan).not.toContain('ให้นักเรียนจำแนกสารต่อไปนี้') // the worksheet's own instructions
    const sheet = await xmlOf({ sheet: 1 })
    expect(sheet).toContain('ใบความรู้ที่ 1 ธาตุและสารประกอบ')
    expect(sheet).not.toContain('ใบงานที่ 1 เรื่อง')
    expect(readPart(await openPackage((await buildDocumentDocx(doc, version, SAMPLE_SCHOOL)).bytes), 'word/styles.xml')).toMatch(/TH SarabunPSK.*w:val="32"/s)
  })
})

describe('5C.1 — paste all activities at once (the same parser, activities only)', () => {
  const ACTIVITIES = [
    'ขั้นนำเข้าสู่บทเรียน (๑๐ นาที)',
    '๑. ครูนำภาพแผ่นดินเหนียวมาให้นักเรียนสังเกต',
    'แล้วให้จดสิ่งที่เห็นลงสมุด',
    'คำถามกระตุ้นคิด: ภาพนี้บอกอะไรเกี่ยวกับผู้คนในอดีต?',
    'ตัวอย่างคำตอบ: เขามีการบันทึก',
    'มีระบบการเขียน',
    'ขั้นสอน',
    'ขั้นที่ ๑ กำหนดประเด็นปัญหา (10 นาที)',
    'กิจกรรม “นักสืบหลักฐาน”',
    '1. ครูเล่าสถานการณ์ปัญหา',
    'สื่อการเรียนรู้: คลิปวิดีโอสั้น',
    '2. นักเรียนจับกลุ่มละ 4 คน',
    '- กลุ่มที่ 1 หลักฐานลายลักษณ์อักษร',
    '- กลุ่มที่ 2 หลักฐานโบราณสถาน',
    'ขั้นที่ 2 สรุปความรู้ของกลุ่ม',
    '1. แต่ละกลุ่มเขียนสรุปลงกระดาษ',
    'ขั้นสรุป',
    '1. ครูและนักเรียนร่วมกันสรุป',
  ].join('\n')
  const parsed = parseLessonText(ACTIVITIES, { only: 'activities' })

  it('splits stages, the teaching label, numbered sub-stages, titles, times — Thai and Arabic numbers alike', () => {
    expect(parsed.phases.map((p) => [p.name, p.numbered, p.minutes ?? null])).toEqual([
      ['ขั้นนำเข้าสู่บทเรียน', false, 10], ['กำหนดประเด็นปัญหา', true, 10], ['สรุปความรู้ของกลุ่ม', true, null], ['ขั้นสรุป', false, null],
    ])
    expect(parsed.phases[1].activity).toBe('กิจกรรม “นักสืบหลักฐาน”')
    expect(parsed.issues).toEqual([])
  })

  it('keeps every line of an activity as written: its text, think question, example answer and media', () => {
    expect(parsed.phases[0].steps).toEqual([{ text: 'ครูนำภาพแผ่นดินเหนียวมาให้นักเรียนสังเกต\nแล้วให้จดสิ่งที่เห็นลงสมุด', question: 'ภาพนี้บอกอะไรเกี่ยวกับผู้คนในอดีต?', note: 'เขามีการบันทึก\nมีระบบการเขียน' }])
    // "สื่อการเรียนรู้: …" among the activities is the activity's media, not a new section of the plan
    expect(parsed.phases[1].steps[0]).toEqual({ text: 'ครูเล่าสถานการณ์ปัญหา', media: 'คลิปวิดีโอสั้น' })
    expect(parsed.phases[1].steps[1].text).toBe('นักเรียนจับกลุ่มละ 4 คน\n- กลุ่มที่ 1 หลักฐานลายลักษณ์อักษร\n- กลุ่มที่ 2 หลักฐานโบราณสถาน')
    // nothing of the source is lost: every word of every line is in the result
    const result = JSON.stringify(parsed.phases)
    for (const line of ACTIVITIES.split('\n')) {
      const words = line.replace(/^(?:[๐-๙0-9]+\.|-|ขั้นที่ [๐-๙0-9]+|คำถามกระตุ้นคิด:|ตัวอย่างคำตอบ:|สื่อการเรียนรู้:)\s*/, '').replace(/\s*\((?:[๐-๙0-9]+) นาที\)$/, '')
      if (words && words !== 'ขั้นสอน') expect(result, line).toContain(words)
    }
  })

  it('"ขั้นสอน" with no numbered stages under it holds its own activities; 5E stages under it are numbered', () => {
    const plain = parseLessonText('ขั้นนำ\n1. ทักทาย\nขั้นสอน\n1. อธิบาย\n2. ฝึก\nขั้นสรุป\n1. สรุป', { only: 'activities' })
    expect(plain.phases.map((p) => [p.name, p.numbered, p.steps.length])).toEqual([['ขั้นนำ', false, 1], ['ขั้นสอน', false, 2], ['ขั้นสรุป', false, 1]])
    const five = parseLessonText('ขั้นสอน\nขั้นสร้างความสนใจ (Engage)\n1. ถามคำถาม\nขั้นสำรวจและค้นหา (Explore)\n1. ทดลอง', { only: 'activities' })
    expect(five.phases.map((p) => [p.name, p.numbered])).toEqual([['สร้างความสนใจ (Engage)', true], ['สำรวจและค้นหา (Explore)', true]])
  })

  it('text with no stage heading: all of it lands, and the preview says where', () => {
    const loose = parseLessonText('ครูทักทายนักเรียน\nนักเรียนทำแบบฝึกหัด', { only: 'activities' })
    expect(loose.phases).toEqual([{ name: 'ขั้นนำ', numbered: false, steps: [{ text: 'ครูทักทายนักเรียน\nนักเรียนทำแบบฝึกหัด' }] }])
    expect(loose.issues.some((i) => i.includes('ไม่พบหัวข้อขั้นการสอน'))).toBe(true)
  })

  it('append: activities join the plan\'s stage of the same name; a new numbered stage goes before the summary — one command', async () => {
    const { activitiesImportCommand } = await import('./import.ts')
    const plan = apply(LESSON_TEMPLATE.sample, applyModelCommand(LESSON_TEMPLATE.sample, LEARNING_MODELS[0]), addStepCommand(0, 'กิจกรรมเดิมของครู'))
    const command = activitiesImportCommand(plan, parsed, 'append')!
    expect(command.type === 'set_field' || command.type === 'batch').toBe(true)
    const after = apply(plan, command)
    const phases = phasesOf(after)
    expect(phases[0].steps.map((s) => s.text)).toEqual(['กิจกรรมเดิมของครู', 'ครูนำภาพแผ่นดินเหนียวมาให้นักเรียนสังเกต\nแล้วให้จดสิ่งที่เห็นลงสมุด'])
    expect(phases[0].minutes).toBe(10)
    expect(phases.find((p) => p.name === 'สรุปความรู้ของกลุ่ม')!.index).toBeLessThan(phases.findIndex((p) => p.name === 'ขั้นสรุป'))
    expect(phases[phases.length - 1].steps.map((s) => s.text)).toEqual(['ครูและนักเรียนร่วมกันสรุป'])
  })

  it('replace: the stages become the pasted ones; the printed plan shows times, think questions and media', async () => {
    const { activitiesImportCommand } = await import('./import.ts')
    const after = apply(LESSON_SAMPLES.p100, activitiesImportCommand(LESSON_SAMPLES.p100, parsed, 'replace'))
    expect(phasesOf(after).length).toBe(4)
    const lines = layoutOf({ data: after, numeralStyle: 'arabic', status: 'draft' }, version, SAMPLE_SCHOOL, { part: 'plan' })!.blocks.flatMap((b) => (b.kind === 'paragraph' ? [b.runs.map((r) => r.text).join('')] : []))
    expect(lines).toContain('ขั้นนำเข้าสู่บทเรียน (10 นาที)')
    expect(lines).toContain('ขั้นที่ 1 กำหนดประเด็นปัญหา (10 นาที)')
    expect(lines).toContain('คำถามกระตุ้นคิด ภาพนี้บอกอะไรเกี่ยวกับผู้คนในอดีต?')
    expect(lines).toContain('ตัวอย่างคำตอบ เขามีการบันทึก')
    expect(lines).toContain('มีระบบการเขียน')
    expect(lines).toContain('สื่อ คลิปวิดีโอสั้น')
  })

  it('Hermes: importing activities is a plain command; structuring loose text waits for Phase 6 and changes nothing', () => {
    const imported = compileLessonIntent('lesson.import_activities', { text: ACTIVITIES, mode: 'append' }, LESSON_SAMPLES.p100)
    expect(imported.commands.length).toBe(1)
    expect(() => apply(LESSON_SAMPLES.p100, ...imported.commands)).not.toThrow()
    expect(compileLessonIntent('lesson.structure_activities', { text: 'ข้อความ' }, LESSON_SAMPLES.p100).commands).toEqual([])
  })
})

describe('5C.1 — stage names match loosely when appending', () => {
  it('"กำหนดประเด็นปัญหา" joins the model\'s "การกำหนดประเด็นปัญหา"', async () => {
    const { activitiesImportCommand } = await import('./import.ts')
    const plan = apply(LESSON_TEMPLATE.sample, applyModelCommand(LESSON_TEMPLATE.sample, LEARNING_MODELS[0]))
    const after = apply(plan, activitiesImportCommand(plan, parseLessonText('ขั้นที่ 1 กำหนดประเด็นปัญหา\n1. เล่าสถานการณ์', { only: 'activities' }), 'append'))
    expect(phasesOf(after).length).toBe(phasesOf(plan).length)
    expect(phasesOf(after).find((p) => p.name === 'การกำหนดประเด็นปัญหา')!.steps.map((s) => s.text)).toEqual(['เล่าสถานการณ์'])
  })
})
