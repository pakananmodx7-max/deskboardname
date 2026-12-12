import { formatCents, toCents } from '@/features/exam-studio/written-scores/model'

/**
 * Phase 11.9 — saving confirmed exam totals to the existing gradebook (sgs_scores), still private.
 * Everything that decides what may be written is checked again on the server
 * (sync_exam_to_gradebook, migration 0055); these helpers only shape what the teacher sees and asks for.
 */

export type SyncState = 'READY' | 'PENDING' | 'CONFLICT' | 'SYNCED' | 'SKIPPED' | 'FAILED'
export type Decision = 'write' | 'overwrite' | 'skip'
export type Outcome = 'written' | 'updated' | 'unchanged' | 'skipped' | 'conflict' | 'changed' | 'failed' | 'mapping'
export type Problem =
  | 'no_column' | 'wrong_subject' | 'wrong_room' | 'max_mismatch' | 'formula'
  | 'no_room' | 'not_room_teacher' | 'room_archived' | 'room_not_in_subject' | 'term_mismatch'

export interface GradebookColumn { id: string; label: string; maxScore: number /* hundredths */; problems: Problem[] }
export interface GradebookRoom {
  classroomId: string; name: string
  columnId: string | null; columnLabel: string | null; columnMax: number | null
  problems: Problem[]; candidates: GradebookColumn[]
  students: number; ready: number; pending: number; conflict: number; synced: number; skipped: number; failed: number; existing: number
}
export interface GradebookStudent {
  studentId: string; studentCode: string | null; number: number | null; firstName: string; lastName: string
  classroomId: string | null; classroomName: string; columnId: string | null
  centerStatus: string; reasons: string[]
  total: number | null /* hundredths, only when confirmed in the score centre */
  fingerprint: string | null
  state: SyncState; pendingReason: string | null
  /** the gradebook value exactly as the server sent it: sent back unchanged as "expected" */
  cellRaw: number | string | null
  cell: number | null /* hundredths, for display */
  cellManual: boolean; cellUpdatedAt: string | null
  same: boolean; editedAfterSync: boolean
  itemState: 'synced' | 'skipped' | 'failed' | null; itemScore: number | null; itemReason: string | null; itemAt: string | null; itemBy: string | null
}
export interface GradebookPreview {
  examId: string; title: string; status: string; maxScore: number
  academicYear: string | null; semester: string | null
  subject: { id: string; name: string; code: string | null; academicYear: string | null; semester: string | null } | null
  rooms: GradebookRoom[]; unplaced: number; students: GradebookStudent[]
}

export const STATE_ORDER: SyncState[] = ['READY', 'CONFLICT', 'FAILED', 'PENDING', 'SKIPPED', 'SYNCED']
export const STATE_LABEL: Record<SyncState, string> = {
  READY: 'พร้อมบันทึก',
  PENDING: 'ยังไม่พร้อม',
  CONFLICT: 'มีคะแนนเดิม',
  SYNCED: 'บันทึกแล้ว (ส่วนตัว)',
  SKIPPED: 'ข้ามไว้',
  FAILED: 'บันทึกไม่สำเร็จ',
}
export const STATE_TONE: Record<SyncState, 'primary' | 'secondary' | 'blue' | 'warning' | 'error' | 'muted'> = {
  READY: 'blue', PENDING: 'muted', CONFLICT: 'warning', SYNCED: 'secondary', SKIPPED: 'muted', FAILED: 'error',
}

export const PROBLEM_LABEL: Record<Problem, string> = {
  no_column: 'ยังไม่ได้เลือกช่องคะแนนปลายทาง',
  wrong_subject: 'ช่องคะแนนเป็นของรายวิชาอื่น',
  wrong_room: 'ช่องคะแนนเป็นของห้องเรียนอื่น',
  max_mismatch: 'คะแนนเต็มของช่องไม่เท่ากับคะแนนเต็มของรายการสอบ',
  formula: 'ช่องนี้คำนวณจากงานอื่นอัตโนมัติ (เลือกช่องที่กรอกเอง)',
  no_room: 'ไม่พบห้องเรียน',
  not_room_teacher: 'คุณไม่ใช่ครูเจ้าของสมุดคะแนนของห้องนี้',
  room_archived: 'ห้องเรียนนี้เก็บเข้าคลังแล้ว',
  room_not_in_subject: 'ห้องเรียนนี้ไม่ได้เรียนรายวิชานี้',
  term_mismatch: 'ปีการศึกษาหรือภาคเรียนไม่ตรงกัน',
}
export const problemText = (p: string) => PROBLEM_LABEL[p as Problem] ?? p

