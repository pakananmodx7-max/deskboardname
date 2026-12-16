import { getSupabaseClient } from '@/lib/supabase'
import type { ChoiceStyle, ExamDraft, ExamFormat, ExamStatus, ExamType, RoomColumn, SectionKind } from '@/features/exam-studio/model'
import { formatScore, toSavePayload } from '@/features/exam-studio/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Smart Exam Studio (migration 0047). Reads go through RLS (the owner sees only their own exams);
 * every write goes through save_exam_session / set_exam_session_status, which validate the whole
 * exam in the database. When 0047 is not installed yet, reads return `installed: false`.
 * Nothing here reads or writes a score.
 */

export interface ExamSectionRow {
  kind: SectionKind
  position: number
  title: string | null
  questionCount: number
  maxScore: number
  choiceCount: number | null
  choiceStyle: ChoiceStyle | null
  questionScores: number[] | null
}

export interface ExamRoomRow { classroomId: string; classroomName: string; sgsColumnId: string | null; sgsColumnLabel: string | null }

export interface ExamSession {
  id: string
  /** null for a typed subject (0059): then subjectName/subjectCode are what the teacher typed */
  subjectId: string | null
  typedSubject: boolean
  subjectName: string
  subjectCode: string | null
  title: string
  examType: ExamType
  format: ExamFormat
  academicYear: string | null
  semester: string | null
  examDate: string | null
  maxScore: number
  setLabels: string[]
  status: ExamStatus
  note: string | null
  createdAt: string
  updatedAt: string
  sections: ExamSectionRow[]
  rooms: ExamRoomRow[]
}

const BASE = 'id, subject_id, title, exam_type, format, academic_year, semester, exam_date, max_score, set_labels, status, note, created_at, updated_at, '
  + 'subjects(name, subject_code), '
  + 'exam_sections(kind, position, title, question_count, max_score, choice_count, choice_style, question_scores), '
  + 'exam_classrooms(classroom_id, sgs_column_id, classrooms(name), sgs_score_columns(label))'
// 0059 adds the typed subject; before it runs, the same read without those two columns still works
const SELECT = `${BASE}, subject_label, subject_code_label`
const missingColumn = (e: { code?: string; message?: string }) => e.code === '42703' || e.code === 'PGRST204' || /subject_label|subject_code_label/.test(e.message ?? '')
async function readExams<T>(run: (select: string) => PromiseLike<{ data: T; error: { code?: string; message?: string } | null }>) {
  const res = await run(SELECT)
  return res.error && missingColumn(res.error) ? run(BASE) : res
}

type One<T> = T | T[] | null
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)

interface Row {
  id: string; subject_id: string | null; subject_label?: string | null; subject_code_label?: string | null; title: string; exam_type: ExamType; format: ExamFormat; academic_year: string | null; semester: string | null
  exam_date: string | null; max_score: number | string; set_labels: string[] | null; status: ExamStatus; note: string | null; created_at: string; updated_at: string
  subjects: One<{ name: string; subject_code: string | null }>
  exam_sections: { kind: SectionKind; position: number; title: string | null; question_count: number; max_score: number | string; choice_count: number | null; choice_style: ChoiceStyle | null; question_scores: (number | string)[] | null }[] | null
  exam_classrooms: { classroom_id: string; sgs_column_id: string | null; classrooms: One<{ name: string }>; sgs_score_columns: One<{ label: string }> }[] | null
}

