/**
 * Learning content (0043) — types, labels and the pure rules every screen shares: which URL may be
 * embedded, how a lesson's progress is summarised, what a unit's state is for a student.
 *
 * Nothing here talks to the database. Every rule that matters for security is ALSO enforced by the
 * database (0043 check constraints and RLS); these functions are the first line, never the only one.
 */

export type ContentStatus = 'draft' | 'published' | 'hidden' | 'archived'
export type BlockKind = 'text' | 'youtube' | 'video_url' | 'pdf' | 'image' | 'presentation' | 'link' | 'document' | 'assignment'
export type ProgressStatus = 'in_progress' | 'completed'

export interface LearningUnit {
  id: string
  subjectId: string
  title: string
  description: string | null
  objectives: string[]
  coverPath: string | null
  sortOrder: number
  status: ContentStatus
  publishedAt: string | null
  updatedAt: string
  createdAt: string
}

export interface LearningLesson {
  id: string
  unitId: string
  subjectId: string
  title: string
  summary: string | null
  sortOrder: number
  status: ContentStatus
  publishedAt: string | null
  updatedAt: string
  createdAt: string
}

export interface LearningBlock {
  id: string
  lessonId: string
  kind: BlockKind
  title: string | null
  body: string | null
  url: string | null
  filePath: string | null
  fileName: string | null
  mimeType: string | null
  fileSize: number | null
  assignmentId: string | null
  sortOrder: number
  updatedAt: string
}

export interface UnitTarget {
  unitId: string
  classroomId: string
  availableFrom: string | null
}

export interface LessonProgress {
  lessonId: string
  classroomId: string
  status: ProgressStatus
  lastOpenedAt: string
  completedAt: string | null
}

export interface CourseAnnouncement {
  id: string
  subjectId: string
  classroomId: string | null
  title: string
  body: string | null
  status: 'draft' | 'published' | 'archived'
  pinned: boolean
  publishedAt: string | null
  updatedAt: string
}

export const STATUS_LABEL: Record<ContentStatus, string> = {
  draft: 'ฉบับร่าง',
  published: 'เผยแพร่แล้ว',
  hidden: 'ซ่อนอยู่',
  archived: 'เก็บถาวร',
}

export const BLOCK_LABEL: Record<BlockKind, string> = {
  text: 'ข้อความประกอบ',
  youtube: 'คลิป YouTube',
  video_url: 'ลิงก์วิดีโอ',
  pdf: 'PDF',
  image: 'รูปภาพ',
  presentation: 'สไลด์นำเสนอ',
  link: 'ลิงก์ภายนอก',
  document: 'เอกสารดาวน์โหลด',
  assignment: 'งานจากระบบเดิม',
}

/** Uploading video files stays off until storage, bandwidth and cost are approved (see PHASE_2_3.md). */
export const VIDEO_UPLOADS_ENABLED = false

export const MAX_LEARNING_FILE_BYTES = 25 * 1024 * 1024
export const LEARNING_FILE_TYPES: Record<'pdf' | 'image' | 'presentation' | 'document' | 'cover', readonly string[]> = {
  pdf: ['application/pdf'],
  image: ['image/jpeg', 'image/png', 'image/webp'],
  cover: ['image/jpeg', 'image/png', 'image/webp'],
  presentation: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.ms-powerpoint', 'application/pdf'],
  document: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
}
const EXT_TYPE: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

/**
 * The MIME type a file is stored with, or an error to show. The browser's reported type and the
 * file extension must agree on an allowed type — a renamed file of another kind is refused.
 */
export function checkLearningFile(file: { name: string; type: string; size: number }, kind: keyof typeof LEARNING_FILE_TYPES): { mime: string } | { error: string } {
  if (file.size <= 0) return { error: 'ไฟล์ว่าง' }
  if (file.size > MAX_LEARNING_FILE_BYTES) return { error: 'ไฟล์ใหญ่เกิน 25 MB' }
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const byExt = EXT_TYPE[ext]
  const allowed = LEARNING_FILE_TYPES[kind]
  if (!byExt || !allowed.includes(byExt)) return { error: `ไฟล์ประเภทนี้ใช้กับ "${kind === 'cover' ? 'ภาพปก' : BLOCK_LABEL[kind]}" ไม่ได้` }
  if (file.type && file.type !== byExt) return { error: 'ชนิดไฟล์ไม่ตรงกับนามสกุล' }
  return { mime: byExt }
}

