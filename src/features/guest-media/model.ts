/**
 * Guest Media Library (0060) — คลังสื่อแบบเยี่ยมชม. A student opens one subject's learning media
 * without signing in: they pick the subject (with its grade), then type only their student number
 * (เลขประจำตัว). No password and no email. The database checks the number against active student
 * records and returns only that subject's published media — never any student data.
 *
 * Pure model, no network: the subject list, how a typed number is cleaned (leading zeros kept),
 * the Thai error texts and the teacher's own course sites shown on top of each library.
 */

import { normalizeMediaUrl, type MediaCategory } from '@/features/media/model'

export interface GuestTrack {
  code: string
  subjectName: string
  gradeLabel: string
}

/**
 * The subjects as 0060 seeds them. Used before the database answers (and in demo mode); the
 * database list wins when it is available, so a grade can be changed there without a release.
 */
export const DEFAULT_GUEST_TRACKS: readonly GuestTrack[] = [
  { code: 'thai_history_m1', subjectName: 'ประวัติศาสตร์ไทย', gradeLabel: 'ม.1' },
  { code: 'world_history_m6', subjectName: 'ประวัติศาสตร์สากล', gradeLabel: 'ม.6' },
  { code: 'social_m2', subjectName: 'สังคมศึกษา', gradeLabel: 'ม.2' },
  { code: 'social_m5', subjectName: 'สังคมศึกษา', gradeLabel: 'ม.5' },
]

export const trackLabel = (t: Pick<GuestTrack, 'subjectName' | 'gradeLabel'>) => `${t.subjectName} ${t.gradeLabel}`

export const MAX_STUDENT_NUMBER_LENGTH = 15

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'

/**
 * A typed student number, cleaned the same way the database reads it: Thai digits become 0–9,
 * spaces and dashes are dropped, and leading zeros are KEPT ('01234' stays '01234' — it is a
 * different number from '1234'). Returns null when anything other than digits is left.
 */
export function normalizeStudentNumber(raw: string): string | null {
  const text = [...raw.trim()]
    .map((ch) => {
      const i = THAI_DIGITS.indexOf(ch)
      return i >= 0 ? String(i) : ch
    })
    .join('')
    .replace(/[\s-]/g, '')
  if (!text || text.length > MAX_STUDENT_NUMBER_LENGTH || !/^[0-9]+$/.test(text)) return null
  return text
}

/** what the input box keeps while typing: digits only (Thai digits converted), leading zeros kept */
export function studentNumberInput(raw: string): string {
  return [...raw]
    .map((ch) => {
      const i = THAI_DIGITS.indexOf(ch)
      return i >= 0 ? String(i) : ch
    })
    .filter((ch) => ch >= '0' && ch <= '9')
    .join('')
    .slice(0, MAX_STUDENT_NUMBER_LENGTH)
}

export type GuestLibraryError = 'bad_track' | 'bad_number' | 'not_found' | 'rate_limited' | 'not_installed'

export const GUEST_ERROR_TEXT: Record<GuestLibraryError, string> = {
  bad_track: 'ไม่พบรายวิชานี้ กรุณาเลือกรายวิชาใหม่',
  bad_number: 'กรุณาใส่เลขประจำตัวเป็นตัวเลขเท่านั้น (ใส่เลข 0 ข้างหน้าด้วย ถ้ามี)',
  not_found: 'ไม่พบเลขประจำตัวนี้ในระบบ ตรวจดูอีกครั้ง (อย่าลืมเลข 0 ข้างหน้า)',
  rate_limited: 'ลองผิดหลายครั้งเกินไป กรุณารอประมาณ 15 นาทีแล้วลองใหม่',
  not_installed: 'คลังสื่อแบบเยี่ยมชมยังไม่เปิดใช้งาน กรุณาแจ้งครูผู้สอน',
}

export interface GuestMediaItem {
  id: string
  title: string
  description: string | null
  howToUse: string | null
  category: MediaCategory
  url: string
  featured: boolean
  publisherName: string | null
}

/**
 * Fixed course sites shown first in a subject's library (static, https only). Empty: the teacher
 * chooses every item in the media manager ("จัดการสื่อการเรียนรู้" → คลังสื่อแบบเยี่ยมชม).
 */
export const COURSE_SITES: Readonly<Record<string, readonly GuestMediaItem[]>> = {}

/** course sites first, then the database items; drops anything whose link is not plain https and repeats */
export function mergeGuestItems(trackCode: string, items: readonly GuestMediaItem[]): GuestMediaItem[] {
  const out: GuestMediaItem[] = []
  const seen = new Set<string>()
  for (const item of [...(COURSE_SITES[trackCode] ?? []), ...items]) {
    const url = normalizeMediaUrl(item.url)
    if ('error' in url) continue
    const key = url.url.replace(/\/+$/, '')
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ ...item, url: url.url })
  }
  return out
}

/** the address students see; the vercel.app address serves the same app */
export const CANONICAL_ORIGIN = 'https://www.krunameclass.com'
const OWN_HOSTS: ReadonlySet<string> = new Set(['deskboardname.vercel.app', 'krunameclass.com', 'www.krunameclass.com'])

/** a course site hosted in this app (/sites/…) always opens on the school domain; any other link is unchanged */
export function siteOpenUrl(url: string): string {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return url
  }
  if (u.protocol !== 'https:' || !OWN_HOSTS.has(u.host) || !u.pathname.startsWith('/sites/')) return url
  return `${CANONICAL_ORIGIN}${u.pathname}${u.search}${u.hash}`
}

/** course sites that are now chapters inside another one: part → the site that holds the front page */
export const SITE_PARTS: Readonly<Record<string, string>> = { 'reformation-m6': 'exploration-m6' }

function siteDir(url: string): string | null {
  const m = /^https:\/\/www\.krunameclass\.com\/sites\/([^/]+)\//.exec(siteOpenUrl(url))
  return m ? m[1] : null
}

/** drops a site that is part of another site in the same list; the main site already contains its chapters */
export function withoutSiteParts<T extends Pick<GuestMediaItem, 'url'>>(items: readonly T[]): T[] {
  const dirs = new Set(items.map((i) => siteDir(i.url)))
  return items.filter((i) => {
    const main = SITE_PARTS[siteDir(i.url) ?? '']
    return !main || !dirs.has(main)
  })
}

/** a subject with exactly one medium opens it straight away, without the card page in between */
export function directOpenUrl(items: readonly Pick<GuestMediaItem, 'url'>[]): string | null {
  return items.length === 1 ? siteOpenUrl(items[0].url) : null
}
