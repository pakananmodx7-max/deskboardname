// deno-lint-ignore-file no-explicit-any
/**
 * PlanDb on a Supabase client (Phase 6B). The client is the CALLER'S OWN:
 * the teacher's session on the bridge channel, the agent-scoped session on
 * the job channel. Never the service role — a row RLS hides is a row the
 * plan reports as "not found".
 */
import type { PlanAssignment, PlanAttendance, PlanDb, PlanSubmission } from './plan.ts'

export function supabasePlanDb(client: any): PlanDb {
  return {
    async assignment(id: string): Promise<PlanAssignment | null> {
      const { data, error } = await client.from('assignments').select('id, title, max_score, classroom_id, due_date').eq('id', id).maybeSingle()
      if (error) throw error
      return (data as PlanAssignment | null) ?? null
    },
    async classroom(id: string) {
      const { data, error } = await client.from('classrooms').select('id, name').eq('id', id).maybeSingle()
      if (error) throw error
      return (data as { id: string; name: string } | null) ?? null
    },
    async studentNames(ids: string[]) {
      if (ids.length === 0) return {}
      const { data, error } = await client.from('students').select('id, first_name, last_name, nickname').in('id', ids)
      if (error) throw error
      const names: Record<string, string> = {}
      for (const row of (data ?? []) as any[]) {
        const base = `${row.first_name} ${row.last_name}`
        names[row.id] = row.nickname ? `${base} (${row.nickname})` : base
      }
      return names
    },
    async submissions(assignmentIds: string[], studentIds: string[]) {
      if (assignmentIds.length === 0 || studentIds.length === 0) return []
      const { data, error } = await client
        .from('assignment_submissions')
        .select('assignment_id, student_id, status, score, updated_at')
        .in('assignment_id', assignmentIds)
        .in('student_id', studentIds)
      if (error) throw error
      return (data ?? []) as PlanSubmission[]
    },
    async members(classroomId: string, studentIds: string[]) {
      if (studentIds.length === 0) return []
      const { data, error } = await client.from('classroom_students').select('student_id').eq('classroom_id', classroomId).in('student_id', studentIds)
      if (error) throw error
      return ((data ?? []) as any[]).map((row) => row.student_id as string)
    },
    async attendance(classroomId: string, date: string, subjectId: string | null, periodNumber: number | null) {
      let query = client.from('attendance_sessions').select('id').eq('classroom_id', classroomId).eq('attendance_date', date)
      query = subjectId === null ? query.is('subject_id', null) : query.eq('subject_id', subjectId)
      query = periodNumber === null ? query.is('period_number', null) : query.eq('period_number', periodNumber)
      const { data: sessions, error: sessionError } = await query
      if (sessionError) throw sessionError
      const ids = ((sessions ?? []) as any[]).map((row) => row.id as string)
      if (ids.length === 0) return []
      const { data, error } = await client.from('attendance_records').select('student_id, status, updated_at').in('attendance_session_id', ids)
      if (error) throw error
      return (data ?? []) as PlanAttendance[]
    },
  }
}
