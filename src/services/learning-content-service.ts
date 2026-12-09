import { getSupabaseClient } from '@/lib/supabase'
import {
  byOrder, checkLearningFile, learningFilePath, type BlockKind, type ContentStatus, type CourseAnnouncement,
  type LearningBlock, type LearningLesson, type LearningUnit, type LessonProgress, type UnitTarget,
} from '@/features/learning/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Learning content (0043): units → lessons → blocks, publishing per classroom, progress, course
 * announcements. Every call goes through the signed-in user's own RLS — a student only ever gets
 * published content of their own classroom, a teacher only their own subjects. Nothing here uses a
 * service key or widens what the database allows.
 *
 * When 0043 is not installed yet (Production before the owner runs it), every READ returns an
 * empty result with `installed: false` instead of failing, so the portal keeps working on the
 * existing lessons (0015) alone.
 */

const BUCKET = 'learning-files'
const SIGNED_URL_SECONDS = 300

interface UnitRow { id: string; subject_id: string; title: string; description: string | null; objectives: string[] | null; cover_path: string | null; sort_order: number; status: ContentStatus; published_at: string | null; updated_at: string; created_at: string }
interface LessonRow { id: string; unit_id: string; subject_id: string; title: string; summary: string | null; sort_order: number; status: ContentStatus; published_at: string | null; updated_at: string; created_at: string }
interface BlockRow { id: string; lesson_id: string; kind: BlockKind; title: string | null; body: string | null; url: string | null; file_path: string | null; file_name: string | null; mime_type: string | null; file_size: number | null; assignment_id: string | null; sort_order: number; updated_at: string }
interface ProgressRow { lesson_id: string; classroom_id: string; status: LessonProgress['status']; last_opened_at: string; completed_at: string | null; student_id?: string }
interface AnnouncementRow { id: string; subject_id: string; classroom_id: string | null; title: string; body: string | null; status: CourseAnnouncement['status']; pinned: boolean; published_at: string | null; updated_at: string }

const UNIT_COLS = 'id, subject_id, title, description, objectives, cover_path, sort_order, status, published_at, updated_at, created_at'
const LESSON_COLS = 'id, unit_id, subject_id, title, summary, sort_order, status, published_at, updated_at, created_at'
const BLOCK_COLS = 'id, lesson_id, kind, title, body, url, file_path, file_name, mime_type, file_size, assignment_id, sort_order, updated_at'
const ANN_COLS = 'id, subject_id, classroom_id, title, body, status, pinned, published_at, updated_at'

const toUnit = (r: UnitRow): LearningUnit => ({ id: r.id, subjectId: r.subject_id, title: r.title, description: r.description, objectives: r.objectives ?? [], coverPath: r.cover_path, sortOrder: r.sort_order, status: r.status, publishedAt: r.published_at, updatedAt: r.updated_at, createdAt: r.created_at })
const toLesson = (r: LessonRow): LearningLesson => ({ id: r.id, unitId: r.unit_id, subjectId: r.subject_id, title: r.title, summary: r.summary, sortOrder: r.sort_order, status: r.status, publishedAt: r.published_at, updatedAt: r.updated_at, createdAt: r.created_at })
const toBlock = (r: BlockRow): LearningBlock => ({ id: r.id, lessonId: r.lesson_id, kind: r.kind, title: r.title, body: r.body, url: r.url, filePath: r.file_path, fileName: r.file_name, mimeType: r.mime_type, fileSize: r.file_size, assignmentId: r.assignment_id, sortOrder: r.sort_order, updatedAt: r.updated_at })
const toProgress = (r: ProgressRow): LessonProgress => ({ lessonId: r.lesson_id, classroomId: r.classroom_id, status: r.status, lastOpenedAt: r.last_opened_at, completedAt: r.completed_at })
const toAnnouncement = (r: AnnouncementRow): CourseAnnouncement => ({ id: r.id, subjectId: r.subject_id, classroomId: r.classroom_id, title: r.title, body: r.body, status: r.status, pinned: r.pinned, publishedAt: r.published_at, updatedAt: r.updated_at })

