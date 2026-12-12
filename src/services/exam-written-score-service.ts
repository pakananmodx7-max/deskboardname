import { getSupabaseClient } from '@/lib/supabase'
import { toCents, type Attendance, type RowState, type ScoreItem } from '@/features/exam-studio/written-scores/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Written scores typed in by the teacher (migration 0053). Reads go through RLS (the exam's owner
 * only). Every write goes through save_exam_written_scores, which checks ownership and every mark,
 * computes the total itself, refuses to overwrite a row changed elsewhere and writes the history.
 * Nothing here writes a gradebook score, a submission or a notification, and students read nothing.
 */

export interface WrittenGrading {
  id: string
  examId: string
  source: 'config' | 'designer'
  docVersionId: string | null
  items: ScoreItem[]
  totalMax: number // hundredths
  updatedAt: string
}

export interface WrittenScoreRow {
  studentId: string
  classroomId: string
  marks: Record<string, number> // hundredths
  attendance: Attendance
  total: number | null // hundredths, computed by the server
  state: RowState
  revision: number
  updatedAt: string
}

type ItemRow = { key: string; label: string; max: number | string }
const toItems = (items: ItemRow[]): ScoreItem[] => items.map((i) => ({ key: i.key, label: String(i.label), max: toCents(i.max) ?? 0 }))
const toMarks = (scores: Record<string, unknown> | null): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(scores ?? {})) { const c = toCents(v); if (c !== null) out[k] = c }
  return out
}

export async function getWrittenGrading(examId: string): Promise<{ installed: boolean; grading: WrittenGrading | null }> {
  const res = await getSupabaseClient().from('exam_written_gradings')
    .select('id, exam_id, source, doc_version_id, items, total_max, updated_at').eq('exam_id', examId).maybeSingle()
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, grading: null }
    throw res.error
  }
  const r = res.data as { id: string; exam_id: string; source: 'config' | 'designer'; doc_version_id: string | null; items: ItemRow[]; total_max: number | string; updated_at: string } | null
  return {
    installed: true,
    grading: r ? { id: r.id, examId: r.exam_id, source: r.source, docVersionId: r.doc_version_id, items: toItems(r.items), totalMax: toCents(r.total_max) ?? 0, updatedAt: r.updated_at } : null,
  }
}

/** which exams already have a score table, and how far marking has gone (for the exam picker) */
export async function listWrittenProgress(): Promise<{ installed: boolean; byExam: Map<string, { students: number; complete: number }> }> {
  const db = getSupabaseClient()
  const g = await db.from('exam_written_gradings').select('exam_id').limit(1000)
  if (g.error) {
    if (isOptionalTableMissingError(g.error)) return { installed: false, byExam: new Map() }
    throw g.error
  }
  const byExam = new Map<string, { students: number; complete: number }>((g.data as { exam_id: string }[]).map((r) => [r.exam_id, { students: 0, complete: 0 }]))
  if (byExam.size) {
    const s = await db.from('exam_written_scores').select('exam_id, state').in('exam_id', [...byExam.keys()]).limit(20000)
    if (s.error) throw s.error
    for (const r of s.data as { exam_id: string; state: RowState }[]) {
      const p = byExam.get(r.exam_id)
      if (!p) continue
      p.students++
      if (r.state === 'complete') p.complete++
    }
  }
  return { installed: true, byExam }
}

type ScoreDbRow = { student_id: string; classroom_id: string; scores: Record<string, unknown>; attendance: Attendance; total: number | string | null; state: RowState; revision: number; updated_at: string }
const toRow = (r: ScoreDbRow): WrittenScoreRow => ({
  studentId: r.student_id, classroomId: r.classroom_id, marks: toMarks(r.scores), attendance: r.attendance, total: toCents(r.total),
  state: r.state, revision: r.revision, updatedAt: r.updated_at,
})

export async function listWrittenScores(examId: string): Promise<WrittenScoreRow[]> {
  const res = await getSupabaseClient().from('exam_written_scores')
    .select('student_id, classroom_id, scores, attendance, total, state, revision, updated_at').eq('exam_id', examId).limit(5000)
  if (res.error) throw res.error
  return (res.data as ScoreDbRow[]).map(toRow)
}

export async function startWrittenGrading(examId: string, docVersionId: string | null): Promise<void> {
  const { error } = await getSupabaseClient().rpc('start_exam_written_grading', { p_exam_id: examId, p_doc_version_id: docVersionId })
  if (error) throw error
}

export interface SaveRow { studentId: string; classroomId: string; base: number | null; changes: Record<string, string | null>; attendance?: Attendance }
export interface SavedRow {
  studentId: string
  status: 'saved' | 'unchanged' | 'conflict'
  revision: number | null
  marks: Record<string, number>
  attendance: Attendance
  total: number | null
  state: RowState
  updatedAt: string | null
}

/** one batch: all rows are checked first by the server; a broken rule rejects the whole batch */
export async function saveWrittenScores(examId: string, rows: SaveRow[]): Promise<{ saved: number; conflicts: number; rows: SavedRow[] }> {
  const { data, error } = await getSupabaseClient().rpc('save_exam_written_scores', {
    p_exam_id: examId,
    p_rows: rows.map((r) => ({ student_id: r.studentId, classroom_id: r.classroomId, base_revision: r.base, changes: r.changes, ...(r.attendance ? { attendance: r.attendance } : {}) })),
  })
  if (error) throw error
  const d = data as { saved: number; conflicts: number; rows: { student_id: string; status: SavedRow['status']; revision: number | null; scores: Record<string, unknown>; attendance: Attendance; total: number | string | null; state: RowState; updated_at: string | null }[] }
  return {
    saved: d.saved, conflicts: d.conflicts,
    rows: d.rows.map((r) => ({ studentId: r.student_id, status: r.status, revision: r.revision, marks: toMarks(r.scores), attendance: r.attendance, total: toCents(r.total), state: r.state, updatedAt: r.updated_at })),
  }
}

