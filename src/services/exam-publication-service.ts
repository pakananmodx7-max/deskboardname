import { getSupabaseClient } from '@/lib/supabase'
import type { OverviewExam, PubDetail, PubState, PubStudent, PublishItem } from '@/features/exam-studio/publication/model'
import { toCents } from '@/features/exam-studio/written-scores/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Publishing exam scores to students (migration 0056). Every call goes through a function that checks
 * the owner of the exam and the teacher of each room on the server. Publishing writes a snapshot that
 * students read through my_exam_results(); it never changes sgs_scores, assignment_submissions or the
 * accumulated score. Notices are queued in the same transaction and delivered afterwards.
 */

type Num = number | string | null
const isMissingFunction = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? '')
const notInstalled = (e: { code?: string; message?: string }) => isMissingFunction(e) || isOptionalTableMissingError(e)

type RawOverviewRoom = { classroom_id: string; name: string | null; students: number; ready: number; published: number; not_ready: number }
type RawOverview = {
  exam_id: string; title: string; exam_type: string; status: string; academic_year: string | null; semester: string | null; exam_date: string | null
  max_score: Num; subject: { id: string; name: string; code: string | null }
  students: number; ready: number; pending: number; incomplete: number; exception: number; published: number; outdated: number
  last_published_at: string | null; rooms: RawOverviewRoom[] | null
}

export async function getPublicationOverview(): Promise<{ installed: boolean; exams: OverviewExam[] }> {
  const { data, error } = await getSupabaseClient().rpc('exam_publication_overview')
  if (error) {
    if (notInstalled(error)) return { installed: false, exams: [] }
    throw error
  }
  return {
    installed: true,
    exams: ((data ?? []) as RawOverview[]).map((e) => ({
      examId: e.exam_id, title: e.title, examType: e.exam_type, status: e.status,
      academicYear: e.academic_year, semester: e.semester, examDate: e.exam_date, maxScore: toCents(e.max_score) ?? 0,
      subject: { id: e.subject.id, name: e.subject.name, code: e.subject.code },
      students: e.students, ready: e.ready, pending: e.pending, incomplete: e.incomplete, exception: e.exception,
      published: e.published, outdated: e.outdated, lastPublishedAt: e.last_published_at,
      rooms: (e.rooms ?? []).map((r) => ({ classroomId: r.classroom_id, name: r.name ?? '', students: r.students, ready: r.ready, published: r.published, notReady: r.not_ready })),
    })),
  }
}

type RawStudent = {
  student_id: string; student_code: string | null; number: number | null; first_name: string; last_name: string; has_account: boolean
  classroom_id: string | null; classroom_name: string | null; column_label: string | null
  state: PubState; reason: string | null; center_status: string; reasons: string[] | null
  total: Num; objective: Num; written: Num; fingerprint: string | null; cell_score: Num
  published_score: Num; published_version: number | null; published_at: string | null
}
type RawDetail = {
  exam_id: string; title: string; exam_type: string; status: string; max_score: Num
  academic_year: string | null; semester: string | null; exam_date: string | null
  subject: { id: string; name: string; code: string | null } | null
  notice_text: string
  rooms: {
    classroom_id: string; name: string | null; is_teacher: boolean; column_id: string | null; column_label: string | null; column_max: Num
    problems: string[] | null; students: number; ready: number; pending: number; incomplete: number; exception: number; already: number; published: number
  }[] | null
  students: RawStudent[] | null
  versions: {
    publication_id: string; version: number; action: 'publish' | 'revoke'; created_at: string; by: string | null; rooms: string[] | null
    partial: boolean; notify: boolean; reason: string | null
    targeted: number; published: number; republished: number; revoked: number; notices: number; no_account: number
  }[] | null
  notices: { pending: number; sent: number; failed: number; cancelled: number } | null
}

const toStudent = (s: RawStudent): PubStudent => ({
  studentId: s.student_id, studentCode: s.student_code, number: s.number, firstName: s.first_name, lastName: s.last_name, hasAccount: s.has_account,
  classroomId: s.classroom_id, classroomName: s.classroom_name ?? '', columnLabel: s.column_label,
  state: s.state, reason: s.reason, centerStatus: s.center_status, reasons: s.reasons ?? [],
  totalRaw: s.total, total: toCents(s.total), objective: toCents(s.objective), written: toCents(s.written),
  fingerprint: s.fingerprint, cell: toCents(s.cell_score),
  published: toCents(s.published_score), publishedVersion: s.published_version, publishedAt: s.published_at,
})

