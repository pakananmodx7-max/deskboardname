import { getSupabaseClient } from '@/lib/supabase'
import {
  checkMediaCover, mediaCoverPath, normalizeMediaUrl,
  type LearningMedia, type MediaCategory, type MediaInput, type MediaStatus, type MediaTargets, type MediaView,
} from '@/features/media/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Learning Media Center (0045). Every call runs under the signed-in user's own RLS:
 *  - a student gets only published items whose audience reaches them (their classroom, a subject of
 *    their classroom, or the whole school); drafts, hidden and archived items never come back;
 *  - a teacher gets and changes only their own items, links only subjects/units they teach and rooms
 *    they may publish to; "whole school" is refused by the database unless the caller is an admin.
 * Opening an item is recorded only through the open_learning_media RPC. Covers are private and
 * handed out as 10-minute signed URLs. When 0045 is not installed yet, reads return
 * `installed: false` instead of failing.
 */

const COVER_BUCKET = 'learning-media'
const COVER_URL_SECONDS = 600

interface MediaRow {
  id: string
  owner_id: string
  title: string
  description: string | null
  how_to_use: string | null
  objectives: string[] | null
  category: MediaCategory
  url: string
  display_mode: 'external' | 'embed'
  cover_path: string | null
  audience: LearningMedia['audience']
  featured: boolean
  sort_order: number
  status: MediaStatus
  published_at: string | null
  publisher_name: string | null
  created_at: string
  updated_at: string
  learning_media_subjects?: { subject_id: string; subject_name: string | null }[] | null
}

const MEDIA_COLS = 'id, owner_id, title, description, how_to_use, objectives, category, url, display_mode, cover_path, audience, featured, sort_order, status, published_at, publisher_name, created_at, updated_at, learning_media_subjects(subject_id, subject_name)'

const toMedia = (r: MediaRow): LearningMedia => ({
  id: r.id,
  ownerId: r.owner_id,
  title: r.title,
  description: r.description,
  howToUse: r.how_to_use,
  objectives: r.objectives ?? [],
  category: r.category,
  url: r.url,
  displayMode: r.display_mode,
  coverPath: r.cover_path,
  audience: r.audience,
  featured: r.featured,
  sortOrder: r.sort_order,
  status: r.status,
  publishedAt: r.published_at,
  publisherName: r.publisher_name,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  subjects: (r.learning_media_subjects ?? []).map((s) => ({ id: s.subject_id, name: s.subject_name })),
})

export interface MediaWithCover extends LearningMedia {
  /** a short-lived signed URL of the cover, or null (the card shows a designed default cover) */
  coverUrl: string | null
}

async function me(): Promise<string> {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error || !data.user) throw error ?? new Error('ยังไม่ได้เข้าสู่ระบบ')
  return data.user.id
}

/** signed URLs for many covers in one request; a cover the caller may not read simply has none */
async function withCovers(items: LearningMedia[]): Promise<MediaWithCover[]> {
  const paths = [...new Set(items.map((m) => m.coverPath).filter((p): p is string => Boolean(p)))]
  const urls = new Map<string, string>()
  if (paths.length) {
    const { data } = await getSupabaseClient().storage.from(COVER_BUCKET).createSignedUrls(paths, COVER_URL_SECONDS)
    for (const row of data ?? []) if (row.path && row.signedUrl && !row.error) urls.set(row.path, row.signedUrl)
  }
  return items.map((m) => ({ ...m, coverUrl: m.coverPath ? urls.get(m.coverPath) ?? null : null }))
}

/** hosts that may be shown inside an iframe (everything else opens in a new tab) */
export async function getEmbedHosts(): Promise<Set<string>> {
  const { data, error } = await getSupabaseClient().from('learning_media_embed_hosts').select('host')
  if (error) {
    if (isOptionalTableMissingError(error)) return new Set()
    throw error
  }
  return new Set((data as { host: string }[]).map((r) => r.host))
}

// ==================================================
// Student
// ==================================================

export interface StudentMediaCenter {
  installed: boolean
  items: MediaWithCover[]
  views: Map<string, MediaView>
}

