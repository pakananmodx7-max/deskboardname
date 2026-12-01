import { toArabicDigits } from '../core/numerals.ts'
import { ACADEMIC_STANDINGS, STAFF_TYPES, WORK_STATUSES, type ImportPlan, type LearningArea, type StaffImportRow, type StaffInput, type StaffMember, type StaffType, type WorkStatus } from './types'

/**
 * Excel import, step 1–3 (no network): detect column mapping from the header
 * row, turn spreadsheet rows into StaffImportRow, normalise Thai input (Thai
 * digits, "คศ.2", Thai labels of staff type/status). Duplicate detection and
 * the insert/update plan come from the server dry run (or the demo store).
 */

export type ImportField =
  | 'prefix' | 'firstName' | 'lastName' | 'fullName' | 'position' | 'civilGrade' | 'academicStanding' | 'staffType'
  | 'learningArea' | 'units' | 'unitRole' | 'workStatus' | 'employeeCode' | 'note'

/**
 * Header words per field. Matching is EXACT after normalising (case, spaces,
 * dots, hyphens, slashes, "ฯ", text in brackets, "ํา" → "ำ"), never "starts
 * with": a header that is not on this list stays unmapped instead of being
 * guessed (e.g. "ระดับ", "ประเภท", "รหัส", "เลขที่ตำแหน่ง", "เลขประจำตัวประชาชน").
 */
export const IMPORT_FIELDS: { key: ImportField; label: string; aliases: string[] }[] = [
  { key: 'prefix', label: 'คำนำหน้า/ยศ', aliases: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'คำนำหน้านาม', 'คำนำหน้า-ยศ', 'คำนำหน้า/ยศ', 'ยศ', 'ยศ/คำนำหน้า', 'prefix', 'title'] },
  { key: 'firstName', label: 'ชื่อ', aliases: ['ชื่อ', 'ชื่อจริง', 'ชื่อตัว', 'firstname', 'first name'] },
  { key: 'lastName', label: 'นามสกุล', aliases: ['นามสกุล', 'สกุล', 'lastname', 'last name', 'surname'] },
  { key: 'fullName', label: 'ชื่อ-นามสกุล (ช่องเดียว)', aliases: ['ชื่อ-นามสกุล', 'ชื่อ นามสกุล', 'ชื่อ-สกุล', 'ชื่อและนามสกุล', 'ชื่อ-ชื่อสกุล', 'รายชื่อ', 'รายชื่อบุคลากร', 'ชื่อบุคลากร', 'fullname', 'full name'] },
  { key: 'position', label: 'ตำแหน่ง', aliases: ['ตำแหน่ง', 'ตำแหน่งทางราชการ', 'ตำแหน่งปัจจุบัน', 'position'] },
  { key: 'civilGrade', label: 'ระดับ คศ.', aliases: ['คศ.', 'ระดับ คศ.', 'อันดับ', 'อันดับ คศ.', 'civil grade'] },
  { key: 'academicStanding', label: 'วิทยฐานะ', aliases: ['วิทยฐานะ', 'academic standing'] },
  { key: 'staffType', label: 'ประเภทบุคลากร', aliases: ['ประเภทบุคลากร', 'ประเภทการจ้าง', 'staff type'] },
  { key: 'learningArea', label: 'กลุ่มสาระการเรียนรู้', aliases: ['กลุ่มสาระ', 'กลุ่มสาระฯ', 'กลุ่มสาระการเรียนรู้', 'learning area'] },
  { key: 'units', label: 'ฝ่ายงาน (คั่นด้วย ,)', aliases: ['ฝ่าย', 'ฝ่ายงาน', 'ฝ่ายงานประจำ', 'กลุ่มงาน', 'department'] },
  { key: 'unitRole', label: 'ตำแหน่งในฝ่ายงาน', aliases: ['ตำแหน่งในฝ่าย', 'ตำแหน่งในฝ่ายงาน', 'หน้าที่ในฝ่าย', 'หน้าที่ในฝ่ายงาน', 'บทบาทในฝ่ายงาน'] },
  { key: 'workStatus', label: 'สถานะการปฏิบัติงาน', aliases: ['สถานะ', 'สถานะการปฏิบัติงาน', 'สถานะการทำงาน', 'status'] },
  { key: 'employeeCode', label: 'เลขประจำตัว', aliases: ['เลขประจำตัว', 'รหัสบุคลากร', 'รหัสประจำตัว', 'เลขประจำตัวบุคลากร', 'employee code'] },
  { key: 'note', label: 'หมายเหตุ', aliases: ['หมายเหตุ', 'note'] },
]

/** Column index per field (−1 = not mapped). */
export type ColumnMapping = Partial<Record<ImportField, number>>

