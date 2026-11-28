import { describe, expect, it } from 'vitest'

import { createAppDataSources } from '../api/app-data-sources.ts'
import type { DocumentCoreError } from '../core/index.ts'
import { createDemoDirectoryStore, ID } from './demo-directory'
import { orderedUnits, staffAsOf } from './directory-store'
import { createMemoryDirectoryStore } from './memory-directory-store'
import { detectMapping, mappingProblems, rowsToImport, splitFullName, TEMPLATE_HEADER } from './staff-import'
import { cleanStaffInput, nameKey, validateStaff } from './staff-validation'
import { fullName, positionLine } from './types'

const code = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (err) {
    return (err as DocumentCoreError).code ?? (err as Error).message
  }
}

describe('staff validation (mirrors smart_doc_validate_staff)', () => {
  it('accepts a minimal record and rejects what the server rejects', () => {
    expect(validateStaff({ firstName: 'ก', lastName: 'ข' })).toEqual([])
    expect(validateStaff({ firstName: 'ก' })).toEqual(['กรุณากรอกนามสกุล'])
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', salary: 1 })).toContain('ไม่รู้จักช่อง salary')
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', staffType: 'contract_teacher', civilGrade: 2 })[0]).toMatch(/คศ\./)
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', civilGrade: 6 })[0]).toMatch(/1–5/)
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', academicStanding: 'เก่งมาก' })[0]).toMatch(/วิทยฐานะ/)
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', staffType: 'government_employee', academicStanding: 'ชำนาญการ' })[0]).toMatch(/ข้าราชการ/)
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', sortOrder: 1.5 })[0]).toMatch(/จำนวนเต็ม/)
    expect(validateStaff({ firstName: 'ก', lastName: 'ข', workStatus: 'fired' })[0]).toMatch(/สถานะ/)
  })

  it('name key ignores spaces and case (duplicate detection)', () => {
    expect(nameKey('สม ชาย', 'ใจ ดี')).toBe(nameKey('สมชาย', 'ใจดี'))
    expect(nameKey('Sample', 'Teacher')).toBe('sampleteacher')
  })

  it('cleans empty optionals before sending', () => {
    expect(cleanStaffInput({ firstName: ' ก ', lastName: 'ข', position: '', employeeCode: null, civilGrade: 2 })).toEqual({ firstName: 'ก', lastName: 'ข', civilGrade: 2 })
  })

  it('formats names and position lines for documents', () => {
    expect(fullName({ prefix: 'นาย', firstName: 'สุริยา', lastName: 'ปราณี' })).toBe('นายสุริยา ปราณี')
    expect(fullName({ prefix: 'ว่าที่ร้อยตรี', firstName: 'สมชาย', lastName: 'ใจดี' })).toBe('ว่าที่ร้อยตรี สมชาย ใจดี')
    expect(positionLine({ position: 'ครู', academicStanding: 'ชำนาญการพิเศษ', civilGrade: 3 })).toBe('ครู วิทยฐานะชำนาญการพิเศษ')
    expect(positionLine({ position: 'ครู', academicStanding: null, civilGrade: 1 })).toBe('ครู คศ.1')
  })
})