/** every published item that reaches the signed-in student, with their own opening history */
export async function getStudentMediaCenter(): Promise<StudentMediaCenter> {
  const supabase = getSupabaseClient()
  const res = await supabase.from('learning_media').select(MEDIA_COLS).eq('status', 'published').limit(500)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [], views: new Map() }
    throw res.error
  }
  const items = (res.data as unknown as MediaRow[]).map(toMedia)
  const ids = items.map((m) => m.id)
  const views = new Map<string, MediaView>()
  if (ids.length) {
    const v = await supabase.from('learning_media_views').select('media_id, open_count, first_opened_at, last_opened_at').in('media_id', ids)
    if (v.error) throw v.error
    for (const r of v.data as { media_id: string; open_count: number; first_opened_at: string; last_opened_at: string }[]) {
      views.set(r.media_id, { mediaId: r.media_id, openCount: r.open_count, firstOpenedAt: r.first_opened_at, lastOpenedAt: r.last_opened_at })
    }
  }
  return { installed: true, items: await withCovers(items), views }
}

export interface MediaUnitRef { id: string; title: string; subjectId: string }

/** one item (null when it does not exist or the caller may not see it), with the units the caller can open */
export async function getMediaItem(mediaId: string): Promise<{ installed: boolean; item: MediaWithCover | null; units: MediaUnitRef[] }> {
  const supabase = getSupabaseClient()
  const res = await supabase.from('learning_media').select(MEDIA_COLS).eq('id', mediaId).maybeSingle()
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, item: null, units: [] }
    // a malformed id is "not found", never a raw error
    if ((res.error as { code?: string }).code === '22P02') return { installed: true, item: null, units: [] }
    throw res.error
  }
  if (!res.data) return { installed: true, item: null, units: [] }
  const [item] = await withCovers([toMedia(res.data as unknown as MediaRow)])
  const links = await supabase.from('learning_media_units').select('unit_id').eq('media_id', mediaId)
  let units: MediaUnitRef[] = []
  const unitIds = links.error ? [] : (links.data as { unit_id: string }[]).map((l) => l.unit_id)
  if (unitIds.length) {
    const u = await supabase.from('learning_units').select('id, title, subject_id').in('id', unitIds)
    if (!u.error) units = (u.data as { id: string; title: string; subject_id: string }[]).map((r) => ({ id: r.id, title: r.title, subjectId: r.subject_id }))
  }
  return { installed: true, item, units }
}

/** record that the student opened this item (nothing is recorded for a teacher's preview) */
export async function recordMediaOpen(mediaId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('open_learning_media', { p_media_id: mediaId })
  if (error) throw error
}

// ==================================================
// Teacher
// ==================================================

export interface TeacherMediaStats { openCount: number; students: number; lastOpenedAt: string | null }

export interface TeacherMediaList {
  installed: boolean
  items: MediaWithCover[]
  stats: Map<string, TeacherMediaStats>
}

export async function getMyMedia(): Promise<TeacherMediaList> {
  const supabase = getSupabaseClient()
  const uid = await me()
  const res = await supabase.from('learning_media').select(MEDIA_COLS).eq('owner_id', uid).order('sort_order').order('created_at')
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [], stats: new Map() }
    throw res.error
  }
  const items = (res.data as unknown as MediaRow[]).map(toMedia)
  const stats = new Map<string, TeacherMediaStats>()
  if (items.length) {
    const v = await supabase.from('learning_media_views').select('media_id, open_count, last_opened_at').in('media_id', items.map((m) => m.id))
    if (v.error) throw v.error
    for (const r of v.data as { media_id: string; open_count: number; last_opened_at: string }[]) {
      const s = stats.get(r.media_id) ?? { openCount: 0, students: 0, lastOpenedAt: null }
      s.openCount += r.open_count
      s.students += 1
      if (!s.lastOpenedAt || r.last_opened_at > s.lastOpenedAt) s.lastOpenedAt = r.last_opened_at
      stats.set(r.media_id, s)
    }
  }
  return { installed: true, items: await withCovers(items), stats }
}

