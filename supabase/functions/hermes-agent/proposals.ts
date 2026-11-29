// deno-lint-ignore-file no-explicit-any
/**
 * Human-readable previews of a proposed write, built at proposal time
 * with the LINKED TEACHER's RLS-scoped client — so a proposal for a
 * classroom, assignment or student the teacher does not own fails here
 * (not found) and no request is ever created. The preview is stored with
 * the request and shown to the teacher in Class N; it is never sent back
 * to the AI beyond the one-line summary.
 */
import { NotFoundError, ValidationError } from '../_shared/agent-context.ts'
import {
  normalizeCreateEvent,
  normalizeCreateNote,
  normalizeCreateTask,
  STATUS_LABELS,
  summarizeNewEvent,
  summarizeNewNote,
  summarizeNewTask,
  summarizeStatusChange,
  type TaskStatus,
} from '../_shared/hermes/secretary.ts'
import { canonicalJson } from '../_shared/hermes/catalog.ts'
import { sha256Hex } from '../_shared/hermes/crypto.ts'
import { requireOwnedAssignment, requireOwnedClassroom, studentDisplayName } from '../teacher-agent-tools/tools/shared.ts'

export interface Proposal {
  summary: string
  preview: Record<string, unknown>
  /** Normalized arguments that will be stored and later executed. */
  args: Record<string, unknown>
}

const ATTENDANCE_TH: Record<string, string> = { present: 'มา', late: 'สาย', leave: 'ลา', absent: 'ขาด' }
const SUBMISSION_TH: Record<string, string> = { not_submitted: 'ยังไม่ส่ง', submitted: 'ส่งแล้ว', late: 'ส่งช้า', missing: 'ขาดส่ง' }
const MAX_BULK = 50

async function studentNames(client: any, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)]
  if (unique.length === 0) return new Map()
  const { data, error } = await client.from('students').select('id, first_name, last_name, nickname').in('id', unique)
  if (error) throw error
  const map = new Map<string, string>()
  for (const s of data ?? []) map.set(s.id, studentDisplayName(s))
  return map
}

async function assignmentTitles(client: any, ids: string[]): Promise<Map<string, { title: string; maxScore: number }>> {
  const unique = [...new Set(ids)]
  const map = new Map<string, { title: string; maxScore: number }>()
  for (const id of unique) {
    const a = await requireOwnedAssignment(client, id)
    map.set(id, { title: a.title, maxScore: Number(a.max_score) })
  }
  return map
}

function countBy<T>(items: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const i of items) out[key(i)] = (out[key(i)] ?? 0) + 1
  return out
}

function requireKnownStudents(names: Map<string, string>, ids: string[]) {
  const missing = ids.filter((id) => !names.has(id))
  if (missing.length) throw new NotFoundError(`ไม่พบนักเรียน ${missing.length} คน หรือคุณไม่มีสิทธิ์เข้าถึง`)
}

async function requireTask(client: any, taskId: string) {
  const { data, error } = await client.from('workspace_tasks').select('id, title, status, updated_at').eq('id', taskId).maybeSingle()
  if (error) throw error
  if (!data) throw new NotFoundError('ไม่พบงานนี้ในพื้นที่ทำงานของคุณ')
  return data as { id: string; title: string; status: TaskStatus }
}

// ==================================================
// Revision guard (Phase 6B close-out).
//
// A proposal is made at one moment and approved later. If the data it
// changes is edited in between (the teacher grades by hand, someone else
// takes attendance, a task is moved), approving would silently overwrite
// that edit. So at proposal time the CURRENT state of every row the write
// will touch is read and fingerprinted into preview._guard; at approval
// the same state is read again with the approving teacher's own session,
// and if the fingerprint differs nothing is written (stale_revision).
// Creating new rows (assignments, notes, tasks, events) has nothing to
// overwrite and carries no guard.
// ==================================================

/** Tools whose approval must find the data unchanged since the proposal. */
export const GUARDED_TOOLS = new Set([
  'mark_submission_status',
  'mark_submission_status_bulk',
  'set_assignment_scores_bulk',
  'mark_attendance_bulk',
  'update_task_status',
  'move_kanban_card',
])

