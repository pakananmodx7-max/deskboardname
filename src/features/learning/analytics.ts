/**
 * Teacher learning analytics (pure). Counts what the system actually knows, and keeps the two kinds
 * of evidence apart:
 *   - "เปิดบทเรียน" — recorded by the system when the student opened the lesson page;
 *   - "เรียนจบ"     — the student's own mark; the system never verifies watching or reading.
 * Nothing here is a score, a grade or a ranking, and nothing is written anywhere.
 */

export interface AStudent { id: string; name: string; number: number | null; code: string | null }
export interface ALesson { id: string; title: string; unitId: string; unitTitle: string; unitNo: number; order: number }
export interface AProgress { studentId: string; lessonId: string; classroomId: string; status: 'in_progress' | 'completed'; firstOpenedAt: string; lastOpenedAt: string; completedAt: string | null }
export type AStatus = 'all' | 'not_started' | 'in_progress' | 'completed'

export interface AFilter { unitId: string | 'all'; lessonId: string | 'all'; status: AStatus; from: string | null; to: string | null }

export interface StudentRow {
  student: AStudent
  opened: number
  completed: number
  total: number
  lastActivity: string | null
  /** over the lessons in scope: not started any / some opened / all completed */
  state: 'not_started' | 'in_progress' | 'completed'
}
export interface LessonRow { lesson: ALesson; opened: number; completed: number; eligible: number }
export interface UnitRow { unitId: string; unitTitle: string; unitNo: number; lessons: number; opened: number; completed: number; eligible: number }

export interface Analytics {
  eligible: number
  started: number
  markedAny: number
  completedAll: number
  lessons: LessonRow[]
  units: UnitRow[]
  students: StudentRow[]
}

const day = (iso: string) => iso.slice(0, 10)
/** date-range filter on the student's latest activity in scope (inclusive, local yyyy-mm-dd) */
const inRange = (iso: string | null, f: AFilter) => !!iso && (!f.from || day(iso) >= f.from) && (!f.to || day(iso) <= f.to)

export function learningAnalytics(students: AStudent[], lessons: ALesson[], progress: AProgress[], classroomId: string, f: AFilter): Analytics {
  const scope = lessons
    .filter((l) => f.unitId === 'all' || l.unitId === f.unitId)
    .filter((l) => f.lessonId === 'all' || l.id === f.lessonId)
    .sort((a, b) => a.unitNo - b.unitNo || a.order - b.order)
  const ids = new Set(scope.map((l) => l.id))
  const roster = new Set(students.map((s) => s.id))
  const rows = progress.filter((p) => p.classroomId === classroomId && ids.has(p.lessonId) && roster.has(p.studentId))
  const byStudent = new Map<string, AProgress[]>()
  for (const p of rows) (byStudent.get(p.studentId) ?? byStudent.set(p.studentId, []).get(p.studentId)!).push(p)

  let studentRows: StudentRow[] = students.map((s) => {
    const mine = byStudent.get(s.id) ?? []
    const completed = mine.filter((p) => p.status === 'completed').length
    const last = mine.map((p) => (p.completedAt && p.completedAt > p.lastOpenedAt ? p.completedAt : p.lastOpenedAt)).sort().pop() ?? null
    const state: StudentRow['state'] = mine.length === 0 ? 'not_started' : scope.length > 0 && completed === scope.length ? 'completed' : 'in_progress'
    return { student: s, opened: mine.length, completed, total: scope.length, lastActivity: last, state }
  })
  if (f.from || f.to) studentRows = studentRows.filter((r) => inRange(r.lastActivity, f))
  if (f.status !== 'all') studentRows = studentRows.filter((r) => r.state === f.status)
  studentRows.sort((a, b) => (a.student.number ?? 1e9) - (b.student.number ?? 1e9) || a.student.name.localeCompare(b.student.name, 'th'))

  const lessonRows: LessonRow[] = scope.map((l) => {
    const mine = rows.filter((p) => p.lessonId === l.id)
    return { lesson: l, opened: mine.length, completed: mine.filter((p) => p.status === 'completed').length, eligible: students.length }
  })
  const unitMap = new Map<string, UnitRow>()
  for (const r of lessonRows) {
    const u = unitMap.get(r.lesson.unitId) ?? unitMap.set(r.lesson.unitId, { unitId: r.lesson.unitId, unitTitle: r.lesson.unitTitle, unitNo: r.lesson.unitNo, lessons: 0, opened: 0, completed: 0, eligible: students.length }).get(r.lesson.unitId)!
    u.lessons++
    u.opened += r.opened
    u.completed += r.completed
  }
  const all = students.map((s) => byStudent.get(s.id) ?? [])
  return {
    eligible: students.length,
    started: all.filter((m) => m.length > 0).length,
    markedAny: all.filter((m) => m.some((p) => p.status === 'completed')).length,
    completedAll: scope.length ? all.filter((m) => m.filter((p) => p.status === 'completed').length === scope.length).length : 0,
    lessons: lessonRows,
    units: [...unitMap.values()].sort((a, b) => a.unitNo - b.unitNo),
    students: studentRows,
  }
}

/** One CSV cell: quoted, and a leading = + - @ is neutralised so a spreadsheet never runs it as a formula. */
export function csvCell(v: string | number | null): string {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export function analyticsCsv(rows: StudentRow[], fmt: (iso: string) => string): string {
  const head = ['เลขที่', 'รหัสนักเรียน', 'ชื่อ-นามสกุล', 'บทเรียนที่เปิด (ระบบบันทึก)', 'บทเรียนที่ทำเครื่องหมายว่าจบ (นักเรียนทำเอง)', 'บทเรียนทั้งหมด', 'เข้าเรียนเนื้อหาล่าสุด']
  const lines = rows.map((r) => [r.student.number, r.student.code, r.student.name, r.opened, r.completed, r.total, r.lastActivity ? fmt(r.lastActivity) : ''].map(csvCell).join(','))
  return `\uFEFF${[head.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`
}