export interface MediaScope {
  subjects: { id: string; name: string; code: string | null }[]
  units: { id: string; title: string; subjectId: string; status: string }[]
  classrooms: { id: string; name: string; viaSubject: string | null }[]
}

/** what the signed-in teacher may link and publish to: their subjects, those subjects' units, their rooms */
export async function getMediaScope(): Promise<MediaScope> {
  const supabase = getSupabaseClient()
  const uid = await me()
  const [subjects, rooms] = await Promise.all([
    supabase.from('subjects').select('id, name, subject_code, is_active').eq('teacher_id', uid),
    supabase.from('classrooms').select('id, name, is_active').eq('teacher_id', uid),
  ])
  if (subjects.error) throw subjects.error
  if (rooms.error) throw rooms.error
  const subjectRows = (subjects.data as { id: string; name: string; subject_code: string | null; is_active: boolean | null }[]).filter((s) => s.is_active !== false)
  const subjectIds = subjectRows.map((s) => s.id)
  const [units, links] = await Promise.all([
    subjectIds.length ? supabase.from('learning_units').select('id, title, subject_id, status').in('subject_id', subjectIds).neq('status', 'archived') : Promise.resolve({ data: [], error: null }),
    subjectIds.length ? supabase.from('subject_classrooms').select('subject_id, classroom_id, classrooms(id, name)').in('subject_id', subjectIds) : Promise.resolve({ data: [], error: null }),
  ])
  const classrooms = new Map<string, MediaScope['classrooms'][number]>()
  for (const r of rooms.data as { id: string; name: string; is_active: boolean }[]) if (r.is_active !== false) classrooms.set(r.id, { id: r.id, name: r.name, viaSubject: null })
  if (!links.error) {
    const subjectName = new Map(subjectRows.map((s) => [s.id, s.name]))
    for (const l of (links.data ?? []) as unknown as { subject_id: string; classroom_id: string; classrooms: { id: string; name: string } | null }[]) {
      if (!classrooms.has(l.classroom_id)) classrooms.set(l.classroom_id, { id: l.classroom_id, name: l.classrooms?.name ?? 'ห้องเรียน', viaSubject: subjectName.get(l.subject_id) ?? null })
    }
  }
  return {
    subjects: subjectRows.map((s) => ({ id: s.id, name: s.name, code: s.subject_code })).sort((a, b) => a.name.localeCompare(b.name, 'th')),
    units: units.error ? [] : (units.data as { id: string; title: string; subject_id: string; status: string }[]).map((u) => ({ id: u.id, title: u.title, subjectId: u.subject_id, status: u.status })),
    classrooms: [...classrooms.values()].sort((a, b) => a.name.localeCompare(b.name, 'th')),
  }
}

export async function getMediaTargets(mediaId: string): Promise<MediaTargets> {
  const supabase = getSupabaseClient()
  const [s, u, c] = await Promise.all([
    supabase.from('learning_media_subjects').select('subject_id').eq('media_id', mediaId),
    supabase.from('learning_media_units').select('unit_id').eq('media_id', mediaId),
    supabase.from('learning_media_classrooms').select('classroom_id').eq('media_id', mediaId),
  ])
  for (const r of [s, u, c]) if (r.error) throw r.error
  return {
    subjectIds: (s.data as { subject_id: string }[]).map((r) => r.subject_id),
    unitIds: (u.data as { unit_id: string }[]).map((r) => r.unit_id),
    classroomIds: (c.data as { classroom_id: string }[]).map((r) => r.classroom_id),
  }
}

function toRow(input: MediaInput) {
  const url = normalizeMediaUrl(input.url)
  if ('error' in url) throw new Error(url.error)
  return {
    title: input.title.trim().slice(0, 200),
    description: input.description?.trim() ? input.description.trim().slice(0, 4000) : null,
    how_to_use: input.howToUse?.trim() ? input.howToUse.trim().slice(0, 4000) : null,
    objectives: input.objectives.slice(0, 20),
    category: input.category,
    url: url.url,
    display_mode: input.displayMode,
    audience: input.audience,
    featured: input.featured,
  }
}

