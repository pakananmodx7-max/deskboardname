/**
 * Approved writes that overwrite existing data, applied atomically.
 *
 * The revision guard (proposals.ts) refuses an approval when the data has
 * changed since the proposal — but a check followed by a separate write
 * leaves a window in which a concurrent edit is still overwritten. Here the
 * check and the write are ONE statement:
 *
 *   single row  — UPDATE … WHERE <row> AND updated_at = <revision at proposal>
 *                 (a row that did not exist then: INSERT only — a row created
 *                 in the meantime makes it fail on the unique key)
 *                 0 rows / duplicate key → stale_revision, nothing written
 *   bulk        — one database function per tool (migration 0039): every
 *                 row is locked and compared inside one transaction; any
 *                 mismatch rolls back every row. Until 0039 is installed the
 *                 bulk tools fail closed (atomic_write_unavailable) and are
 *                 never applied row by row.
 *
 * Every write runs with the APPROVING teacher's own session (RLS applies).
 */
import { NotFoundError } from '../_shared/agent-context.ts'
import { requireOwnedAssignment } from '../teacher-agent-tools/tools/shared.ts'
import { topOrder } from './secretary-tools.ts'

export class AtomicWriteError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

const STALE = 'ข้อมูลเปลี่ยนไประหว่างการอนุมัติ จึงไม่บันทึกทับ — ให้ Hermes เสนอใหม่จากข้อมูลล่าสุด'
const stale = () => new AtomicWriteError(409, 'stale_revision', STALE)

export const SINGLE_ROW_TOOLS = new Set(['mark_submission_status', 'update_task_status', 'move_kanban_card'])

export const BULK_RPC: Record<string, string> = {
  mark_submission_status_bulk: 'agent_apply_submission_status_bulk',
  set_assignment_scores_bulk: 'agent_apply_scores_bulk',
  mark_attendance_bulk: 'agent_apply_attendance_bulk',
}

type Rev = Record<string, string | null>

/** The revision of one row as stored at proposal time; a missing entry is refused (fail closed). */
function expected(rev: Rev, key: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(rev, key)) throw stale()
  const value = rev[key]
  if (value !== null && typeof value !== 'string') throw stale()
  return value
}

export async function applySingleRow(client: any, tool: string, args: Record<string, any>, rev: Rev) {
  if (tool === 'mark_submission_status') {
    const assignment = await requireOwnedAssignment(client, args.assignmentId)
    const revision = expected(rev, `${args.assignmentId}:${args.studentId}`)
    if (revision !== null) {
      const { data, error } = await client
        .from('assignment_submissions')
        .update({ status: args.status })
        .eq('assignment_id', args.assignmentId)
        .eq('student_id', args.studentId)
        .eq('updated_at', revision)
        .select('status, updated_at')
      if (error) throw error
      if (!data || data.length !== 1) throw stale()
      return { assignmentId: assignment.id, assignmentTitle: assignment.title, studentId: args.studentId, status: data[0].status }
    }
    // no row when proposed: only a first write may happen now — the same membership rule as the insert policy
    const { data: member, error: memberError } = await client.from('classroom_students').select('student_id').eq('classroom_id', assignment.classroom_id).eq('student_id', args.studentId).maybeSingle()
    if (memberError) throw memberError
    if (!member) throw new NotFoundError('ไม่พบนักเรียนคนนี้ในห้องเรียนของงานนี้ หรือคุณไม่มีสิทธิ์เข้าถึง')
    const { data, error } = await client.from('assignment_submissions').insert({ assignment_id: args.assignmentId, student_id: args.studentId, status: args.status }).select('status').single()
    if (error?.code === '23505') throw stale()
    if (error) throw error
    return { assignmentId: assignment.id, assignmentTitle: assignment.title, studentId: args.studentId, status: data.status }
  }

  if (tool === 'update_task_status' || tool === 'move_kanban_card') {
    const revision = expected(rev, args.taskId)
    if (revision === null) throw stale()
    const to = tool === 'update_task_status' ? args.status : args.toStatus
    const sortOrder = await topOrder(client, to, args.position === 'bottom' ? 'bottom' : 'top')
    const { data, error } = await client
      .from('workspace_tasks')
      .update({ status: to, sort_order: sortOrder })
      .eq('id', args.taskId)
      .eq('updated_at', revision)
      .select('id, title, status')
    if (error) throw error
    if (!data || data.length !== 1) throw stale()
    return { taskId: data[0].id, title: data[0].title, status: data[0].status }
  }

  throw new AtomicWriteError(400, 'unknown_tool', 'ไม่รองรับ tool นี้')
}

/** One transaction in the database (migration 0039). The function reads the arguments and revisions from the request itself. */
export async function applyBulk(client: any, tool: string, requestId: string) {
  const fn = BULK_RPC[tool]
  if (!fn) throw new AtomicWriteError(400, 'unknown_tool', 'ไม่รองรับ tool นี้')
  const { data, error } = await client.rpc(fn, { p_request_id: requestId })
  if (!error) return data
  switch (error.code) {
    case 'PGRST202':
    case '42883':
      throw new AtomicWriteError(503, 'atomic_write_unavailable', 'ฐานข้อมูลยังไม่มีการบันทึกแบบทั้งชุด (migration 0039) จึงยังไม่บันทึก — ไม่มีข้อมูลใดถูกเปลี่ยน')
    case 'KH409':
      throw stale()
    case 'KH403':
    case '42501':
      throw new AtomicWriteError(403, 'forbidden', error.message || 'ไม่มีสิทธิ์ดำเนินการนี้')
    case 'KH412':
      throw new AtomicWriteError(409, 'not_executing', error.message || 'คำขอนี้ไม่ได้อยู่ระหว่างการอนุมัติ')
    case 'KH422':
    case '22023':
    case '22P02':
      throw new AtomicWriteError(400, 'invalid_arguments', error.message || 'ข้อมูลไม่ถูกต้อง')
  }
  throw error
}