export interface ScoreLogEntry {
  id: number
  action: 'scores' | 'grading_started' | 'grading_rebuilt'
  studentId: string | null
  changes: { key: string; label: string; before: number | null; after: number | null }[]
  attendanceBefore: Attendance | null
  attendanceAfter: Attendance | null
  totalBefore: number | null
  totalAfter: number | null
  actorName: string | null
  createdAt: string
}

export async function listScoreLog(examId: string, studentId?: string): Promise<ScoreLogEntry[]> {
  const db = getSupabaseClient()
  let q = db.from('exam_written_score_log')
    .select('id, action, student_id, changes, attendance_before, attendance_after, total_before, total_after, actor_id, created_at')
    .eq('exam_id', examId).order('id', { ascending: false }).limit(300)
  if (studentId) q = q.eq('student_id', studentId)
  const res = await q
  if (res.error) throw res.error
  type L = { id: number; action: ScoreLogEntry['action']; student_id: string | null; changes: { key: string; label: string; before: unknown; after: unknown }[]; attendance_before: Attendance | null; attendance_after: Attendance | null; total_before: number | string | null; total_after: number | string | null; actor_id: string | null; created_at: string }
  const rows = res.data as L[]
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((x): x is string => Boolean(x)))]
  const names = new Map<string, string>()
  if (actorIds.length) {
    const p = await db.from('profiles').select('id, display_name').in('id', actorIds)
    if (!p.error) for (const x of p.data as { id: string; display_name: string | null }[]) names.set(x.id, x.display_name ?? '')
  }
  return rows.map((r) => ({
    id: r.id, action: r.action, studentId: r.student_id,
    changes: (r.changes ?? []).map((c) => ({ key: c.key, label: c.label, before: toCents(c.before), after: toCents(c.after) })),
    attendanceBefore: r.attendance_before, attendanceAfter: r.attendance_after, totalBefore: toCents(r.total_before), totalAfter: toCents(r.total_after),
    actorName: r.actor_id ? names.get(r.actor_id) || null : null, createdAt: r.created_at,
  }))
}

export interface DesignerOption { docId: string; docName: string; versionId: string; version: number; questions: number; columns: number; total: number /* hundredths */ }

/** published written documents of this exam (0049) whose questions can become the columns */
export async function listDesignerOptions(examId: string): Promise<DesignerOption[]> {
  const res = await getSupabaseClient().from('exam_written_docs')
    .select('id, name, status, exam_written_doc_versions(id, version, question_map)').eq('exam_id', examId).eq('status', 'active').limit(50)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return []
    throw res.error
  }
  type Q = { maxScore: number | null; subs?: { maxScore: number | null }[] }
  const out: DesignerOption[] = []
  for (const d of res.data as { id: string; name: string; exam_written_doc_versions: { id: string; version: number; question_map: Q[] }[] | null }[]) {
    const latest = [...(d.exam_written_doc_versions ?? [])].sort((a, b) => b.version - a.version)[0]
    if (!latest) continue
    const map = latest.question_map ?? []
    const columns = map.reduce((n, q) => n + (q.subs?.length && q.subs.every((s) => s.maxScore !== null) ? q.subs.length : 1), 0)
    const total = map.reduce((n, q) => n + (toCents(q.maxScore) ?? 0), 0)
    out.push({ docId: d.id, docName: d.name, versionId: latest.id, version: latest.version, questions: map.length, columns, total })
  }
  return out
}

export interface ScoreSummaryStudent {
  studentId: string
  classroomId: string
  objectiveState: 'none' | 'confirmed' | 'pending' | 'missing' | 'unsupported'
  objective: number | null
  writtenState: RowState | 'none'
  written: number | null
  state: 'complete' | 'pending' | 'absent' | 'makeup'
  total: number | null
}

/** read-only: objective (confirmed scans only) next to written, per student — the base of 11.8 */
export async function getScoreSummary(examId: string): Promise<{ objectiveMax: number | null; writtenMax: number | null; multipage: boolean; students: ScoreSummaryStudent[] }> {
  const { data, error } = await getSupabaseClient().rpc('exam_score_summary', { p_exam_id: examId })
  if (error) throw error
  const d = data as { objective_max: number | string | null; written_max: number | string | null; multipage: boolean; students: { student_id: string; classroom_id: string; objective_state: ScoreSummaryStudent['objectiveState']; objective: number | string | null; written_state: ScoreSummaryStudent['writtenState']; written: number | string | null; state: ScoreSummaryStudent['state']; total: number | string | null }[] }
  return {
    objectiveMax: toCents(d.objective_max), writtenMax: toCents(d.written_max), multipage: d.multipage,
    students: d.students.map((s) => ({ studentId: s.student_id, classroomId: s.classroom_id, objectiveState: s.objective_state, objective: toCents(s.objective), writtenState: s.written_state, written: toCents(s.written), state: s.state, total: toCents(s.total) })),
  }
}