/** create (no id) or update an item; status is changed only through setMediaStatus */
export async function saveMedia(input: MediaInput, id?: string, sortOrder = 0): Promise<LearningMedia> {
  const supabase = getSupabaseClient()
  const row = toRow(input)
  const res = id
    ? await supabase.from('learning_media').update(row).eq('id', id).select(MEDIA_COLS).single()
    : await supabase.from('learning_media').insert({ ...row, owner_id: await me(), sort_order: sortOrder, status: 'draft' }).select(MEDIA_COLS).single()
  if (res.error) throw res.error
  return toMedia(res.data as unknown as MediaRow)
}

async function syncLinks(table: 'learning_media_subjects' | 'learning_media_units' | 'learning_media_classrooms', column: 'subject_id' | 'unit_id' | 'classroom_id', mediaId: string, wanted: string[]) {
  const supabase = getSupabaseClient()
  const current = await supabase.from(table).select(column).eq('media_id', mediaId)
  if (current.error) throw current.error
  const have = new Set((current.data as Record<string, string>[]).map((r) => r[column]))
  const want = new Set(wanted)
  const remove = [...have].filter((x) => !want.has(x))
  const add = [...want].filter((x) => !have.has(x))
  if (remove.length) {
    const r = await supabase.from(table).delete().eq('media_id', mediaId).in(column, remove)
    if (r.error) throw r.error
  }
  if (add.length) {
    const r = await supabase.from(table).insert(add.map((x) => ({ media_id: mediaId, [column]: x })))
    if (r.error) throw r.error
  }
}

/** subjects, units and rooms of an item — the database refuses anything outside the teacher's scope */
export async function setMediaTargets(mediaId: string, targets: MediaTargets): Promise<void> {
  await syncLinks('learning_media_subjects', 'subject_id', mediaId, targets.subjectIds)
  await syncLinks('learning_media_units', 'unit_id', mediaId, targets.unitIds)
  await syncLinks('learning_media_classrooms', 'classroom_id', mediaId, targets.classroomIds)
}

export async function setMediaStatus(mediaId: string, status: MediaStatus): Promise<void> {
  const { error } = await getSupabaseClient().from('learning_media').update({ status }).eq('id', mediaId)
  if (error) throw error
}

export async function setMediaCover(mediaId: string, coverPath: string | null): Promise<void> {
  const { error } = await getSupabaseClient().from('learning_media').update({ cover_path: coverPath }).eq('id', mediaId)
  if (error) throw error
}

export async function saveMediaOrder(updates: { id: string; sortOrder: number }[]): Promise<void> {
  const supabase = getSupabaseClient()
  for (const u of updates) {
    const { error } = await supabase.from('learning_media').update({ sort_order: u.sortOrder }).eq('id', u.id)
    if (error) throw error
  }
}

/** uploads a cover into the caller's own folder after checking size, extension and type */
export async function uploadMediaCover(file: File): Promise<string> {
  const check = checkMediaCover(file)
  if ('error' in check) throw new Error(check.error)
  const path = mediaCoverPath(await me(), check.ext)
  const { error } = await getSupabaseClient().storage.from(COVER_BUCKET).upload(path, file, { contentType: check.mime, upsert: false })
  if (error) throw error
  return path
}

export interface MediaClassroomStat {
  classroomId: string
  classroomName: string
  eligibleStudents: number
  openedStudents: number
  openCount: number
  lastOpenedAt: string | null
}

/** per-room figures for one of the caller's items (the function returns nothing for anyone else's) */
export async function getMediaClassroomStats(mediaId: string): Promise<MediaClassroomStat[]> {
  const { data, error } = await getSupabaseClient().rpc('learning_media_classroom_stats', { p_media_id: mediaId })
  if (error) throw error
  return ((data ?? []) as { classroom_id: string; classroom_name: string; eligible_students: number; opened_students: number; open_count: number; last_opened_at: string | null }[]).map((r) => ({
    classroomId: r.classroom_id,
    classroomName: r.classroom_name,
    eligibleStudents: r.eligible_students,
    openedStudents: r.opened_students,
    openCount: r.open_count,
    lastOpenedAt: r.last_opened_at,
  }))
}
