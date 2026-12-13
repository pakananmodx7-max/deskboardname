import { getSupabaseClient } from '@/lib/supabase'
import type { Channels, ResolveOutcome, ResolveRequest, ResolveResult } from '@/features/exam-studio/publication/quick-publish'
import { toCents } from '@/features/exam-studio/written-scores/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Finding or creating the gradebook column of each exam room (migration 0058). Both functions check the
 * exam owner and the room teacher on the server and use the 0055 checks for every column; creating a
 * column writes no score, publishes nothing and sends no notification.
 */

type Num = number | string | null
type RawRoom = {
  classroom_id: string; name: string | null
  current_column_id: string | null; current_label: string | null; current_problems: string[] | null
  room_problems: string[] | null
  columns: { id: string; label: string; max_score: Num; linked: boolean; named: boolean; problems: string[] | null }[] | null
  proposal: Channels['rooms'][number]['proposal']; proposed_column_id: string | null; new_label: string | null
}
type Raw = {
  exam_id: string; title: string; status: string; max_score: Num; academic_year: string | null; semester: string | null
  subject: { id: string; name: string; code: string | null } | null; rooms: RawRoom[] | null
}

const isMissingFunction = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? '')

/** null when 0058 is not installed (the popup then falls back to the columns chosen by hand) */
export async function getGradebookChannels(examId: string): Promise<Channels | null> {
  const { data, error } = await getSupabaseClient().rpc('exam_gradebook_channels', { p_exam_id: examId })
  if (error) {
    if (isMissingFunction(error) || isOptionalTableMissingError(error)) return null
    throw error
  }
  const d = data as Raw
  return {
    examId: d.exam_id, title: d.title, status: d.status, maxScore: toCents(d.max_score) ?? 0,
    academicYear: d.academic_year, semester: d.semester, subject: d.subject,
    rooms: (d.rooms ?? []).map((r) => ({
      classroomId: r.classroom_id, name: r.name ?? '',
      currentColumnId: r.current_column_id, currentLabel: r.current_label, currentProblems: r.current_problems,
      roomProblems: r.room_problems ?? [],
      columns: (r.columns ?? []).map((c) => ({ id: c.id, label: c.label, maxScore: toCents(c.max_score) ?? 0, linked: c.linked, named: c.named, problems: c.problems ?? [] })),
      proposal: r.proposal, proposedColumnId: r.proposed_column_id, newLabel: r.new_label,
    })),
  }
}

type RawResolve = {
  replayed: boolean; counts: Record<ResolveOutcome, number>
  rooms: { classroom_id: string | null; outcome: ResolveOutcome; column_id?: string | null; label?: string | null; message?: string | null }[]
}
/** use or create the column of each room; requestKey makes a repeated request (double click, resend) harmless */
export async function resolveGradebookChannels(examId: string, requestKey: string, rooms: ResolveRequest[]): Promise<ResolveResult> {
  const { data, error } = await getSupabaseClient().rpc('resolve_exam_gradebook_channels', { p_exam_id: examId, p_request_key: requestKey, p_rooms: rooms })
  if (error) throw error
  const d = data as RawResolve
  return {
    replayed: d.replayed, counts: d.counts,
    rooms: (d.rooms ?? []).map((r) => ({ classroomId: r.classroom_id ?? '', outcome: r.outcome, columnId: r.column_id ?? null, label: r.label ?? null, message: r.message ?? null })),
  }
}
