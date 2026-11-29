/**
 * Write plans (Phase 6B, ADR-0029 §3) — what a write tool WOULD do.
 *
 * When an agent calls a write tool nothing is written. This module reads
 * the rows the call would touch (through the caller's own RLS) and returns:
 *
 *   summary  one Thai sentence for the approval list
 *   preview  before → after for every item, with names — for the TEACHER
 *   guard    a fingerprint of the "before" state; at approval the plan is
 *            made again and the fingerprints must match, or the request is
 *            stale and nothing is written
 *   counts   what the AGENT gets back (no names, no before values)
 *
 * Pure apart from the PlanDb port, so every rule here is unit-tested with
 * an in-memory database. The actual write stays in the existing tool
 * handlers (write-tools.ts), which run only after the approval.
 */
import { canonicalJson, sha256Hex } from './canonical.ts'

export class PlanError extends Error {
  readonly code: 'not_found' | 'invalid_arguments'
  constructor(code: 'not_found' | 'invalid_arguments', message: string) {
    super(message)
    this.code = code
  }
}

export interface PlanAssignment {
  id: string
  title: string
  max_score: number
  classroom_id: string
  due_date?: string | null
}
export interface PlanSubmission {
  assignment_id: string
  student_id: string
  status: string
  score: number | null
  updated_at: string | null
}
export interface PlanAttendance {
  student_id: string
  status: string
  updated_at: string | null
}

/** Every read is RLS-scoped to the caller: a row the teacher cannot see does not exist here. */
export interface PlanDb {
  assignment(id: string): Promise<PlanAssignment | null>
  classroom(id: string): Promise<{ id: string; name: string } | null>
  studentNames(ids: string[]): Promise<Record<string, string>>
  submissions(assignmentIds: string[], studentIds: string[]): Promise<PlanSubmission[]>
  members(classroomId: string, studentIds: string[]): Promise<string[]>
  attendance(classroomId: string, date: string, subjectId: string | null, periodNumber: number | null): Promise<PlanAttendance[]>
}

export interface PlanItem {
  key: string
  label: string
  before: Record<string, unknown> | null
  after: Record<string, unknown>
  /** why this item will not be written (the rest still can be) */
  problem?: string
}

export interface WritePlan {
  summary: string
  preview: { tool: string; title: string; items: PlanItem[]; itemCount: number; problemCount: number; truncated: boolean }
  guard: { fingerprint: string; version: 1 }
  counts: { items: number; problems: number }
}

const MAX_ITEMS = 50
const PREVIEW_ITEMS = 60

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const unique = (values: string[]): string[] => Array.from(new Set(values))

async function finish(tool: string, title: string, summary: string, items: PlanItem[], state: unknown): Promise<WritePlan> {
  const problems = items.filter((i) => i.problem).length
  if (items.length > 0 && problems === items.length) {
    throw new PlanError('invalid_arguments', items[0].problem ?? 'ไม่มีรายการที่บันทึกได้')
  }
  return {
    summary: problems > 0 ? `${summary} (มี ${problems} รายการที่บันทึกไม่ได้)` : summary,
    preview: { tool, title, items: items.slice(0, PREVIEW_ITEMS), itemCount: items.length, problemCount: problems, truncated: items.length > PREVIEW_ITEMS },
    guard: { fingerprint: await sha256Hex(canonicalJson([tool, state])), version: 1 },
    counts: { items: items.length, problems },
  }
}

function updatesOf(args: unknown): Loose[] {
  const updates = isObject(args) && Array.isArray(args.updates) ? args.updates.filter(isObject) : []
  if (updates.length === 0) throw new PlanError('invalid_arguments', 'กรุณาระบุรายการอย่างน้อย 1 รายการ')
  if (updates.length > MAX_ITEMS) throw new PlanError('invalid_arguments', `ทำได้ไม่เกิน ${MAX_ITEMS} รายการต่อครั้ง`)
  return updates
}

