import { getSupabaseClient } from '@/lib/supabase'
import type {
  GradebookPreview, GradebookStudent, Outcome, OutcomeRow, Problem, SyncItem, SyncResult, SyncState,
} from '@/features/exam-studio/gradebook/model'
import { toCents } from '@/features/exam-studio/written-scores/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Saving confirmed exam totals to the gradebook (migration 0055). The preview and the save both go
 * through functions that check the owner of the exam, the room's own column and the teacher of the
 * room on the server; the save writes each cell through the gradebook's own set_sgs_score_cell.
 * Nothing here publishes a score, writes a submission or sends a notification.
 */

type Num = number | string | null
type RawStudent = {
  student_id: string; student_code: string | null; number: number | null; first_name: string; last_name: string
  classroom_id: string | null; classroom_name: string | null; column_id: string | null
  center_status: string; reasons: string[] | null; total: Num; fingerprint: string | null
  state: SyncState; pending_reason: string | null
  cell_score: Num; cell_manual: boolean; cell_updated_at: string | null; same: boolean; edited_after_sync: boolean
  item_state: GradebookStudent['itemState']; item_score: Num; item_reason: string | null; item_at: string | null; item_by: string | null
}
type RawRoom = {
  classroom_id: string; name: string | null; column_id: string | null; column_label: string | null; column_max: Num
  problems: Problem[] | null; candidates: { id: string; label: string; max_score: Num; problems: Problem[] | null }[] | null
  students: number; ready: number; pending: number; conflict: number; synced: number; skipped: number; failed: number; existing: number
}
type Raw = {
  exam_id: string; title: string; status: string; max_score: Num; academic_year: string | null; semester: string | null
  subject: { id: string; name: string; code: string | null; academic_year: string | null; semester: string | null } | null
  rooms: RawRoom[] | null; unplaced: number; students: RawStudent[] | null
}

const isMissingFunction = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? '')

const toStudent = (s: RawStudent): GradebookStudent => ({
  studentId: s.student_id, studentCode: s.student_code, number: s.number, firstName: s.first_name, lastName: s.last_name,
  classroomId: s.classroom_id, classroomName: s.classroom_name ?? '', columnId: s.column_id,
  centerStatus: s.center_status, reasons: s.reasons ?? [], total: toCents(s.total), fingerprint: s.fingerprint,
  state: s.state, pendingReason: s.pending_reason,
  cellRaw: s.cell_score, cell: toCents(s.cell_score), cellManual: s.cell_manual, cellUpdatedAt: s.cell_updated_at,
  same: s.same, editedAfterSync: s.edited_after_sync,
  itemState: s.item_state, itemScore: toCents(s.item_score), itemReason: s.item_reason, itemAt: s.item_at, itemBy: s.item_by,
})

export async function getGradebookPreview(examId: string): Promise<{ installed: boolean; preview: GradebookPreview | null }> {
  const { data, error } = await getSupabaseClient().rpc('exam_gradebook_preview', { p_exam_id: examId })
  if (error) {
    if (isMissingFunction(error) || isOptionalTableMissingError(error)) return { installed: false, preview: null }
    throw error
  }
  const d = data as Raw
  return {
    installed: true,
    preview: {
      examId: d.exam_id, title: d.title, status: d.status, maxScore: toCents(d.max_score) ?? 0,
      academicYear: d.academic_year, semester: d.semester,
      subject: d.subject ? { id: d.subject.id, name: d.subject.name, code: d.subject.code, academicYear: d.subject.academic_year, semester: d.subject.semester } : null,
      rooms: (d.rooms ?? []).map((r) => ({
        classroomId: r.classroom_id, name: r.name ?? '', columnId: r.column_id, columnLabel: r.column_label, columnMax: toCents(r.column_max),
        problems: r.problems ?? [],
        candidates: (r.candidates ?? []).map((c) => ({ id: c.id, label: c.label, maxScore: toCents(c.max_score) ?? 0, problems: c.problems ?? [] })),
        students: r.students, ready: r.ready, pending: r.pending, conflict: r.conflict, synced: r.synced, skipped: r.skipped, failed: r.failed, existing: r.existing,
      })),
      unplaced: d.unplaced ?? 0,
      students: (d.students ?? []).map(toStudent),
    },
  }
}