export async function getPublicationDetail(examId: string): Promise<{ installed: boolean; detail: PubDetail | null }> {
  const { data, error } = await getSupabaseClient().rpc('exam_publication_detail', { p_exam_id: examId })
  if (error) {
    if (notInstalled(error)) return { installed: false, detail: null }
    throw error
  }
  const d = data as RawDetail
  return {
    installed: true,
    detail: {
      examId: d.exam_id, title: d.title, examType: d.exam_type, status: d.status, maxScore: toCents(d.max_score) ?? 0,
      academicYear: d.academic_year, semester: d.semester, examDate: d.exam_date,
      subject: d.subject, noticeText: d.notice_text,
      rooms: (d.rooms ?? []).map((r) => ({
        classroomId: r.classroom_id, name: r.name ?? '', isTeacher: r.is_teacher,
        columnId: r.column_id, columnLabel: r.column_label, columnMax: toCents(r.column_max), problems: r.problems ?? [],
        students: r.students, ready: r.ready, pending: r.pending, incomplete: r.incomplete, exception: r.exception, already: r.already, published: r.published,
      })),
      students: (d.students ?? []).map(toStudent),
      versions: (d.versions ?? []).map((v) => ({
        publicationId: v.publication_id, version: v.version, action: v.action, createdAt: v.created_at, by: v.by, rooms: v.rooms ?? [],
        partial: v.partial, notify: v.notify, reason: v.reason,
        targeted: v.targeted, published: v.published, republished: v.republished, revoked: v.revoked, notices: v.notices, noAccount: v.no_account,
      })),
      notices: d.notices ?? { pending: 0, sent: 0, failed: 0, cancelled: 0 },
    },
  }
}

export interface PublishResult {
  publicationId: string; version: number; replayed: boolean
  published: number; republished: number; notices: number; noAccount: number; partial: boolean; leftOut: number
}
/** publish after the teacher confirmed; one requestKey per confirmation makes a resend harmless */
export async function publishExamScores(
  examId: string, requestKey: string, scope: string[], items: PublishItem[], partialConfirmed: boolean, notify: boolean,
): Promise<PublishResult> {
  const { data, error } = await getSupabaseClient().rpc('publish_exam_scores', {
    p_exam_id: examId, p_request_key: requestKey, p_scope: scope, p_items: items,
    p_partial_confirmed: partialConfirmed, p_notify: notify,
  })
  if (error) throw error
  const d = data as { publication_id: string; version: number; replayed: boolean; published: number; republished: number; notices: number; no_account: number; partial: boolean; left_out?: number }
  return {
    publicationId: d.publication_id, version: d.version, replayed: d.replayed,
    published: d.published, republished: d.republished, notices: d.notices, noAccount: d.no_account, partial: d.partial, leftOut: d.left_out ?? 0,
  }
}

export interface RevokeResult { publicationId: string; version: number; replayed: boolean; revoked: number }
/** students stop seeing these scores; nothing is deleted and the reason is kept */
export async function revokeExamScores(examId: string, requestKey: string, studentIds: string[], reason: string): Promise<RevokeResult> {
  const { data, error } = await getSupabaseClient().rpc('revoke_exam_scores', {
    p_exam_id: examId, p_request_key: requestKey, p_student_ids: studentIds, p_reason: reason,
  })
  if (error) throw error
  const d = data as { publication_id: string; version: number; replayed: boolean; revoked: number }
  return { publicationId: d.publication_id, version: d.version, replayed: d.replayed, revoked: d.revoked }
}

export interface DeliverResult { sent: number; failed: number; cancelled: number; remaining: number }
/** deliver queued notices (right after publishing, and the retry button) */
export async function deliverExamScoreNotices(examId: string): Promise<DeliverResult> {
  const { data, error } = await getSupabaseClient().rpc('deliver_exam_score_notices', { p_exam_id: examId })
  if (error) throw error
  return data as DeliverResult
}