interface SubmissionState {
  assignment_id: string
  student_id: string
  status: string
  score: number | null
  updated_at: string | null
}

async function submissionStates(client: any, pairs: { assignmentId: string; studentId: string }[]): Promise<Map<string, SubmissionState>> {
  const assignments = [...new Set(pairs.map((p) => p.assignmentId))]
  const students = [...new Set(pairs.map((p) => p.studentId))]
  const map = new Map<string, SubmissionState>()
  if (assignments.length === 0 || students.length === 0) return map
  const { data, error } = await client
    .from('assignment_submissions')
    .select('assignment_id, student_id, status, score, updated_at')
    .in('assignment_id', assignments)
    .in('student_id', students)
  if (error) throw error
  for (const row of (data ?? []) as SubmissionState[]) map.set(`${row.assignment_id}:${row.student_id}`, row)
  return map
}

async function attendanceState(client: any, args: Record<string, unknown>): Promise<Map<string, { status: string; updated_at: string | null }>> {
  let query = client.from('attendance_sessions').select('id').eq('classroom_id', args.classroomId).eq('attendance_date', args.date)
  query = typeof args.subjectId === 'string' ? query.eq('subject_id', args.subjectId) : query.is('subject_id', null)
  query = typeof args.periodNumber === 'number' ? query.eq('period_number', args.periodNumber) : query.is('period_number', null)
  const { data: sessions, error } = await query
  if (error) throw error
  const ids = ((sessions ?? []) as { id: string }[]).map((r) => r.id)
  const map = new Map<string, { status: string; updated_at: string | null }>()
  if (ids.length === 0) return map
  const { data, error: recordError } = await client.from('attendance_records').select('student_id, status, updated_at').in('attendance_session_id', ids)
  if (recordError) throw recordError
  for (const r of (data ?? []) as { student_id: string; status: string; updated_at: string | null }[]) map.set(r.student_id, { status: r.status, updated_at: r.updated_at })
  return map
}

/**
 * Current state of everything this write would change, read with `client`
 * (RLS applies): `state` is fingerprinted; `rev` is the revision of each row
 * (its updated_at, or null when the row does not exist yet) that the write
 * itself is conditioned on — see atomic-writes.ts.
 */
async function guardState(client: any, tool: string, args: Record<string, unknown>): Promise<{ state: unknown; rev: Record<string, string | null> }> {
  const rev: Record<string, string | null> = {}
  if (tool === 'mark_attendance_bulk') {
    const records = await attendanceState(client, args)
    for (const u of args.updates as { studentId: string }[]) rev[u.studentId] = records.get(u.studentId)?.updated_at ?? null
    return { state: [args.classroomId, args.date, args.subjectId ?? null, args.periodNumber ?? null, [...records.entries()].sort(([a], [b]) => (a < b ? -1 : 1))], rev }
  }
  if (tool === 'update_task_status' || tool === 'move_kanban_card') {
    const task = await requireTask(client, args.taskId as string)
    const updatedAt = (task as { updated_at?: string }).updated_at ?? null
    rev[task.id] = updatedAt
    return { state: [task.id, task.status, updatedAt], rev }
  }
  const pairs = tool === 'mark_submission_status' ? [{ assignmentId: args.assignmentId as string, studentId: args.studentId as string }] : (args.updates as { assignmentId: string; studentId: string }[])
  const rows = await submissionStates(client, pairs)
  // the max score is part of the state: changing it changes what a score means
  const maxScores: unknown[] = []
  for (const id of [...new Set(pairs.map((p) => p.assignmentId))].sort()) maxScores.push([id, Number((await requireOwnedAssignment(client, id)).max_score)])
  for (const p of pairs) rev[`${p.assignmentId}:${p.studentId}`] = rows.get(`${p.assignmentId}:${p.studentId}`)?.updated_at ?? null
  const state = [pairs.map((p) => {
    const r = rows.get(`${p.assignmentId}:${p.studentId}`)
    return [p.assignmentId, p.studentId, r?.status ?? null, r?.score ?? null, r?.updated_at ?? null]
  }), maxScores]
  return { state, rev }
}