/** the submission rows, assignments and names a list of (assignment, student) updates touches */
async function submissionState(db: PlanDb, updates: Loose[]) {
  const assignmentIds = unique(updates.map((u) => str(u.assignmentId)))
  const studentIds = unique(updates.map((u) => str(u.studentId)))
  const assignments: Record<string, PlanAssignment | null> = {}
  for (const id of assignmentIds) assignments[id] = await db.assignment(id)
  const names = await db.studentNames(studentIds)
  const rows = await db.submissions(assignmentIds, studentIds)
  const existing: Record<string, PlanSubmission> = {}
  for (const row of rows) existing[`${row.assignment_id}:${row.student_id}`] = row
  const members: Record<string, string[]> = {}
  for (const a of Object.values(assignments)) {
    if (a && !members[a.classroom_id]) members[a.classroom_id] = await db.members(a.classroom_id, studentIds)
  }
  return { assignments, names, existing, members }
}

/** Same rule as write-tools.ts: recording a score turns an untouched row into "submitted". */
export const statusAfterScore = (current: string): string => (current === 'not_submitted' ? 'submitted' : current)

async function planScores(db: PlanDb, args: unknown): Promise<WritePlan> {
  const updates = updatesOf(args)
  const { assignments, names, existing, members } = await submissionState(db, updates)
  const items: PlanItem[] = []
  const state: unknown[] = []
  for (const u of updates) {
    const assignmentId = str(u.assignmentId)
    const studentId = str(u.studentId)
    const score = typeof u.score === 'number' ? u.score : Number.NaN
    const assignment = assignments[assignmentId]
    const row = existing[`${assignmentId}:${studentId}`]
    const beforeStatus = row?.status ?? 'not_submitted'
    let problem: string | undefined
    if (!assignment) problem = 'ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์เข้าถึง'
    else if (!Number.isFinite(score) || score < 0) problem = 'คะแนนต้องไม่ติดลบ'
    else if (score > assignment.max_score) problem = `คะแนนต้องไม่เกิน ${assignment.max_score}`
    else if (!row && !(members[assignment.classroom_id] ?? []).includes(studentId)) problem = 'ไม่พบนักเรียนคนนี้ในห้องเรียนของงานนี้'
    items.push({
      key: `${assignmentId}:${studentId}`,
      label: `${names[studentId] ?? 'นักเรียน'} — ${assignment?.title ?? 'งาน'}`,
      before: row ? { score: row.score, status: row.status } : null,
      after: { score, status: statusAfterScore(beforeStatus), maxScore: assignment?.max_score ?? null },
      ...(problem ? { problem } : {}),
    })
    state.push([assignmentId, studentId, row?.score ?? null, row?.status ?? null, row?.updated_at ?? null, assignment?.max_score ?? null])
  }
  const jobs = unique(updates.map((u) => str(u.assignmentId))).length
  return finish('set_assignment_scores_bulk', 'ให้คะแนน', `ให้คะแนน ${updates.length} รายการ ใน ${jobs} งาน`, items, state)
}

const SUBMISSION_STATUSES = ['not_submitted', 'submitted', 'late', 'missing']

async function planStatuses(db: PlanDb, tool: string, args: unknown): Promise<WritePlan> {
  const updates = tool === 'mark_submission_status' ? (isObject(args) ? [args] : []) : updatesOf(args)
  if (updates.length === 0) throw new PlanError('invalid_arguments', 'กรุณาระบุรายการอย่างน้อย 1 รายการ')
  const { assignments, names, existing, members } = await submissionState(db, updates)
  const items: PlanItem[] = []
  const state: unknown[] = []
  for (const u of updates) {
    const assignmentId = str(u.assignmentId)
    const studentId = str(u.studentId)
    const status = str(u.status)
    const assignment = assignments[assignmentId]
    const row = existing[`${assignmentId}:${studentId}`]
    let problem: string | undefined
    if (!assignment) problem = 'ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์เข้าถึง'
    else if (!SUBMISSION_STATUSES.includes(status)) problem = 'สถานะการส่งงานไม่ถูกต้อง'
    else if (!row && !(members[assignment.classroom_id] ?? []).includes(studentId)) problem = 'ไม่พบนักเรียนคนนี้ในห้องเรียนของงานนี้'
    items.push({
      key: `${assignmentId}:${studentId}`,
      label: `${names[studentId] ?? 'นักเรียน'} — ${assignment?.title ?? 'งาน'}`,
      before: row ? { status: row.status } : null,
      after: { status },
      ...(problem ? { problem } : {}),
    })
    state.push([assignmentId, studentId, row?.status ?? null, row?.updated_at ?? null])
  }
  return finish(tool, 'สถานะการส่งงาน', `เปลี่ยนสถานะการส่งงาน ${updates.length} รายการ`, items, state)
}