export interface UnitWithLessons extends LearningUnit {
  lessons: LearningLesson[]
}

export interface Curriculum {
  /** false when 0043 is not installed in this database yet */
  installed: boolean
  units: UnitWithLessons[]
  /** this student's progress by lesson id (empty for a teacher preview) */
  progress: Map<string, LessonProgress>
  /** block counts per lesson (materials) */
  blockCounts: Map<string, number>
}

function nest(units: LearningUnit[], lessons: LearningLesson[]): UnitWithLessons[] {
  const byUnit = new Map<string, LearningLesson[]>()
  for (const l of lessons) (byUnit.get(l.unitId) ?? byUnit.set(l.unitId, []).get(l.unitId)!).push(l)
  return units.slice().sort(byOrder).map((u) => ({ ...u, lessons: (byUnit.get(u.id) ?? []).sort(byOrder) }))
}

// ==================================================
// Student
// ==================================================

/**
 * A course's published curriculum as the signed-in student may see it. RLS returns only units that
 * are published to the student's classroom and only published lessons in them.
 */
export async function getCourseCurriculum(subjectId: string, classroomId: string): Promise<Curriculum> {
  const supabase = getSupabaseClient()
  const units = await supabase.from('learning_units').select(UNIT_COLS).eq('subject_id', subjectId)
  if (units.error) {
    if (isOptionalTableMissingError(units.error)) return { installed: false, units: [], progress: new Map(), blockCounts: new Map() }
    throw units.error
  }
  const unitIds = (units.data as UnitRow[]).map((u) => u.id)
  if (!unitIds.length) return { installed: true, units: [], progress: new Map(), blockCounts: new Map() }
  const [lessons, progress] = await Promise.all([
    supabase.from('learning_lessons').select(LESSON_COLS).in('unit_id', unitIds),
    supabase.from('student_learning_progress').select('lesson_id, classroom_id, status, last_opened_at, completed_at').eq('classroom_id', classroomId),
  ])
  if (lessons.error) throw lessons.error
  if (progress.error) throw progress.error
  const lessonRows = lessons.data as LessonRow[]
  const blockCounts = await countBlocks(lessonRows.map((l) => l.id))
  return {
    installed: true,
    units: nest((units.data as UnitRow[]).map(toUnit), lessonRows.map(toLesson)),
    progress: new Map((progress.data as ProgressRow[]).map((p) => [p.lesson_id, toProgress(p)])),
    blockCounts,
  }
}

async function countBlocks(lessonIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (!lessonIds.length) return out
  const { data, error } = await getSupabaseClient().from('learning_blocks').select('lesson_id').in('lesson_id', lessonIds)
  if (error) return out // counts are decoration
  for (const r of data as { lesson_id: string }[]) out.set(r.lesson_id, (out.get(r.lesson_id) ?? 0) + 1)
  return out
}

/** Per course (subject:classroom) unit/lesson counts and this student's completed lessons — for course cards. */
export interface CourseLearningStats { units: number; lessons: number; completed: number; started: number; lastOpened: { lessonId: string; at: string } | null }

