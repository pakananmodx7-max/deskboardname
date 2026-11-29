import { describe, expect, it } from 'vitest'

import { applyCommands, validateData, type DataSourceRecord, type DocumentCommand, type FieldSchema, type JsonObject } from '../core/index.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import {
  addDutyCommand, addPeopleCommand, addUnitCommand, autoRolesCommand, boundStaffIds, builderFindings, committeeUnits, copyMemberCommand, DEFAULT_ROLE,
  directoryIndex, loadOf, moveMemberCommand, moveUnitCommand, positionRank, recordSummary, refreshPositions, removeUnitCommand, renameUnitCommand, replaceDutiesCommand, rolesBySize,
  sortMembersCommand, staffLoad,
} from './model.ts'

const order = BUILT_IN_TEMPLATES.find((t) => t.key === 'order')!
const ITEM = order.schema.properties!.groups.items!.properties!.members.items as FieldSchema
const ASOF = '2026-08-03'

/** invented people, in the shape of the `staff` source */
const person = (id: string, prefix: string, first: string, last: string, position: string, o: { grade?: number; standing?: string; unit?: string; status?: string } = {}): DataSourceRecord => ({
  id, label: `${prefix}${first} ${last}`,
  value: { name: `${prefix}${first} ${last}`, prefix, firstName: first, lastName: last, position, civilGrade: o.grade ?? null, academicStanding: o.standing ?? null, primaryUnit: o.unit ?? null, units: o.unit ? [o.unit] : [], workStatus: o.status ?? 'active' },
})
const DIRECTOR = person('s0', 'นาย', 'สมมติ', 'ผู้นำ', 'ผู้อำนวยการโรงเรียน')
const DEPUTY = person('s1', 'นาง', 'ตัวอย่าง', 'รองดี', 'รองผู้อำนวยการโรงเรียน', { grade: 3, standing: 'ชำนาญการพิเศษ' })
const SENIOR = person('s2', 'นาย', 'ทดลอง', 'อาวุโส', 'ครู', { grade: 3, standing: 'ชำนาญการพิเศษ', unit: 'ฝ่ายบริหารวิชาการ' })
const TEACHER = person('s3', 'นางสาว', 'จำลอง', 'ใจดี', 'ครู', { grade: 2, standing: 'ชำนาญการ' })
const JUNIOR = person('s4', 'นาย', 'สมมุติ', 'มือใหม่', 'ครูผู้ช่วย')
const NEW_T = person('s5', 'นาง', 'ทดสอบ', 'ตั้งใจ', 'ครู', { grade: 1 })

const empty: JsonObject = { groups: [{ name: 'คณะกรรมการอำนวยการ', members: [], duties: [], subs: [] }] }
const run = (data: JsonObject, ...commands: (DocumentCommand | null)[]) => applyCommands(data, commands.filter((c): c is DocumentCommand => !!c), order.schema)
const unit = (data: JsonObject, key: string) => committeeUnits(data).find((u) => u.key === key)!
const names = (data: JsonObject, key: string) => unit(data, key).members.map((m) => m.name)
const schemaIssues = (data: JsonObject) => validateData(order.schema, data).filter((i) => i.kind !== 'required')