/** Cell text as people meant it: no zero-width characters, NBSP as space, "ํา" as "ำ", single spaces. */
export function cleanCell(value: unknown): string {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u0E4D\u0E32/g, '\u0E33')
    .replace(/[\s\u00A0]+/g, ' ')
    .trim()
}

/** Header comparison key: "ชื่อ - นามสกุล" = "ชื่อ-นามสกุล" = "ชื่อ นามสกุล"; "ระดับ คศ." = "ระดับคศ"; "(…)" hints dropped. */
export function headerKey(value: unknown): string {
  return cleanCell(value)
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[\s.\-–—_/\\:：*ฯ]/g, '')
}

const ALIAS_FIELD = new Map<string, ImportField>()
for (const f of IMPORT_FIELDS) for (const a of f.aliases) ALIAS_FIELD.set(headerKey(a), f.key)

const fieldLabel = (k: ImportField) => IMPORT_FIELDS.find((f) => f.key === k)!.label

/** Field a header names, or undefined (unknown headers are never guessed). */
export function fieldForHeader(header: unknown): ImportField | undefined {
  return ALIAS_FIELD.get(headerKey(header))
}

/**
 * Mapping from one header row. A field named by two columns is ambiguous and
 * left unmapped (reported in `ambiguous`). A lone "ชื่อ" column without a
 * "นามสกุล" column holds the whole name, so it is read as ชื่อ-นามสกุล.
 */
export function detectMappingDetailed(header: unknown[]): { mapping: ColumnMapping; ambiguous: ImportField[]; unused: number[] } {
  const seen = new Map<ImportField, number[]>()
  const unused: number[] = []
  header.forEach((h, i) => {
    const field = fieldForHeader(h)
    if (field) seen.set(field, [...(seen.get(field) ?? []), i])
    else if (cleanCell(h)) unused.push(i)
  })
  const mapping: ColumnMapping = {}
  const ambiguous: ImportField[] = []
  for (const [field, cols] of seen) {
    if (cols.length === 1) mapping[field] = cols[0]
    else {
      ambiguous.push(field)
      unused.push(...cols)
    }
  }
  // "ชื่อ-สกุล"/"ชื่อสกุล" is the whole name, except beside a "ชื่อ" column, where it is the surname
  if (mapping.fullName !== undefined && mapping.firstName !== undefined && mapping.lastName === undefined && headerKey(header[mapping.fullName]) === headerKey('ชื่อสกุล')) {
    mapping.lastName = mapping.fullName
    delete mapping.fullName
  }
  if (mapping.firstName !== undefined && mapping.lastName === undefined && mapping.fullName === undefined && !ambiguous.includes('lastName')) {
    mapping.fullName = mapping.firstName
    delete mapping.firstName
  }
  return { mapping, ambiguous, unused: unused.sort((a, b) => a - b) }
}

export function detectMapping(header: unknown[]): ColumnMapping {
  return detectMappingDetailed(header).mapping
}

export function mappingProblems(mapping: ColumnMapping): string[] {
  const has = (k: ImportField) => mapping[k] !== undefined && mapping[k]! >= 0
  if (has('fullName') || (has('firstName') && has('lastName'))) return []
  return ['ต้องเลือกคอลัมน์ "ชื่อ" และ "นามสกุล" หรือ "ชื่อ-นามสกุล"']
}

/** Rows above the header that may hold a school name or a document title. */
export const HEADER_SCAN_ROWS = 15

export interface AutoMapResult {
  /** Index of the header row in `rows`, −1 = none found. */
  headerIndex: number
  mapping: ColumnMapping
  /** Fields named by more than one column (left unmapped, not guessed). */
  ambiguous: ImportField[]
  /** Header texts of columns that are not used. */
  unusedHeaders: string[]
  /** Blocking problems (nothing can be previewed until fixed in advanced settings). */
  problems: string[]
}

/**
 * Find the header row (titles such as the school name above it are skipped)
 * and map its columns. The header is the row among the first HEADER_SCAN_ROWS
 * that names a person column and the most known fields; ties go to the upper row.
 */
export function autoMap(rows: unknown[][]): AutoMapResult {
  let best: { index: number; score: number; detail: ReturnType<typeof detectMappingDetailed> } | null = null
  rows.slice(0, HEADER_SCAN_ROWS).forEach((row, index) => {
    const detail = detectMappingDetailed(row ?? [])
    if (mappingProblems(detail.mapping).length) return
    const score = Object.keys(detail.mapping).length
    if (!best || score > best.score) best = { index, score, detail }
  })
  const found = best as { index: number; detail: ReturnType<typeof detectMappingDetailed> } | null
  if (!found) {
    return { headerIndex: -1, mapping: {}, ambiguous: [], unusedHeaders: [], problems: ['ไม่พบแถวหัวตารางที่มีคอลัมน์ "ชื่อ" และ "นามสกุล" หรือ "ชื่อ-นามสกุล" — เลือกเองได้ในตั้งค่าขั้นสูง'] }
  }
  const header = rows[found.index]
  return {
    headerIndex: found.index,
    mapping: found.detail.mapping,
    ambiguous: found.detail.ambiguous,
    unusedHeaders: found.detail.unused.map((i) => cleanCell(header[i])).filter(Boolean),
    problems: [],
  }
}