export async function getMyLearningStats(): Promise<{ installed: boolean; bySubject: Map<string, CourseLearningStats> }> {
  const supabase = getSupabaseClient()
  const units = await supabase.from('learning_units').select('id, subject_id')
  if (units.error) {
    if (isOptionalTableMissingError(units.error)) return { installed: false, bySubject: new Map() }
    throw units.error
  }
  const [lessons, progress] = await Promise.all([
    supabase.from('learning_lessons').select('id, subject_id'),
    supabase.from('student_learning_progress').select('lesson_id, classroom_id, status, last_opened_at, completed_at'),
  ])
  if (lessons.error) throw lessons.error
  if (progress.error) throw progress.error
  const bySubject = new Map<string, CourseLearningStats>()
  const get = (s: string) => bySubject.get(s) ?? bySubject.set(s, { units: 0, lessons: 0, completed: 0, started: 0, lastOpened: null }).get(s)!
  for (const u of units.data as { subject_id: string }[]) get(u.subject_id).units++
  const lessonSubject = new Map<string, string>()
  for (const l of lessons.data as { id: string; subject_id: string }[]) { get(l.subject_id).lessons++; lessonSubject.set(l.id, l.subject_id) }
  for (const p of progress.data as ProgressRow[]) {
    const s = lessonSubject.get(p.lesson_id)
    if (!s) continue // a lesson no longer visible (unpublished) — progress is kept, not counted
    const st = get(s)
    st.started++
    if (p.status === 'completed') st.completed++
    if (!st.lastOpened || p.last_opened_at > st.lastOpened.at) st.lastOpened = { lessonId: p.lesson_id, at: p.last_opened_at }
  }
  return { installed: true, bySubject }
}

/** The lessons the student opened most recently (for "เรียนต่อจากล่าสุด"), newest first. */
export async function getMyRecentLessons(limit = 4): Promise<{ lesson: LearningLesson; unitTitle: string; classroomId: string; status: LessonProgress['status']; at: string }[]> {
  const supabase = getSupabaseClient()
  const progress = await supabase.from('student_learning_progress').select('lesson_id, classroom_id, status, last_opened_at, completed_at').order('last_opened_at', { ascending: false }).limit(20)
  if (progress.error) {
    if (isOptionalTableMissingError(progress.error)) return []
    throw progress.error
  }
  const rows = progress.data as ProgressRow[]
  if (!rows.length) return []
  const lessons = await supabase.from('learning_lessons').select(LESSON_COLS).in('id', rows.map((r) => r.lesson_id))
  if (lessons.error) throw lessons.error
  const lessonById = new Map((lessons.data as LessonRow[]).map((l) => [l.id, toLesson(l)]))
  const units = await supabase.from('learning_units').select('id, title').in('id', [...new Set([...lessonById.values()].map((l) => l.unitId))])
  const unitTitle = new Map(((units.data ?? []) as { id: string; title: string }[]).map((u) => [u.id, u.title]))
  const out = []
  for (const r of rows) {
    const lesson = lessonById.get(r.lesson_id)
    if (!lesson) continue
    out.push({ lesson, unitTitle: unitTitle.get(lesson.unitId) ?? '', classroomId: r.classroom_id, status: r.status, at: r.last_opened_at })
    if (out.length >= limit) break
  }
  return out
}

/**
 * Everything a student's learning pages need in ONE round of four queries (not one per course):
 * the units, lessons and material blocks RLS lets them read, and their own progress rows.
 * Used by the dashboard ("เรียนต่อ"), the library and the learning history. Bodies of text blocks
 * are cut to a short excerpt; at most 2,000 blocks are read (newest first).
 */
export interface LearningOverview {
  installed: boolean
  units: LearningUnit[]
  lessons: LearningLesson[]
  blocks: LearningBlock[]
  progress: (LessonProgress & { firstOpenedAt: string | null })[]
}
export const OVERVIEW_BLOCK_LIMIT = 2000

export async function getMyLearningOverview(): Promise<LearningOverview> {
  const supabase = getSupabaseClient()
  const units = await supabase.from('learning_units').select(UNIT_COLS)
  if (units.error) {
    if (isOptionalTableMissingError(units.error)) return { installed: false, units: [], lessons: [], blocks: [], progress: [] }
    throw units.error
  }
  const [lessons, blocks, progress] = await Promise.all([
    supabase.from('learning_lessons').select(LESSON_COLS),
    supabase.from('learning_blocks').select('id, lesson_id, kind, title, url, file_path, file_name, mime_type, file_size, assignment_id, sort_order, updated_at').neq('kind', 'assignment').order('updated_at', { ascending: false }).limit(OVERVIEW_BLOCK_LIMIT),
    supabase.from('student_learning_progress').select('lesson_id, classroom_id, status, first_opened_at, last_opened_at, completed_at'),
  ])
  if (lessons.error) throw lessons.error
  if (blocks.error) throw blocks.error
  if (progress.error) throw progress.error
  return {
    installed: true,
    units: (units.data as UnitRow[]).map(toUnit),
    lessons: (lessons.data as LessonRow[]).map(toLesson),
    blocks: (blocks.data as Omit<BlockRow, 'body'>[]).map((b) => toBlock({ ...b, body: null })),
    progress: (progress.data as (ProgressRow & { first_opened_at: string | null })[]).map((p) => ({ ...toProgress(p), firstOpenedAt: p.first_opened_at })),
  }
}

