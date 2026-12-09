/**
 * Learning Media Center (0045) — pure model shared by the student gallery, the player and the
 * teacher's media manager. No network here: URL rules, categories, filtering and ordering only, so
 * every rule is unit-tested and matches what the database enforces.
 *
 * Safety rules that live here (the database enforces the same ones again):
 *  - a media URL is https only, no user-info, no spaces, at most 2000 characters;
 *  - an item is shown inside an iframe only when its host is on the embed allowlist
 *    (learning_media_embed_hosts) AND is not this app's own host; everything else opens in a new tab;
 *  - the app never adds tokens, session data or student details to a media URL.
 */

export type MediaCategory =
  | 'educational_game'
  | 'interactive_media'
  | 'simulation'
  | 'virtual_museum'
  | 'web_app'
  | 'quiz_game'
  | 'interactive_presentation'
  | 'learning_website'
  | 'other'

export const MEDIA_CATEGORIES: readonly MediaCategory[] = [
  'educational_game',
  'interactive_media',
  'simulation',
  'virtual_museum',
  'web_app',
  'quiz_game',
  'interactive_presentation',
  'learning_website',
  'other',
]

export const CATEGORY_LABEL: Record<MediaCategory, string> = {
  educational_game: 'เกมการศึกษา',
  interactive_media: 'สื่ออินเทอร์แอกทีฟ',
  simulation: 'สถานการณ์จำลอง',
  virtual_museum: 'พิพิธภัณฑ์เสมือน',
  web_app: 'เว็บแอปพลิเคชัน',
  quiz_game: 'เกมตอบคำถาม',
  interactive_presentation: 'งานนำเสนอเชิงโต้ตอบ',
  learning_website: 'เว็บไซต์การเรียนรู้',
  other: 'อื่น ๆ',
}

export type MediaStatus = 'draft' | 'published' | 'hidden' | 'archived'
export const MEDIA_STATUS_LABEL: Record<MediaStatus, string> = {
  draft: 'ฉบับร่าง',
  published: 'เผยแพร่แล้ว',
  hidden: 'ซ่อนอยู่',
  archived: 'เก็บถาวร',
}

export type MediaAudience = 'classrooms' | 'subjects' | 'school'
export const AUDIENCE_LABEL: Record<MediaAudience, string> = {
  classrooms: 'เฉพาะห้องเรียนที่เลือก',
  subjects: 'ทุกห้องของรายวิชาที่เลือก',
  school: 'นักเรียนทั้งโรงเรียน',
}

export type DisplayMode = 'external' | 'embed'

export interface MediaSubjectRef {
  id: string
  name: string | null
}

export interface LearningMedia {
  id: string
  ownerId: string
  title: string
  description: string | null
  howToUse: string | null
  objectives: string[]
  category: MediaCategory
  url: string
  displayMode: DisplayMode
  coverPath: string | null
  audience: MediaAudience
  featured: boolean
  sortOrder: number
  status: MediaStatus
  publishedAt: string | null
  publisherName: string | null
  createdAt: string
  updatedAt: string
  subjects: MediaSubjectRef[]
}

export interface MediaView {
  mediaId: string
  openCount: number
  firstOpenedAt: string
  lastOpenedAt: string
}

// ==================================================
// URLs
// ==================================================

