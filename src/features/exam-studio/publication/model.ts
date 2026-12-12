import { formatCents } from '@/features/exam-studio/written-scores/model'

/**
 * Phase 11.10 — score publication control. Publishing is the only way a student ever sees an exam
 * score: confirming a total (11.8) and saving it to the gradebook (11.9) publish nothing. Every rule
 * that decides what may be published is checked again on the server (publish_exam_scores, migration
 * 0056); these helpers only shape what the teacher sees and asks for.
 */

export type PubState = 'READY_TO_PUBLISH' | 'ALREADY_PUBLISHED' | 'PENDING_REVIEW' | 'INCOMPLETE' | 'EXCEPTION'

export interface PubStudent {
  studentId: string; studentCode: string | null; number: number | null; firstName: string; lastName: string; hasAccount: boolean
  classroomId: string | null; classroomName: string; columnLabel: string | null
  state: PubState; reason: string | null; centerStatus: string; reasons: string[]
  /** the confirmed total exactly as the server sent it (sent back unchanged when publishing) */
  totalRaw: number | string | null
  total: number | null /* hundredths, only when confirmed */
  objective: number | null; written: number | null
  fingerprint: string | null
  cell: number | null
  published: number | null /* hundredths: what the student sees now */
  publishedVersion: number | null; publishedAt: string | null
}
export interface PubRoom {
  classroomId: string; name: string; isTeacher: boolean
  columnId: string | null; columnLabel: string | null; columnMax: number | null; problems: string[]
  students: number; ready: number; pending: number; incomplete: number; exception: number; already: number; published: number
}
export interface PubVersion {
  publicationId: string; version: number; action: 'publish' | 'revoke'; createdAt: string; by: string | null; rooms: string[]
  partial: boolean; notify: boolean; reason: string | null
  targeted: number; published: number; republished: number; revoked: number; notices: number; noAccount: number
}
export interface PubDetail {
  examId: string; title: string; examType: string; status: string; maxScore: number
  academicYear: string | null; semester: string | null; examDate: string | null
  subject: { id: string; name: string; code: string | null } | null
  noticeText: string
  rooms: PubRoom[]; students: PubStudent[]; versions: PubVersion[]
  notices: { pending: number; sent: number; failed: number; cancelled: number }
}
export interface OverviewRoom { classroomId: string; name: string; students: number; ready: number; published: number; notReady: number }
export interface OverviewExam {
  examId: string; title: string; examType: string; status: string; academicYear: string | null; semester: string | null; examDate: string | null
  maxScore: number; subject: { id: string; name: string; code: string | null }
  students: number; ready: number; pending: number; incomplete: number; exception: number; published: number; outdated: number
  lastPublishedAt: string | null; rooms: OverviewRoom[]
}

export const STATE_ORDER: PubState[] = ['READY_TO_PUBLISH', 'PENDING_REVIEW', 'INCOMPLETE', 'EXCEPTION', 'ALREADY_PUBLISHED']
export const STATE_LABEL: Record<PubState, string> = {
  READY_TO_PUBLISH: 'พร้อมเผยแพร่',
  ALREADY_PUBLISHED: 'เผยแพร่แล้ว',
  PENDING_REVIEW: 'รอตรวจ/รอบันทึก',
  INCOMPLETE: 'คะแนนยังไม่ครบ',
  EXCEPTION: 'มีปัญหา',
}
export const STATE_TONE: Record<PubState, 'primary' | 'secondary' | 'blue' | 'warning' | 'error' | 'muted'> = {
  READY_TO_PUBLISH: 'blue', ALREADY_PUBLISHED: 'secondary', PENDING_REVIEW: 'muted', INCOMPLETE: 'muted', EXCEPTION: 'warning',
}

