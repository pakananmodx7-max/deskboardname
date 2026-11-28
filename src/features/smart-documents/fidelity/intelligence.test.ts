import { describe, expect, it } from 'vitest'

import { applyCommand, COMMAND_CATALOG, type DocumentCommand, type FieldSchema, type JsonObject } from '../core/index.ts'
import { detectSourceSchool, findResidualSchoolData, planSchoolAdaptation, type SchoolContext } from './adaptation.ts'
import { checkCommitteeDocument } from './checks/committee.ts'
import { checkExamDocument } from './checks/exam.ts'
import { checkSequence, parseLabel } from './checks/sequence.ts'
import { findThaiDates, splitPersonName } from './checks/thai.ts'
import { summarize } from './checks/types.ts'
import { adaptToSchool, addMember, applyFixes, changeYear, INTENT_CATALOG, moveMember, removeMember, renumber, replacePerson } from './intents.ts'
import { learnFromConfirmedDocument } from './learning.ts'
import { capabilitiesOf, HERMES_CAPABILITIES, MODES, suggestMode } from './modes.ts'

/**
 * Deterministic document intelligence — invented data only. The mistakes in
 * BROKEN are the kinds found in real source documents (duplicate and
 * skipped numbers, a row that lost its group, a missing prefix, one person
 * written two ways, a truncated school name, a wrong weekday).
 */

const SCHEMA: FieldSchema = { type: 'object' }
const apply = (data: JsonObject, commands: DocumentCommand[]) => commands.reduce((d, c) => applyCommand(d, c, SCHEMA), data)

