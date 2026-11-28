import { ACADEMIC_STANDINGS, STAFF_TYPES, WORK_STATUSES, type StaffInput } from './types'

/**
 * Same rules as smart_doc_validate_staff() in migration 0035 — the server
 * enforces them; this copy gives instant feedback in forms and import previews.
 */

const ALLOWED_KEYS = new Set([
  'prefix', 'firstName', 'lastName', 'position', 'civilGrade', 'academicStanding', 'staffType',
  'learningAreaId', 'workStatus', 'employeeCode', 'profileId', 'note', 'sortOrder',
])
const UUID = /^[0-9a-f-]{36}$/

export function validateStaff(input: Record<string, unknown>): string[] {
  const issues: string[] = []
  for (const key of Object.keys(input)) if (!ALLOWED_KEYS.has(key)) issues.push(`ไม่รู้จักช่อง ${key}`)
  const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : '')
  const present = (k: string) => input[k] !== undefined && input[k] !== null
  const type = present('staffType') ? String(input.staffType) : 'civil_servant'

  if (!str('firstName').trim()) issues.push('กรุณากรอกชื่อ')
  if (!str('lastName').trim()) issues.push('กรุณากรอกนามสกุล')
  if (str('firstName').length > 100 || str('lastName').length > 100) issues.push('ชื่อหรือนามสกุลยาวเกิน 100 ตัวอักษร')
  if (str('prefix').length > 60) issues.push('คำนำหน้ายาวเกิน 60 ตัวอักษร')
  if (str('position').length > 120) issues.push('ตำแหน่งยาวเกิน 120 ตัวอักษร')
  if (!STAFF_TYPES.some((t) => t.key === type)) issues.push(`ประเภทบุคลากรไม่ถูกต้อง: ${type}`)
  if (present('workStatus') && !WORK_STATUSES.some((w) => w.key === input.workStatus)) {
    issues.push(`สถานะการปฏิบัติงานไม่ถูกต้อง: ${String(input.workStatus)}`)
  }
  if (present('civilGrade')) {
    if (typeof input.civilGrade !== 'number' || ![1, 2, 3, 4, 5].includes(input.civilGrade)) issues.push('ระดับ คศ. ต้องเป็น 1–5')
    else if (type !== 'civil_servant') issues.push('ระดับ คศ. ใช้กับข้าราชการครูและบุคลากรทางการศึกษาเท่านั้น')
  }
  if (present('academicStanding')) {
    if (!ACADEMIC_STANDINGS.includes(input.academicStanding as never)) issues.push(`วิทยฐานะไม่ถูกต้อง: ${String(input.academicStanding)}`)
    else if (type !== 'civil_servant') issues.push('วิทยฐานะใช้กับข้าราชการครูและบุคลากรทางการศึกษาเท่านั้น')
  }
  if (present('employeeCode')) {
    const code = String(input.employeeCode).trim()
    if (code.length < 1 || code.length > 40) issues.push('เลขประจำตัวต้องยาว 1–40 ตัวอักษร')
  }
  if (present('sortOrder') && (typeof input.sortOrder !== 'number' || !Number.isInteger(input.sortOrder) || Math.abs(input.sortOrder) > 1_000_000)) {
    issues.push('ลำดับต้องเป็นจำนวนเต็ม')
  }
  if (str('note').length > 1000) issues.push('หมายเหตุยาวเกิน 1000 ตัวอักษร')
  if (present('learningAreaId') && !UUID.test(String(input.learningAreaId))) issues.push('กลุ่มสาระไม่ถูกต้อง')
  if (present('profileId') && !UUID.test(String(input.profileId))) issues.push('บัญชีที่เชื่อมไม่ถูกต้อง')
  return issues
}

/** Same key as the generated column smart_doc_staff.name_key. */
export function nameKey(firstName: string, lastName: string): string {
  return `${firstName}${lastName}`.replace(/\s+/g, '').toLowerCase()
}

/** Drops empty optional values so the server sees only what was given. */
export function cleanStaffInput(input: StaffInput): StaffInput {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null) continue
    if (typeof v === 'string' && v.trim() === '' && k !== 'firstName' && k !== 'lastName') continue
    out[k] = typeof v === 'string' ? v.trim() : v
  }
  return out as unknown as StaffInput
}