// ==================================================
// URLs — only HTTPS, only known video players are ever embedded
// ==================================================

export function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null
    return u.toString()
  } catch {
    return null
  }
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com'])

/** The 11-character YouTube video id of a watch / share / shorts / embed link, or null. */
export function youtubeId(raw: string | null | undefined): string | null {
  const s = safeHttpsUrl(raw)
  if (!s) return null
  const u = new URL(s)
  if (!YT_HOSTS.has(u.hostname)) return null
  let id: string | null = null
  if (u.hostname === 'youtu.be') id = u.pathname.slice(1).split('/')[0] ?? null
  else if (u.pathname === '/watch') id = u.searchParams.get('v')
  else {
    const m = u.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)
    id = m?.[1] ?? null
  }
  return id && YT_ID.test(id) ? id : null
}

export interface VideoEmbed {
  provider: 'youtube' | 'drive' | 'vimeo'
  /** an iframe src built from a validated id — never the raw URL the teacher typed */
  src: string
}

/** Embeddable player for an allowed video link (YouTube, Google Drive file, Vimeo), or null. */
export function videoEmbed(raw: string | null | undefined): VideoEmbed | null {
  const yt = youtubeId(raw)
  if (yt) return { provider: 'youtube', src: `https://www.youtube-nocookie.com/embed/${yt}?rel=0` }
  const s = safeHttpsUrl(raw)
  if (!s) return null
  const u = new URL(s)
  if (u.hostname === 'drive.google.com') {
    const m = u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})(?:\/|$)/)
    return m ? { provider: 'drive', src: `https://drive.google.com/file/d/${m[1]}/preview` } : null
  }
  if (u.hostname === 'vimeo.com' || u.hostname === 'player.vimeo.com') {
    const m = u.pathname.match(/^\/(?:video\/)?(\d{5,12})(?:\/|$)/)
    return m ? { provider: 'vimeo', src: `https://player.vimeo.com/video/${m[1]}` } : null
  }
  return null
}

/** What a teacher typed for a block, checked the way the database will check it. */
export function checkBlockUrl(kind: BlockKind, raw: string): { url: string } | { error: string } {
  const url = safeHttpsUrl(raw)
  if (!url) return { error: 'ต้องเป็นลิงก์ที่ขึ้นต้นด้วย https://' }
  if (kind === 'youtube' && !youtubeId(url)) return { error: 'ไม่ใช่ลิงก์คลิป YouTube ที่ใช้ได้' }
  if (kind === 'video_url') {
    const e = videoEmbed(url)
    if (!e || e.provider === 'youtube') return { error: 'รองรับเฉพาะ Google Drive (ไฟล์วิดีโอ) และ Vimeo — คลิป YouTube ให้ใช้ "คลิป YouTube"' }
  }
  return { url }
}

// ==================================================
// Text blocks — rendered as text, never HTML
// ==================================================

export type TextPart = { type: 'p'; text: string } | { type: 'ul'; items: string[] } | { type: 'h'; text: string }

/** Plain text → paragraphs, "- " bullet lists and "## " headings. The result is rendered as React text. */
export function parseTextBlock(body: string): TextPart[] {
  const out: TextPart[] = []
  let para: string[] = []
  let list: string[] | null = null
  const flushPara = () => { if (para.length) out.push({ type: 'p', text: para.join('\n') }); para = [] }
  const flushList = () => { if (list?.length) out.push({ type: 'ul', items: list }); list = null }
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd()
    const bullet = line.match(/^\s*[-•*]\s+(.*)$/)
    if (bullet) { flushPara(); (list ??= []).push(bullet[1]!); continue }
    flushList()
    const heading = line.match(/^##\s+(.*)$/)
    if (heading) { flushPara(); out.push({ type: 'h', text: heading[1]! }); continue }
    if (!line.trim()) { flushPara(); continue }
    para.push(line)
  }
  flushPara()
  flushList()
  return out
}

// ==================================================
// Progress
// ==================================================

export type UnitState = 'not_started' | 'in_progress' | 'completed'
export const UNIT_STATE_LABEL: Record<UnitState, string> = { not_started: 'ยังไม่เริ่ม', in_progress: 'กำลังเรียน', completed: 'เรียนจบแล้ว' }