const BROKEN: JsonObject = {
  orderNumber: '๑๓๓ / ๒๕๖๙',
  academicYear: 2569,
  subject: 'แต่งตั้งคณะกรรมการดำเนินกิจกรรมวันสำคัญ',
  issueDate: '2026-08-09',
  body: ['เนื่องในวันพุธ ที่ 11 สิงหาคม 2569 โรงเรียนกำหนดจัดกิจกรรม ณ หอประชุม ในวันอังคารที่ ๑๑ สิงหาคม ๒๕๖๙'],
  school: { name: 'โรงเรียนตัวอย่างวิทยา' },
  signer: { name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทย' },
  groups: [
    {
      label: '1.', name: 'คณะกรรมการอำนวยการ', duties: [{ label: '1.', text: 'อำนวยการและให้คำปรึกษา' }],
      members: [
        { label: '1.1', name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธานกรรมการ' },
        { label: '1.2', name: 'นางสาวจำลอง ทดสอบกิจ', position: 'ครู', role: 'กรรมการ' },
        { label: '1.8', name: 'สมมุติ นามสมมติ', position: 'ครู', role: 'กรรมการและเลขานุการ' },
      ],
    },
    {
      label: '3.', name: 'คณะกรรมการฝ่ายกิจการ', duties: [],
      members: [
        { label: '3.1', name: 'นางทดลอง จำลองกุล', position: 'ครู', role: 'ประธานกรรมการ' },
        { label: '3.3', name: 'นายจำลอง ทดสอบกิจ', position: 'ครู', role: 'รองประธานกรรมการกรรมการ' },
        { label: '5.7', name: 'นางทดลอง จำลอง', position: 'ครู', role: 'กรรมการ' },
        { label: '3.3', name: 'นักเรียนชุมนุมเครื่องเสียง', role: 'กรรมการ' },
      ],
    },
  ],
}

describe('numbering as written in a source', () => {
  it('reads Thai and Arabic labels', () => {
    expect(parseLabel('๒.๑๐ นาย')).toEqual([2, 10])
    expect(parseLabel('5.12')).toEqual([5, 12])
    expect(parseLabel('3)')).toEqual([3])
    expect(parseLabel('นางสาว')).toBeNull()
  })
  it('finds duplicates, gaps, a foreign parent number and missing numbers', () => {
    expect(checkSequence(['1.', '2.', '2.', '5.', null]).map((i) => `${i.index}:${i.kind}→${i.expected}`)).toEqual(['2:duplicate→3', '3:gap→4', '4:missing→5'])
    expect(checkSequence(['3.1', '3.3', '5.7'], [3]).map((i) => i.kind)).toEqual(['gap', 'wrong_parent'])
    expect(checkSequence(['๑.', '๒.', '๓.'])).toEqual([])
  })
})

describe('Mode B — repair & complete (committee document)', () => {
  const findings = checkCommitteeDocument(BROKEN, { schoolName: 'โรงเรียนตัวอย่างวิทยา' })
  const messages = findings.map((f) => f.message).join('\n')
  it('reports each kind of mistake', () => {
    expect(messages).toMatch(/เลขลำดับฝ่าย "3\." ควรเป็น 2/)
    expect(messages).toMatch(/"1\.8" ควรเป็น 1\.3/)
    expect(messages).toMatch(/"5\.7" ควรเป็น 2\.3 \(เลขฝ่ายไม่ตรง\)/)
    expect(messages).toMatch(/"คณะกรรมการฝ่ายกิจการ" ยังไม่มีหน้าที่รับผิดชอบ/)
    expect(messages).toMatch(/"สมมุติ นามสมมติ" ไม่มีคำนำหน้าชื่อ/)
    expect(messages).toMatch(/คำว่า "กรรมการ" ซ้ำ/)
    expect(messages).toMatch(/จำลอง ทดสอบกิจ ใช้คำนำหน้าไม่ตรงกัน: นางสาว \/ นาย/)
    expect(messages).toMatch(/"ทดลอง" สะกดนามสกุลไม่ตรงกัน: จำลอง \/ จำลองกุล/)
    expect(messages).toMatch(/ตรงกับวันอังคาร ไม่ใช่วันพุธ/)
    expect(messages).toMatch(/ไม่ตรงกับชื่อโรงเรียน/)
    expect(messages).toMatch(/เลขไทยและเลขอารบิกปนกัน/)
  })
  it('group entries (pupils, all advisers) are not treated as a person', () => {
    expect(messages).not.toMatch(/นักเรียนชุมนุมเครื่องเสียง.*ไม่มี(คำนำหน้า|นามสกุล)/)
  })
  it('missing duties are handed to Hermes; missing facts to the user — nothing is invented', () => {
    const duties = findings.find((f) => f.rule === 'group_without_duties')
    expect(duties?.needs).toBe('hermes')
    expect(duties?.fix).toBeUndefined()
    expect(findings.filter((f) => f.rule === 'person').every((f) => f.needs === 'user' && !f.fix)).toBe(true)
    expect(findings.filter((f) => f.fix).every((f) => ['numbering', 'repeated_word', 'signer'].includes(f.rule))).toBe(true)
  })
  it('apply_fixes: only the certain fixes become commands; the rest stays open for the user', () => {
    const p = applyFixes(findings)
    const after = apply(BROKEN, p.commands)
    const again = checkCommitteeDocument(after, { schoolName: 'โรงเรียนตัวอย่างวิทยา' })
    expect(again.filter((f) => f.rule === 'numbering')).toEqual([])
    expect((after.signer as JsonObject).position).toBe('ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')
    expect(((after.groups as JsonObject[])[1].members as JsonObject[])[1].role).toBe('รองประธานกรรมการ')
    expect(((after.groups as JsonObject[])[0].members as JsonObject[])[2].name).toBe('สมมุติ นามสมมติ') // not "fixed" by guessing a prefix
    expect(p.open.some((o) => o.startsWith('[Hermes]'))).toBe(true)
    expect(summarize(again).autoFixable).toBe(0)
  })
  it('renumber drops typed numbers so numbering is computed from then on', () => {
    const after = apply(BROKEN, renumber(BROKEN).commands)
    expect(JSON.stringify(after)).not.toContain('"label"')
    expect(checkCommitteeDocument(after).filter((f) => f.rule === 'numbering')).toEqual([])
  })
  it('against the Staff Directory: prefix and position come from the directory', () => {
    const staff = { byName: new Map([['จำลองทดสอบกิจ', { prefix: 'นางสาว', fullName: 'นางสาวจำลอง ทดสอบกิจ', position: 'ครู วิทยฐานะชำนาญการ' }]]) }
    const f = checkCommitteeDocument(BROKEN, { staff })
    expect(f.filter((x) => x.rule === 'staff_directory' && x.fix).map((x) => x.message)).toEqual([
      expect.stringContaining('ตำแหน่งของ นางสาวจำลอง ทดสอบกิจ'),
      expect.stringContaining('คำนำหน้าของ จำลอง ทดสอบกิจ ในเอกสารคือ "นาย"'),
      expect.stringContaining('ตำแหน่งของ นายจำลอง ทดสอบกิจ'),
    ])
    expect(f.some((x) => x.message.includes('ไม่พบ "นางทดลอง จำลองกุล" ในทะเบียนบุคลากร'))).toBe(true)
  })
  it('a clean document has no errors', () => {
    const clean: JsonObject = { ...BROKEN, body: [], signer: { name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' }, groups: [{ name: 'คณะกรรมการอำนวยการ', duties: [{ text: 'อำนวยการ' }], members: [{ name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธานกรรมการ' }, { name: 'นางสาวจำลอง ทดสอบกิจ', position: 'ครู', role: 'กรรมการและเลขานุการ' }] }] }
    expect(summarize(checkCommitteeDocument(clean, { schoolName: 'โรงเรียนตัวอย่างวิทยา' }))).toMatchObject({ errors: 0, warnings: 0, ok: true })
  })
})