/** Fingerprint of the current state of everything this write would change. null for a tool that only creates rows. */
export async function revisionFingerprint(client: any, tool: string, args: Record<string, unknown>): Promise<string | null> {
  if (!GUARDED_TOOLS.has(tool)) return null
  return sha256Hex(canonicalJson([tool, (await guardState(client, tool, args)).state]))
}

/** buildProposal plus the revision guard and the values the write would replace (for the teacher, never for the AI). */
export async function buildGuardedProposal(client: any, tool: string, args: Record<string, unknown>): Promise<Proposal> {
  const proposal = await buildProposal(client, tool, args)
  if (!GUARDED_TOOLS.has(tool)) return proposal
  const { state, rev } = await guardState(client, tool, proposal.args)
  const guard = await sha256Hex(canonicalJson([tool, state]))
  // _guard: checked at approval; _rev: what the write itself is conditioned on (never shown to the AI)
  const preview: Record<string, unknown> = { ...proposal.preview, _guard: guard, _rev: rev }
  if (tool === 'mark_submission_status' || tool === 'mark_submission_status_bulk' || tool === 'set_assignment_scores_bulk') {
    const pairs = tool === 'mark_submission_status' ? [{ assignmentId: proposal.args.assignmentId as string, studentId: proposal.args.studentId as string }] : (proposal.args.updates as { assignmentId: string; studentId: string }[])
    const rows = await submissionStates(client, pairs)
    const items = Array.isArray(preview.items) ? (preview.items as Record<string, unknown>[]) : []
    preview.items = items.map((item, i) => {
      const r = rows.get(`${pairs[i]?.assignmentId}:${pairs[i]?.studentId}`)
      return tool === 'set_assignment_scores_bulk'
        ? { ...item, scoreBefore: r?.score ?? null }
        : { ...item, statusBefore: r ? SUBMISSION_TH[r.status] ?? r.status : SUBMISSION_TH.not_submitted }
    })
  }
  if (tool === 'mark_attendance_bulk') {
    const records = await attendanceState(client, proposal.args)
    const updates = proposal.args.updates as { studentId: string }[]
    const items = Array.isArray(preview.items) ? (preview.items as Record<string, unknown>[]) : []
    preview.items = items.map((item, i) => {
      const r = records.get(updates[i]?.studentId)
      return { ...item, statusBefore: r ? ATTENDANCE_TH[r.status] ?? r.status : null }
    })
  }
  return { ...proposal, preview }
}

