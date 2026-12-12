import { getSupabaseClient } from '@/lib/supabase'
import type { ScanProfile } from '@/features/exam-studio/scan/profiles'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Scan batches and private scan results (migration 0051). Reads go through RLS (the exam's owner
 * only); writes go through start_exam_scan_batch / save_exam_scan_result / finish_exam_scan_batch.
 * The server — not the browser — decides whose sheet a code is, which answer key applies and what
 * the preliminary score is. Nothing here writes a gradebook score or a notification, and nothing
 * is reachable from a student account.
 */
export const SCAN_BUCKET = 'exam-scans'
export const ENGINE_VERSION = 'classn-omr-reader/1'

export interface ScanContext {
  /** sheet code → template version id, for every sheet ever issued for the exam */
  codes: Record<string, string>
  /** template version id → stored geometry text */
  geometries: Record<string, string>
  activeSheets: number
}

export async function getScanContext(examId: string): Promise<ScanContext> {
  const db = getSupabaseClient()
  const sheets = await db.from('exam_sheets').select('code, template_version_id, status').eq('exam_id', examId).limit(5000)
  if (sheets.error) throw sheets.error
  const rows = sheets.data as { code: string; template_version_id: string; status: string }[]
  const ids = [...new Set(rows.map((r) => r.template_version_id))]
  const geometries: Record<string, string> = {}
  if (ids.length) {
    const v = await db.from('exam_sheet_template_versions').select('id, geometry').in('id', ids)
    if (v.error) throw v.error
    for (const r of v.data as { id: string; geometry: string }[]) geometries[r.id] = r.geometry
  }
  return { codes: Object.fromEntries(rows.map((r) => [r.code, r.template_version_id])), geometries, activeSheets: rows.filter((r) => r.status === 'active').length }
}

export async function startScanBatch(examId: string, profile: ScanProfile): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('start_exam_scan_batch', { p_exam_id: examId, p_ink: profile.ink, p_source: profile.source, p_profile: profile, p_engine: ENGINE_VERSION })
  if (error) throw error
  return data as string
}

export async function finishScanBatch(batchId: string, cancelled = false): Promise<void> {
  const { error } = await getSupabaseClient().rpc('finish_exam_scan_batch', { p_batch_id: batchId, p_cancelled: cancelled })
  if (error) throw error
}

export type ScanStatus = 'read' | 'needs_review' | 'unreadable'
export interface ScanSaved { id: string; status: ScanStatus; problem: string | null; reviewCount: number; preliminaryScore: number | null }
export interface ScanPayload {
  source_name: string; source_page: number; image_path: string | null
  code: string | null; page: number | null; read_set: string | null; problem: string | null
  raw: unknown; answers: Record<string, number>
}

export async function saveScanResult(batchId: string, payload: ScanPayload): Promise<ScanSaved> {
  const { data, error } = await getSupabaseClient().rpc('save_exam_scan_result', { p_batch_id: batchId, p_result: payload })
  if (error) throw error
  const d = data as { id: string; status: ScanStatus; problem: string | null; review_count: number; preliminary_score: number | null }
  return { id: d.id, status: d.status, problem: d.problem, reviewCount: d.review_count, preliminaryScore: d.preliminary_score === null ? null : Number(d.preliminary_score) }
}

/** stores one straightened sheet (or page) picture in the caller's own folder of the private bucket */
export async function uploadScanImage(examId: string, batchId: string, name: string, blob: Blob): Promise<string> {
  const db = getSupabaseClient()
  const user = (await db.auth.getUser()).data.user
  if (!user) throw new Error('ต้องเข้าสู่ระบบก่อน')
  const path = `${user.id}/${examId}/${batchId}/${name}`
  const { error } = await db.storage.from(SCAN_BUCKET).upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

export async function scanImageUrl(path: string): Promise<string> {
  const { data, error } = await getSupabaseClient().storage.from(SCAN_BUCKET).createSignedUrl(path, 300)
  if (error) throw error
  return data.signedUrl
}

export interface ScanResultRow {
  id: string; batchId: string; sourceName: string; sourcePage: number; imagePath: string | null
  studentId: string | null; studentName: string | null; studentNumber: number | null; classroomName: string | null
  sheetCode: string | null; setLabel: string | null; status: ScanStatus; problem: string | null
  reviewCount: number; preliminaryScore: number | null; sectionMax: number | null; noSheetStage: string | null; createdAt: string
  /** the geometry check stored with the reading (absent on readings made before the check existed) */
  geometry: { verdict: string; maxMm: number | null } | null
}

const COLUMNS = 'id, batch_id, source_name, source_page, image_path, student_id, classroom_id, sheet_code, set_label, status, problem, review_count, preliminary_score, score_detail, no_sheet_stage:raw->>no_sheet_stage, geo_verdict:raw->geometry->>verdict, geo_max:raw->geometry->>maxMm, created_at'

export async function listScanResults(examId: string): Promise<{ installed: boolean; items: ScanResultRow[] }> {
  const db = getSupabaseClient()
  const res = await db.from('exam_scan_results').select(COLUMNS).eq('exam_id', examId).order('created_at', { ascending: false }).limit(3000)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [] }
    throw res.error
  }
  type Row = { id: string; batch_id: string; source_name: string; source_page: number; image_path: string | null; student_id: string | null; classroom_id: string | null; sheet_code: string | null; set_label: string | null; status: ScanStatus; problem: string | null; review_count: number; preliminary_score: number | null; score_detail: { section_max_score?: number } | null; no_sheet_stage: string | null; geo_verdict: string | null; geo_max: string | null; created_at: string }
  const rows = res.data as unknown as Row[]
  const studentIds = [...new Set(rows.flatMap((r) => (r.student_id ? [r.student_id] : [])))]
  const roomIds = [...new Set(rows.flatMap((r) => (r.classroom_id ? [r.classroom_id] : [])))]
  const students = new Map<string, { name: string; number: number | null }>()
  const rooms = new Map<string, string>()
  if (studentIds.length) {
    const s = await db.from('students').select('id, first_name, last_name, number').in('id', studentIds)
    if (s.error) throw s.error
    for (const x of s.data as { id: string; first_name: string; last_name: string; number: number | null }[]) students.set(x.id, { name: `${x.first_name} ${x.last_name}`.trim(), number: x.number })
  }
  if (roomIds.length) {
    const c = await db.from('classrooms').select('id, name').in('id', roomIds)
    if (c.error) throw c.error
    for (const x of c.data as { id: string; name: string }[]) rooms.set(x.id, x.name)
  }
  return {
    installed: true,
    items: rows.map((r) => ({
      id: r.id, batchId: r.batch_id, sourceName: r.source_name, sourcePage: r.source_page, imagePath: r.image_path,
      studentId: r.student_id, studentName: r.student_id ? students.get(r.student_id)?.name ?? null : null, studentNumber: r.student_id ? students.get(r.student_id)?.number ?? null : null,
      classroomName: r.classroom_id ? rooms.get(r.classroom_id) ?? null : null, sheetCode: r.sheet_code, setLabel: r.set_label, status: r.status, problem: r.problem,
      reviewCount: r.review_count, preliminaryScore: r.preliminary_score === null ? null : Number(r.preliminary_score),
      sectionMax: r.score_detail?.section_max_score === undefined ? null : Number(r.score_detail.section_max_score), noSheetStage: r.no_sheet_stage ?? null, createdAt: r.created_at,
      geometry: r.geo_verdict ? { verdict: r.geo_verdict, maxMm: r.geo_max === null || r.geo_max === undefined ? null : Number(r.geo_max) } : null,
    })),
  }
}
