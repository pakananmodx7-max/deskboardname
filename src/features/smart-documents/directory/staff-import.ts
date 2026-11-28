import { toArabicDigits } from '../core/numerals.ts'
import { ACADEMIC_STANDINGS, STAFF_TYPES, WORK_STATUSES, type StaffImportRow, type StaffInput, type StaffType, type WorkStatus } from './types'

/**
 * Excel import, step 1–3 (no network): detect column mapping from the header
 * row, turn spreadsheet rows into StaffImportRow, normalise Thai input (Thai
 * digits, "คศ.2", Thai labels of staff type/status). Duplicate detection and
 * the insert/update plan come from the server dry run (or the demo store).
 */

export type ImportField =
  | 'prefix' | 'firstName' | 'lastName' | 'fullName' | 'position' | 'civilGrade' | 'academicStanding' | 'staffType'
  | 'learningArea' | 'units' | 'unitRole' | 'workStatus' | 'employeeCode' | 'note'

export const IMPORT_FIELDS: { key: ImportField; label: string; aliases: string[] }[] = [
  { key: 'prefix', label: 'คำนำหน้า/ยศ', aliases: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'ยศ', 'prefix', 'title'] },
  { key: 'firstName', label: 'ชื่อ', aliases: ['ชื่อ', 'firstname', 'first name', 'name'] },
  { key: 'lastName', label: 'นามสกุล', aliases: ['นามสกุล', 'lastname', 'last name', 'surname'] },
  { key: 'fullName', label: 'ชื่อ-นามสกุล (ช่องเดียว)', aliases: ['ชื่อ-นามสกุล', 'ชื่อ - นามสกุล', 'ชื่อสกุล', 'fullname', 'full name'] },
  { key: 'position', label: 'ตำแหน่ง', aliases: ['ตำแหน่ง', 'ตำแหน่งทางราชการ', 'position'] },
  { key: 'civilGrade', label: 'ระดับ คศ.', aliases: ['คศ', 'คศ.', 'ระดับ', 'ระดับ คศ.', 'อันดับ'] },
  { key: 'academicStanding', label: 'วิทยฐานะ', aliases: ['วิทยฐานะ', 'academic standing'] },
  { key: 'staffType', label: 'ประเภทบุคลากร', aliases: ['ประเภท', 'ประเภทบุคลากร', 'staff type'] },
  { key: 'learningArea', label: 'กลุ่มสาระการเรียนรู้', aliases: ['กลุ่มสาระ', 'กลุ่มสาระการเรียนรู้', 'learning area'] },
  { key: 'units', label: 'ฝ่ายงาน (คั่นด้วย ,)', aliases: ['ฝ่าย', 'ฝ่ายงาน', 'ฝ่ายงานประจำ', 'department'] },
  { key: 'unitRole', label: 'ตำแหน่งในฝ่ายงาน', aliases: ['ตำแหน่งในฝ่าย', 'ตำแหน่งในฝ่ายงาน', 'หน้าที่ในฝ่าย'] },
  { key: 'workStatus', label: 'สถานะการปฏิบัติงาน', aliases: ['สถานะ', 'สถานะการปฏิบัติงาน', 'status'] },
  { key: 'employeeCode', label: 'เลขประจำตัว', aliases: ['เลขประจำตัว', 'รหัส', 'รหัสบุคลากร', 'เลขที่ตำแหน่ง', 'employee code'] },
  { key: 'note', label: 'หมายเหตุ', aliases: ['หมายเหตุ', 'note'] },
]

/** Column index per field (−1 = not mapped). */
export type ColumnMapping = Partial<Record<ImportField, number>>

const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase()

export function detectMapping(header: unknown[]): ColumnMapping {
  const mapping: ColumnMapping = {}
  const used = new Set<number>()
  // exact alias match first, then "starts with"
  for (const pass of ['exact', 'prefix'] as const) {
    for (const field of IMPORT_FIELDS) {
      if (mapping[field.key] !== undefined) continue
      const index = header.findIndex((h, i) => {
        if (used.has(i)) return false
        const cell = norm(h)
        return field.aliases.some((a) => (pass === 'exact' ? cell === a.toLowerCase() : cell.startsWith(a.toLowerCase())))
      })
      if (index >= 0) {
        mapping[field.key] = index
        used.add(index)
      }
    }
  }
  return mapping
}

export function mappingProblems(mapping: ColumnMapping): string[] {
  const has = (k: ImportField) => mapping[k] !== undefined && mapping[k]! >= 0
  if (has('fullName') || (has('firstName') && has('lastName'))) return []
  return ['ต้องเลือกคอลัมน์ "ชื่อ" และ "นามสกุล" หรือ "ชื่อ-นามสกุล"']
}