export const MAX_MEDIA_URL_LENGTH = 2000
/** the same pattern as the CHECK constraint on learning_media.url */
const DB_URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?([/?#]\S*)?$/

/**
 * A cleaned https URL and its host, or a Thai error. Rejects every other scheme (javascript:, data:,
 * http:, file:, …), user-info (`https://user@host`), spaces and over-long links.
 */
export function normalizeMediaUrl(raw: string): { url: string; host: string } | { error: string } {
  const text = raw.trim()
  if (!text) return { error: 'กรุณาวางลิงก์ของสื่อ' }
  if (/\s/.test(text)) return { error: 'ลิงก์ต้องไม่มีช่องว่าง' }
  let u: URL
  try {
    u = new URL(text)
  } catch {
    return { error: 'ลิงก์ไม่ถูกต้อง — ต้องขึ้นต้นด้วย https://' }
  }
  if (u.protocol !== 'https:') return { error: 'รับเฉพาะลิงก์ที่ขึ้นต้นด้วย https:// เท่านั้น' }
  if (u.username || u.password) return { error: 'ลิงก์ต้องไม่มีชื่อผู้ใช้หรือรหัสผ่าน' }
  const host = u.hostname.toLowerCase()
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes('.') || host.startsWith('.') || host.endsWith('.')) return { error: 'ชื่อเว็บไซต์ในลิงก์ไม่ถูกต้อง' }
  const url = u.toString()
  if (url.length > MAX_MEDIA_URL_LENGTH) return { error: 'ลิงก์ยาวเกินไป' }
  if (!DB_URL_PATTERN.test(url)) return { error: 'ลิงก์ไม่ถูกต้อง' }
  return { url, host }
}

/** host of a stored URL (lower case), or null */
export function mediaHost(url: string): string | null {
  const r = normalizeMediaUrl(url)
  return 'error' in r ? null : r.host
}

/**
 * Whether this item may be shown in an iframe here: chosen as 'embed', its host is on the allowlist,
 * and it is not this app's own host (a same-origin frame with scripts could reach the app).
 */
export function canEmbed(item: Pick<LearningMedia, 'url' | 'displayMode'>, allowlist: ReadonlySet<string>, appHost: string): boolean {
  if (item.displayMode !== 'embed') return false
  const host = mediaHost(item.url)
  if (!host) return false
  if (host === appHost.toLowerCase().replace(/:\d+$/, '')) return false
  return allowlist.has(host)
}

/** sandbox for an allowlisted third-party frame: its own origin, never ours; no top navigation */
export const MEDIA_IFRAME_SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation'
/** Permissions Policy for the frame: fullscreen only — no camera, microphone, location, payment… */
export const MEDIA_IFRAME_ALLOW = 'fullscreen'

// ==================================================
// Covers
// ==================================================

export const MAX_MEDIA_COVER_BYTES = 2 * 1024 * 1024
const COVER_EXT: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

export function checkMediaCover(file: { name: string; type: string; size: number }): { mime: string; ext: string } | { error: string } {
  if (file.size <= 0) return { error: 'ไฟล์ว่าง' }
  if (file.size > MAX_MEDIA_COVER_BYTES) return { error: 'ภาพปกต้องไม่เกิน 2 MB' }
  const ext = file.name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? ''
  const mime = COVER_EXT[ext]
  if (!mime) return { error: 'ภาพปกต้องเป็นไฟล์ JPG, PNG หรือ WebP' }
  if (file.type && file.type !== mime) return { error: 'ชนิดไฟล์ไม่ตรงกับนามสกุล' }
  return { mime, ext: ext === 'jpeg' ? 'jpg' : ext }
}

/** '<owner uid>/<random>.<ext>' — the storage policy only accepts the caller's own folder */
export function mediaCoverPath(ownerId: string, ext: string, random: string = crypto.randomUUID()): string {
  return `${ownerId}/${random}.${ext}`
}

// ==================================================
// Teacher form
// ==================================================

export interface MediaInput {
  title: string
  description: string | null
  howToUse: string | null
  objectives: string[]
  category: MediaCategory
  url: string
  displayMode: DisplayMode
  audience: MediaAudience
  featured: boolean
}

export interface MediaTargets {
  subjectIds: string[]
  unitIds: string[]
  classroomIds: string[]
}

/** objectives typed one per line → a clean list (max 20, 300 chars each) */
export function splitObjectives(text: string): string[] {
  return text.split('\n').map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(Boolean).slice(0, 20).map((l) => l.slice(0, 300))
}

/**
 * Problems that stop publishing (a draft can be saved with fewer details). Returned in Thai, in the
 * order the form shows the fields.
 */
export function publishProblems(input: MediaInput, targets: MediaTargets, opts: { canPublishSchool: boolean; embedAllowed: boolean }): string[] {
  const out: string[] = []
  if (!input.title.trim()) out.push('ใส่ชื่อสื่อ')
  const url = normalizeMediaUrl(input.url)
  if ('error' in url) out.push(url.error)
  if (input.displayMode === 'embed' && !opts.embedAllowed) out.push('เว็บไซต์นี้ยังฝังในหน้าเว็บไม่ได้ — เลือก "เปิดในแท็บใหม่"')
  if (input.audience === 'classrooms' && targets.classroomIds.length === 0) out.push('เลือกห้องเรียนอย่างน้อย 1 ห้อง')
  if (input.audience === 'subjects' && targets.subjectIds.length === 0) out.push('เลือกรายวิชาอย่างน้อย 1 วิชา')
  if (input.audience === 'school' && !opts.canPublishSchool) out.push('เผยแพร่ทั้งโรงเรียนได้เฉพาะผู้ดูแลระบบ')
  return out
}

// ==================================================
// Student gallery
// ==================================================

export interface MediaFilter {
  query: string
  category: 'all' | MediaCategory
  subjectId: 'all' | string
}

export function filterMedia<T extends LearningMedia>(items: T[], f: MediaFilter): T[] {
  const q = f.query.trim().toLowerCase()
  return items.filter((m) => {
    if (f.category !== 'all' && m.category !== f.category) return false
    if (f.subjectId !== 'all' && !m.subjects.some((s) => s.id === f.subjectId)) return false
    if (!q) return true
    const hay = [m.title, m.description ?? '', CATEGORY_LABEL[m.category], m.publisherName ?? '', ...m.subjects.map((s) => s.name ?? '')].join(' ').toLowerCase()
    return hay.includes(q)
  })
}

/** teacher order first (featured, then sort order), newest as the tie-break */
export function byTeacherOrder(a: LearningMedia, b: LearningMedia): number {
  return Number(b.featured) - Number(a.featured) || a.sortOrder - b.sortOrder || (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt)
}

export function byNewest(a: LearningMedia, b: LearningMedia): number {
  return (b.publishedAt ?? b.createdAt).localeCompare(a.publishedAt ?? a.createdAt) || a.title.localeCompare(b.title, 'th')
}

/** up to `limit` other items sharing a subject first, then the same category */
export function relatedMedia<T extends LearningMedia>(item: LearningMedia, all: T[], limit = 4): T[] {
  const subjects = new Set(item.subjects.map((s) => s.id))
  const score = (m: LearningMedia) => (m.subjects.some((s) => subjects.has(s.id)) ? 2 : 0) + (m.category === item.category ? 1 : 0)
  return all
    .filter((m) => m.id !== item.id && score(m) > 0)
    .sort((a, b) => score(b) - score(a) || byNewest(a, b))
    .slice(0, limit)
}

/** subjects present across the items, for the subject filter (by name) */
export function subjectOptions(items: LearningMedia[]): MediaSubjectRef[] {
  const map = new Map<string, MediaSubjectRef>()
  for (const m of items) for (const s of m.subjects) if (!map.has(s.id)) map.set(s.id, s)
  return [...map.values()].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'th'))
}

/** most recently opened first, only items still visible */
export function recentlyOpened<T extends LearningMedia>(items: T[], views: Map<string, MediaView>, limit = 6): T[] {
  return items
    .filter((m) => views.has(m.id))
    .sort((a, b) => views.get(b.id)!.lastOpenedAt.localeCompare(views.get(a.id)!.lastOpenedAt))
    .slice(0, limit)
}