describe('Thai helpers', () => {
  it('splits ranks and titles from names', () => {
    expect(splitPersonName('ว่าที่ร้อยตรีหญิงสมมติ ทดสอบกิจ')).toEqual({ prefix: 'ว่าที่ร้อยตรีหญิง', first: 'สมมติ', last: 'ทดสอบกิจ' })
    expect(splitPersonName('นางสาวจำลอง  ตัวอย่าง')).toEqual({ prefix: 'นางสาว', first: 'จำลอง', last: 'ตัวอย่าง' })
    expect(splitPersonName('จ่าสิบเอกทดลอง สมมุติ').prefix).toBe('จ่าสิบเอก')
  })
  it('computes the real weekday of a Buddhist-era date', () => {
    expect(findThaiDates('วันพุธ ที่ 3 มิถุนายน 2569')[0]).toMatchObject({ day: 3, month: 6, yearBE: 2569, actualWeekday: 'พุธ' })
    expect(findThaiDates('๑๒ สิงหาคม พ.ศ. ๒๕๖๙')[0]).toMatchObject({ weekday: null, actualWeekday: 'พุธ' })
  })
})

describe('exam checks', () => {
  it('questions laid out in columns (complete 1..N, different file order) are not reported as wrong numbers', () => {
    const q = (n: number) => ({ label: `${n}.`, text: `ข้อ ${n}`, choices: ['ก', 'ข', 'ค', 'ง'] })
    const f = checkExamDocument({ instructions: 'ให้เลือกคำตอบ', questions: [1, 2, 3, 7, 8, 4, 5, 6].map(q) })
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ rule: 'reading_order', severity: 'info', category: 'layout_fidelity' })
    expect(f[0].fix).toBeUndefined()
  })
  const exam: JsonObject = {
    instructions: '', fullScore: 10,
    questions: [
      { label: '1.', text: 'ข้อหนึ่ง', choices: ['ก', 'ข', 'ค', 'ง'], answer: 2, score: 2 },
      { label: '2.', text: 'ข้อสอง', choices: ['ก', 'ข', 'ค'], answer: 1, score: 2 },
      { label: '2.', text: 'ข้อสาม', choices: ['ก', 'ก', 'ค', 'ง'], answer: 9, score: 2 },
      { label: '5.', text: '', choices: ['ก', 'ข', 'ค', 'ง'], answer: 1, score: 2 },
    ],
  }
  it('duplicate numbers, incomplete and repeated choices, wrong total, missing instructions and answer', () => {
    const f = checkExamDocument(exam)
    const text = f.map((x) => x.message).join('\n')
    expect(text).toMatch(/ไม่มีคำชี้แจง/)
    expect(text).toMatch(/เลขข้อ "2\." ควรเป็น 3/)
    expect(text).toMatch(/เลขข้อ "5\." ควรเป็น 4/)
    expect(text).toMatch(/ข้อ 2 มีตัวเลือก 3 ตัว \(ต้องมี 4\)/)
    expect(text).toMatch(/ข้อ 3 มีตัวเลือกซ้ำกัน/)
    expect(text).toMatch(/ข้อ 3 ไม่มีเฉลยหรือเฉลยไม่อยู่ในตัวเลือก/)
    expect(text).toMatch(/ข้อ 4 ไม่มีโจทย์/)
    expect(text).toMatch(/คะแนนเต็ม 10 ไม่ตรงกับคะแนนรวมของข้อสอบ 8/)
    expect(f.find((x) => x.rule === 'exam_score')?.fix).toEqual({ type: 'set_field', path: ['fullScore'], value: 8 })
  })
})

// ── Mode C ──