/** choose (or clear) the gradebook column a room's totals go to; the server refuses a wrong one */
export async function setGradebookColumn(examId: string, classroomId: string, columnId: string | null): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_exam_gradebook_column', { p_exam_id: examId, p_classroom_id: classroomId, p_column_id: columnId })
  if (error) throw error
}

type RawResult = {
  batch_id: string; replayed: boolean
  counts: SyncResult['counts']
  rows: { student_id: string; classroom_id: string | null; outcome: Outcome; previous: Num; score: Num; reason: string | null }[]
}
/** save the chosen students; requestKey makes a repeated request (double click, resend) harmless */
export async function syncToGradebook(examId: string, requestKey: string, items: SyncItem[]): Promise<SyncResult> {
  const { data, error } = await getSupabaseClient().rpc('sync_exam_to_gradebook', { p_exam_id: examId, p_request_key: requestKey, p_items: items })
  if (error) throw error
  const d = data as RawResult
  return {
    batchId: d.batch_id, replayed: d.replayed, counts: d.counts,
    rows: (d.rows ?? []).map((r): OutcomeRow => ({ studentId: r.student_id, classroomId: r.classroom_id, outcome: r.outcome, previous: toCents(r.previous), score: toCents(r.score), reason: r.reason })),
  }
}

export interface SyncBatch {
  id: string; createdAt: string; actorName: string | null
  requested: number; written: number; updated: number; unchanged: number; skipped: number; conflicts: number; failed: number
}
export interface SyncLogEntry {
  id: number; batchId: string; studentId: string | null; classroomId: string | null; outcome: Outcome
  previous: number | null; score: number | null; max: number | null; reason: string | null; createdAt: string
}
/** the history of this exam's saves (owner only, by row level security) */
export async function getSyncHistory(examId: string): Promise<{ batches: SyncBatch[]; log: SyncLogEntry[] }> {
  const sb = getSupabaseClient()
  const [b, l] = await Promise.all([
    sb.from('exam_gradebook_batches').select('id, created_at, actor_id, requested, written, updated, unchanged, skipped, conflicts, failed').eq('exam_id', examId).order('created_at', { ascending: false }).limit(100),
    sb.from('exam_gradebook_log').select('id, batch_id, student_id, classroom_id, outcome, previous_score, new_score, max_score, reason, created_at').eq('exam_id', examId).order('id', { ascending: false }).limit(2000),
  ])
  if (b.error) throw b.error
  if (l.error) throw l.error
  const ids = [...new Set((b.data ?? []).map((x) => x.actor_id).filter(Boolean))] as string[]
  const names = new Map<string, string>()
  if (ids.length) {
    const p = await sb.from('profiles').select('id, display_name').in('id', ids)
    for (const x of p.data ?? []) names.set(x.id, x.display_name ?? '')
  }
  return {
    batches: (b.data ?? []).map((x) => ({
      id: x.id, createdAt: x.created_at, actorName: x.actor_id ? names.get(x.actor_id) || null : null,
      requested: x.requested, written: x.written, updated: x.updated, unchanged: x.unchanged, skipped: x.skipped, conflicts: x.conflicts, failed: x.failed,
    })),
    log: (l.data ?? []).map((x) => ({
      id: x.id, batchId: x.batch_id, studentId: x.student_id, classroomId: x.classroom_id, outcome: x.outcome as Outcome,
      previous: toCents(x.previous_score), score: toCents(x.new_score), max: toCents(x.max_score), reason: x.reason, createdAt: x.created_at,
    })),
  }
}