const REASON_LABEL: Record<string, string> = {
  // the student must still be handled somewhere else first
  waiting_for_scan: 'ยังไม่มีผลสแกนที่ยืนยันแล้ว',
  scan_needs_review: 'ผลสแกนยังรอตรวจทาน',
  waiting_for_written: 'ยังไม่ได้กรอกคะแนนข้อเขียน',
  written_incomplete: 'คะแนนข้อเขียนยังไม่ครบ',
  ready_to_review: 'ยังไม่ได้ยืนยันในหน้าจัดการคะแนน',
  not_in_gradebook: 'ยังไม่ได้บันทึกลงสมุดคะแนน',
  absent: 'ขาดสอบ (ไม่เผยแพร่ และไม่ใช่ 0)',
  makeup: 'รอสอบเพิ่ม (ไม่เผยแพร่ และไม่ใช่ 0)',
  // something is in the way
  two_rooms: 'อยู่หลายห้องของรายการสอบ',
  not_enrolled: 'ไม่ได้อยู่ในห้องเรียนนี้แล้ว',
  mapping: 'ช่องคะแนนปลายทางของห้องนี้ยังใช้ไม่ได้',
  gradebook_differs: 'คะแนนในสมุดคะแนนไม่ตรงกับคะแนนที่ยืนยัน (มีการแก้หลังบันทึก)',
  gradebook_failed: 'บันทึกลงสมุดคะแนนไม่สำเร็จ',
  multipage: 'กระดาษคำตอบหลายหน้า (ยังรวมคะแนนไม่ได้)',
  absent_but_scanned: 'ขาดสอบแต่มีผลสแกน',
  room_mismatch: 'ห้องเรียนไม่ตรงกัน',
  scan_issue: 'ผลสแกนมีปัญหา',
  set_mismatch: 'ชุดข้อสอบไม่ตรงกับเฉลย',
  key_mismatch: 'เฉลยไม่ตรงกับคะแนนเต็ม',
  over_max: 'คะแนนเกินคะแนนเต็ม',
  written_outdated: 'ตารางคะแนนข้อเขียนไม่ตรงกับคะแนนเต็ม',
  sections: 'รายการสอบมีหลายตอนชนิดเดียวกัน',
  changed_since_published: 'คะแนนเปลี่ยนหลังเผยแพร่ (เผยแพร่เวอร์ชันใหม่ได้)',
}
export const reasonText = (reason: string | null) => (reason ? (REASON_LABEL[reason] ?? reason) : '')

export const fullName = (s: Pick<PubStudent, 'firstName' | 'lastName'>) => `${s.firstName} ${s.lastName}`.trim()
export const scoreText = (cents: number | null) => (cents === null ? '–' : formatCents(cents))

/** may be chosen for publishing (the server checks again) */
export const publishable = (s: PubStudent) => s.state === 'READY_TO_PUBLISH'
/** has a score the student sees now (may be revoked) */
export const isLive = (s: PubStudent) => s.publishedVersion !== null
/** a READY student who already has an older published score: this would be a new version */
export const isRepublish = (s: PubStudent) => publishable(s) && s.publishedVersion !== null

export interface PublishItem { student_id: string; fingerprint: string; score: number; published_version: number | null }
export function buildPublishItems(chosen: PubStudent[]): PublishItem[] {
  return chosen.filter(publishable).filter((s) => s.fingerprint && s.totalRaw !== null).map((s) => ({
    student_id: s.studentId,
    fingerprint: s.fingerprint as string,
    score: typeof s.totalRaw === 'number' ? s.totalRaw : Number(s.totalRaw),
    published_version: s.publishedVersion,
  }))
}

export interface RoomPlan {
  classroomId: string; name: string; columnLabel: string | null
  /** chosen and published now */ chosen: number
  /** of those, replacing an older published score */ republish: number
  /** in the room, not chosen and not already published (left out of this publication) */ leftOut: number
  /** of the left out, those not ready at all */ notReady: number
  already: number; students: number
}
/** the confirmation summary, per chosen room */
export function planByRoom(rooms: PubRoom[], students: PubStudent[], chosenIds: ReadonlySet<string>, scope: ReadonlySet<string>): RoomPlan[] {
  return rooms.filter((r) => scope.has(r.classroomId)).map((r) => {
    const mine = students.filter((s) => s.classroomId === r.classroomId)
    const chosen = mine.filter((s) => chosenIds.has(s.studentId) && publishable(s))
    const left = mine.filter((s) => !(chosenIds.has(s.studentId) && publishable(s)) && s.state !== 'ALREADY_PUBLISHED')
    return {
      classroomId: r.classroomId, name: r.name, columnLabel: r.columnLabel,
      chosen: chosen.length, republish: chosen.filter(isRepublish).length,
      leftOut: left.length, notReady: left.filter((s) => !publishable(s)).length,
      already: mine.filter((s) => s.state === 'ALREADY_PUBLISHED').length, students: mine.length,
    }
  })
}
export const isPartial = (plan: RoomPlan[]) => plan.some((p) => p.leftOut > 0)

/** the rooms a set of chosen students belongs to */
export function roomsOf(students: PubStudent[], chosenIds: ReadonlySet<string>): Set<string> {
  return new Set(students.filter((s) => chosenIds.has(s.studentId) && s.classroomId).map((s) => s.classroomId as string))
}

