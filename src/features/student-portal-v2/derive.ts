import type { AttendanceStatus } from '@/types/attendance'
import type { MyAssignment, MyAttendanceRecord } from '@/types/student-portal'

/**
 * Student Portal V2 — what the student's own pages show, derived ONLY from data the teacher
 * already recorded (assignments + the student's own submissions, attendance records). Nothing here
 * writes, guesses or re-weights anything:
 *
 *  - a score of 0 is a score; "no score yet" is never shown as 0
 *  - an assignment turned in but not yet scored is "รอตรวจ", not "0"
 *  - attendance follows the system's one rule (teacher reports, analytics, the old student pages):
 *    rate = present ÷ recorded sessions × 100; a session the teacher never recorded has no record and
 *    is never counted as absent
 */

// ── work ──────────────────────────────────────────────────────────────

/**
 * The state of one assignment for the student, from its stored status and score:
 *   scored       the teacher entered a score (0 included)
 *   awaiting     turned in (on time or late), no score yet — "รอตรวจ"
 *   excused      the teacher excused the student from it
 *   not_turned_in  not turned in (not yet, or marked missing) and no score
 */
export type WorkState = 'scored' | 'awaiting' | 'excused' | 'not_turned_in'

export function workState(a: Pick<MyAssignment, 'status' | 'score'>): WorkState {
  if (a.score !== null) return 'scored'
  if (a.status === 'excused') return 'excused'
  if (a.status === 'submitted' || a.status === 'late') return 'awaiting'
  return 'not_turned_in'
}

export const WORK_STATE_LABEL: Record<WorkState, string> = {
  scored: 'ได้คะแนนแล้ว',
  awaiting: 'ส่งแล้ว รอตรวจ',
  excused: 'ได้รับการยกเว้น',
  not_turned_in: 'ยังไม่ส่ง',
}

export interface WorkSummary {
  /** not turned in yet (excused work is not owed) */
  notTurnedIn: MyAssignment[]
  /** the not-turned-in work whose due date has passed */
  overdue: MyAssignment[]
  /** not turned in, due today or later, soonest first (no due date last) */
  upcoming: MyAssignment[]
  awaiting: number
  scored: number
  total: number
}

const byDue = (a: MyAssignment, b: MyAssignment) => {
  if (!a.dueDate && !b.dueDate) return a.title.localeCompare(b.title, 'th')
  if (!a.dueDate) return 1
  if (!b.dueDate) return -1
  return a.dueDate.localeCompare(b.dueDate)
}

/** `today` is YYYY-MM-DD (local), injectable for tests */
export function summarizeWork(assignments: MyAssignment[], today: string): WorkSummary {
  const notTurnedIn = assignments.filter((a) => workState(a) === 'not_turned_in').sort(byDue)
  return {
    notTurnedIn,
    overdue: notTurnedIn.filter((a) => a.dueDate !== null && a.dueDate.slice(0, 10) < today),
    upcoming: notTurnedIn.filter((a) => a.dueDate === null || a.dueDate.slice(0, 10) >= today),
    awaiting: assignments.filter((a) => workState(a) === 'awaiting').length,
    scored: assignments.filter((a) => workState(a) === 'scored').length,
    total: assignments.length,
  }
}

// ── scores ────────────────────────────────────────────────────────────

export interface SubjectScore {
  key: string
  subjectId: string
  subjectName: string
  classroomId: string
  classroomName: string
  /** sum of the scores the teacher entered */
  earned: number
  /**
   * the system's existing total: the full marks of EVERY assignment of the subject, scored or not
   * (the same rule as the teacher's grade sheet and the previous student page)
   */
  possibleAll: number
  /** the full marks of the scored assignments only — "how I did on what has been marked" */
  possibleScored: number
  scoredCount: number
  awaitingCount: number
  notTurnedInCount: number
  excusedCount: number
  total: number
  /** the newest time a score of this subject was recorded */
  lastScoredAt: string | null
  assignments: MyAssignment[]
}

export interface ScoreOverview {
  subjects: SubjectScore[]
  earned: number
  possibleAll: number
  possibleScored: number
  scoredCount: number
  total: number
  lastScoredAt: string | null
}

export const percent = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null)

export function scoreOverview(assignments: MyAssignment[]): ScoreOverview {
  const map = new Map<string, SubjectScore>()
  for (const a of assignments) {
    const key = `${a.subjectId}:${a.classroomId}`
    let s = map.get(key)
    if (!s) {
      s = { key, subjectId: a.subjectId, subjectName: a.subjectName, classroomId: a.classroomId, classroomName: a.classroomName, earned: 0, possibleAll: 0, possibleScored: 0, scoredCount: 0, awaitingCount: 0, notTurnedInCount: 0, excusedCount: 0, total: 0, lastScoredAt: null, assignments: [] }
      map.set(key, s)
    }
    const state = workState(a)
    s.total++
    s.possibleAll += a.maxScore
    s.assignments.push(a)
    if (state === 'scored') {
      s.earned += a.score ?? 0
      s.possibleScored += a.maxScore
      s.scoredCount++
      if (a.reviewedAt && (!s.lastScoredAt || a.reviewedAt > s.lastScoredAt)) s.lastScoredAt = a.reviewedAt
    } else if (state === 'awaiting') s.awaitingCount++
    else if (state === 'excused') s.excusedCount++
    else s.notTurnedInCount++
  }
  const subjects = [...map.values()].sort((a, b) => a.subjectName.localeCompare(b.subjectName, 'th'))
  for (const s of subjects) s.assignments.sort(byDue)
  const sum = (k: 'earned' | 'possibleAll' | 'possibleScored' | 'scoredCount' | 'total') => subjects.reduce((t, s) => t + s[k], 0)
  const last = subjects.map((s) => s.lastScoredAt).filter((x): x is string => !!x).sort().pop() ?? null
  return { subjects, earned: sum('earned'), possibleAll: sum('possibleAll'), possibleScored: sum('possibleScored'), scoredCount: sum('scoredCount'), total: sum('total'), lastScoredAt: last }
}