describe('Excel import parsing', () => {
  it('detects Thai headers in any order', () => {
    const m = detectMapping(['ลำดับ', 'ชื่อ - นามสกุล', 'ตำแหน่ง', 'วิทยฐานะ', 'คศ.', 'กลุ่มสาระ', 'ฝ่ายงาน', 'หมายเหตุ'])
    expect(m).toMatchObject({ fullName: 1, position: 2, academicStanding: 3, civilGrade: 4, learningArea: 5, units: 6, note: 7 })
    expect(mappingProblems(m)).toEqual([])
    expect(mappingProblems(detectMapping(['ตำแหน่ง']))).not.toEqual([])
    expect(detectMapping(TEMPLATE_HEADER)).toMatchObject({ prefix: 0, firstName: 1, lastName: 2 })
  })

  it('splits full names with rank prefixes', () => {
    expect(splitFullName('ว่าที่ร้อยตรีสมชาย  ใจดี')).toEqual({ prefix: 'ว่าที่ร้อยตรี', firstName: 'สมชาย', lastName: 'ใจดี' })
    expect(splitFullName('นางสาวมาลี สอนดี')).toEqual({ prefix: 'นางสาว', firstName: 'มาลี', lastName: 'สอนดี' })
  })

  it('normalises Thai digits, คศ., labels and departments', () => {
    const rows = rowsToImport(
      [
        TEMPLATE_HEADER,
        ['นาย', 'ทดสอบ', 'หนึ่ง', 'ครู', 'คศ.๓', 'วิทยฐานะชำนาญการพิเศษ', 'ข้าราชการครู', 'คณิตศาสตร์', 'ฝ่ายบริหารวิชาการ, ฝ่ายบริหารทั่วไป', 'กรรมการ', 'ปฏิบัติงาน', '๑๒๓', ''],
        ['', '', '', '', '', '', '', '', '', '', '', '', ''],
        ['นาง', 'อัตรา', 'จ้าง', 'ครูอัตราจ้าง', 'x', '', 'ครูอัตราจ้าง', '', '', '', 'ย้ายออก', '', ''],
      ],
      detectMapping(TEMPLATE_HEADER),
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      row: 2,
      data: { prefix: 'นาย', firstName: 'ทดสอบ', lastName: 'หนึ่ง', civilGrade: 3, academicStanding: 'ชำนาญการพิเศษ', staffType: 'civil_servant', workStatus: 'active', employeeCode: '123' },
      learningArea: 'คณิตศาสตร์',
      units: [{ name: 'ฝ่ายบริหารวิชาการ', role: 'กรรมการ', primary: true }, { name: 'ฝ่ายบริหารทั่วไป', role: 'กรรมการ', primary: false }],
    })
    expect(rows[1]).toMatchObject({ row: 4, data: { staffType: 'contract_teacher', workStatus: 'transferred_out', civilGrade: -1 } })
    expect(validateStaff(rows[1].data as unknown as Record<string, unknown>).length).toBeGreaterThan(0)
  })
})

