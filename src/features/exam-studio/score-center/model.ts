/**
 * Smart Exam Studio — the score centre (Phase 11.8). The objective score of the confirmed scan and the
 * written total the teacher typed, side by side, per student. Pure functions only: labels, filters,
 * sorting, the counts and the CSV a teacher can export.
 *
 * Every number comes from the server (migration 0054, exam_score_center), which decides the status
 * and computes the total with numeric arithmetic. Scores are kept here as whole hundredths so no
 * binary floating-point value is ever shown. A missing part is never zero: no total is given until
 * every part is complete, and a partial sum is only ever labelled "preliminary".
 */

import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'

export type ScoreStatus =
  | 'WAITING_FOR_SCAN' | 'SCAN_NEEDS_REVIEW' | 'WAITING_FOR_WRITTEN' | 'WRITTEN_INCOMPLETE'
  | 'READY_TO_REVIEW' | 'REVIEWED' | 'EXCEPTION'

export type ObjectiveState = 'none' | 'missing' | 'rejected' | 'pending' | 'confirmed' | 'unsupported'
export type WrittenState = 'none' | 'not_graded' | 'partial' | 'complete' | 'absent' | 'makeup'

export type Reason =
  | 'sections' | 'absent' | 'makeup' | 'absent_but_scanned' | 'multipage' | 'two_rooms' | 'room_mismatch'
  | 'scan_issue' | 'set_mismatch' | 'key_mismatch' | 'over_max' | 'written_outdated'

export interface CenterStudent {
  studentId: string
  studentCode: string | null
  number: number | null
  firstName: string
  lastName: string
  classroomId: string
  classroomName: string
  classroomIds: string[]
  objectiveState: ObjectiveState
  objective: number | null // hundredths
  scanResultId: string | null
  scanBatchId: string | null
  setLabel: string | null
  keyVersion: number | null
  scanReviewedAt: string | null
  scanPending: number
  scanSetAside: number
  scanIssues: string[]
  openResultId: string | null
  openBatchId: string | null
  writtenState: WrittenState
  written: number | null // hundredths
  writtenGraded: number
  writtenItems: number
  writtenRevision: number | null
  attendance: 'present' | 'absent' | 'makeup' | null
  status: ScoreStatus
  reasons: Reason[]
  preliminary: number | null // hundredths, teacher only, never a score
  total: number | null // hundredths, only when every part is complete
  fingerprint: string
  reviewedAt: string | null
  reviewTotal: number | null
  reviewStale: boolean
}

export interface ScoreCenter {
  examId: string
  title: string
  format: 'objective' | 'written' | 'mixed'
  status: 'draft' | 'ready' | 'archived'
  maxScore: number // hundredths
  setLabels: string[]
  objectiveMax: number | null
  writtenMax: number | null
  sectionsSupported: boolean
  writtenTable: boolean
  unidentified: number
  outsideRoster: number
  looseBatchId: string | null
  rooms: { classroomId: string; name: string }[]
  students: CenterStudent[]
}

export const STATUS_ORDER: ScoreStatus[] = [
  'EXCEPTION', 'WAITING_FOR_SCAN', 'SCAN_NEEDS_REVIEW', 'WAITING_FOR_WRITTEN', 'WRITTEN_INCOMPLETE', 'READY_TO_REVIEW', 'REVIEWED',
]

export const STATUS_LABEL: Record<ScoreStatus, string> = {
  WAITING_FOR_SCAN: 'รอสแกน',
  SCAN_NEEDS_REVIEW: 'ผลสแกนรอตรวจทาน',
  WAITING_FOR_WRITTEN: 'รอกรอกคะแนนข้อเขียน',
  WRITTEN_INCOMPLETE: 'ข้อเขียนยังไม่ครบ',
  READY_TO_REVIEW: 'พร้อมยืนยัน',
  REVIEWED: 'ยืนยันแล้ว',
  EXCEPTION: 'ต้องแก้ไข',
}

export type PillTone = 'primary' | 'secondary' | 'blue' | 'warning' | 'error' | 'muted'
export const STATUS_TONE: Record<ScoreStatus, PillTone> = {
  WAITING_FOR_SCAN: 'muted',
  SCAN_NEEDS_REVIEW: 'warning',
  WAITING_FOR_WRITTEN: 'muted',
  WRITTEN_INCOMPLETE: 'warning',
  READY_TO_REVIEW: 'blue',
  REVIEWED: 'secondary',
  EXCEPTION: 'error',
}