function toSession(r: Row): ExamSession {
  const subject = one(r.subjects)
  return {
    id: r.id, subjectId: r.subject_id, typedSubject: r.subject_id === null,
    subjectName: subject?.name ?? r.subject_label ?? 'รายวิชา', subjectCode: subject?.subject_code ?? r.subject_code_label ?? null,
    title: r.title, examType: r.exam_type, format: r.format, academicYear: r.academic_year, semester: r.semester, examDate: r.exam_date,
    maxScore: Number(r.max_score), setLabels: r.set_labels ?? [], status: r.status, note: r.note, createdAt: r.created_at, updatedAt: r.updated_at,
    sections: (r.exam_sections ?? []).map((s) => ({
      kind: s.kind, position: s.position, title: s.title, questionCount: s.question_count, maxScore: Number(s.max_score),
      choiceCount: s.choice_count, choiceStyle: s.choice_style, questionScores: s.question_scores ? s.question_scores.map(Number) : null,
    })).sort((a, b) => a.position - b.position),
    rooms: (r.exam_classrooms ?? []).map((c) => ({
      classroomId: c.classroom_id, classroomName: one(c.classrooms)?.name ?? 'ห้องเรียน', sgsColumnId: c.sgs_column_id, sgsColumnLabel: one(c.sgs_score_columns)?.label ?? null,
    })).sort((a, b) => a.classroomName.localeCompare(b.classroomName, 'th', { numeric: true })),
  }
}

let listInFlight: { at: number; promise: Promise<{ installed: boolean; items: ExamSession[] }> } | null = null

/**
 * The Studio header and the page under it ask for the same list at the same moment: they share one
 * request. Only calls that start within a moment of each other are shared, so a list read after a
 * save is always a fresh one.
 */
export function listExamSessions(): Promise<{ installed: boolean; items: ExamSession[] }> {
  const now = Date.now()
  if (listInFlight && now - listInFlight.at < 150) return listInFlight.promise
  const mine = { at: now, promise: readExamSessions() }
  listInFlight = mine
  const clear = () => { if (listInFlight === mine) listInFlight = null }
  mine.promise.then(clear, clear)
  return mine.promise
}

async function readExamSessions(): Promise<{ installed: boolean; items: ExamSession[] }> {
  const res = await readExams((sel) => getSupabaseClient().from('exam_sessions').select(sel).order('created_at', { ascending: false }))
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [] }
    throw res.error
  }
  return { installed: true, items: (res.data as unknown as Row[]).map(toSession) }
}

export async function getExamSession(examId: string): Promise<{ installed: boolean; item: ExamSession | null }> {
  const res = await readExams((sel) => getSupabaseClient().from('exam_sessions').select(sel).eq('id', examId).maybeSingle())
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, item: null }
    if ((res.error as { code?: string }).code === '22P02') return { installed: true, item: null }
    throw res.error
  }
  return { installed: true, item: res.data ? toSession(res.data as unknown as Row) : null }
}

export interface ExamRoomOption { classroomId: string; name: string; studentCount: number; columns: RoomColumn[] }
export interface ExamSubjectOption { id: string; name: string; subjectCode: string | null; academicYear: string | null; semester: string | null; rooms: ExamRoomOption[] }