export interface LessonView {
  lesson: LearningLesson
  unit: LearningUnit
  blocks: LearningBlock[]
}

/** One lesson with its blocks — null when RLS does not let the caller read it (draft, other room, …). */
export async function getLessonView(lessonId: string): Promise<LessonView | null> {
  const supabase = getSupabaseClient()
  const lesson = await supabase.from('learning_lessons').select(LESSON_COLS).eq('id', lessonId).maybeSingle()
  if (lesson.error) {
    if (isOptionalTableMissingError(lesson.error)) return null
    throw lesson.error
  }
  if (!lesson.data) return null
  const l = toLesson(lesson.data as LessonRow)
  const [unit, blocks] = await Promise.all([
    supabase.from('learning_units').select(UNIT_COLS).eq('id', l.unitId).maybeSingle(),
    supabase.from('learning_blocks').select(BLOCK_COLS).eq('lesson_id', l.id).order('sort_order').order('updated_at'),
  ])
  if (unit.error) throw unit.error
  if (blocks.error) throw blocks.error
  if (!unit.data) return null
  return { lesson: l, unit: toUnit(unit.data as UnitRow), blocks: (blocks.data as BlockRow[]).map(toBlock) }
}

/** Student progress, through the server-side RPC (times are stamped by the database). */
export async function markLesson(lessonId: string, classroomId: string, action: 'open' | 'complete' | 'reset'): Promise<LessonProgress> {
  const { data, error } = await getSupabaseClient().rpc('mark_learning_lesson', { p_lesson_id: lessonId, p_classroom_id: classroomId, p_action: action })
  if (error) throw error
  return toProgress(data as ProgressRow)
}

/** A short-lived signed URL for a learning file. Storage RLS decides whether the caller may read it. */
export async function getLearningFileUrl(path: string, download?: string): Promise<string> {
  const { data, error } = await getSupabaseClient().storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS, download ? { download } : undefined)
  if (error) throw error
  return data.signedUrl
}

/** Published announcements of one subject that the student can read (RLS), pinned first, newest first. */
export async function getCourseAnnouncements(subjectId?: string): Promise<{ installed: boolean; items: CourseAnnouncement[] }> {
  let q = getSupabaseClient().from('course_announcements').select(ANN_COLS).eq('status', 'published')
  if (subjectId) q = q.eq('subject_id', subjectId)
  const { data, error } = await q.order('pinned', { ascending: false }).order('published_at', { ascending: false }).limit(50)
  if (error) {
    if (isOptionalTableMissingError(error)) return { installed: false, items: [] }
    throw error
  }
  return { installed: true, items: (data as AnnouncementRow[]).map(toAnnouncement) }
}

// ==================================================
// Teacher — Content Studio
// ==================================================

export interface StudioData {
  installed: boolean
  units: UnitWithLessons[]
  targets: UnitTarget[]
}

