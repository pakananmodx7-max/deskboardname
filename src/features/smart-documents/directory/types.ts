/**
 * Staff Directory, School Profile and Organization Structure (Phase 2,
 * migration 0035). Pure types and labels — no React, no Supabase.
 */

export type StaffType = 'civil_servant' | 'government_employee' | 'contract_teacher' | 'permanent_employee' | 'temporary_employee' | 'other'
export type WorkStatus = 'active' | 'on_leave' | 'transferred_out' | 'retired' | 'resigned' | 'other'
export type AcademicStanding = 'ชำนาญการ' | 'ชำนาญการพิเศษ' | 'เชี่ยวชาญ' | 'เชี่ยวชาญพิเศษ'
export type SchoolRole = 'school_admin' | 'editor' | 'viewer'
export type SignerRole = 'director' | 'deputy_director' | 'acting_director' | 'authorized_signer'

export const STAFF_TYPES: { key: StaffType; label: string }[] = [
  { key: 'civil_servant', label: 'ข้าราชการครูและบุคลากรทางการศึกษา' },
  { key: 'government_employee', label: 'พนักงานราชการ' },
  { key: 'contract_teacher', label: 'ครูอัตราจ้าง' },
  { key: 'permanent_employee', label: 'ลูกจ้างประจำ' },
  { key: 'temporary_employee', label: 'ลูกจ้างชั่วคราว' },
  { key: 'other', label: 'อื่น ๆ' },
]

export const WORK_STATUSES: { key: WorkStatus; label: string }[] = [
  { key: 'active', label: 'ปฏิบัติงาน' },
  { key: 'on_leave', label: 'ลา/ไปช่วยราชการ' },
  { key: 'transferred_out', label: 'ย้ายออก' },
  { key: 'retired', label: 'เกษียณ' },
  { key: 'resigned', label: 'ลาออก' },
  { key: 'other', label: 'อื่น ๆ' },
]

export const ACADEMIC_STANDINGS: AcademicStanding[] = ['ชำนาญการ', 'ชำนาญการพิเศษ', 'เชี่ยวชาญ', 'เชี่ยวชาญพิเศษ']

export const SIGNER_ROLES: { key: SignerRole; label: string }[] = [
  { key: 'director', label: 'ผู้อำนวยการ' },
  { key: 'deputy_director', label: 'รองผู้อำนวยการ' },
  { key: 'acting_director', label: 'รักษาการในตำแหน่งผู้อำนวยการ' },
  { key: 'authorized_signer', label: 'ผู้มีอำนาจลงนาม' },
]

/** Suggestions only — any text is accepted. */
export const PREFIX_SUGGESTIONS = ['นาย', 'นาง', 'นางสาว', 'ว่าที่ร้อยตรี', 'ว่าที่ร้อยตรีหญิง', 'ดร.', 'สิบเอก', 'จ่าสิบเอก']
export const POSITION_SUGGESTIONS = [
  'ผู้อำนวยการโรงเรียน',
  'รองผู้อำนวยการโรงเรียน',
  'ครู',
  'ครูผู้ช่วย',
  'พนักงานราชการ (ครู)',
  'ครูอัตราจ้าง',
  'เจ้าหน้าที่ธุรการ',
  'เจ้าหน้าที่การเงิน',
  'นักการภารโรง',
]

export const staffTypeLabel = (t: StaffType) => STAFF_TYPES.find((s) => s.key === t)?.label ?? t
export const workStatusLabel = (w: WorkStatus) => WORK_STATUSES.find((s) => s.key === w)?.label ?? w

export interface School {
  id: string
  name: string
  shortName: string | null
  logoPath: string | null
  address: string | null
  affiliation: string | null
  areaOffice: string | null
  phone: string | null
  email: string | null
  website: string | null
  letterhead: { lines?: string[]; showGaruda?: boolean; showLogo?: boolean }
  currentAcademicYear: number | null
  currentSemester: string | null
  defaultNumeralStyle: 'thai' | 'arabic'
}

export type SchoolProfileInput = Omit<School, 'id'>

export interface LearningArea {
  id: string
  schoolId: string
  name: string
  sortOrder: number
  isActive: boolean
}

export interface OrgUnit {
  id: string
  schoolId: string
  parentId: string | null
  name: string
  description: string
  sortOrder: number
  isActive: boolean
}

/** What the client sends to smart_doc_save_staff (same keys the server validates). */
export interface StaffInput {
  prefix?: string
  firstName: string
  lastName: string
  position?: string
  civilGrade?: number | null
  academicStanding?: AcademicStanding | null
  staffType?: StaffType
  learningAreaId?: string | null
  workStatus?: WorkStatus
  employeeCode?: string | null
  profileId?: string | null
  note?: string
  sortOrder?: number
}

export interface StaffMember {
  id: string
  schoolId: string
  profileId: string | null
  prefix: string
  firstName: string
  lastName: string
  position: string
  civilGrade: number | null
  academicStanding: AcademicStanding | null
  staffType: StaffType
  learningAreaId: string | null
  workStatus: WorkStatus
  employeeCode: string | null
  note: string
  sortOrder: number
  updatedAt: string
}

export interface StaffAssignment {
  id: string
  staffId: string
  orgUnitId: string
  roleInUnit: string
  isPrimary: boolean
  sortOrder: number
}

export interface StaffHistoryEntry {
  id: string
  staffId: string
  effectiveOn: string
  prefix: string
  position: string
  civilGrade: number | null
  academicStanding: AcademicStanding | null
  staffType: StaffType
  workStatus: WorkStatus
  note: string
  recordedAt: string
}

export interface SchoolSigner {
  id: string
  schoolId: string
  staffId: string
  role: SignerRole
  signatureTitle: string
  isDefault: boolean
  sortOrder: number
}

export interface StaffImportRow {
  /** Spreadsheet row number (1-based, header = 1). */
  row: number
  data: StaffInput
  learningArea?: string
  units?: { name: string; role?: string; primary?: boolean }[]
}

export interface ImportPlanRow {
  row: number
  action: 'insert' | 'update' | 'error'
  staffId: string | null
  issues: string[]
}

export interface ImportPlan {
  dryRun: boolean
  importId?: string
  insert: number
  update: number
  error: number
  rows: ImportPlanRow[]
}

export interface StaffImportBatch {
  id: string
  fileName: string
  rowCount: number
  insertedCount: number
  updatedCount: number
  createdAt: string
}

export interface DirectoryAuditEntry {
  id: number
  occurredAt: string
  action: string
  resourceType: string
  details: Record<string, unknown>
}

/** "ว่าที่ร้อยตรี สมชาย ใจดี" — the prefix is joined without a space for common titles (นาย/นาง/นางสาว). */
export function fullName(s: Pick<StaffMember, 'prefix' | 'firstName' | 'lastName'>): string {
  const tight = ['นาย', 'นาง', 'นางสาว', 'ดร.']
  const prefix = s.prefix.trim()
  const name = `${s.firstName} ${s.lastName}`.trim()
  if (!prefix) return name
  return tight.includes(prefix) ? `${prefix}${name}` : `${prefix} ${name}`
}

/** Position line for documents: "ครู วิทยฐานะชำนาญการพิเศษ" / "ครู คศ.3". */
export function positionLine(s: Pick<StaffMember, 'position' | 'academicStanding' | 'civilGrade'>): string {
  const parts = [s.position.trim()]
  if (s.academicStanding) parts.push(`วิทยฐานะ${s.academicStanding}`)
  else if (s.civilGrade) parts.push(`คศ.${s.civilGrade}`)
  return parts.filter(Boolean).join(' ')
}