export const REASON_LABEL: Record<Reason, string> = {
  sections: 'รายการสอบมีส่วนปรนัยหรือส่วนอัตนัยมากกว่าหนึ่งส่วน ระบบยังรวมคะแนนแบบนี้ไม่ได้',
  absent: 'ขาดสอบ (ไม่นับเป็น 0 คะแนน)',
  makeup: 'รอสอบเพิ่ม',
  absent_but_scanned: 'บันทึกว่าขาดสอบหรือรอสอบเพิ่ม แต่มีผลสแกนที่ยืนยันแล้วของนักเรียนคนนี้',
  multipage: 'กระดาษคำตอบปรนัยหลายหน้า ระบบยังรวมคะแนนจากหลายหน้าไม่ได้',
  two_rooms: 'นักเรียนอยู่ในสองห้องของรายการสอบนี้',
  room_mismatch: 'ห้องเรียนในผลสแกนหรือคะแนนข้อเขียนไม่ตรงกับห้องปัจจุบันของนักเรียน',
  scan_issue: 'ผลสแกนที่ยืนยันแล้วมีปัญหาเกิดขึ้นภายหลัง',
  set_mismatch: 'ชุดข้อสอบของผลสแกนไม่ตรงกับเฉลยหรือกับรายการสอบ',
  key_mismatch: 'คะแนนเต็มของเฉลยที่ใช้ตรวจไม่ตรงกับคะแนนเต็มส่วนปรนัย',
  over_max: 'คะแนนเกินคะแนนเต็ม',
  written_outdated: 'ตารางคะแนนข้อเขียนสร้างไว้กับคะแนนเต็มอัตนัยเดิม',
}

/** what a scan issue (0052) means in the score centre */
export const SCAN_ISSUE_LABEL: Record<string, string> = {
  key_outdated: 'ตรวจด้วยเฉลยฉบับเก่า',
  multipage: 'กระดาษหลายหน้า',
  answers: 'ยังมีข้อที่ต้องตัดสิน',
  missing: 'ยังไม่มีเฉลยบางข้อ',
  set: 'ไม่ทราบชุดข้อสอบ',
  no_key: 'ไม่มีเฉลยของชุดนี้',
  incompatible: 'เฉลยไม่ตรงกับกระดาษคำตอบ',
  student: 'ยังไม่ทราบว่าเป็นของใคร',
  duplicate: 'กระดาษซ้ำ',
  quality: 'ภาพไม่ชัด',
}

/** the short label of a row: absent and make-up read as such rather than "must be fixed" */
export function statusText(s: Pick<CenterStudent, 'status' | 'reasons'>): string {
  if (s.status === 'EXCEPTION' && s.reasons.length === 1 && s.reasons[0] === 'absent') return 'ขาดสอบ'
  if (s.status === 'EXCEPTION' && s.reasons.length === 1 && s.reasons[0] === 'makeup') return 'รอสอบเพิ่ม'
  return STATUS_LABEL[s.status]
}

export function statusTone(s: Pick<CenterStudent, 'status' | 'reasons'>): PillTone {
  if (s.status === 'EXCEPTION' && s.reasons.length === 1 && (s.reasons[0] === 'absent' || s.reasons[0] === 'makeup')) return 'muted'
  return STATUS_TONE[s.status]
}

/** where to fix an objective part: the scan review of the confirmed result, or of the one still waiting */
export function scanLink(s: CenterStudent): string | null {
  if (s.openResultId && s.openBatchId) return `${STUDIO_BASE}/scan/${s.openBatchId}/review?scope=exam&sheet=${s.openResultId}`
  if (s.scanResultId && s.scanBatchId) return `${STUDIO_BASE}/scan/${s.scanBatchId}/review?scope=exam&sheet=${s.scanResultId}`
  return null
}
export const writtenLink = (examId: string) => `${STUDIO_BASE}/written?exam=${examId}`

export const fullName = (s: Pick<CenterStudent, 'firstName' | 'lastName'>) => `${s.firstName} ${s.lastName}`.trim()

/** the objective cell: a score only for a confirmed result, otherwise what is going on */
export function objectiveText(s: CenterStudent): string {
  switch (s.objectiveState) {
    case 'none': return '–'
    case 'missing': return 'ยังไม่ได้สแกน'
    case 'rejected': return 'ผลสแกนถูกคัดออก'
    case 'pending': return 'รอตรวจทาน'
    case 'unsupported': return 'หลายหน้า'
    case 'confirmed': return s.objective === null ? '–' : formatCents(s.objective)
  }
}

/** the written cell */
export function writtenText(s: CenterStudent): string {
  switch (s.writtenState) {
    case 'none': return '–'
    case 'not_graded': return 'ยังไม่ตรวจ'
    case 'partial': return `ตรวจ ${s.writtenGraded}/${s.writtenItems} ข้อ`
    case 'absent': return 'ขาดสอบ'
    case 'makeup': return 'รอสอบเพิ่ม'
    case 'complete': return s.written === null ? '–' : formatCents(s.written)
  }
}

export type SortKey = 'number' | 'name' | 'total_desc' | 'total_asc' | 'status'
export const SORT_LABEL: Record<SortKey, string> = {
  number: 'ห้อง แล้วเลขที่', name: 'ชื่อ', total_desc: 'คะแนนรวม มาก → น้อย', total_asc: 'คะแนนรวม น้อย → มาก', status: 'สถานะ',
}