export async function getStudio(subjectId: string): Promise<StudioData> {
  const supabase = getSupabaseClient()
  const units = await supabase.from('learning_units').select(UNIT_COLS).eq('subject_id', subjectId)
  if (units.error) {
    if (isOptionalTableMissingError(units.error)) return { installed: false, units: [], targets: [] }
    throw units.error
  }
  const ids = (units.data as UnitRow[]).map((u) => u.id)
  const [lessons, targets] = await Promise.all([
    supabase.from('learning_lessons').select(LESSON_COLS).eq('subject_id', subjectId),
    ids.length ? supabase.from('learning_unit_classrooms').select('unit_id, classroom_id, available_from').in('unit_id', ids) : Promise.resolve({ data: [], error: null }),
  ])
  if (lessons.error) throw lessons.error
  if (targets.error) throw targets.error
  return {
    installed: true,
    units: nest((units.data as UnitRow[]).map(toUnit), (lessons.data as LessonRow[]).map(toLesson)),
    targets: (targets.data as { unit_id: string; classroom_id: string; available_from: string | null }[]).map((t) => ({ unitId: t.unit_id, classroomId: t.classroom_id, availableFrom: t.available_from })),
  }
}

async function me(): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error || !data.user) throw error ?? new Error('ยังไม่ได้เข้าสู่ระบบ')
  return data.user.id
}

export interface UnitInput { title: string; description: string | null; objectives: string[]; coverPath?: string | null }

export async function createUnit(subjectId: string, input: UnitInput, sortOrder: number): Promise<LearningUnit> {
  const { data, error } = await getSupabaseClient().from('learning_units')
    .insert({ subject_id: subjectId, title: input.title.trim(), description: input.description, objectives: input.objectives, cover_path: input.coverPath ?? null, sort_order: sortOrder, created_by: await me() })
    .select(UNIT_COLS).single()
  if (error) throw error
  return toUnit(data as UnitRow)
}

export async function updateUnit(unitId: string, patch: Partial<UnitInput>): Promise<LearningUnit> {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title.trim()
  if (patch.description !== undefined) row.description = patch.description
  if (patch.objectives !== undefined) row.objectives = patch.objectives
  if (patch.coverPath !== undefined) row.cover_path = patch.coverPath
  const { data, error } = await getSupabaseClient().from('learning_units').update(row).eq('id', unitId).select(UNIT_COLS).single()
  if (error) throw error
  return toUnit(data as UnitRow)
}

export async function setUnitStatus(unitId: string, status: ContentStatus): Promise<void> {
  const row: Record<string, unknown> = { status }
  if (status === 'published') row.published_at = new Date().toISOString()
  const { error } = await getSupabaseClient().from('learning_units').update(row).eq('id', unitId)
  if (error) throw error
}

export interface LessonInput { title: string; summary: string | null }

export async function createLesson(unitId: string, input: LessonInput, sortOrder: number): Promise<LearningLesson> {
  // subject_id is overwritten from the unit by a database trigger; sent only to satisfy NOT NULL typing
  const unit = await getSupabaseClient().from('learning_units').select('subject_id').eq('id', unitId).single()
  if (unit.error) throw unit.error
  const { data, error } = await getSupabaseClient().from('learning_lessons')
    .insert({ unit_id: unitId, subject_id: (unit.data as { subject_id: string }).subject_id, title: input.title.trim(), summary: input.summary, sort_order: sortOrder, created_by: await me() })
    .select(LESSON_COLS).single()
  if (error) throw error
  return toLesson(data as LessonRow)
}

export async function updateLesson(lessonId: string, patch: Partial<LessonInput> & { unitId?: string }): Promise<LearningLesson> {
  const row: Record<string, unknown> = {}
  if (patch.title !== undefined) row.title = patch.title.trim()
  if (patch.summary !== undefined) row.summary = patch.summary
  if (patch.unitId !== undefined) row.unit_id = patch.unitId
  const { data, error } = await getSupabaseClient().from('learning_lessons').update(row).eq('id', lessonId).select(LESSON_COLS).single()
  if (error) throw error
  return toLesson(data as LessonRow)
}

export async function setLessonStatus(lessonId: string, status: ContentStatus): Promise<void> {
  const row: Record<string, unknown> = { status }
  if (status === 'published') row.published_at = new Date().toISOString()
  const { error } = await getSupabaseClient().from('learning_lessons').update(row).eq('id', lessonId)
  if (error) throw error
}