export function progressSummary(lessonIds: string[], progress: Map<string, LessonProgress>): { done: number; started: number; total: number; percent: number | null; state: UnitState } {
  let done = 0
  let started = 0
  for (const id of lessonIds) {
    const p = progress.get(id)
    if (!p) continue
    started++
    if (p.status === 'completed') done++
  }
  const total = lessonIds.length
  const state: UnitState = total > 0 && done === total ? 'completed' : started > 0 ? 'in_progress' : 'not_started'
  return { done, started, total, percent: total ? (done / total) * 100 : null, state }
}

/** next lesson to study: the first not-completed lesson in curriculum order, else null */
export function nextLesson<T extends { id: string }>(ordered: T[], progress: Map<string, LessonProgress>): T | null {
  return ordered.find((l) => progress.get(l.id)?.status !== 'completed') ?? null
}

/** order units/lessons the way the teacher arranged them (sort order, then creation) */
export const byOrder = <T extends { sortOrder: number; createdAt: string }>(a: T, b: T) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt)

/** a new sort order list after moving item `from` → `to` (0-based), as {id, sortOrder} updates */
export function reorder<T extends { id: string }>(items: T[], from: number, to: number): { items: T[]; updates: { id: string; sortOrder: number }[] } {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) return { items, updates: [] }
  const next = items.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved!)
  return { items: next, updates: next.map((it, i) => ({ id: it.id, sortOrder: i })) }
}

/** storage path for a teacher's learning file: '<teacher>/<subject>/<random>.<ext>' (0043 policy shape) */
export function learningFilePath(teacherId: string, subjectId: string, fileName: string, random: string = crypto.randomUUID()): string {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1]
  return `${teacherId}/${subjectId}/${random}${ext ? `.${ext}` : ''}`
}

// ==================================================
// Phase 4 — playback, documents, library, progress wording
// ==================================================

/**
 * The player address used only AFTER the student pressed play on the placeholder (so nothing loads
 * or plays by itself). Built from a parsed embed, never from what the teacher typed.
 */
export function playSrc(embed: VideoEmbed): string {
  if (embed.provider === 'drive') return embed.src
  return `${embed.src}${embed.src.includes('?') ? '&' : '?'}autoplay=1`
}

export const VIDEO_PROVIDER_LABEL: Record<VideoEmbed['provider'], string> = { youtube: 'YouTube', drive: 'Google Drive', vimeo: 'Vimeo' }

/** A Google Drive file link turned into Drive's own preview page (PDF/slides kept on Drive). */
export function drivePreviewSrc(raw: string | null | undefined): string | null {
  const s = safeHttpsUrl(raw)
  if (!s) return null
  const u = new URL(s)
  if (u.hostname !== 'drive.google.com') return null
  const m = u.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})(?:\/|$)/)
  return m ? `https://drive.google.com/file/d/${m[1]}/preview` : null
}

/** Library categories (what students filter by), mapped from block kinds. */
export type LibraryType = 'video' | 'document' | 'summary' | 'slides' | 'image' | 'link'
export const LIBRARY_TYPE_LABEL: Record<LibraryType, string> = {
  video: 'วิดีโอ',
  document: 'เอกสาร',
  summary: 'ชีทสรุป / เนื้อหา',
  slides: 'สไลด์',
  image: 'รูปภาพ',
  link: 'แหล่งเรียนรู้เพิ่มเติม',
}
/** null = not a material (an assignment link lives in งานของฉัน) */
export function libraryType(kind: BlockKind): LibraryType | null {
  switch (kind) {
    case 'youtube':
    case 'video_url':
      return 'video'
    case 'pdf':
    case 'document':
      return 'document'
    case 'text':
      return 'summary'
    case 'presentation':
      return 'slides'
    case 'image':
      return 'image'
    case 'link':
      return 'link'
    case 'assignment':
      return null
  }
}

export const PROGRESS_LABEL: Record<ProgressStatus | 'not_started', string> = { not_started: 'ยังไม่เริ่ม', in_progress: 'กำลังเรียน', completed: 'เรียนจบแล้ว' }
/**
 * How each status is known. "เปิดบทเรียน" is recorded by the system when the page opens;
 * "เรียนจบ" is ONLY ever the student's own mark — the system cannot verify watching or reading.
 */
export const PROGRESS_SOURCE: Record<ProgressStatus, string> = {
  in_progress: 'ระบบบันทึกเมื่อเปิดบทเรียน',
  completed: 'นักเรียนทำเครื่องหมายเอง',
}