describe('committee units', () => {
  it('flattens divisions and sub-divisions in page order with their numbers', () => {
    let data = run(empty, addUnitCommand(null, 'ฝ่ายจัดกิจกรรม'))
    data = run(data, addUnitCommand(unit(data, 'groups.1'), 'ฝ่ายสถานที่'), addUnitCommand(unit(data, 'groups.1'), 'ฝ่ายประชาสัมพันธ์'))
    expect(committeeUnits(data).map((u) => `${u.label} ${u.name}`)).toEqual(['1 คณะกรรมการอำนวยการ', '2 ฝ่ายจัดกิจกรรม', '2.1 ฝ่ายสถานที่', '2.2 ฝ่ายประชาสัมพันธ์'])
    expect(schemaIssues(data)).toEqual([])
  })

  it('renames, reorders and removes divisions with ordinary commands', () => {
    let data = run(empty, addUnitCommand(null, 'ฝ่ายสอง'), addUnitCommand(null, 'ฝ่ายสาม'))
    data = run(data, renameUnitCommand(unit(data, 'groups.2'), 'ฝ่ายประเมินผล'))
    data = run(data, moveUnitCommand(unit(data, 'groups.2'), 0))
    expect(committeeUnits(data).map((u) => u.name)).toEqual(['ฝ่ายประเมินผล', 'คณะกรรมการอำนวยการ', 'ฝ่ายสอง'])
    expect(moveUnitCommand(unit(data, 'groups.0'), -1)).toBeNull()
    data = run(data, removeUnitCommand(unit(data, 'groups.2')))
    expect(committeeUnits(data)).toHaveLength(2)
  })
})

describe('placing people', () => {
  it('binds each person to the directory as of the order date, with a default role', () => {
    const { command, added } = addPeopleCommand(unit(empty, 'groups.0'), ITEM, [DEPUTY, SENIOR], ASOF)
    const data = run(empty, command)
    const [deputy, senior] = unit(data, 'groups.0').members
    expect(added).toHaveLength(2)
    expect(deputy).toMatchObject({ name: 'นางตัวอย่าง รองดี', position: 'รองผู้อำนวยการโรงเรียน', grade: 'คศ.3', standing: 'ชำนาญการพิเศษ', staffId: 's1', personSource: 'directory', asOf: ASOF, role: DEFAULT_ROLE })
    expect(senior).toMatchObject({ unit: 'ฝ่ายบริหารวิชาการ', staffId: 's2' })
    expect(schemaIssues(data)).toEqual([])
  })

  it('never puts the same person twice in one division', () => {
    const data = run(empty, addPeopleCommand(unit(empty, 'groups.0'), ITEM, [TEACHER], ASOF).command)
    const again = addPeopleCommand(unit(data, 'groups.0'), ITEM, [TEACHER, JUNIOR], ASOF)
    expect(again.skipped).toEqual([TEACHER.label])
    expect(names(run(data, again.command), 'groups.0')).toEqual([TEACHER.label, JUNIOR.label])
  })

  it('moves a person between divisions, and refuses a move that would double them', () => {
    let data = run(empty, addUnitCommand(null, 'ฝ่ายจัดกิจกรรม'))
    data = run(data, addPeopleCommand(unit(data, 'groups.0'), ITEM, [SENIOR, TEACHER], ASOF).command, addPeopleCommand(unit(data, 'groups.1'), ITEM, [JUNIOR], ASOF).command)
    data = run(data, moveMemberCommand(unit(data, 'groups.0'), 1, unit(data, 'groups.1'), 0))
    expect(names(data, 'groups.0')).toEqual([SENIOR.label])
    expect(names(data, 'groups.1')).toEqual([TEACHER.label, JUNIOR.label])
    // copy keeps the person in both
    data = run(data, copyMemberCommand(unit(data, 'groups.0'), 0, unit(data, 'groups.1')))
    expect(names(data, 'groups.1')).toContain(SENIOR.label)
    expect(moveMemberCommand(unit(data, 'groups.0'), 0, unit(data, 'groups.1'))).toBeNull()
    // within a division a move is a reorder
    data = run(data, moveMemberCommand(unit(data, 'groups.1'), 2, unit(data, 'groups.1'), 0))
    expect(names(data, 'groups.1')[0]).toBe(SENIOR.label)
  })

  it('counts every division a person serves in', () => {
    let data = run(empty, addUnitCommand(null, 'ฝ่ายจัดกิจกรรม'))
    data = run(data, addUnitCommand(unit(data, 'groups.1'), 'ฝ่ายสถานที่'))
    for (const key of ['groups.0', 'groups.1', 'groups.1.subs.0']) data = run(data, addPeopleCommand(unit(data, key), ITEM, [TEACHER], ASOF).command)
    const load = staffLoad(data).get('id:s3')!
    expect(load.units).toEqual(['1. คณะกรรมการอำนวยการ', '2. ฝ่ายจัดกิจกรรม', '2.1. ฝ่ายสถานที่'])
  })
})