/** write new sort orders, one row at a time (each update is checked by RLS) */
export async function saveOrder(table: 'learning_units' | 'learning_lessons' | 'learning_blocks', updates: { id: string; sortOrder: number }[]): Promise<void> {
  const supabase = getSupabaseClient()
  for (const u of updates) {
    const { error } = await supabase.from(table).update({ sort_order: u.sortOrder }).eq('id', u.id)
    if (error) throw error
  }
}

export async function getBlocks(lessonId: string): Promise<LearningBlock[]> {
  const { data, error } = await getSupabaseClient().from('learning_blocks').select(BLOCK_COLS).eq('lesson_id', lessonId).order('sort_order').order('updated_at')
  if (error) throw error
  return (data as BlockRow[]).map(toBlock)
}

export interface BlockInput {
  kind: BlockKind
  title: string | null
  body?: string | null
  url?: string | null
  filePath?: string | null
  fileName?: string | null
  mimeType?: string | null
  fileSize?: number | null
  assignmentId?: string | null
}

function blockRow(input: BlockInput) {
  return {
    kind: input.kind, title: input.title?.trim() || null, body: input.body ?? null, url: input.url ?? null,
    file_path: input.filePath ?? null, file_name: input.fileName ?? null, mime_type: input.mimeType ?? null,
    file_size: input.fileSize ?? null, assignment_id: input.assignmentId ?? null,
  }
}

export async function createBlock(lessonId: string, input: BlockInput, sortOrder: number): Promise<LearningBlock> {
  const { data, error } = await getSupabaseClient().from('learning_blocks')
    .insert({ lesson_id: lessonId, ...blockRow(input), sort_order: sortOrder, created_by: await me() })
    .select(BLOCK_COLS).single()
  if (error) throw error
  return toBlock(data as BlockRow)
}

export async function updateBlock(blockId: string, input: BlockInput): Promise<LearningBlock> {
  const { data, error } = await getSupabaseClient().from('learning_blocks').update(blockRow(input)).eq('id', blockId).select(BLOCK_COLS).single()
  if (error) throw error
  return toBlock(data as BlockRow)
}

/** Deletes the block row only. Its file stays in storage (another copied lesson may still use it). */
export async function deleteBlock(blockId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('learning_blocks').delete().eq('id', blockId)
  if (error) throw error
}

/** Uploads into '<teacher>/<subject>/<random>' after checking size, extension and type. */
export async function uploadLearningFile(subjectId: string, file: File, kind: 'pdf' | 'image' | 'presentation' | 'document' | 'cover'): Promise<{ path: string; mime: string; size: number; name: string }> {
  const check = checkLearningFile(file, kind)
  if ('error' in check) throw new Error(check.error)
  const path = learningFilePath(await me(), subjectId, file.name)
  const { error } = await getSupabaseClient().storage.from(BUCKET).upload(path, file, { contentType: check.mime, upsert: false })
  if (error) throw error
  return { path, mime: check.mime, size: file.size, name: file.name.slice(0, 200) }
}

/**
 * Publish a unit to exactly these classrooms (each linked to the subject — RLS refuses others).
 * Rows for classrooms no longer chosen are removed; available_from (a scheduled start) is kept per room.
 */
export async function setUnitTargets(unitId: string, classroomIds: string[], availableFrom: Record<string, string | null> = {}): Promise<void> {
  const supabase = getSupabaseClient()
  const current = await supabase.from('learning_unit_classrooms').select('classroom_id').eq('unit_id', unitId)
  if (current.error) throw current.error
  const have = new Set((current.data as { classroom_id: string }[]).map((r) => r.classroom_id))
  const want = new Set(classroomIds)
  const gone = [...have].filter((c) => !want.has(c))
  if (gone.length) {
    const { error } = await supabase.from('learning_unit_classrooms').delete().eq('unit_id', unitId).in('classroom_id', gone)
    if (error) throw error
  }
  const uid = await me()
  for (const c of want) {
    if (have.has(c)) {
      const { error } = await supabase.from('learning_unit_classrooms').update({ available_from: availableFrom[c] ?? null }).eq('unit_id', unitId).eq('classroom_id', c)
      if (error) throw error
    } else {
      const { error } = await supabase.from('learning_unit_classrooms').insert({ unit_id: unitId, classroom_id: c, available_from: availableFrom[c] ?? null, created_by: uid })
      if (error) throw error
    }
  }
}