const CENTER_LABEL: Record<string, string> = {
  waiting_for_scan: 'ยังไม่มีผลสแกนที่ยืนยันแล้ว',
  scan_needs_review: 'ผลสแกนยังรอตรวจทาน',
  waiting_for_written: 'ยังไม่ได้กรอกคะแนนข้อเขียน',
  written_incomplete: 'คะแนนข้อเขียนยังไม่ครบ',
  ready_to_review: 'ยังไม่ได้ยืนยันในหน้าจัดการคะแนน',
  exception: 'ต้องแก้ไขในหน้าจัดการคะแนนก่อน',
}
export function pendingText(s: Pick<GradebookStudent, 'pendingReason' | 'reasons'>): string {
  const r = s.pendingReason
  if (!r) return ''
  if (r === 'mapping') return 'ห้องนี้ยังบันทึกไม่ได้ (ดูช่องคะแนนปลายทาง)'
  if (r === 'no_room') return 'อยู่ในหลายห้องของรายการสอบ หรือไม่พบห้อง'
  if (r === 'not_enrolled') return 'ไม่ได้อยู่ในห้องเรียนนี้แล้ว'
  if (r === 'exception' && s.reasons.includes('absent')) return 'ขาดสอบ (ไม่บันทึกเป็น 0)'
  if (r === 'exception' && s.reasons.includes('makeup')) return 'รอสอบเพิ่ม'
  return CENTER_LABEL[r] ?? r
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  written: 'บันทึกแล้ว',
  updated: 'เขียนทับคะแนนเดิมแล้ว',
  unchanged: 'คะแนนตรงกันอยู่แล้ว',
  skipped: 'ข้าม',
  conflict: 'มีคะแนนเดิม (ไม่ได้เขียนทับ)',
  changed: 'คะแนนในสมุดถูกแก้ระหว่างนี้ (ไม่ได้บันทึก)',
  failed: 'ไม่สำเร็จ',
  mapping: 'ห้องนี้บันทึกไม่ได้',
}
const FAIL_REASON: Record<string, string> = {
  not_in_exam: 'ไม่ใช่นักเรียนของรายการสอบนี้',
  no_room: 'ไม่พบห้องเรียนเดียวของนักเรียน',
  not_enrolled: 'ไม่ได้อยู่ในห้องเรียนนี้',
  stale: 'คะแนนต้นทางเปลี่ยนหลังเปิดหน้านี้ โหลดล่าสุดแล้วลองใหม่',
  over_max: 'คะแนนเกินคะแนนเต็ม',
}
export function reasonText(outcome: Outcome, reason: string | null): string {
  if (!reason) return ''
  if (outcome === 'mapping') return reason.split(',').map(problemText).join(' · ')
  if (reason.startsWith('not_reviewed:')) return CENTER_LABEL[reason.slice('not_reviewed:'.length)] ?? 'ยังไม่ได้ยืนยันในหน้าจัดการคะแนน'
  if (outcome === 'changed') return 'มีการแก้คะแนนในสมุดคะแนนหลังเปิดหน้านี้'
  return FAIL_REASON[reason] ?? reason
}

export const fullName = (s: Pick<GradebookStudent, 'firstName' | 'lastName'>) => `${s.firstName} ${s.lastName}`.trim()

/** may be chosen for saving (the server checks again) */
export const selectable = (s: GradebookStudent) => s.state === 'READY' || s.state === 'FAILED' || s.state === 'CONFLICT' || s.state === 'SKIPPED'

/** what is asked for a chosen student: an existing different value is skipped unless the teacher chose to overwrite */
export function decisionFor(s: GradebookStudent, overwrite: ReadonlySet<string>): Decision {
  const hasOther = s.cell !== null && s.cell !== s.total
  if (!hasOther) return 'write'
  return overwrite.has(s.studentId) ? 'overwrite' : 'skip'
}