export interface CenterFilter { query: string; room: string; status: ScoreStatus | 'all' | 'not_reviewed'; sort: SortKey }
export const NO_FILTER: CenterFilter = { query: '', room: 'all', status: 'all', sort: 'number' }

const collator = new Intl.Collator('th')

const byNumber = (a: CenterStudent, b: CenterStudent) =>
  collator.compare(a.classroomName, b.classroomName)
  || (a.number ?? 1e9) - (b.number ?? 1e9)
  || collator.compare(a.studentCode ?? '', b.studentCode ?? '')
  || a.studentId.localeCompare(b.studentId)

/** totals first (complete only), students without a total always last, whichever direction */
function byTotal(dir: 1 | -1) {
  return (a: CenterStudent, b: CenterStudent) => {
    if (a.total === null && b.total === null) return byNumber(a, b)
    if (a.total === null) return 1
    if (b.total === null) return -1
    return dir * (a.total - b.total) || byNumber(a, b)
  }
}

export function applyFilter(rows: CenterStudent[], f: CenterFilter): CenterStudent[] {
  const q = f.query.trim().toLowerCase()
  const out = rows.filter((s) => {
    if (f.room !== 'all' && s.classroomId !== f.room && !s.classroomIds.includes(f.room)) return false
    if (f.status === 'not_reviewed' && s.status === 'REVIEWED') return false
    if (f.status !== 'all' && f.status !== 'not_reviewed' && s.status !== f.status) return false
    if (q && !`${fullName(s)} ${s.studentCode ?? ''} ${s.number ?? ''}`.toLowerCase().includes(q)) return false
    return true
  })
  const cmp = f.sort === 'name' ? (a: CenterStudent, b: CenterStudent) => collator.compare(fullName(a), fullName(b)) || byNumber(a, b)
    : f.sort === 'total_desc' ? byTotal(-1)
    : f.sort === 'total_asc' ? byTotal(1)
    : f.sort === 'status' ? (a: CenterStudent, b: CenterStudent) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || byNumber(a, b)
    : byNumber
  return [...out].sort(cmp)
}

export function countByStatus(rows: CenterStudent[]): Record<ScoreStatus, number> {
  const out = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])) as Record<ScoreStatus, number>
  for (const r of rows) out[r.status]++
  return out
}

/** the rows the teacher can confirm in one go: complete, nothing in the way, not confirmed yet */
export const readyToReview = (rows: CenterStudent[]) => rows.filter((r) => r.status === 'READY_TO_REVIEW' && r.total !== null)

/** a CSV cell: quoted, and never read by a spreadsheet as a formula */
export function csvCell(value: string | number | null | undefined): string {
  let t = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`
  return `"${t.replace(/"/g, '""')}"`
}

export interface CsvMeta { title: string; maxScore: number; objectiveMax: number | null; writtenMax: number | null; exportedAt: string }

/**
 * The teacher's report. A total appears only when it is complete; a preliminary sum is in its own
 * clearly named column, so a spreadsheet never mistakes it for the score.
 */
export function buildCsv(rows: CenterStudent[], meta: CsvMeta): string {
  const head = ['เลขที่', 'รหัสนักเรียน', 'ชื่อ', 'นามสกุล', 'ห้อง',
    `ปรนัย${meta.objectiveMax !== null ? ` (เต็ม ${formatCents(meta.objectiveMax)})` : ''}`,
    `อัตนัย${meta.writtenMax !== null ? ` (เต็ม ${formatCents(meta.writtenMax)})` : ''}`,
    'คะแนนรวม', 'คะแนนเต็ม', 'สถานะ', 'คะแนนเบื้องต้น (ยังไม่สมบูรณ์ ห้ามใช้เป็นคะแนน)', 'หมายเหตุ']
  const lines = [
    [csvCell(`รายงานคะแนน (ส่วนตัวของครู ยังไม่เผยแพร่): ${meta.title}`)].join(','),
    [csvCell(`ส่งออกเมื่อ ${meta.exportedAt}`)].join(','),
    head.map(csvCell).join(','),
  ]
  for (const s of rows) {
    const note = [
      ...s.reasons.map((r) => REASON_LABEL[r]),
      ...(s.reviewStale ? ['ข้อมูลต้นทางเปลี่ยนหลังยืนยัน ต้องยืนยันใหม่'] : []),
    ].join(' / ')
    lines.push([
      s.number ?? '', s.studentCode ?? '', s.firstName, s.lastName, s.classroomName,
      s.objectiveState === 'confirmed' ? formatCents(s.objective) : s.objectiveState === 'none' ? '' : objectiveText(s),
      s.writtenState === 'complete' ? formatCents(s.written) : s.writtenState === 'none' ? '' : writtenText(s),
      s.total !== null ? formatCents(s.total) : '',
      formatCents(meta.maxScore),
      statusText(s),
      s.total === null && s.preliminary !== null ? formatCents(s.preliminary) : '',
      note,
    ].map(csvCell).join(','))
  }
  // a byte-order mark so Excel reads the Thai text as UTF-8
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