const PREFIXES = ['ว่าที่ร้อยตรีหญิง', 'ว่าที่ร้อยตรี', 'นางสาว', 'นาง', 'นาย', 'ดร.', 'จ่าสิบเอก', 'สิบเอก']

/** "นายสมชาย ใจดี" → { prefix: "นาย", firstName: "สมชาย", lastName: "ใจดี" } */
export function splitFullName(full: string): { prefix: string; firstName: string; lastName: string } {
  let rest = full.replace(/\s+/g, ' ').trim()
  let prefix = ''
  for (const p of PREFIXES) {
    if (rest.startsWith(p)) {
      prefix = p
      rest = rest.slice(p.length).trim()
      break
    }
  }
  const [firstName = '', ...last] = rest.split(' ')
  return { prefix, firstName, lastName: last.join(' ') }
}

function parseGrade(raw: string): number | null | 'invalid' {
  const s = toArabicDigits(raw).replace(/\s+/g, '').replace(/^คศ\.?/i, '')
  if (!s || s === '-') return null
  const n = Number(s)
  return Number.isInteger(n) ? n : 'invalid'
}

function parseStaffType(raw: string): StaffType | string | undefined {
  const s = raw.trim()
  if (!s) return undefined
  const byLabel = STAFF_TYPES.find((t) => t.label === s || t.key === s)
  if (byLabel) return byLabel.key
  if (s.startsWith('ข้าราชการ')) return 'civil_servant'
  return s // the server will report it as invalid
}

function parseStatus(raw: string): WorkStatus | string | undefined {
  const s = raw.trim()
  if (!s) return undefined
  return WORK_STATUSES.find((w) => w.label === s || w.key === s)?.key ?? s
}

/** Header row = rows[0]. Empty rows are skipped. */
export function rowsToImport(rows: unknown[][], mapping: ColumnMapping): StaffImportRow[] {
  const out: StaffImportRow[] = []
  rows.slice(1).forEach((cells, i) => {
    const get = (f: ImportField) => {
      const idx = mapping[f]
      return idx === undefined || idx < 0 ? '' : String(cells[idx] ?? '').trim()
    }
    if (cells.every((c) => String(c ?? '').trim() === '')) return
    let { prefix, firstName, lastName } = { prefix: get('prefix'), firstName: get('firstName'), lastName: get('lastName') }
    if (!firstName && !lastName && get('fullName')) {
      const split = splitFullName(get('fullName'))
      prefix = prefix || split.prefix
      firstName = split.firstName
      lastName = split.lastName
    }
    const data: StaffInput & Record<string, unknown> = { firstName, lastName }
    if (prefix) data.prefix = prefix
    if (get('position')) data.position = get('position')
    const grade = parseGrade(get('civilGrade'))
    if (grade === 'invalid') data.civilGrade = -1
    else if (grade !== null) data.civilGrade = grade
    const standing = get('academicStanding').replace(/^วิทยฐานะ/, '').trim()
    if (standing && standing !== '-') data.academicStanding = (ACADEMIC_STANDINGS.find((a) => a === standing) ?? standing) as never
    const type = parseStaffType(get('staffType'))
    if (type) data.staffType = type as StaffType
    const status = parseStatus(get('workStatus'))
    if (status) data.workStatus = status as WorkStatus
    if (get('employeeCode')) data.employeeCode = toArabicDigits(get('employeeCode'))
    if (get('note')) data.note = get('note')

    const unitNames = get('units').split(/[,，;\n]/).map((u) => u.trim()).filter(Boolean)
    const role = get('unitRole')
    out.push({
      row: i + 2,
      data,
      learningArea: get('learningArea') || undefined,
      units: unitNames.length ? unitNames.map((name, idx) => ({ name, role, primary: idx === 0 })) : undefined,
    })
  })
  return out
}

/** Header + one example row for the downloadable template. */
export const TEMPLATE_HEADER = [
  'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'ตำแหน่ง', 'คศ.', 'วิทยฐานะ', 'ประเภทบุคลากร',
  'กลุ่มสาระการเรียนรู้', 'ฝ่ายงาน', 'ตำแหน่งในฝ่ายงาน', 'สถานะการปฏิบัติงาน', 'เลขประจำตัว', 'หมายเหตุ',
]
export const TEMPLATE_EXAMPLE = [
  'นาย', 'ตัวอย่าง', 'ลบแถวนี้', 'ครู', '2', 'ชำนาญการ', 'ข้าราชการครูและบุคลากรทางการศึกษา',
  'คณิตศาสตร์', 'ฝ่ายบริหารวิชาการ, ฝ่ายบริหารทั่วไป', 'กรรมการ', 'ปฏิบัติงาน', '', '',
]