describe('roles and order of names', () => {
  it('suggests roles by the size of the committee only when asked', () => {
    expect(rolesBySize(1)).toEqual(['ประธานกรรมการ'])
    expect(rolesBySize(3)).toEqual(['ประธานกรรมการ', 'กรรมการ', 'กรรมการและเลขานุการ'])
    expect(rolesBySize(6)).toEqual(['ประธานกรรมการ', 'รองประธานกรรมการ', 'กรรมการ', 'กรรมการ', 'กรรมการและเลขานุการ', 'กรรมการและผู้ช่วยเลขานุการ'])
    const data = run(empty, addPeopleCommand(unit(empty, 'groups.0'), ITEM, [DIRECTOR, SENIOR, JUNIOR], ASOF).command)
    const done = run(data, autoRolesCommand(unit(data, 'groups.0')))
    expect(unit(done, 'groups.0').members.map((m) => m.role)).toEqual(['ประธานกรรมการ', 'กรรมการ', 'กรรมการและเลขานุการ'])
    expect(autoRolesCommand(unit(done, 'groups.0'))).toBeNull()
  })

  it('ranks positions the way orders list them', () => {
    const ranks = [DIRECTOR, DEPUTY, SENIOR, TEACHER, NEW_T, JUNIOR].map((r) => positionRank(addPeopleCommandItem(r)))
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks)
  })

  it('sorts by role, then seniority, keeping the secretary at the end', () => {
    let data = run(empty, addPeopleCommand(unit(empty, 'groups.0'), ITEM, [JUNIOR, TEACHER, DIRECTOR, SENIOR], ASOF).command)
    const u = unit(data, 'groups.0')
    data = run(data, { type: 'batch', commands: [
      { type: 'update_block_item', path: ['groups', 0, 'members'], index: 0, patch: { role: 'กรรมการและเลขานุการ' } },
      { type: 'update_block_item', path: ['groups', 0, 'members'], index: 2, patch: { role: 'ประธานกรรมการ' } },
    ] })
    expect(u.members).toHaveLength(4)
    data = run(data, sortMembersCommand(unit(data, 'groups.0')))
    expect(names(data, 'groups.0')).toEqual([DIRECTOR.label, SENIOR.label, TEACHER.label, JUNIOR.label])
    expect(sortMembersCommand(unit(data, 'groups.0'))).toBeNull()
  })
})

