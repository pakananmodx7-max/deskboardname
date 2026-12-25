import { DEMO_STUDENTS } from '@/demo/students'
import {
  DEFAULT_GUEST_TRACKS, mergeGuestItems, normalizeStudentNumber,
  type GuestLibraryError, type GuestMediaItem, type GuestTrack,
} from '@/features/guest-media/model'
import type { MediaCategory } from '@/features/media/model'
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Guest Media Library (0060). Runs WITHOUT a session: the visitor's browser uses the public key and
 * may call only the two guest functions (guest_media_tracks, guest_media_library). The student
 * number is checked in the database; nothing about a student comes back except "the number exists".
 * The number is never stored in the browser, never put in the URL and never sent to a media site.
 * In demo mode (no Supabase) the demo roster's numbers work, with sample media.
 */

const notInstalled = (e: { code?: string; message?: string }) =>
  e.code === 'PGRST202' || e.code === '42883' || /could not find the function|function .* does not exist/i.test(e.message ?? '')

/** the subjects a visitor can pick (the database list, or the 0060 defaults while it is not there) */
export async function getGuestTracks(): Promise<GuestTrack[]> {
  if (!isSupabaseConfigured) return [...DEFAULT_GUEST_TRACKS]
  const { data, error } = await getSupabaseClient().rpc('guest_media_tracks')
  if (error) {
    if (notInstalled(error)) return [...DEFAULT_GUEST_TRACKS]
    throw error
  }
  const rows = (data ?? []) as { code: string; subject_name: string; grade_label: string }[]
  return rows.map((r) => ({ code: r.code, subjectName: r.subject_name, gradeLabel: r.grade_label }))
}

export type GuestLibraryResult =
  | { ok: true; items: GuestMediaItem[] }
  | { ok: false; error: GuestLibraryError }

interface LibraryRow {
  id: string
  title: string
  description: string | null
  how_to_use: string | null
  category: MediaCategory
  url: string
  featured: boolean
  publisher_name: string | null
}

/** one subject's library for a typed student number */
export async function openGuestLibrary(trackCode: string, rawNumber: string): Promise<GuestLibraryResult> {
  const number = normalizeStudentNumber(rawNumber)
  if (!number) return { ok: false, error: 'bad_number' }

  if (!isSupabaseConfigured) {
    if (!DEMO_STUDENTS.some((s) => s.studentCode === number)) return { ok: false, error: 'not_found' }
    return { ok: true, items: mergeGuestItems(trackCode, DEMO_ITEMS[trackCode] ?? []) }
  }

  const { data, error } = await getSupabaseClient().rpc('guest_media_library', { p_track: trackCode, p_student_number: number })
  if (error) {
    if (notInstalled(error)) return { ok: false, error: 'not_installed' }
    throw error
  }
  const res = data as { ok: boolean; error?: GuestLibraryError; items?: LibraryRow[] } | null
  if (!res?.ok) return { ok: false, error: res?.error ?? 'not_found' }
  const items = (res.items ?? []).map((r): GuestMediaItem => ({
    id: r.id,
    title: r.title,
    description: r.description,
    howToUse: r.how_to_use,
    category: r.category,
    url: r.url,
    featured: r.featured,
    publisherName: r.publisher_name,
  }))
  return { ok: true, items: mergeGuestItems(trackCode, items) }
}

// ==================================================
// Teacher side: which guest libraries one of their items appears in (RLS: owner only)
// ==================================================

export async function getMediaGuestTracks(mediaId: string): Promise<{ installed: boolean; codes: string[] }> {
  const { data, error } = await getSupabaseClient().from('learning_media_guest_tracks').select('track_code').eq('media_id', mediaId)
  if (error) {
    if (isOptionalTableMissingError(error)) return { installed: false, codes: [] }
    throw error
  }
  return { installed: true, codes: (data as { track_code: string }[]).map((r) => r.track_code) }
}

/** whether 0060 is installed, for the editor (true/false; never throws for a missing table) */
export async function isGuestLibraryInstalled(): Promise<boolean> {
  const { error } = await getSupabaseClient().from('learning_media_guest_tracks').select('track_code').limit(1)
  if (!error) return true
  if (isOptionalTableMissingError(error)) return false
  throw error
}

export async function setMediaGuestTracks(mediaId: string, wanted: string[]): Promise<void> {
  const supabase = getSupabaseClient()
  const current = await getMediaGuestTracks(mediaId)
  if (!current.installed) return
  const have = new Set(current.codes)
  const want = new Set(wanted)
  const remove = [...have].filter((x) => !want.has(x))
  const add = [...want].filter((x) => !have.has(x))
  if (remove.length) {
    const r = await supabase.from('learning_media_guest_tracks').delete().eq('media_id', mediaId).in('track_code', remove)
    if (r.error) throw r.error
  }
  if (add.length) {
    const r = await supabase.from('learning_media_guest_tracks').insert(add.map((track_code) => ({ media_id: mediaId, track_code })))
    if (r.error) throw r.error
  }
}

// ==================================================
// Demo mode samples (no Supabase)
// ==================================================

const demo = (id: string, title: string, category: MediaCategory, url: string, description: string): GuestMediaItem =>
  ({ id, title, description, howToUse: null, category, url, featured: false, publisherName: 'ครูเนม' })

const DEMO_ITEMS: Record<string, GuestMediaItem[]> = {
  thai_history_m1: [
    demo('demo-th-1', 'เกมทบทวนอาณาจักรสุโขทัย', 'quiz_game', 'https://wordwall.net/', 'ทบทวนพ่อขุนรามคำแหงและศิลาจารึกแบบเกมจับคู่'),
  ],
  world_history_m6: [
    demo('demo-wh-1', 'ยุคแห่งการสำรวจทางทะเล', 'virtual_museum', 'https://www.geogebra.org/', 'ตามรอยนักเดินเรือคนสำคัญ 9 บท พร้อมแบบทดสอบท้ายบท'),
  ],
  social_m2: [
    demo('demo-s2-1', 'เกมเศรษฐกิจพอเพียง', 'educational_game', 'https://wordwall.net/', 'ฝึกตัดสินใจใช้เงินอย่างพอประมาณ มีเหตุผล และมีภูมิคุ้มกัน'),
  ],
  social_m5: [
    demo('demo-s5-1', 'แบบจำลองการเกิดแผ่นดินไหว', 'simulation', 'https://phet.colorado.edu/', 'ทดลองการเคลื่อนตัวของแผ่นเปลือกโลก'),
  ],
}