export interface PubLogEntry {
  id: number; publicationId: string; version: number; action: 'published' | 'republished' | 'revoked'
  studentId: string | null; studentCode: string | null; number: number | null; firstName: string | null; lastName: string | null; classroomName: string | null
  previous: number | null; score: number | null; max: number | null; reason: string | null; createdAt: string; by: string | null
}
export interface PubNotice {
  studentId: string | null; studentCode: string | null; firstName: string | null; lastName: string | null
  version: number; state: 'pending' | 'sent' | 'failed' | 'cancelled'; attempts: number; lastError: string | null; sentAt: string | null; updatedAt: string
}
export async function getPublicationLog(examId: string): Promise<{ installed: boolean; title: string; maxScore: number; entries: PubLogEntry[]; notices: PubNotice[] }> {
  const { data, error } = await getSupabaseClient().rpc('exam_publication_log', { p_exam_id: examId })
  if (error) {
    if (notInstalled(error)) return { installed: false, title: '', maxScore: 0, entries: [], notices: [] }
    throw error
  }
  type RawEntry = {
    id: number; publication_id: string; version: number; action: PubLogEntry['action']; student_id: string | null; student_code: string | null; number: number | null
    first_name: string | null; last_name: string | null; classroom_name: string | null; previous_score: Num; new_score: Num; max_score: Num
    reason: string | null; created_at: string; by: string | null
  }
  type RawNotice = {
    student_id: string | null; student_code: string | null; first_name: string | null; last_name: string | null
    version: number; state: PubNotice['state']; attempts: number; last_error: string | null; sent_at: string | null; updated_at: string
  }
  const d = data as { title: string; max_score: Num; entries: RawEntry[] | null; notices: RawNotice[] | null }
  return {
    installed: true, title: d.title, maxScore: toCents(d.max_score) ?? 0,
    entries: (d.entries ?? []).map((x) => ({
      id: x.id, publicationId: x.publication_id, version: x.version, action: x.action,
      studentId: x.student_id, studentCode: x.student_code, number: x.number, firstName: x.first_name, lastName: x.last_name, classroomName: x.classroom_name,
      previous: toCents(x.previous_score), score: toCents(x.new_score), max: toCents(x.max_score), reason: x.reason, createdAt: x.created_at, by: x.by,
    })),
    notices: (d.notices ?? []).map((x) => ({
      studentId: x.student_id, studentCode: x.student_code, firstName: x.first_name, lastName: x.last_name,
      version: x.version, state: x.state, attempts: x.attempts, lastError: x.last_error, sentAt: x.sent_at, updatedAt: x.updated_at,
    })),
  }
}

// ── student side ──────────────────────────────────────────────────────────────

export interface MyExamResult {
  examId: string; title: string; examType: string; examDate: string | null; academicYear: string | null; semester: string | null
  subjectId: string; subjectName: string; subjectCode: string | null; classroomName: string | null
  score: number; maxScore: number; version: number; publishedAt: string; updated: boolean
}
/**
 * The signed-in student's own published exam results. There is no student id to pass: the server finds
 * the student from the session, and returns only scores the teacher published and has not revoked.
 */
export async function getMyExamResults(): Promise<{ installed: boolean; results: MyExamResult[] }> {
  const { data, error } = await getSupabaseClient().rpc('my_exam_results')
  if (error) {
    if (notInstalled(error)) return { installed: false, results: [] }
    throw error
  }
  type Raw = {
    exam_id: string; title: string; exam_type: string; exam_date: string | null; academic_year: string | null; semester: string | null
    subject_id: string; subject_name: string; subject_code: string | null; classroom_name: string | null
    score: Num; max_score: Num; version: number; published_at: string; updated: boolean
  }
  return {
    installed: true,
    results: ((data ?? []) as Raw[]).map((r) => ({
      examId: r.exam_id, title: r.title, examType: r.exam_type, examDate: r.exam_date, academicYear: r.academic_year, semester: r.semester,
      subjectId: r.subject_id, subjectName: r.subject_name, subjectCode: r.subject_code, classroomName: r.classroom_name,
      score: toCents(r.score) ?? 0, maxScore: toCents(r.max_score) ?? 0, version: r.version, publishedAt: r.published_at, updated: r.updated,
    })),
  }
}