describe('directory store (demo, same rules as migration 0035)', () => {
  it('CRUD with position history and duplicate detection', async () => {
    const dir = createDemoDirectoryStore()
    const [{ school }] = await dir.listMySchools()
    expect(school.name).toBe('โรงเรียนสักงามวิทยา')
    const created = await dir.saveStaff(school.id, null, { prefix: 'นาย', firstName: 'ใหม่', lastName: 'ทดลอง', position: 'ครูผู้ช่วย' }, '2026-05-16')
    const updated = await dir.saveStaff(school.id, created.id, { prefix: 'นาย', firstName: 'ใหม่', lastName: 'ทดลอง', position: 'ครู', civilGrade: 1 }, '2026-11-01')
    await dir.saveStaff(school.id, created.id, { prefix: 'นาย', firstName: 'ใหม่', lastName: 'ทดลอง', position: 'ครู', civilGrade: 1, note: 'แก้หมายเหตุ' })
    const history = await dir.listHistory([created.id])
    expect(history.map((h) => h.position)).toEqual(['ครูผู้ช่วย', 'ครู'])
    expect(staffAsOf(updated, history, '2026-06-01').position).toBe('ครูผู้ช่วย')
    expect(staffAsOf(updated, history, '2026-12-01').position).toBe('ครู')
    expect(await code(dir.saveStaff(school.id, null, { firstName: 'ใหม่ ', lastName: ' ทด ลอง' }))).toBe('invalid_command')
    expect(await code(dir.saveStaff(school.id, null, { firstName: 'x', lastName: 'y', employeeCode: 'D001' }))).toBe('invalid_command')
    expect(await code(dir.saveStaff(school.id, null, { firstName: 'x' } as never))).toBe('validation_failed')
    await dir.deleteStaff(created.id)
    expect((await dir.listStaff(school.id)).some((s) => s.id === created.id)).toBe(false)
  })

  it('one person in several departments; hierarchy without cycles', async () => {
    const dir = createDemoDirectoryStore()
    const [{ school }] = await dir.listMySchools()
    const a = await dir.listAssignments(school.id)
    expect(a.filter((x) => x.staffId === ID['st-02']).length).toBe(2)
    expect(await code(dir.saveOrgUnit(school.id, { id: ID['unit-acad'], parentId: ID['unit-acad-reg'], name: 'ฝ่ายบริหารวิชาการ', sortOrder: 10 }))).toBe('validation_failed')
    expect(await code(dir.deleteOrgUnit(ID['unit-acad']))).toBe('invalid_command')
    const sub = await dir.saveOrgUnit(school.id, { parentId: ID['unit-general'], name: 'งานอาคารสถานที่', sortOrder: 1 })
    const order = orderedUnits(await dir.listOrgUnits(school.id)).map(({ unit, depth }) => `${depth}:${unit.name}`)
    expect(order).toContain(`1:${sub.name}`)
    expect(order.indexOf(`1:${sub.name}`)).toBeGreaterThan(order.indexOf('0:ฝ่ายบริหารทั่วไป'))
  })

  it('import: plan (dry run) then all-or-nothing commit', async () => {
    const dir = createDemoDirectoryStore()
    const [{ school }] = await dir.listMySchools()
    const rows = [
      { row: 2, data: { firstName: 'นำเข้า', lastName: 'หนึ่ง', position: 'ครู' }, learningArea: 'ภาษาไทย', units: [{ name: 'ฝ่ายบริหารงานบุคคล', role: 'เจ้าหน้าที่', primary: true }] },
      { row: 3, data: { firstName: 'สมมติ', lastName: 'ทดสอบงาน', employeeCode: 'D001', note: 'อัปเดต' } },
      { row: 4, data: { firstName: 'นำเข้า', lastName: 'หนึ่ง' } },
      { row: 5, data: { firstName: 'ไม่มี', lastName: 'ฝ่าย' }, units: [{ name: 'ฝ่ายสมมุติ' }] },
    ]
    const plan = await dir.importStaff(school.id, { name: 'a.xlsx', sha256: null }, {}, rows, true)
    expect(plan).toMatchObject({ insert: 1, update: 1, error: 2 })
    expect(plan.rows[2].issues).toContain('ชื่อซ้ำกับแถวอื่นในไฟล์')
    expect(await code(dir.importStaff(school.id, { name: 'a.xlsx', sha256: null }, {}, rows, false))).toBe('validation_failed')
    const done = await dir.importStaff(school.id, { name: 'a.xlsx', sha256: null }, {}, rows.slice(0, 2), false)
    expect(done).toMatchObject({ dryRun: false, insert: 1, update: 1 })
    const staff = await dir.listStaff(school.id)
    const imported = staff.find((s) => s.firstName === 'นำเข้า')!
    expect((await dir.listAssignments(school.id)).some((a) => a.staffId === imported.id && a.isPrimary)).toBe(true)
    expect(staff.find((s) => s.employeeCode === 'D001')!.note).toBe('อัปเดต')
    expect((await dir.listImports(school.id))[0]).toMatchObject({ fileName: 'a.xlsx', insertedCount: 1, updatedCount: 1 })
    expect((await dir.listAudit(school.id)).some((e) => e.action === 'import.insert')).toBe(true)
  })

  it('a viewer reads but cannot write', async () => {
    const base = createDemoDirectoryStore()
    const [{ school }] = await base.listMySchools()
    const viewer = createMemoryDirectoryStore({
      school, role: 'viewer', learningAreas: [], orgUnits: [], staff: await base.listStaff(school.id), assignments: [], signers: [],
    })
    expect((await viewer.listStaff(school.id)).length).toBeGreaterThan(0)
    expect(await code(viewer.saveStaff(school.id, null, { firstName: 'ก', lastName: 'ข' }))).toBe('forbidden')
    expect(await code(viewer.updateSchool(school.id, { address: 'x' }))).toBe('forbidden')
    expect(await code(viewer.importStaff(school.id, { name: 'x', sha256: null }, {}, [{ row: 2, data: { firstName: 'ก', lastName: 'ข' } }], true))).toBe('forbidden')
  })
})

