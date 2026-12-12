import { getSupabaseClient } from '@/lib/supabase'
import type { CenterStudent, ScoreCenter } from '@/features/exam-studio/score-center/model'
import { toCents } from '@/features/exam-studio/written-scores/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * The score centre (migration 0054). Everything is read through exam_score_center, which checks that
 * the signed-in teacher owns the exam and builds every row on the server. Reviews go through
 * review_exam_scores, which refuses a student whose sources changed since the page was loaded.
 * Nothing here writes a gradebook score, a submission or a notification, and students read nothing.
 */

type Num = number | string | null
type RawStudent = {
  student_id: string; student_code: string | null; number: number | null; first_name: string; last_name: string
  classroom_id: string; classroom_name: string | null; classroom_ids: string[]
  objective_state: CenterStudent['objectiveState']; objective: Num
  scan_result_id: string | null; scan_batch_id: string | null; set_label: string | null; key_version: number | null; scan_reviewed_at: string | null
  scan_pending: number; scan_set_aside: number; scan_issues: string[] | null; open_result_id: string | null; open_batch_id: string | null
  written_state: CenterStudent['writtenState']; written: Num; written_graded: number; written_items: number; written_revision: number | null
  attendance: CenterStudent['attendance']
  status: CenterStudent['status']; reasons: CenterStudent['reasons'] | null
  preliminary: Num; total: Num; fingerprint: string; reviewed_at: string | null; review_total: Num; review_stale: boolean
}
type Raw = {
  exam_id: string; title: string; format: ScoreCenter['format']; status: ScoreCenter['status']; max_score: Num; set_labels: string[] | null
  objective_max: Num; written_max: Num; sections_supported: boolean; written_table: boolean
  unidentified: number; outside_roster: number; loose_batch_id: string | null
  rooms: { classroom_id: string; name: string | null }[]; students: RawStudent[]
}

const toStudent = (s: RawStudent): CenterStudent => ({
  studentId: s.student_id, studentCode: s.student_code, number: s.number, firstName: s.first_name, lastName: s.last_name,
  classroomId: s.classroom_id, classroomName: s.classroom_name ?? '', classroomIds: s.classroom_ids ?? [s.classroom_id],
  objectiveState: s.objective_state, objective: toCents(s.objective),
  scanResultId: s.scan_result_id, scanBatchId: s.scan_batch_id, setLabel: s.set_label, keyVersion: s.key_version, scanReviewedAt: s.scan_reviewed_at,
  scanPending: s.scan_pending, scanSetAside: s.scan_set_aside, scanIssues: s.scan_issues ?? [], openResultId: s.open_result_id, openBatchId: s.open_batch_id,
  writtenState: s.written_state, written: toCents(s.written), writtenGraded: s.written_graded, writtenItems: s.written_items, writtenRevision: s.written_revision,
  attendance: s.attendance, status: s.status, reasons: s.reasons ?? [],
  preliminary: toCents(s.preliminary), total: toCents(s.total), fingerprint: s.fingerprint,
  reviewedAt: s.reviewed_at, reviewTotal: toCents(s.review_total), reviewStale: s.review_stale,
})

const isMissingFunction = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? '')

export async function getScoreCenter(examId: string): Promise<{ installed: boolean; center: ScoreCenter | null }> {
  const { data, error } = await getSupabaseClient().rpc('exam_score_center', { p_exam_id: examId })
  if (error) {
    if (isMissingFunction(error) || isOptionalTableMissingError(error)) return { installed: false, center: null }
    throw error
  }
  const d = data as Raw
  return {
    installed: true,
    center: {
      examId: d.exam_id, title: d.title, format: d.format, status: d.status, maxScore: toCents(d.max_score) ?? 0, setLabels: d.set_labels ?? [],
      objectiveMax: toCents(d.objective_max), writtenMax: toCents(d.written_max), sectionsSupported: d.sections_supported, writtenTable: d.written_table,
      unidentified: d.unidentified, outsideRoster: d.outside_roster, looseBatchId: d.loose_batch_id,
      rooms: (d.rooms ?? []).map((r) => ({ classroomId: r.classroom_id, name: r.name ?? '' })),
      students: (d.students ?? []).map(toStudent),
    },
  }
}

export type ReviewOutcome = 'reviewed' | 'stale' | 'not_ready' | 'unchanged' | 'not_found'
export interface ReviewResult { reviewed: number; stale: number; notReady: number; unchanged: number; rows: { studentId: string; status: ReviewOutcome }[] }

/** confirm totals; each one carries the fingerprint the teacher saw, so a changed source is refused */
export async function reviewScores(examId: string, items: { studentId: string; fingerprint: string }[]): Promise<ReviewResult> {
  const { data, error } = await getSupabaseClient().rpc('review_exam_scores', {
    p_exam_id: examId, p_items: items.map((i) => ({ student_id: i.studentId, fingerprint: i.fingerprint })),
  })
  if (error) throw error
  const d = data as { reviewed: number; stale: number; not_ready: number; unchanged: number; rows: { student_id: string; status: ReviewOutcome }[] }
  return { reviewed: d.reviewed, stale: d.stale, notReady: d.not_ready, unchanged: d.unchanged, rows: d.rows.map((r) => ({ studentId: r.student_id, status: r.status })) }
}

export async function withdrawReviews(examId: string, studentIds: string[], reason: string | null): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('withdraw_exam_score_reviews', { p_exam_id: examId, p_student_ids: studentIds, p_reason: reason })
  if (error) throw error
  return Number(data ?? 0)
}

/** an export of private scores is written to the history before the file is made */
export async function logScoreExport(examId: string, rows: number, scope: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('log_exam_score_export', { p_exam_id: examId, p_rows: rows, p_scope: scope })
  if (error) throw error
}