/** The teacher's own active subjects, the rooms that study each, and each room's gradebook columns. */
export async function getExamOptions(): Promise<ExamSubjectOption[]> {
  const supabase = getSupabaseClient()
  const { data: auth } = await supabase.auth.getUser()
  const uid = auth.user?.id
  if (!uid) return []
  const subjects = await supabase.from('subjects').select('id, name, subject_code, academic_year, semester').eq('teacher_id', uid).eq('is_active', true).order('name')
  if (subjects.error) throw subjects.error
  const ids = (subjects.data ?? []).map((s) => s.id as string)
  if (ids.length === 0) return []
  const [links, columns] = await Promise.all([
    supabase.from('subject_classrooms').select('subject_id, classroom_id, classrooms(id, name, archived_at)').in('subject_id', ids),
    supabase.from('sgs_score_columns').select('id, subject_id, classroom_id, label, max_score, position').in('subject_id', ids).order('position'),
  ])
  if (links.error) throw links.error
  if (columns.error) throw columns.error
  const linkRows = (links.data ?? []) as unknown as { subject_id: string; classroom_id: string; classrooms: One<{ id: string; name: string; archived_at: string | null }> }[]
  const roomIds = [...new Set(linkRows.map((l) => l.classroom_id))]
  const counts = new Map<string, number>()
  if (roomIds.length) {
    const members = await supabase.from('classroom_students').select('classroom_id').in('classroom_id', roomIds)
    if (members.error) throw members.error
    for (const m of members.data ?? []) counts.set(m.classroom_id as string, (counts.get(m.classroom_id as string) ?? 0) + 1)
  }
  return (subjects.data ?? []).map((s) => ({
    id: s.id as string, name: s.name as string, subjectCode: (s.subject_code as string | null) ?? null,
    academicYear: (s.academic_year as string | null) ?? null, semester: (s.semester as string | null) ?? null,
    rooms: linkRows
      .filter((l) => l.subject_id === s.id && one(l.classrooms) && !one(l.classrooms)?.archived_at)
      .map((l) => ({
        classroomId: l.classroom_id, name: one(l.classrooms)?.name ?? 'ห้องเรียน', studentCount: counts.get(l.classroom_id) ?? 0,
        columns: (columns.data ?? []).filter((c) => c.subject_id === s.id && c.classroom_id === l.classroom_id)
          .map((c) => ({ id: c.id as string, label: c.label as string, maxScore: Number(c.max_score) })),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true })),
  }))
}

/** Every room the teacher owns and has not archived, for an exam with a typed subject. */
export async function getMyRoomOptions(): Promise<ExamRoomOption[]> {
  const supabase = getSupabaseClient()
  const { data: auth } = await supabase.auth.getUser()
  const uid = auth.user?.id
  if (!uid) return []
  const rooms = await supabase.from('classrooms').select('id, name').eq('teacher_id', uid).is('archived_at', null)
  if (rooms.error) throw rooms.error
  const ids = (rooms.data ?? []).map((r) => r.id as string)
  const counts = new Map<string, number>()
  if (ids.length) {
    const members = await supabase.from('classroom_students').select('classroom_id').in('classroom_id', ids)
    if (members.error) throw members.error
    for (const m of members.data ?? []) counts.set(m.classroom_id as string, (counts.get(m.classroom_id as string) ?? 0) + 1)
  }
  return (rooms.data ?? [])
    .map((r) => ({ classroomId: r.id as string, name: r.name as string, studentCount: counts.get(r.id as string) ?? 0, columns: [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true }))
}

/** Create or update; returns the exam id. The database re-checks everything and saves all or nothing. */
export async function saveExamSession(draft: ExamDraft): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_exam_session', { p_exam: toSavePayload(draft) })
  if (error) throw error
  return data as string
}

export async function setExamSessionStatus(examId: string, status: ExamStatus): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_exam_session_status', { p_exam_id: examId, p_status: status })
  if (error) throw error
}

/** An existing exam → the editable form state. */
export function toDraft(e: ExamSession): ExamDraft {
  return {
    id: e.id, subjectMode: e.typedSubject ? 'typed' : 'system', subjectId: e.subjectId ?? '',
    subjectLabel: e.typedSubject ? e.subjectName : '', subjectCodeLabel: e.typedSubject ? e.subjectCode ?? '' : '', title: e.title, examType: e.examType, format: e.format,
    academicYear: e.academicYear ?? '', semester: e.semester ?? '', examDate: e.examDate ?? '', maxScore: formatScore(e.maxScore),
    setLabels: e.setLabels, note: e.note ?? '',
    sections: e.sections.map((s) => ({
      kind: s.kind, title: s.title ?? '', questionCount: String(s.questionCount), maxScore: formatScore(s.maxScore),
      choiceCount: s.choiceCount ?? 4, choiceStyle: s.choiceStyle ?? 'thai', questionScores: s.questionScores ? s.questionScores.map(formatScore) : null,
    })),
    rooms: e.rooms.map((r) => ({ classroomId: r.classroomId, sgsColumnId: r.sgsColumnId ?? '' })),
  }
}
