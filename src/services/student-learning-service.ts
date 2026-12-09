import { shareForSession } from '@/lib/session-share'
import { getSupabaseClient } from '@/lib/supabase'
import type { LessonResourceType } from '@/types/lesson'

/**
 * Student Portal V2 — the student's courses and the learning materials teachers published, read
 * through the existing RLS only (0011/0014 membership, 0012 teacher profiles, 0015 published
 * lessons). A student can never get a row this way that the database would not give them anyway:
 * every filter below narrows what RLS already allowed, none of them widens it.
 */

export interface MyCourse {
  key: string
  subjectId: string
  classroomId: string
  name: string
  subjectCode: string | null
  description: string | null
  /** null when the teacher's profile is not readable (a subject taught by someone other than the classroom's teacher) */
  teacherName: string | null
  academicYear: string | null
  semester: string | null
  classroomName: string
  gradeLevel: string | null
  /** subject and classroom are both active */
  active: boolean
  /** published lessons the student can open */
  lessonCount: number
}

interface SubjectRow { id: string; name: string; subject_code: string | null; description: string | null; teacher_id: string; academic_year: string | null; semester: string | null; is_active: boolean }
interface ClassroomRow { id: string; name: string; grade_level: string | null; academic_year: string | null; semester: string | null; is_active: boolean; teacher_id: string }
interface LessonRow { id: string; subject_id: string; classroom_id: string; title: string; updated_at: string }

async function teacherNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const { data, error } = await getSupabaseClient().from('profiles').select('id, display_name').in('id', ids)
  if (error) return out // a name is decoration: never fail the page for it
  for (const p of (data ?? []) as { id: string; display_name: string | null }[]) if (p.display_name) out.set(p.id, p.display_name)
  return out
}

/** shared per signed-in user for a few seconds (see session-share) — many widgets ask at once */
export function getMyCourses(): Promise<MyCourse[]> {
  return shareForSession('student:courses', loadMyCourses)
}

async function loadMyCourses(): Promise<MyCourse[]> {
  const supabase = getSupabaseClient()
  const [subjects, links, classrooms, lessons] = await Promise.all([
    supabase.from('subjects').select('id, name, subject_code, description, teacher_id, academic_year, semester, is_active'),
    supabase.from('subject_classrooms').select('subject_id, classroom_id'),
    supabase.from('classrooms').select('id, name, grade_level, academic_year, semester, is_active, teacher_id'),
    supabase.from('lessons').select('id, subject_id, classroom_id'),
  ])
  if (subjects.error) throw subjects.error
  if (links.error) throw links.error
  if (classrooms.error) throw classrooms.error
  const subjectById = new Map((subjects.data as SubjectRow[]).map((s) => [s.id, s]))
  const roomById = new Map((classrooms.data as ClassroomRow[]).map((c) => [c.id, c]))
  // lessons are optional: an older database without 0015 simply shows 0 lessons
  const lessonCount = new Map<string, number>()
  for (const l of (lessons.error ? [] : (lessons.data as Pick<LessonRow, 'subject_id' | 'classroom_id'>[]))) {
    const k = `${l.subject_id}:${l.classroom_id}`
    lessonCount.set(k, (lessonCount.get(k) ?? 0) + 1)
  }
  const names = await teacherNames([...new Set((subjects.data as SubjectRow[]).map((s) => s.teacher_id))])
  const out: MyCourse[] = []
  for (const link of links.data as { subject_id: string; classroom_id: string }[]) {
    const s = subjectById.get(link.subject_id)
    const c = roomById.get(link.classroom_id)
    if (!s || !c) continue
    const key = `${s.id}:${c.id}`
    out.push({
      key, subjectId: s.id, classroomId: c.id, name: s.name, subjectCode: s.subject_code, description: s.description,
      teacherName: names.get(s.teacher_id) ?? null,
      academicYear: s.academic_year ?? c.academic_year, semester: s.semester ?? c.semester,
      classroomName: c.name, gradeLevel: c.grade_level, active: s.is_active && c.is_active,
      lessonCount: lessonCount.get(key) ?? 0,
    })
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'th'))
}

export interface MyMaterial {
  id: string
  title: string
  type: LessonResourceType
  /** external HTTPS link (videos, links); null for an uploaded file (opened through a signed URL) */
  url: string | null
  /** storage path of an uploaded file, opened only through a short-lived signed URL (RLS checks it) */
  filePath: string | null
  lessonId: string
  lessonTitle: string
  subjectId: string
  classroomId: string
  createdAt: string
}

/** resources of the published lessons the student can open, newest first */
export async function getMyMaterials(limit = 200): Promise<MyMaterial[]> {
  const supabase = getSupabaseClient()
  const lessons = await supabase.from('lessons').select('id, subject_id, classroom_id, title, updated_at')
  if (lessons.error) {
    // lessons not installed in this database (0015 not applied): nothing published yet
    if (/does not exist|schema cache/i.test(lessons.error.message)) return []
    throw lessons.error
  }
  const byId = new Map((lessons.data as LessonRow[]).map((l) => [l.id, l]))
  if (!byId.size) return []
  const { data, error } = await supabase
    .from('lesson_resources')
    .select('id, lesson_id, resource_type, title, url, file_path, created_at')
    .in('lesson_id', [...byId.keys()])
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data as { id: string; lesson_id: string; resource_type: LessonResourceType; title: string; url: string | null; file_path: string | null; created_at: string }[])
    .filter((r) => byId.has(r.lesson_id))
    .map((r) => {
      const l = byId.get(r.lesson_id)!
      return { id: r.id, title: r.title, type: r.resource_type, url: r.url, filePath: r.file_path, lessonId: l.id, lessonTitle: l.title, subjectId: l.subject_id, classroomId: l.classroom_id, createdAt: r.created_at }
    })
}