export interface StudentHistoryEntry {
  key: string
  at: string
  source: 'score' | 'written' | 'scan'
  text: string
  actorName: string | null
}

const ACTION_SCAN: Record<string, string> = {
  answer: 'แก้คำตอบในผลสแกน', identify: 'ระบุเจ้าของกระดาษ', set: 'เลือกชุดข้อสอบ', rekey: 'ตรวจใหม่ด้วยเฉลยฉบับอื่น', use: 'เลือกใช้ผลสแกนนี้',
  set_aside: 'คัดผลสแกนออก', restore: 'นำผลสแกนกลับมา', confirm: 'ยืนยันผลสแกน', reopen: 'เปิดผลสแกนกลับมาตรวจ', reread: 'อ่านกระดาษใหม่', image_released: 'ปล่อยภาพกระดาษให้ลบได้',
}

const num = (v: Num) => { const c = toCents(v); return c === null ? '–' : (c / 100).toLocaleString('th-TH', { maximumFractionDigits: 2 }) }

/**
 * Everything that happened to one student's score in this exam, newest first: reviews and
 * withdrawals of the total (0054), written score edits (0053) and scan review decisions (0052).
 * All three are read through RLS (the exam's owner only).
 */
export async function getStudentHistory(examId: string, studentId: string): Promise<StudentHistoryEntry[]> {
  const db = getSupabaseClient()
  const results = await db.from('exam_scan_results').select('id').eq('exam_id', examId)
    .or(`resolved_student_id.eq.${studentId},student_id.eq.${studentId},manual_student_id.eq.${studentId}`).limit(200)
  const resultIds = results.error ? [] : (results.data as { id: string }[]).map((r) => r.id)
  const [score, written, scan] = await Promise.all([
    db.from('exam_score_review_log').select('id, action, total_before, total_after, reason, actor_id, created_at').eq('exam_id', examId).eq('student_id', studentId).order('id', { ascending: false }).limit(100),
    db.from('exam_written_score_log').select('id, action, changes, attendance_before, attendance_after, total_before, total_after, actor_id, created_at').eq('exam_id', examId).eq('student_id', studentId).order('id', { ascending: false }).limit(100),
    resultIds.length
      ? db.from('exam_scan_review_log').select('id, action, question_index, reason, previous_score, new_score, actor_id, created_at').in('result_id', resultIds).order('id', { ascending: false }).limit(100)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (score.error) throw score.error
  type S = { id: number; action: 'reviewed' | 'withdrawn' | 'exported'; total_before: Num; total_after: Num; reason: string | null; actor_id: string | null; created_at: string }
  type W = { id: number; action: string; changes: { label: string; before: Num; after: Num }[] | null; attendance_before: string | null; attendance_after: string | null; total_before: Num; total_after: Num; actor_id: string | null; created_at: string }
  type C = { id: number; action: string; question_index: number | null; reason: string | null; previous_score: Num; new_score: Num; actor_id: string | null; created_at: string }
  const s = (score.data ?? []) as S[]
  const w = (written.error ? [] : written.data ?? []) as W[]
  const c = (scan.error ? [] : scan.data ?? []) as C[]
  const actorIds = [...new Set([...s, ...w, ...c].map((r) => r.actor_id).filter((x): x is string => Boolean(x)))]
  const names = new Map<string, string>()
  if (actorIds.length) {
    const p = await db.from('profiles').select('id, display_name').in('id', actorIds)
    if (!p.error) for (const x of p.data as { id: string; display_name: string | null }[]) names.set(x.id, x.display_name ?? '')
  }
  const att: Record<string, string> = { present: 'มาสอบ', absent: 'ขาดสอบ', makeup: 'รอสอบเพิ่ม' }
  const out: StudentHistoryEntry[] = [
    ...s.map((r) => ({
      key: `s${r.id}`, at: r.created_at, source: 'score' as const, actorName: r.actor_id ? names.get(r.actor_id) || null : null,
      text: r.action === 'reviewed'
        ? `ยืนยันคะแนนรวม ${num(r.total_after)}${toCents(r.total_before) !== null ? ` (เดิม ${num(r.total_before)})` : ''}`
        : `ยกเลิกการยืนยันคะแนนรวม ${num(r.total_before)}${r.reason ? ` · ${r.reason}` : ''}`,
    })),
    ...w.map((r) => ({
      key: `w${r.id}`, at: r.created_at, source: 'written' as const, actorName: r.actor_id ? names.get(r.actor_id) || null : null,
      text: r.action !== 'scores' ? 'สร้างตารางคะแนนข้อเขียน'
        : [
            ...(r.changes ?? []).map((x) => `ข้อ ${x.label}: ${num(x.before)} → ${num(x.after)}`),
            ...(r.attendance_before !== r.attendance_after && r.attendance_after ? [`${att[r.attendance_before ?? 'present'] ?? ''} → ${att[r.attendance_after] ?? ''}`] : []),
          ].join(', ') + ` (ข้อเขียนรวม ${num(r.total_before)} → ${num(r.total_after)})`,
    })),
    ...c.map((r) => ({
      key: `c${r.id}`, at: r.created_at, source: 'scan' as const, actorName: r.actor_id ? names.get(r.actor_id) || null : null,
      text: `${ACTION_SCAN[r.action] ?? r.action}${r.question_index ? ` ข้อ ${r.question_index}` : ''}${toCents(r.previous_score) !== toCents(r.new_score) ? ` (ปรนัย ${num(r.previous_score)} → ${num(r.new_score)})` : ''}${r.reason ? ` · ${r.reason}` : ''}`,
    })),
  ]
  return out.sort((a, b) => b.at.localeCompare(a.at))
}