// ── attendance ────────────────────────────────────────────────────────

export interface AttendanceStats {
  present: number
  late: number
  leave: number
  absent: number
  /** sessions the teacher recorded for the student */
  total: number
  /** the system's rate: present ÷ recorded × 100 (null when nothing is recorded yet) */
  rate: number | null
}

export function attendanceStats(records: Pick<MyAttendanceRecord, 'status'>[]): AttendanceStats {
  const s = { present: 0, late: 0, leave: 0, absent: 0, total: 0 }
  for (const r of records) {
    s[r.status]++
    s.total++
  }
  return { ...s, rate: percent(s.present, s.total) }
}

export interface SubjectAttendance extends AttendanceStats {
  key: string
  /** null = the classroom's own sessions (homeroom), not tied to a subject */
  subjectId: string | null
  label: string
}

export function attendanceBySubject(records: MyAttendanceRecord[]): SubjectAttendance[] {
  const groups = new Map<string, MyAttendanceRecord[]>()
  for (const r of records) {
    const key = r.subjectId ?? `room:${r.classroomId}`
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return [...groups.entries()]
    .map(([key, list]) => ({ key, subjectId: list[0].subjectId, label: list[0].subjectName ?? `เช็กชื่อประจำห้อง ${list[0].classroomName}`, ...attendanceStats(list) }))
    .sort((a, b) => (a.subjectId === null ? -1 : b.subjectId === null ? 1 : a.label.localeCompare(b.label, 'th')))
}

/** the status of each day for a calendar: the most serious status recorded that day (absent > late > leave > present) */
const SEVERITY: Record<AttendanceStatus, number> = { absent: 3, late: 2, leave: 1, present: 0 }
export function attendanceByDay(records: MyAttendanceRecord[]): Map<string, { status: AttendanceStatus; records: MyAttendanceRecord[] }> {
  const out = new Map<string, { status: AttendanceStatus; records: MyAttendanceRecord[] }>()
  for (const r of records) {
    const day = r.attendanceDate.slice(0, 10)
    const cur = out.get(day)
    if (!cur) out.set(day, { status: r.status, records: [r] })
    else {
      cur.records.push(r)
      if (SEVERITY[r.status] > SEVERITY[cur.status]) cur.status = r.status
    }
  }
  return out
}

export const ATTENDANCE_LABEL: Record<AttendanceStatus, string> = { present: 'มาเรียน', late: 'มาสาย', leave: 'ลา', absent: 'ขาดเรียน' }

/** the months (YYYY-MM) that have records, newest first */
export const recordMonths = (records: MyAttendanceRecord[]) => [...new Set(records.map((r) => r.attendanceDate.slice(0, 7)))].sort().reverse()

// ── formatting ────────────────────────────────────────────────────────

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']

/** "12 ธ.ค. 69" — dates are shown in the Thai calendar the school uses */
export function thaiDate(iso: string | null, opts: { full?: boolean } = {}): string {
  if (!iso) return '-'
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return '-'
  const be = y + 543
  return opts.full ? `${d} ${TH_MONTHS_FULL[m - 1]} ${be}` : `${d} ${TH_MONTHS[m - 1]} ${String(be).slice(-2)}`
}

export const thaiMonth = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return `${TH_MONTHS_FULL[m - 1]} ${y + 543}`
}

/** days from today to a due date (negative = overdue) */
export function daysUntil(due: string, today: string): number {
  const a = Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)))
  const b = Date.UTC(Number(due.slice(0, 4)), Number(due.slice(5, 7)) - 1, Number(due.slice(8, 10)))
  return Math.round((b - a) / 86400000)
}

export function dueLabel(due: string | null, today: string): string {
  if (!due) return 'ไม่มีกำหนดส่ง'
  const n = daysUntil(due.slice(0, 10), today)
  if (n < 0) return `เลยกำหนด ${-n} วัน`
  if (n === 0) return 'ครบกำหนดวันนี้'
  if (n === 1) return 'ครบกำหนดพรุ่งนี้'
  return `อีก ${n} วัน · ${thaiDate(due)}`
}

/** local YYYY-MM-DD */
export const localToday = (now: Date = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

export const formatScore = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''))
export const formatPercent = (n: number | null) => (n === null ? '-' : `${n.toFixed(n >= 99.95 || Number.isInteger(n) ? 0 : 1)}%`)