describe('sort modes: the appointed role always comes first', () => {
  // the chair is a junior teacher, a deputy director is only กรรมการ
  const people = (data: JsonObject) => run(data, addPeopleCommand(unit(data, 'groups.0'), ITEM, [DEPUTY, JUNIOR, TEACHER, SENIOR, NEW_T], ASOF).command)
  const roles = (data: JsonObject) => run(data, { type: 'batch', commands: [
    { type: 'update_block_item', path: ['groups', 0, 'members'], index: 1, patch: { role: 'ประธานกรรมการ' } },
    { type: 'update_block_item', path: ['groups', 0, 'members'], index: 2, patch: { role: 'กรรมการและเลขานุการ' } },
  ] })
  const base = roles(people(empty))

  it('never lets position or คศ. outrank the role (any mode)', () => {
    for (const mode of ['role', 'position', 'name'] as const) {
      const sorted = names(run(base, sortMembersCommand(unit(base, 'groups.0'), mode)), 'groups.0')
      expect(sorted[0], mode).toBe(JUNIOR.label) // ประธาน, although ครูผู้ช่วย
      expect(sorted.at(-1), mode).toBe(TEACHER.label) // เลขานุการ last
    }
  })

  it('role: keeps the user\'s own order within a role', () => {
    expect(names(run(base, sortMembersCommand(unit(base, 'groups.0'), 'role')), 'groups.0')).toEqual([JUNIOR.label, DEPUTY.label, SENIOR.label, NEW_T.label, TEACHER.label])
  })

  it('position: official position then วิทยฐานะ within a role — คศ. alone does not rank', () => {
    expect(names(run(base, sortMembersCommand(unit(base, 'groups.0'), 'position')), 'groups.0')).toEqual([JUNIOR.label, DEPUTY.label, SENIOR.label, NEW_T.label, TEACHER.label])
    // two teachers who differ only in คศ. keep their order
    const a = { name: 'นายก ก', position: 'ครู', grade: 'คศ.3', role: 'กรรมการ' }
    const b = { name: 'นายข ข', position: 'ครู', grade: 'คศ.1', role: 'กรรมการ' }
    expect(positionRank(a)).toBe(positionRank(b))
  })

  it('name: Thai alphabetical by first name within a role', () => {
    const sorted = names(run(base, sortMembersCommand(unit(base, 'groups.0'), 'name')), 'groups.0')
    expect(sorted.slice(1, 4)).toEqual([DEPUTY.label, SENIOR.label, NEW_T.label]) // ตัวอย่าง, ทดลอง, ทดสอบ (ต before ท; ล before ส)
  })

  it('a sort is one command: undone by restoring the previous revision, never by a special path', () => {
    const command = sortMembersCommand(unit(base, 'groups.0'), 'name')
    expect(command?.type).toBe('set_field')
    expect(sortMembersCommand(unit(run(base, command), 'groups.0'), 'name')).toBeNull()
  })
})

describe('duties and checks', () => {
  it('adds, replaces and validates duties', () => {
    let data = run(empty, addDutyCommand(unit(empty, 'groups.0'), 'ให้คำปรึกษา'))
    data = run(data, replaceDutiesCommand(unit(data, 'groups.0'), ['วางแผน', 'ติดตามผล']))
    expect(unit(data, 'groups.0').duties.map((d) => d.text)).toEqual(['วางแผน', 'ติดตามผล'])
    expect(schemaIssues(data)).toEqual([])
  })

  it('reports a division without a chair, people or duties — sub-divisions included', () => {
    let data = run(empty, addUnitCommand(unit(empty, 'groups.0'), 'ฝ่ายย่อย'))
    data = run(data, addPeopleCommand(unit(data, 'groups.0'), ITEM, [SENIOR, TEACHER], ASOF).command)
    const findings = builderFindings(data)
    expect(findings.some((f) => f.rule === 'roles' && f.unit.startsWith('1.'))).toBe(true)
    expect(findings.some((f) => f.rule === 'group_without_members' && f.unit.startsWith('1.1'))).toBe(true)
    expect(findings.some((f) => f.rule === 'group_without_duties')).toBe(true)
  })
})

