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
  const { data, error } = await client.from('workspace_tasks').select('id, title, status').eq('id', taskId).maybeSingle()
  if (error) throw error
  if (!data) throw new NotFoundError('ไม่พบงานนี้ในพื้นที่ทำงานของคุณ')
  return data as { id: string; title: string; status: TaskStatus }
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