const ATTENDANCE_STATUSES = ['present', 'late', 'leave', 'absent']

async function planAttendance(db: PlanDb, args: unknown): Promise<WritePlan> {
  if (!isObject(args)) throw new PlanError('invalid_arguments', 'รูปแบบคำขอไม่ถูกต้อง')
  const updates = updatesOf(args)
  const classroom = await db.classroom(str(args.classroomId))
  if (!classroom) throw new PlanError('not_found', 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง')
  const date = str(args.date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new PlanError('invalid_arguments', 'วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD')
  const subjectId = typeof args.subjectId === 'string' ? args.subjectId : null
  const period = typeof args.periodNumber === 'number' ? args.periodNumber : null
  const studentIds = unique(updates.map((u) => str(u.studentId)))
  const names = await db.studentNames(studentIds)
  const members = await db.members(classroom.id, studentIds)
  const records = await db.attendance(classroom.id, date, subjectId, period)
  const existing: Record<string, PlanAttendance> = {}
  for (const r of records) existing[r.student_id] = r
  const items: PlanItem[] = updates.map((u) => {
    const studentId = str(u.studentId)
    const status = str(u.status)
    let problem: string | undefined
    if (!ATTENDANCE_STATUSES.includes(status)) problem = 'สถานะการมาเรียนไม่ถูกต้อง'
    else if (!members.includes(studentId)) problem = 'นักเรียนคนนี้ไม่ได้อยู่ในห้องเรียนนี้'
    return {
      key: studentId,
      label: names[studentId] ?? 'นักเรียน',
      before: existing[studentId] ? { status: existing[studentId].status } : null,
      after: { status },
      ...(problem ? { problem } : {}),
    }
  })
  // the whole session is the guard: someone else's edit of any record makes the plan stale
  const state = [classroom.id, date, subjectId, period, records.map((r) => [r.student_id, r.status, r.updated_at]).sort()]
  return finish('mark_attendance_bulk', `เช็กชื่อ ${classroom.name} วันที่ ${date}`, `เช็กชื่อ ${updates.length} คน ห้อง ${classroom.name} วันที่ ${date}`, items, state)
}

async function planCreateAssignment(db: PlanDb, args: unknown): Promise<WritePlan> {
  if (!isObject(args)) throw new PlanError('invalid_arguments', 'รูปแบบคำขอไม่ถูกต้อง')
  const classroom = await db.classroom(str(args.classroomId))
  if (!classroom) throw new PlanError('not_found', 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง')
  const title = str(args.title).trim()
  const maxScore = typeof args.maxScore === 'number' ? args.maxScore : Number.NaN
  if (!title) throw new PlanError('invalid_arguments', 'กรุณาระบุชื่องาน')
  if (!Number.isFinite(maxScore) || maxScore <= 0) throw new PlanError('invalid_arguments', 'คะแนนเต็มต้องมากกว่า 0')
  const item: PlanItem = {
    key: classroom.id,
    label: `${title} — ${classroom.name}`,
    before: null,
    after: { title, maxScore, dueDate: str(args.dueDate) || null, description: str(args.description).slice(0, 300) || null },
  }
  return finish('create_assignment', 'สร้างงานใหม่', `สร้างงาน "${title}" (เต็ม ${maxScore}) ในห้อง ${classroom.name}`, [item], [classroom.id])
}

async function planCopyAssignment(db: PlanDb, args: unknown): Promise<WritePlan> {
  if (!isObject(args)) throw new PlanError('invalid_arguments', 'รูปแบบคำขอไม่ถูกต้อง')
  const source = await db.assignment(str(args.assignmentId))
  if (!source) throw new PlanError('not_found', 'ไม่พบงานนี้ หรือคุณไม่มีสิทธิ์เข้าถึง')
  const targets = Array.isArray(args.targetClassroomIds) ? unique(args.targetClassroomIds.filter((v): v is string => typeof v === 'string')) : []
  if (targets.length === 0) throw new PlanError('invalid_arguments', 'กรุณาระบุห้องเรียนปลายทางอย่างน้อย 1 ห้อง')
  if (targets.length > MAX_ITEMS) throw new PlanError('invalid_arguments', `คัดลอกได้ไม่เกิน ${MAX_ITEMS} ห้องต่อครั้ง`)
  const items: PlanItem[] = []
  for (const id of targets) {
    const classroom = await db.classroom(id)
    items.push({
      key: id,
      label: classroom?.name ?? 'ห้องเรียน',
      before: null,
      after: { title: source.title, maxScore: source.max_score, dueDate: source.due_date ?? null },
      ...(classroom ? {} : { problem: 'ไม่พบห้องเรียนนี้ หรือคุณไม่มีสิทธิ์เข้าถึง' }),
    })
  }
  return finish('copy_assignment_to_classrooms', `คัดลอกงาน "${source.title}"`, `คัดลอกงาน "${source.title}" ไปยัง ${targets.length} ห้อง`, items, [
    source.id,
    source.title,
    source.max_score,
    source.due_date ?? null,
  ])
}

/** The one entry point. A tool without a planner cannot be proposed at all. */
export async function planWrite(db: PlanDb, tool: string, args: unknown): Promise<WritePlan> {
  switch (tool) {
    case 'set_assignment_scores_bulk':
      return planScores(db, args)
    case 'mark_submission_status':
    case 'mark_submission_status_bulk':
      return planStatuses(db, tool, args)
    case 'mark_attendance_bulk':
      return planAttendance(db, args)
    case 'create_assignment':
      return planCreateAssignment(db, args)
    case 'copy_assignment_to_classrooms':
      return planCopyAssignment(db, args)
    default:
      throw new PlanError('invalid_arguments', 'เครื่องมือนี้ยังเสนอการเปลี่ยนแปลงไม่ได้')
  }
}

export const PLANNED_TOOLS = [
  'set_assignment_scores_bulk',
  'mark_submission_status',
  'mark_submission_status_bulk',
  'mark_attendance_bulk',
  'create_assignment',
  'copy_assignment_to_classrooms',
] as const

export interface ScoreChange {
  assignmentId: string
  studentId: string
  oldScore: number | null
  newScore: number
  oldStatus: string
  newStatus: string
}

/**
 * The score history of one approved request (decision D6): every item that
 * was really written — not a problem in the plan, not a failure reported by
 * the handler — with its value before and after.
 */
export function scoreChangesOf(plan: WritePlan, result: unknown): ScoreChange[] {
  if (plan.preview.tool !== 'set_assignment_scores_bulk') return []
  const failures = isObject(result) && Array.isArray(result.failures) ? result.failures.filter(isObject) : []
  const failed = new Set(failures.map((f) => `${str(f.assignmentId)}:${str(f.studentId)}`))
  const changes: ScoreChange[] = []
  for (const item of plan.preview.items) {
    if (item.problem || failed.has(item.key)) continue
    const [assignmentId, studentId] = item.key.split(':')
    const newScore = typeof item.after.score === 'number' ? item.after.score : Number.NaN
    if (!assignmentId || !studentId || !Number.isFinite(newScore)) continue
    const oldScore = item.before && typeof item.before.score === 'number' ? item.before.score : null
    const oldStatus = item.before ? str(item.before.status) : 'not_submitted'
    if (oldScore === newScore && oldStatus === str(item.after.status)) continue
    changes.push({ assignmentId, studentId, oldScore, newScore, oldStatus, newStatus: str(item.after.status) })
  }
  return changes
}