describe('positions as of the order date', () => {
  it('updates positions that changed since the person was placed, and lists the change', () => {
    const data = run(empty, addPeopleCommand(unit(empty, 'groups.0'), ITEM, [NEW_T, TEACHER], ASOF).command)
    const promoted = person('s5', 'นาง', 'ทดสอบ', 'ตั้งใจ', 'ครู', { grade: 2, standing: 'ชำนาญการ' })
    const { command, changes, missing } = refreshPositions(data, ITEM, directoryIndex([promoted, TEACHER]), '2027-08-01')
    expect(missing).toEqual([])
    expect(changes.map((c) => `${c.field}: ${c.from} → ${c.to}`)).toEqual(['ระดับ คศ.: คศ.1 → คศ.2', 'วิทยฐานะ: — → ชำนาญการ'])
    const next = run(data, command)
    expect(unit(next, 'groups.0').members[0]).toMatchObject({ grade: 'คศ.2', standing: 'ชำนาญการ', asOf: '2027-08-01', role: DEFAULT_ROLE })
    expect(boundStaffIds(next)).toEqual(['s5', 's3'])
  })

  it('reports people who left or are not in the directory, and keeps them for the user to decide', () => {
    const data = run(empty, addPeopleCommand(unit(empty, 'groups.0'), ITEM, [TEACHER, SENIOR], ASOF).command)
    const left = person('s3', 'นางสาว', 'จำลอง', 'ใจดี', 'ครู', { grade: 2, standing: 'ชำนาญการ', status: 'transferred_out' })
    const { missing } = refreshPositions(data, ITEM, directoryIndex([left]), ASOF)
    expect(missing.map((m) => `${m.name}: ${m.reason}`)).toEqual([`${TEACHER.label}: ไม่ได้ปฏิบัติงานแล้วตามทะเบียน`, `${SENIOR.label}: ไม่พบในทะเบียนบุคลากร`])
  })

  it('links a name typed by hand only when exactly one person in the directory has it', () => {
    const typed = (name: string, position: string): JsonObject => ({ name, position, role: 'กรรมการ' })
    const data: JsonObject = { groups: [{ name: 'ฝ่ายเดิม', duties: [], subs: [], members: [typed('นายทดลอง อาวุโส', 'ครู'), typed('นางสาวไม่มี ในทะเบียน', 'ครู'), typed('นายซ้ำ ชื่อกัน', 'ครู'), typed('คณะครูกลุ่มสาระวิทยาศาสตร์', '')] }] }
    const twin1 = person('t1', 'นาย', 'ซ้ำ', 'ชื่อกัน', 'ครู')
    const twin2 = person('t2', 'นาย', 'ซ้ำ', 'ชื่อกัน', 'ครูผู้ช่วย')
    const { command, changes, missing } = refreshPositions(data, ITEM, directoryIndex([SENIOR, twin1, twin2]), ASOF)
    expect(changes.filter((c) => c.field === 'ทะเบียนบุคลากร').map((c) => c.name)).toEqual(['นายทดลอง อาวุโส'])
    expect(missing.map((m) => `${m.name}: ${m.reason}`)).toEqual([
      'นางสาวไม่มี ในทะเบียน: ไม่ได้ผูกกับทะเบียนบุคลากร — ตำแหน่งยังเป็นข้อความเดิม',
      'นายซ้ำ ชื่อกัน: ทะเบียนมีชื่อนี้มากกว่าหนึ่งคน — เลือกคนให้ถูกต้อง',
    ])
    const next = run(data, command)
    expect(unit(next, 'groups.0').members[0]).toMatchObject({ staffId: 's2', grade: 'คศ.3', standing: 'ชำนาญการพิเศษ', personSource: 'directory', role: 'กรรมการ' })
    // the people who were not linked are untouched
    expect(unit(next, 'groups.0').members.slice(1)).toEqual(unit(data, 'groups.0').members.slice(1))
  })

  it('counts a person typed by hand against the directory record of the same name', () => {
    const data: JsonObject = { groups: [{ name: 'ฝ่ายเดิม', duties: [], subs: [], members: [{ name: 'นางสาวจำลอง ใจดี', role: 'กรรมการ' }] }] }
    expect(loadOf(staffLoad(data), TEACHER)?.units).toEqual(['1. ฝ่ายเดิม'])
    expect(loadOf(staffLoad(data), SENIOR)).toBeUndefined()
  })

  it('summarises a directory record the way the order prints it', () => {
    expect(recordSummary(SENIOR, ASOF)).toBe('ครูชำนาญการพิเศษ · ฝ่ายบริหารวิชาการ')
    expect(recordSummary(NEW_T, ASOF)).toBe('ครู คศ.1')
  })
})

function addPeopleCommandItem(record: DataSourceRecord): JsonObject {
  const c = addPeopleCommand({ key: 'x', path: ['groups', 0], label: '1', depth: 1, name: '', members: [], duties: [], listPath: ['groups'], index: 0, siblings: 1 }, ITEM, [record], ASOF).command
  return (c as { item: JsonObject }).item
}