export function ambiguityNotes(ambiguous: ImportField[]): string[] {
  return ambiguous.map((k) => `พบหลายคอลัมน์สำหรับ "${fieldLabel(k)}" — ไม่ได้เลือกให้อัตโนมัติ (เลือกเองได้ในตั้งค่าขั้นสูง)`)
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

const TEMPLATE_SAMPLE_NAME = { firstName: 'ตัวอย่าง', lastName: 'ลบแถวนี้' }

/**
 * Data rows below the header (`headerIndex`, default 0). Row numbers are the
 * spreadsheet's own (1-based) when `rows` keeps blank rows. Skipped: empty
 * rows, a header repeated on a later page, and the template's example row.
 */
export function rowsToImport(rows: unknown[][], mapping: ColumnMapping, headerIndex = 0): StaffImportRow[] {
  const out: StaffImportRow[] = []
  const headerKeys = (rows[headerIndex] ?? []).map(headerKey).join('|')
  rows.slice(headerIndex + 1).forEach((cells = [], i) => {
    const get = (f: ImportField) => {
      const idx = mapping[f]
      return idx === undefined || idx < 0 ? '' : cleanCell(cells[idx])
    }
    if (cells.every((c) => cleanCell(c) === '')) return
    if (cells.map(headerKey).join('|') === headerKeys) return
    let { prefix, firstName, lastName } = { prefix: get('prefix'), firstName: get('firstName'), lastName: get('lastName') }
    if (!firstName && !lastName && get('fullName')) {
      const split = splitFullName(get('fullName'))
      prefix = prefix || split.prefix
      firstName = split.firstName
      lastName = split.lastName
    }
    if (firstName === TEMPLATE_SAMPLE_NAME.firstName && lastName === TEMPLATE_SAMPLE_NAME.lastName) return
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
      row: headerIndex + i + 2,
      data,
      learningArea: get('learningArea') || undefined,
      units: unitNames.length ? unitNames.map((name, idx) => ({ name, role, primary: idx === 0 })) : undefined,
    })
  })
  return out
}

/**
 * The server replaces the whole record of a matched person, so a file that
 * lacks a column (or leaves a cell empty) would erase what the directory
 * already knows. For every row the plan marks "update", values the file does
 * not give are taken from the existing record. The file always wins where it
 * has a value; nothing is invented.
 */
export function keepExistingValues(rows: StaffImportRow[], plan: ImportPlan, staff: StaffMember[], areas: LearningArea[]): StaffImportRow[] {
  const byId = new Map(staff.map((s) => [s.id, s]))
  return rows.map((r) => {
    const p = plan.rows.find((x) => x.row === r.row)
    const old = p?.action === 'update' && p.staffId ? byId.get(p.staffId) : undefined
    if (!old) return r
    const data: StaffInput = { ...r.data }
    if (!data.prefix && old.prefix) data.prefix = old.prefix
    if (!data.position && old.position) data.position = old.position
    if (data.staffType === undefined) data.staffType = old.staffType
    if (data.workStatus === undefined) data.workStatus = old.workStatus
    if (data.staffType === 'civil_servant') {
      if (data.civilGrade == null && old.civilGrade != null) data.civilGrade = old.civilGrade
      if (data.academicStanding == null && old.academicStanding) data.academicStanding = old.academicStanding
    }
    if (!data.employeeCode && old.employeeCode) data.employeeCode = old.employeeCode
    if (!data.note && old.note) data.note = old.note
    if (data.profileId == null && old.profileId) data.profileId = old.profileId
    if (data.sortOrder === undefined) data.sortOrder = old.sortOrder
    const area = r.learningArea || areas.find((a) => a.id === old.learningAreaId)?.name
    return { ...r, data, learningArea: area || undefined }
  })
}

const IN_FILE_DUPLICATE = 'ซ้ำกับแถวอื่นในไฟล์'

/** Preview counts: new · update · duplicate inside the file · other errors. */
export function planCounts(plan: ImportPlan): { insert: number; update: number; duplicate: number; error: number } {
  const duplicate = plan.rows.filter((r) => r.action === 'error' && r.issues.some((i) => i.includes(IN_FILE_DUPLICATE))).length
  return { insert: plan.insert, update: plan.update, duplicate, error: plan.error - duplicate }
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