export type StateFilter = 'all' | PubState | 'live'
export interface PubFilter { room: string; state: StateFilter; query: string }
export const NO_FILTER: PubFilter = { room: 'all', state: 'all', query: '' }
export function applyFilter(rows: PubStudent[], f: PubFilter): PubStudent[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((s) =>
    (f.room === 'all' || s.classroomId === f.room)
    && (f.state === 'all' || (f.state === 'live' ? isLive(s) : s.state === f.state))
    && (!q || fullName(s).toLowerCase().includes(q) || (s.studentCode ?? '').toLowerCase().includes(q) || String(s.number ?? '') === q))
}
export function countByState(rows: PubStudent[]): Record<PubState, number> {
  const out: Record<PubState, number> = { READY_TO_PUBLISH: 0, ALREADY_PUBLISHED: 0, PENDING_REVIEW: 0, INCOMPLETE: 0, EXCEPTION: 0 }
  for (const s of rows) out[s.state] += 1
  return out
}

/** one word per room on the overview */
export type RoomStatus = 'none' | 'partial' | 'all' | 'nothing_ready'
export function roomStatus(r: Pick<OverviewRoom, 'students' | 'published' | 'ready'>): RoomStatus {
  if (r.students > 0 && r.published >= r.students) return 'all'
  if (r.published > 0) return 'partial'
  return r.ready > 0 ? 'none' : 'nothing_ready'
}
export const ROOM_STATUS_LABEL: Record<RoomStatus, string> = {
  none: 'ยังไม่เผยแพร่', partial: 'เผยแพร่บางส่วน', all: 'เผยแพร่ครบ', nothing_ready: 'ยังไม่มีคะแนนพร้อม',
}

export type ExamPubStatus = 'ready' | 'partial' | 'published' | 'outdated' | 'waiting'
export function examStatus(e: Pick<OverviewExam, 'students' | 'ready' | 'published' | 'outdated'>): ExamPubStatus {
  if (e.outdated > 0) return 'outdated'
  if (e.students > 0 && e.published >= e.students) return 'published'
  if (e.published > 0) return 'partial'
  return e.ready > 0 ? 'ready' : 'waiting'
}
export const EXAM_STATUS_LABEL: Record<ExamPubStatus, string> = {
  ready: 'มีคะแนนพร้อมเผยแพร่', partial: 'เผยแพร่บางส่วน', published: 'เผยแพร่ครบแล้ว', outdated: 'มีคะแนนเปลี่ยนหลังเผยแพร่', waiting: 'ยังไม่มีคะแนนพร้อม',
}

export interface OverviewFilter { query: string; subject: string; room: string; type: string; year: string; semester: string; status: 'all' | ExamPubStatus }
export const NO_OVERVIEW_FILTER: OverviewFilter = { query: '', subject: 'all', room: 'all', type: 'all', year: 'all', semester: 'all', status: 'all' }
export function filterOverview(rows: OverviewExam[], f: OverviewFilter): OverviewExam[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((e) =>
    (!q || e.title.toLowerCase().includes(q) || e.subject.name.toLowerCase().includes(q) || (e.subject.code ?? '').toLowerCase().includes(q))
    && (f.subject === 'all' || e.subject.id === f.subject)
    && (f.room === 'all' || e.rooms.some((r) => r.classroomId === f.room))
    && (f.type === 'all' || e.examType === f.type)
    && (f.year === 'all' || (e.academicYear ?? '') === f.year)
    && (f.semester === 'all' || (e.semester ?? '') === f.semester)
    && (f.status === 'all' || examStatus(e) === f.status))
}

export const ACTION_LABEL: Record<'published' | 'republished' | 'revoked', string> = {
  published: 'เผยแพร่', republished: 'เผยแพร่เวอร์ชันใหม่', revoked: 'ถอนการเผยแพร่',
}
export const NOTICE_STATE_LABEL: Record<'pending' | 'sent' | 'failed' | 'cancelled', string> = {
  pending: 'รอส่ง', sent: 'ส่งแล้ว', failed: 'ส่งไม่สำเร็จ', cancelled: 'ยกเลิก (ถอนคะแนนแล้ว)',
}

/** a fresh key for one confirmation; a repeat with the same key is answered from the first result */
export function newRequestKey(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

/** a stamp the teacher reads: Thai medium date + short time */
export const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '')