describe('Data Source Registry over the directory', () => {
  it('exposes school, staff, org units, learning areas, signers, profile and the existing sources', async () => {
    const dir = createDemoDirectoryStore()
    const registry = createAppDataSources('demo', { directory: dir, profile: async () => ({ id: 'me', displayName: 'ครูทดสอบ', email: 'me@example.com' }) })
    expect(registry.list().map((s) => s.key)).toEqual(['semester', 'classrooms', 'subjects', 'students', 'profile', 'school', 'staff', 'org_units', 'learning_areas', 'signers'])
    const [school] = await registry.get('school')!.search({})
    expect(school.value).toMatchObject({ name: 'โรงเรียนสักงามวิทยา', academicYear: 2569 })
    const [signer] = await registry.get('signers')!.search({})
    expect(signer.value).toMatchObject({ name: 'นายสุริยา ปราณี', role: 'director', isDefault: true })
    expect((await registry.get('profile')!.search({}))[0].value).toMatchObject({ email: 'me@example.com' })
  })

  it('staff source filters by department, learning area, position and status', async () => {
    const registry = createAppDataSources('demo', { directory: createDemoDirectoryStore() })
    const staff = registry.get('staff')!
    const all = await staff.search({})
    expect(all.some((r) => r.label.includes('ย้ายแล้ว'))).toBe(false) // transferred_out hidden by default
    expect((await staff.search({ filters: { status: 'all' } })).length).toBe(all.length + 1)
    const general = await staff.search({ filters: { orgUnitId: ID['unit-general'] } })
    expect(general.map((r) => r.value.name).sort()).toEqual(['ว่าที่ร้อยตรี สมมติ ทดสอบงาน', 'นายจำลองชัย มีสุข', 'นายทดลอง กีฬาเด่น'].sort())
    expect((await staff.search({ filters: { learningAreaId: ID['area-2'] } })).map((r) => r.value.learningArea)).toEqual(['คณิตศาสตร์'])
    expect((await staff.search({ filters: { position: 'ครูอัตราจ้าง' } })).length).toBe(1)
    expect((await staff.search({ text: 'กีฬา' }))[0].value).toMatchObject({ positionLine: 'ครู วิทยฐานะชำนาญการ', primaryUnit: null, units: ['ฝ่ายบริหารทั่วไป'] })
  })

  it('resolve(asOf) returns the position at the document date', async () => {
    const dir = createDemoDirectoryStore()
    const [{ school }] = await dir.listMySchools()
    await dir.saveStaff(school.id, ID['st-04'], { prefix: 'นาย', firstName: 'จำลองชัย', lastName: 'มีสุข', position: 'ครู', civilGrade: 2, academicStanding: 'ชำนาญการ', learningAreaId: ID['area-3'] }, '2026-10-01')
    const staff = createAppDataSources('demo', { directory: dir }).get('staff')!
    expect((await staff.resolve([ID['st-04']], { asOf: '2026-01-01' }))[0].value.positionLine).toBe('ครู คศ.1')
    expect((await staff.resolve([ID['st-04']], { asOf: '2026-12-01' }))[0].value.positionLine).toBe('ครู วิทยฐานะชำนาญการ')
  })

  it('a user with no school sees no directory data', async () => {
    const empty = { listMySchools: async () => [] } as unknown as Parameters<typeof createAppDataSources>[1] extends { directory?: infer D } ? D : never
    const registry = createAppDataSources('demo', { directory: empty })
    expect(await registry.get('staff')!.search({})).toEqual([])
    expect(await registry.get('school')!.search({})).toEqual([])
  })
})

describe('blank Excel template', () => {
  it('is a valid .xlsx whose header the importer recognises', async () => {
    const { buildTemplateWorkbook } = await import('./excel')
    const { read, utils } = await import('xlsx')
    const blob = await buildTemplateWorkbook({ learningAreas: ['ภาษาไทย'], units: ['ฝ่ายบริหารวิชาการ'] })
    const book = read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' })
    expect(book.SheetNames).toEqual(['บุคลากร', 'ค่าที่ใช้ได้'])
    const rows = utils.sheet_to_json<unknown[]>(book.Sheets['บุคลากร'], { header: 1, defval: '' })
    expect(rows[0]).toEqual(TEMPLATE_HEADER)
    expect(mappingProblems(detectMapping(rows[0]))).toEqual([])
    const help = utils.sheet_to_json<unknown[]>(book.Sheets['ค่าที่ใช้ได้'], { header: 1, defval: '' })
    expect(help[1]).toContain('ภาษาไทย')
  })
})