export async function buildProposal(client: any, tool: string, args: Record<string, unknown>): Promise<Proposal> {
  switch (tool) {
    case 'create_assignment': {
      const classroom = await requireOwnedClassroom(client, args.classroomId as string)
      const summary = `สร้างงาน “${args.title}” (เต็ม ${args.maxScore} คะแนน) ในห้อง ${classroom.name}${args.dueDate ? ` ครบกำหนด ${args.dueDate}` : ''}`
      return { summary, args, preview: { classroom: classroom.name, title: args.title, maxScore: args.maxScore, dueDate: args.dueDate ?? null } }
    }
    case 'copy_assignment_to_classrooms': {
      const source = await requireOwnedAssignment(client, args.assignmentId as string)
      const targets = args.targetClassroomIds as string[]
      if (targets.length === 0 || targets.length > 20) throw new ValidationError('targetClassroomIds: ต้องมี 1-20 ห้อง')
      const names: string[] = []
      for (const id of targets) names.push((await requireOwnedClassroom(client, id)).name)
      return { summary: `คัดลอกงาน “${source.title}” ไปยัง ${names.length} ห้อง: ${names.join(', ')}`, args, preview: { assignment: source.title, classrooms: names } }
    }
    case 'mark_attendance_bulk': {
      const classroom = await requireOwnedClassroom(client, args.classroomId as string)
      const updates = args.updates as { studentId: string; status: string; note?: string }[]
      if (updates.length === 0 || updates.length > 100) throw new ValidationError('updates: ต้องมี 1-100 รายการ')
      const names = await studentNames(client, updates.map((u) => u.studentId))
      requireKnownStudents(names, updates.map((u) => u.studentId))
      const counts = countBy(updates, (u) => ATTENDANCE_TH[u.status] ?? u.status)
      const countText = Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')
      return {
        summary: `เช็กชื่อห้อง ${classroom.name} วันที่ ${args.date} จำนวน ${updates.length} คน (${countText})`,
        args,
        preview: { classroom: classroom.name, date: args.date, items: updates.map((u) => ({ student: names.get(u.studentId), status: ATTENDANCE_TH[u.status] ?? u.status, note: u.note ?? null })) },
      }
    }
    case 'mark_submission_status': {
      const a = await requireOwnedAssignment(client, args.assignmentId as string)
      const names = await studentNames(client, [args.studentId as string])
      requireKnownStudents(names, [args.studentId as string])
      const status = SUBMISSION_TH[args.status as string] ?? String(args.status)
      return { summary: `บันทึกสถานะงาน “${a.title}” ของ ${names.get(args.studentId as string)} เป็น ${status}`, args, preview: { items: [{ assignment: a.title, student: names.get(args.studentId as string), status }] } }
    }
    case 'mark_submission_status_bulk':
    case 'set_assignment_scores_bulk': {
      const updates = args.updates as { assignmentId: string; studentId: string; status?: string; score?: number }[]
      if (updates.length === 0 || updates.length > MAX_BULK) throw new ValidationError(`updates: ต้องมี 1-${MAX_BULK} รายการ`)
      const titles = await assignmentTitles(client, updates.map((u) => u.assignmentId))
      const names = await studentNames(client, updates.map((u) => u.studentId))
      requireKnownStudents(names, updates.map((u) => u.studentId))
      const scores = tool === 'set_assignment_scores_bulk'
      if (scores) {
        const over = updates.find((u) => (u.score ?? 0) > (titles.get(u.assignmentId)?.maxScore ?? Infinity))
        if (over) throw new ValidationError(`คะแนนเกินคะแนนเต็มของงาน “${titles.get(over.assignmentId)?.title}”`)
      }
      const items = updates.map((u) => ({
        assignment: titles.get(u.assignmentId)?.title,
        student: names.get(u.studentId),
        ...(scores ? { score: u.score } : { status: SUBMISSION_TH[u.status as string] ?? u.status }),
      }))
      const what = scores ? 'บันทึกคะแนน' : 'บันทึกสถานะการส่งงาน'
      return { summary: `${what} ${updates.length} รายการ ใน ${titles.size} งาน: ${[...titles.values()].map((t) => t.title).join(', ')}`, args, preview: { items } }
    }
    case 'create_personal_task': {
      const t = normalizeCreateTask(args)
      return { summary: summarizeNewTask(t), args: { ...t }, preview: { ...t } }
    }
    case 'create_calendar_event': {
      const e = normalizeCreateEvent(args)
      return { summary: summarizeNewEvent(e), args: { ...e }, preview: { ...e } }
    }
    case 'create_note': {
      const n = normalizeCreateNote(args)
      return { summary: summarizeNewNote(n), args: { ...n }, preview: { title: n.title, body: n.body.slice(0, 2000), category: n.category, tags: n.tags } }
    }
    case 'update_task_status':
    case 'move_kanban_card': {
      const task = await requireTask(client, args.taskId as string)
      const to = (tool === 'update_task_status' ? args.status : args.toStatus) as TaskStatus
      const normalized = tool === 'update_task_status' ? { taskId: task.id, status: to } : { taskId: task.id, toStatus: to, position: (args.position as string) ?? 'top' }
      return {
        summary: summarizeStatusChange(task.title, task.status, to, tool === 'move_kanban_card'),
        args: normalized,
        preview: { task: task.title, from: STATUS_LABELS[task.status], to: STATUS_LABELS[to] },
      }
    }
  }
  throw new ValidationError(`ไม่รองรับการเสนอ tool "${tool}"`)
}