export async function copyUnit(unitId: string, targetSubjectId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('copy_learning_unit', { p_unit_id: unitId, p_target_subject_id: targetSubjectId })
  if (error) throw error
  return data as string
}

export async function copyLesson(lessonId: string, targetUnitId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('copy_learning_lesson', { p_lesson_id: lessonId, p_target_unit_id: targetUnitId })
  if (error) throw error
  return data as string
}

/** Every student progress row on this subject's lessons (teacher RLS: own subjects only). */
export interface SubjectProgressRow { studentId: string; lessonId: string; classroomId: string; status: LessonProgress['status']; at: string; firstOpenedAt: string; lastOpenedAt: string; completedAt: string | null }

export async function getSubjectProgress(subjectId: string): Promise<SubjectProgressRow[]> {
  const supabase = getSupabaseClient()
  const lessons = await supabase.from('learning_lessons').select('id').eq('subject_id', subjectId)
  if (lessons.error) throw lessons.error
  const ids = (lessons.data as { id: string }[]).map((l) => l.id)
  if (!ids.length) return []
  const { data, error } = await supabase.from('student_learning_progress').select('student_id, lesson_id, classroom_id, status, first_opened_at, last_opened_at, completed_at').in('lesson_id', ids)
  if (error) throw error
  return (data as (Required<ProgressRow> & { first_opened_at: string })[]).map((p) => ({ studentId: p.student_id, lessonId: p.lesson_id, classroomId: p.classroom_id, status: p.status, at: p.completed_at ?? p.last_opened_at, firstOpenedAt: p.first_opened_at, lastOpenedAt: p.last_opened_at, completedAt: p.completed_at }))
}

export async function getSubjectAnnouncements(subjectId: string): Promise<CourseAnnouncement[]> {
  const { data, error } = await getSupabaseClient().from('course_announcements').select(ANN_COLS).eq('subject_id', subjectId).neq('status', 'archived').order('updated_at', { ascending: false })
  if (error) throw error
  return (data as AnnouncementRow[]).map(toAnnouncement)
}

export async function saveAnnouncement(subjectId: string, input: { id?: string; title: string; body: string | null; classroomId: string | null; pinned: boolean; status: CourseAnnouncement['status'] }): Promise<void> {
  const supabase = getSupabaseClient()
  const row: Record<string, unknown> = { title: input.title.trim(), body: input.body, classroom_id: input.classroomId, pinned: input.pinned, status: input.status }
  if (input.status === 'published') row.published_at = new Date().toISOString()
  const { error } = input.id
    ? await supabase.from('course_announcements').update(row).eq('id', input.id)
    : await supabase.from('course_announcements').insert({ ...row, subject_id: subjectId, created_by: await me() })
  if (error) throw error
}

export interface SubjectAssignmentRef { id: string; title: string; classroomId: string; dueDate: string | null }

/** this subject's assignments in every classroom (teacher RLS), to link from a lesson */
export async function getSubjectAssignments(subjectId: string): Promise<SubjectAssignmentRef[]> {
  const { data, error } = await getSupabaseClient().from('assignments').select('id, title, classroom_id, due_date').eq('subject_id', subjectId).order('created_at', { ascending: false })
  if (error) throw error
  return (data as { id: string; title: string; classroom_id: string; due_date: string | null }[]).map((a) => ({ id: a.id, title: a.title, classroomId: a.classroom_id, dueDate: a.due_date }))
}