export interface SyncItem { student_id: string; fingerprint: string | null; action: Decision; expected: number | string | null }
export function buildItems(chosen: GradebookStudent[], overwrite: ReadonlySet<string>): SyncItem[] {
  return chosen.filter(selectable).map((s) => ({
    student_id: s.studentId,
    fingerprint: s.fingerprint,
    action: decisionFor(s, overwrite),
    expected: s.cellRaw === null ? null : typeof s.cellRaw === 'number' ? s.cellRaw : Number(s.cellRaw),
  }))
}

export interface RoomPlan { classroomId: string; name: string; columnLabel: string | null; write: number; overwrite: number; skip: number }
/** the confirmation summary, per room */
export function planByRoom(rooms: GradebookRoom[], chosen: GradebookStudent[], overwrite: ReadonlySet<string>): RoomPlan[] {
  return rooms.map((r) => {
    const mine = chosen.filter((s) => s.classroomId === r.classroomId && selectable(s))
    const d = mine.map((s) => decisionFor(s, overwrite))
    return { classroomId: r.classroomId, name: r.name, columnLabel: r.columnLabel, write: d.filter((x) => x === 'write').length, overwrite: d.filter((x) => x === 'overwrite').length, skip: d.filter((x) => x === 'skip').length }
  }).filter((p) => p.write + p.overwrite + p.skip > 0)
}

export type StateFilter = 'all' | SyncState
export interface GbFilter { room: string; state: StateFilter; query: string }
export const NO_FILTER: GbFilter = { room: 'all', state: 'all', query: '' }
export function applyFilter(rows: GradebookStudent[], f: GbFilter): GradebookStudent[] {
  const q = f.query.trim().toLowerCase()
  return rows.filter((s) =>
    (f.room === 'all' || s.classroomId === f.room)
    && (f.state === 'all' || s.state === f.state)
    && (!q || fullName(s).toLowerCase().includes(q) || (s.studentCode ?? '').toLowerCase().includes(q) || String(s.number ?? '') === q))
}
export function countByState(rows: GradebookStudent[]): Record<SyncState, number> {
  const out: Record<SyncState, number> = { READY: 0, PENDING: 0, CONFLICT: 0, SYNCED: 0, SKIPPED: 0, FAILED: 0 }
  for (const s of rows) out[s.state] += 1
  return out
}

export interface OutcomeRow { studentId: string; classroomId: string | null; outcome: Outcome; previous: number | null; score: number | null; reason: string | null }
export interface SyncResult {
  batchId: string; replayed: boolean
  counts: { requested: number; written: number; updated: number; unchanged: number; skipped: number; conflicts: number; failed: number }
  rows: OutcomeRow[]
}
export interface RoomResult { classroomId: string | null; done: number; skipped: number; conflict: number; failed: number }
/** สำเร็จ / ถูกข้าม / มีคะแนนเดิม / ล้มเหลว per room */
export function resultByRoom(rows: OutcomeRow[]): RoomResult[] {
  const by = new Map<string, RoomResult>()
  for (const r of rows) {
    const k = r.classroomId ?? ''
    const x = by.get(k) ?? { classroomId: r.classroomId, done: 0, skipped: 0, conflict: 0, failed: 0 }
    if (r.outcome === 'written' || r.outcome === 'updated' || r.outcome === 'unchanged') x.done += 1
    else if (r.outcome === 'skipped') x.skipped += 1
    else if (r.outcome === 'conflict' || r.outcome === 'changed') x.conflict += 1
    else x.failed += 1
    by.set(k, x)
  }
  return [...by.values()]
}

export const cellText = (s: Pick<GradebookStudent, 'cell'>) => (s.cell === null ? '–' : formatCents(s.cell))
export const scoreText = (cents: number | null) => (cents === null ? '–' : formatCents(cents))
export const centsOf = (v: unknown) => toCents(v)

/** a fresh key for one confirmation; a repeat with the same key is answered from the first result */
export function newRequestKey(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const h = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