const OTHER_SCHOOL: JsonObject = {
  title: 'คำสั่งโรงเรียนสมมุติพิทยาคม “อุปถัมภ์ ๑”',
  subject: 'แต่งตั้งคณะกรรมการดำเนินงาน',
  body: ['ด้วยโรงเรียนสมมุติพิทยาคม “อุปถัมภ์ ๑” กำหนดจัดกิจกรรม ณ ลานอเนกประสงค์ โรงเรียนสมมุติพิทยาคม'],
  affiliation: 'สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาสมมุติ',
  signatureImage: 'media/sign.png',
  signer: { name: 'นายเดิม ผู้บริหารเก่า', position: 'ผู้อำนวยการโรงเรียนสมมุติพิทยาคม “อุปถัมภ์ ๑”' },
  groups: [
    {
      name: 'คณะกรรมการอำนวยการ', duties: [{ text: 'อำนวยการ' }],
      members: [
        { name: 'นายเดิม ผู้บริหารเก่า', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธานกรรมการ' },
        { name: 'นางเดิม รองเก่า', position: 'รองผู้อำนวยการ', role: 'รองประธานกรรมการ' },
        { name: 'นายเดิม วิชาการเก่า', position: 'หัวหน้าฝ่ายวิชาการ', role: 'กรรมการ' },
        { name: 'นางสาวเดิม คณิตเก่า', position: 'หัวหน้ากลุ่มสาระคณิตศาสตร์', role: 'กรรมการ' },
        { name: 'นายเดิม ครูเก่า', position: 'ครู ชำนาญการ', role: 'กรรมการ' },
        { name: 'นักเรียนดุริยางค์', position: 'นักเรียน', role: 'กรรมการ' },
      ],
    },
  ],
}

const CTX: SchoolContext = {
  school: { name: 'โรงเรียนตัวอย่างวิทยา', affiliation: 'สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาตัวอย่าง' },
  signers: [
    { role: 'director', staffId: 's-dir', name: 'นายสมมติ ตัวอย่างดี', positionLine: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' },
    { role: 'deputy_director', staffId: 's-dep', name: 'นางจำลอง รองจริง', positionLine: 'รองผู้อำนวยการโรงเรียน' },
  ],
  staff: [
    { id: 's-ac', name: 'นางสาวทดสอบ วิชาการดี', position: 'ครู', positionLine: 'ครู วิทยฐานะชำนาญการพิเศษ', learningArea: 'ภาษาไทย', units: [{ name: 'ฝ่ายบริหารวิชาการ', role: 'หัวหน้าฝ่าย' }], active: true },
    { id: 's-m1', name: 'นายตัวอย่าง คณิตหนึ่ง', position: 'ครู', positionLine: 'ครู คศ.1', learningArea: 'คณิตศาสตร์', units: [], active: true },
    { id: 's-m2', name: 'นางตัวอย่าง คณิตสอง', position: 'ครู', positionLine: 'ครู วิทยฐานะชำนาญการ', learningArea: 'คณิตศาสตร์', units: [], active: true },
    { id: 's-old', name: 'นายย้ายแล้ว คณิตเก่า', position: 'ครู', positionLine: 'ครู', learningArea: 'คณิตศาสตร์', units: [], active: false },
  ],
}

describe('Mode C — school adaptation', () => {
  it('detects the source school with its full and short names, and its director', () => {
    expect(detectSourceSchool(OTHER_SCHOOL)).toEqual({ name: 'โรงเรียนสมมุติพิทยาคม “อุปถัมภ์ ๑”', variants: ['โรงเรียนสมมุติพิทยาคม “อุปถัมภ์ ๑”', 'โรงเรียนสมมุติพิทยาคม'], director: 'นายเดิม ผู้บริหารเก่า' })
  })
  const plan = planSchoolAdaptation(OTHER_SCHOOL, CTX)
  const after = apply(OTHER_SCHOOL, plan.commands)
  const members = ((after.groups as JsonObject[])[0].members as JsonObject[])

  it('school name, signer and affiliation come from the School Profile; the foreign signature is removed', () => {
    expect(after.title).toBe('คำสั่งโรงเรียนตัวอย่างวิทยา')
    expect((after.body as string[])[0]).toBe('ด้วยโรงเรียนตัวอย่างวิทยา กำหนดจัดกิจกรรม ณ ลานอเนกประสงค์ โรงเรียนตัวอย่างวิทยา')
    expect(after.signer).toEqual({ name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' })
    expect(after.affiliation).toBe('สำนักงานเขตพื้นที่การศึกษามัธยมศึกษาตัวอย่าง')
    expect(after.signatureImage).toBeUndefined()
    expect(plan.replacements.find((r) => r.kind === 'signature')?.status).toBe('remove')
  })
  it('people are mapped by role, never copied: director/deputy/unit head resolved, the rest left for the user', () => {
    expect(plan.slots.map((s) => `${s.rule}:${s.status}:${s.candidates.length}`)).toEqual([
      'director:ready:1', 'deputy_director:ready:1', 'unit_head:ready:1', 'learning_area_head:choose:2', 'member:choose:0', 'group_entry:keep:0',
    ])
    expect(members.map((m) => m.name)).toEqual(['นายสมมติ ตัวอย่างดี', 'นางจำลอง รองจริง', 'นางสาวทดสอบ วิชาการดี', '', '', 'นักเรียนดุริยางค์'])
    expect(members[2].position).toBe('ครู วิทยฐานะชำนาญการพิเศษ')
    expect(plan.slots[3].candidates.map((c) => c.staffId)).toEqual(['s-m1', 's-m2']) // the transferred teacher is not offered
    expect(plan.open.join(' ')).toMatch(/2 ตำแหน่งรอผู้ใช้เลือก/)
  })
  it('no person of the source school survives, and the leftovers check proves it', () => {
    const source = { schoolVariants: plan.sourceSchool!.variants, people: ['นายเดิม ผู้บริหารเก่า', 'นางเดิม รองเก่า', 'นายเดิม วิชาการเก่า', 'นางสาวเดิม คณิตเก่า', 'นายเดิม ครูเก่า'] }
    expect(findResidualSchoolData(after, source, 'โรงเรียนตัวอย่างวิทยา')).toEqual([])
    expect(findResidualSchoolData(OTHER_SCHOOL, source, 'โรงเรียนตัวอย่างวิทยา').length).toBeGreaterThan(8)
  })
  it('what the database does not hold is asked for, never assumed', () => {
    const empty = planSchoolAdaptation(OTHER_SCHOOL, { school: { name: 'โรงเรียนตัวอย่างวิทยา' }, signers: [], staff: [] })
    expect(empty.replacements.find((r) => r.kind === 'signer')).toMatchObject({ to: null, status: 'input' })
    expect(empty.replacements.find((r) => r.kind === 'affiliation')).toMatchObject({ to: null, status: 'input' })
    expect(empty.slots.filter((s) => s.status === 'ready')).toEqual([])
    const out = apply(OTHER_SCHOOL, empty.commands)
    expect((out.signer as JsonObject).name).toBe('นายเดิม ผู้บริหารเก่า') // untouched until the user provides a signer …
    expect(findResidualSchoolData(out, { schoolVariants: [], people: ['นายเดิม ผู้บริหารเก่า'] }).length).toBe(1) // … and the leftovers check keeps flagging it
    expect(planSchoolAdaptation(OTHER_SCHOOL, { school: null, signers: [], staff: [] }).open[0]).toMatch(/School Profile/)
  })
  it('a document of this school is left alone', () => {
    const own = planSchoolAdaptation({ ...OTHER_SCHOOL, title: 'คำสั่งโรงเรียนตัวอย่างวิทยา', body: [], signer: { name: 'ก', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' } }, CTX)
    expect(own.sameSchool).toBe(true)
    expect(own.commands).toEqual([])
  })
})

describe('intents — what Hermes and the editor ask for, compiled without a model', () => {
  it('every deterministic intent compiles to existing client commands (no new command type, no migration)', () => {
    const allowed = new Set(COMMAND_CATALOG.map((c) => c.type))
    const proposals = [
      changeYear(1), replacePerson(BROKEN, 'นางสาวจำลอง ทดสอบกิจ', { id: 's1', name: 'นางใหม่ จำลองแทน', positionLine: 'ครู' }),
      addMember(0, { id: 's2', name: 'นายเพิ่ม ทดสอบ', positionLine: 'ครู' }, 'กรรมการ'), removeMember(BROKEN, 1, 0), moveMember({ group: 0, member: 1 }, { group: 1 }),
      renumber(BROKEN), applyFixes(checkCommitteeDocument(BROKEN)), adaptToSchool(OTHER_SCHOOL, CTX),
    ]
    const flat = (c: DocumentCommand): DocumentCommand[] => (c.type === 'batch' ? c.commands.flatMap(flat) : [c])
    for (const p of proposals) {
      expect(p.commands.length, p.intent).toBeGreaterThan(0)
      for (const c of p.commands.flatMap(flat)) expect(allowed.has(c.type), `${p.intent}: ${c.type}`).toBe(true)
      expect(() => apply(p.intent === 'adapt_to_school' ? OTHER_SCHOOL : BROKEN, p.commands)).not.toThrow()
    }
  })
  it('replace_person changes every list entry and reports what it did not touch', () => {
    const p = replacePerson(BROKEN, 'นายสมมติ ตัวอย่างดี', { id: 's9', name: 'นางใหม่ ผู้บริหาร', positionLine: 'ผู้อำนวยการโรงเรียน' })
    expect(p.summary).toMatch(/1 ตำแหน่ง/)
    expect(p.open.join(' ')).toMatch(/ผู้ลงนาม/)
    expect(replacePerson(BROKEN, 'นายไม่มี ในเอกสาร', { id: 'x', name: 'x', positionLine: '' })).toMatchObject({ commands: [], open: [expect.stringContaining('ไม่พบ')] })
  })
  it('the catalog separates deterministic intents from those that need a language model', () => {
    expect(INTENT_CATALOG.filter((i) => i.llm).map((i) => i.name)).toEqual(['propose_duties', 'improve_language', 'suggest_staff'])
    expect(INTENT_CATALOG.filter((i) => !i.llm).map((i) => i.name)).toEqual(expect.arrayContaining(['change_year', 'renumber', 'adapt_to_school', 'find_residual_school_data', 'validate', 'save_as_template']))
  })
})

describe('working modes', () => {
  it('five modes over one capability set; Hermes is needed only for D', () => {
    expect(MODES.map((m) => m.code).join('')).toBe('ABCDE')
    expect(MODES.filter((m) => m.needsHermes).map((m) => m.code)).toEqual(['D'])
    expect(capabilitiesOf('preserve')).toEqual(['edit_fields'])
    expect(capabilitiesOf('custom', ['school_adaptation', 'improve_language'])).toEqual(['edit_fields', 'school_adaptation', 'improve_language'])
    expect(HERMES_CAPABILITIES.every((c) => !capabilitiesOf('adapt').includes(c))).toBe(true)
  })
  it('suggests a mode from deterministic signals', () => {
    expect(suggestMode({ foreignSchool: true, errors: 3, warnings: 0, missingContent: 0 }).mode).toBe('adapt')
    expect(suggestMode({ foreignSchool: false, errors: 0, warnings: 2, missingContent: 1 }).mode).toBe('repair')
    expect(suggestMode({ foreignSchool: false, errors: 0, warnings: 0, missingContent: 0 }).mode).toBe('preserve')
  })
})

describe('template learning — stored in the template version, not in a model', () => {
  it('confirmed slots become role bindings; structure and duties become defaults; names are not stored', () => {
    const plan = planSchoolAdaptation(OTHER_SCHOOL, CTX)
    const after = apply(OTHER_SCHOOL, plan.commands)
    const learned = learnFromConfirmedDocument(
      { fieldSchema: { type: 'object', properties: { groups: { type: 'array' } } }, dataBindings: {} },
      after,
      [{ slot: plan.slots[0], staffId: 's-dir' }, { slot: plan.slots[2], staffId: 's-ac' }, { slot: plan.slots[3], staffId: 's-m2' }, { slot: plan.slots[4], staffId: 's-m1', keepPerson: true }],
    )
    expect(learned.dataBindings['school.name']).toEqual({ source: 'school', select: 'name' })
    expect(learned.dataBindings['groups[0].members[0]']).toEqual({ source: 'signers', filter: { role: 'director' }, select: 'person' })
    expect(learned.dataBindings['groups[0].members[2]']).toEqual({ source: 'staff', filter: { orgUnit: 'ฝ่ายวิชาการ', head: true }, select: 'person' })
    expect(learned.dataBindings['groups[0].members[3]']).toEqual({ source: 'staff', filter: { learningArea: 'คณิตศาสตร์', head: true }, select: 'person' })
    expect(learned.dataBindings['groups[0].members[4]']).toEqual({ source: 'staff', id: 's-m1', select: 'person' })
    const defaults = JSON.stringify(learned.fieldSchema.properties!.groups.default)
    expect(defaults).toContain('อำนวยการ')
    expect(defaults).toContain('ประธานกรรมการ')
    expect(defaults).not.toMatch(/สมมติ|จำลอง|ทดสอบ/)
  })
})
