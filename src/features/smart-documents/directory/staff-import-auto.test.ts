import { describe, expect, it } from 'vitest'
import { utils, write } from 'xlsx'

import { createDemoDirectoryStore } from './demo-directory'
import { buildTemplateWorkbook, readSheetRows } from './excel'
import {
  autoMap, cleanCell, detectMapping, detectMappingDetailed, fieldForHeader, headerKey, IMPORT_FIELDS, keepExistingValues, mappingProblems,
  planCounts, rowsToImport, TEMPLATE_EXAMPLE, TEMPLATE_HEADER, type ImportField,
} from './staff-import'

/** Auto Column Mapping for the staff Excel import: fictional names only. */

const xlsxFile = (name: string, sheets: Record<string, unknown[][]>) => {
  const book = utils.book_new()
  for (const [sheet, rows] of Object.entries(sheets)) utils.book_append_sheet(book, utils.aoa_to_sheet(rows), sheet)
  return new File([write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name)
}

describe('header words', () => {
  it('every alias names exactly one field (no header can mean two things)', () => {
    const owner = new Map<string, ImportField>()
    for (const f of IMPORT_FIELDS) {
      for (const a of f.aliases) {
        const key = headerKey(a)
        expect(key, a).not.toBe('')
        expect(owner.get(key) ?? f.key, `${a} is listed under two fields`).toBe(f.key)
        owner.set(key, f.key)
      }
    }
  })

  it.each<[string[], ImportField]>([
    [['คำนำหน้า', 'คำนำหน้า-ยศ', 'คำนำหน้า/ยศ', 'คำนำหน้านาม', ' คำนำหน้า ', 'คํานําหน้า'], 'prefix'],
    [['ชื่อ', 'ชื่อจริง', 'ชื่อ\u200B'], 'firstName'],
    [['นามสกุล', 'สกุล'], 'lastName'],
    [['ชื่อ-นามสกุล', 'ชื่อ นามสกุล', 'ชื่อ - นามสกุล', 'ชื่อ – นามสกุล', 'ชื่อ-สกุล', 'ชื่อ-นามสกุล (ภาษาไทย)'], 'fullName'],
    [['คศ.', 'คศ', 'ระดับ คศ.', 'ระดับ คศ'], 'civilGrade'],
    [['กลุ่มสาระ', 'กลุ่มสาระการเรียนรู้', 'กลุ่มสาระฯ'], 'learningArea'],
    [['ฝ่าย', 'ฝ่ายงาน'], 'units'],
    [['สถานะ', 'สถานะการปฏิบัติงาน'], 'workStatus'],
    [['ตำแหน่ง'], 'position'],
    [['วิทยฐานะ'], 'academicStanding'],
  ])('%j → %s', (headers, field) => {
    for (const h of headers) expect(fieldForHeader(h), h).toBe(field)
  })

  it('does not guess: unknown or generic headers stay unmapped', () => {
    for (const h of ['ระดับ', 'ประเภท', 'รหัส', 'ชื่อโรงเรียน', 'ชื่อเล่น', 'เลขประจำตัวประชาชน', 'เลขที่ตำแหน่ง', 'ตำแหน่งเลขที่', 'ลำดับ', 'ที่', 'เบอร์โทร', 'วันเกิด', 'สถานะสมรส', 'ฝ่ายที่รับผิดชอบโครงการ', '']) {
      expect(fieldForHeader(h), h).toBeUndefined()
    }
  })
})

describe('mapping one header row', () => {
  it('the Class N template maps every column', () => {
    const { mapping, ambiguous, unused } = detectMappingDetailed(TEMPLATE_HEADER)
    expect(Object.keys(mapping)).toHaveLength(TEMPLATE_HEADER.length)
    expect(new Set(Object.values(mapping)).size).toBe(TEMPLATE_HEADER.length)
    expect(ambiguous).toEqual([])
    expect(unused).toEqual([])
    expect(mapping).toMatchObject({ prefix: 0, firstName: 1, lastName: 2, position: 3, civilGrade: 4, academicStanding: 5, staffType: 6, learningArea: 7, units: 8, unitRole: 9, workStatus: 10, employeeCode: 11, note: 12 })
  })

  it('any column order', () => {
    const shuffled = [...TEMPLATE_HEADER].reverse()
    const m = detectMapping(shuffled)
    for (const [field, col] of Object.entries(detectMapping(TEMPLATE_HEADER))) expect(m[field as ImportField]).toBe(TEMPLATE_HEADER.length - 1 - col)
  })

  it('a lone "ชื่อ" column holds the whole name; "ชื่อสกุล" beside "ชื่อ" is the surname', () => {
    expect(detectMapping(['ที่', 'ชื่อ', 'ตำแหน่ง'])).toEqual({ fullName: 1, position: 2 })
    expect(detectMapping(['ชื่อ', 'ชื่อสกุล'])).toEqual({ firstName: 0, lastName: 1 })
    expect(detectMapping(['ชื่อ-สกุล', 'ตำแหน่ง'])).toEqual({ fullName: 0, position: 1 })
  })

  it('two columns for one field are ambiguous: left unmapped and reported', () => {
    const d = detectMappingDetailed(['ชื่อ-นามสกุล', 'ตำแหน่ง', 'ฝ่าย', 'ฝ่ายงาน', 'สถานะ', 'สถานะการปฏิบัติงาน'])
    expect(d.mapping).toEqual({ fullName: 0, position: 1 })
    expect(d.ambiguous.sort()).toEqual(['units', 'workStatus'])
    expect(d.unused).toEqual([2, 3, 4, 5])
    // two "ชื่อ" columns: no name column is chosen at all
    expect(mappingProblems(detectMapping(['ชื่อ', 'ชื่อ', 'ตำแหน่ง']))).not.toEqual([])
  })
})

describe('finding the header under a title', () => {
  const register = [
    ['ทะเบียนข้าราชการครูและบุคลากรทางการศึกษา'],
    ['โรงเรียนตัวอย่างวิทยา', '', '', 'ปีการศึกษา 2569'],
    [],
    ['ที่', 'ชื่อ - นามสกุล', 'ตำแหน่ง', 'วิทยฐานะ', 'ระดับ คศ.', 'กลุ่มสาระฯ', 'ฝ่าย', 'เบอร์โทร', 'สถานะ'],
    ['1', 'นายสมมติ  ตัวอย่างหนึ่ง', 'ครู', 'ชำนาญการ', 'คศ.2', 'คณิตศาสตร์', 'ฝ่ายบริหารวิชาการ', '000', 'ปฏิบัติงาน'],
    ['2', 'นางสาวสมมติ ตัวอย่างสอง', 'ครู', '', 'คศ.๑', '', '', '', ''],
    [],
    ['ที่', 'ชื่อ - นามสกุล', 'ตำแหน่ง', 'วิทยฐานะ', 'ระดับ คศ.', 'กลุ่มสาระฯ', 'ฝ่าย', 'เบอร์โทร', 'สถานะ'],
    ['3', 'ว่าที่ร้อยตรีสมมติ ตัวอย่างสาม', 'ครูผู้ช่วย', '', '', '', '', '', ''],
  ]

  it('skips the school name and document title, ignores unknown columns', () => {
    const a = autoMap(register)
    expect(a.headerIndex).toBe(3)
    expect(a.problems).toEqual([])
    expect(a.mapping).toEqual({ fullName: 1, position: 2, academicStanding: 3, civilGrade: 4, learningArea: 5, units: 6, workStatus: 8 })
    expect(a.unusedHeaders).toEqual(['ที่', 'เบอร์โทร'])
  })

  it('reads rows under it with the spreadsheet row numbers; a repeated header is not a person', () => {
    const a = autoMap(register)
    const rows = rowsToImport(register, a.mapping, a.headerIndex)
    expect(rows.map((r) => r.row)).toEqual([5, 6, 9])
    expect(rows[0]).toMatchObject({ data: { prefix: 'นาย', firstName: 'สมมติ', lastName: 'ตัวอย่างหนึ่ง', position: 'ครู', academicStanding: 'ชำนาญการ', civilGrade: 2, workStatus: 'active' }, learningArea: 'คณิตศาสตร์', units: [{ name: 'ฝ่ายบริหารวิชาการ', primary: true }] })
    expect(rows[1].data).toMatchObject({ prefix: 'นางสาว', civilGrade: 1 })
    expect(rows[2].data).toMatchObject({ prefix: 'ว่าที่ร้อยตรี', firstName: 'สมมติ', lastName: 'ตัวอย่างสาม' })
  })

  it('no header with a name column: nothing is mapped, a clear problem is returned', () => {
    const a = autoMap([['รายงานงบประมาณ'], ['รายการ', 'จำนวนเงิน'], ['ค่าวัสดุ', '100']])
    expect(a.headerIndex).toBe(-1)
    expect(a.mapping).toEqual({})
    expect(a.problems).toHaveLength(1)
  })

  it('the template example row is never imported; hidden characters do not create a second person', () => {
    expect(rowsToImport([TEMPLATE_HEADER, TEMPLATE_EXAMPLE], detectMapping(TEMPLATE_HEADER))).toEqual([])
    expect(cleanCell(' สม\u200Bมติ\u00A0 ')).toBe('สมมติ')
    expect(cleanCell('คํานํา')).toBe('คำนำ')
  })
})

describe('real .xlsx files', () => {
  it('the downloadable template: all columns map and it previews without the example row', async () => {
    const blob = await buildTemplateWorkbook({ learningAreas: ['ภาษาไทย'], units: ['ฝ่ายบริหารวิชาการ'] })
    const { sheet, rows } = await readSheetRows(new File([blob], 'template.xlsx'))
    expect(sheet).toBe('บุคลากร')
    const a = autoMap(rows)
    expect(a.headerIndex).toBe(0)
    expect(Object.keys(a.mapping)).toHaveLength(TEMPLATE_HEADER.length)
    expect(rowsToImport(rows, a.mapping, a.headerIndex)).toEqual([])
  })

  it('a general register: cover sheet first, title rows, blank rows — row numbers stay those of Excel', async () => {
    const file = xlsxFile('register.xlsx', {
      ปก: [['ทะเบียนบุคลากร'], ['โรงเรียนตัวอย่างวิทยา']],
      รายชื่อ: [['ทะเบียนบุคลากร โรงเรียนตัวอย่างวิทยา'], [], ['ลำดับ', 'คำนำหน้านาม', 'ชื่อจริง', 'สกุล', 'ตำแหน่ง'], ['1', 'นาย', 'สมมติ', 'ตัวอย่างสี่', 'ครู'], [], ['2', 'นาง', 'สมมติ', 'ตัวอย่างห้า', 'ครู']],
    })
    const { sheet, rows } = await readSheetRows(file)
    expect(sheet).toBe('รายชื่อ')
    const a = autoMap(rows)
    expect(a).toMatchObject({ headerIndex: 2, mapping: { prefix: 1, firstName: 2, lastName: 3, position: 4 } })
    expect(rowsToImport(rows, a.mapping, a.headerIndex).map((r) => [r.row, r.data.lastName])).toEqual([[4, 'ตัวอย่างสี่'], [6, 'ตัวอย่างห้า']])
  })
})

describe('preview and commit through the directory rules (demo store = migration 0035 rules)', () => {
  it('counts new / update / duplicate / error; writes nothing before confirm; never creates departments or learning areas', async () => {
    const dir = createDemoDirectoryStore()
    const [{ school }] = await dir.listMySchools()
    const before = { staff: await dir.listStaff(school.id), units: await dir.listOrgUnits(school.id), areas: await dir.listLearningAreas(school.id) }
    const known = before.staff[0]
    const sheet = [
      ['โรงเรียนตัวอย่าง'],
      ['ชื่อ-นามสกุล', 'ตำแหน่ง', 'กลุ่มสาระ', 'ฝ่าย'],
      ['นายใหม่ คนที่หนึ่ง', 'ครู', '', ''],
      [`${known.prefix}${known.firstName} ${known.lastName}`, '', '', ''],
      ['นายใหม่ คนที่หนึ่ง', 'ครู', '', ''],
      ['นางใหม่ คนที่สอง', 'ครู', 'กลุ่มสาระที่ไม่มีอยู่', ''],
      ['นางใหม่ คนที่สาม', 'ครู', '', 'ฝ่ายที่ไม่มีอยู่'],
      ['ชื่อเดียว', 'ครู', '', ''],
    ]
    const a = autoMap(sheet)
    const raw = rowsToImport(sheet, a.mapping, a.headerIndex)
    const first = await dir.importStaff(school.id, { name: 'r.xlsx', sha256: null }, a.mapping as Record<string, number>, raw, true)
    const rows = keepExistingValues(raw, first, before.staff, before.areas)
    const plan = await dir.importStaff(school.id, { name: 'r.xlsx', sha256: null }, a.mapping as Record<string, number>, rows, true)
    expect(planCounts(plan)).toEqual({ insert: 1, update: 1, duplicate: 1, error: 3 })
    // dry runs wrote nothing
    expect(await dir.listStaff(school.id)).toEqual(before.staff)
    expect(await dir.listImports(school.id)).toEqual([])

    // the matched person keeps everything the file did not give
    const kept = rows[1].data
    expect(kept).toMatchObject({ position: known.position, staffType: known.staffType, workStatus: known.workStatus, sortOrder: known.sortOrder })
    if (known.civilGrade != null) expect(kept.civilGrade).toBe(known.civilGrade)
    if (known.employeeCode) expect(kept.employeeCode).toBe(known.employeeCode)
    if (known.learningAreaId) expect(rows[1].learningArea).toBe(before.areas.find((x) => x.id === known.learningAreaId)!.name)

    const valid = rows.filter((r) => plan.rows.find((p) => p.row === r.row)?.action !== 'error')
    const done = await dir.importStaff(school.id, { name: 'r.xlsx', sha256: null }, a.mapping as Record<string, number>, valid, false)
    expect(done).toMatchObject({ insert: 1, update: 1 })
    const after = await dir.listStaff(school.id)
    expect(after).toHaveLength(before.staff.length + 1)
    const same = after.find((s) => s.id === known.id)!
    expect({ ...same, updatedAt: '' }).toEqual({ ...known, updatedAt: '' })
    expect(await dir.listOrgUnits(school.id)).toEqual(before.units)
    expect(await dir.listLearningAreas(school.id)).toEqual(before.areas)
  })

  it('the file wins where it has a value; a non-civil-servant never receives คศ. or วิทยฐานะ', () => {
    const old = { id: 's1', schoolId: 'x', profileId: 'p1', prefix: 'นาย', firstName: 'ก', lastName: 'ข', position: 'ครู', civilGrade: 2, academicStanding: 'ชำนาญการ' as const, staffType: 'civil_servant' as const, learningAreaId: 'a1', workStatus: 'active' as const, employeeCode: '7', note: 'เดิม', sortOrder: 4, updatedAt: '' }
    const plan = { dryRun: true, insert: 0, update: 2, error: 0, rows: [{ row: 2, action: 'update' as const, staffId: 's1', issues: [] }, { row: 3, action: 'insert' as const, staffId: null, issues: [] }] }
    const areas = [{ id: 'a1', schoolId: 'x', name: 'คณิตศาสตร์', sortOrder: 0, isActive: true }]
    const [a, b] = keepExistingValues([
      { row: 2, data: { firstName: 'ก', lastName: 'ข', position: 'ครูอัตราจ้าง', staffType: 'contract_teacher' } },
      { row: 3, data: { firstName: 'ค', lastName: 'ง' } },
    ], plan, [old], areas)
    expect(a.data).toEqual({ firstName: 'ก', lastName: 'ข', prefix: 'นาย', position: 'ครูอัตราจ้าง', staffType: 'contract_teacher', workStatus: 'active', employeeCode: '7', note: 'เดิม', profileId: 'p1', sortOrder: 4 })
    expect(a.learningArea).toBe('คณิตศาสตร์')
    expect(b).toEqual({ row: 3, data: { firstName: 'ค', lastName: 'ง' } })
  })
})
