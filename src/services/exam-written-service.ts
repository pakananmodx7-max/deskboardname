import { getSupabaseClient } from '@/lib/supabase'
import type { Region } from '@/features/exam-studio/written/layout'
import { normalizeDoc, serializeDoc, type QuestionMapEntry, type WrittenDoc } from '@/features/exam-studio/written/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Written-exam documents (migration 0049). Reads go through RLS (owner only); writes go through
 * save_exam_written_doc / publish_exam_written_doc / set_exam_written_doc_status /
 * issue_exam_written_sheets. Pictures live in the private bucket `exam-assets`, in the teacher's
 * own folder. When 0049 is not installed, reads return `installed: false`. Nothing touches a score.
 */
export const ASSET_BUCKET = 'exam-assets'
export const ASSET_MAX_BYTES = 2 * 1024 * 1024

export interface WrittenVersionInfo { id: string; version: number; checksum: string; pageCount: number; createdAt: string; sheetCount: number }
export interface WrittenDocSummary {
  id: string
  name: string
  kind: 'exam' | 'answer'
  examId: string | null
  isTemplate: boolean
  status: 'active' | 'archived'
  updatedAt: string
  draftChecksum: string
  /** newest first */
  versions: WrittenVersionInfo[]
}
export interface WrittenDocFull extends WrittenDocSummary { doc: WrittenDoc; draftUpdatedAt: string }

interface VersionRow { id: string; version: number; checksum: string; page_count: number; created_at: string }
interface DocRow { id: string; name: string; doc_kind: 'exam' | 'answer'; exam_id: string | null; is_template: boolean; status: 'active' | 'archived'; updated_at: string; draft_checksum: string; exam_written_doc_versions: VersionRow[] | null }
const LIST = 'id, name, doc_kind, exam_id, is_template, status, updated_at, draft_checksum, exam_written_doc_versions(id, version, checksum, page_count, created_at)'

async function sheetCounts(versionIds: string[]): Promise<Map<string, number>> {
  const used = new Map<string, number>()
  if (!versionIds.length) return used
  const res = await getSupabaseClient().from('exam_written_sheets').select('doc_version_id').in('doc_version_id', versionIds).limit(20000)
  if (res.error) throw res.error
  for (const s of res.data as { doc_version_id: string }[]) used.set(s.doc_version_id, (used.get(s.doc_version_id) ?? 0) + 1)
  return used
}
const summary = (r: DocRow, used: Map<string, number>): WrittenDocSummary => ({
  id: r.id, name: r.name, kind: r.doc_kind, examId: r.exam_id, isTemplate: r.is_template, status: r.status, updatedAt: r.updated_at, draftChecksum: r.draft_checksum,
  versions: (r.exam_written_doc_versions ?? []).map((v) => ({ id: v.id, version: v.version, checksum: v.checksum, pageCount: v.page_count, createdAt: v.created_at, sheetCount: used.get(v.id) ?? 0 })).sort((a, b) => b.version - a.version),
})

export async function listWrittenDocs(): Promise<{ installed: boolean; items: WrittenDocSummary[] }> {
  const res = await getSupabaseClient().from('exam_written_docs').select(LIST).order('updated_at', { ascending: false }).limit(500)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [] }
    throw res.error
  }
  const rows = res.data as unknown as DocRow[]
  const used = await sheetCounts(rows.flatMap((r) => (r.exam_written_doc_versions ?? []).map((v) => v.id)))
  return { installed: true, items: rows.map((r) => summary(r, used)) }
}

export async function getWrittenDoc(docId: string): Promise<WrittenDocFull | null> {
  const res = await getSupabaseClient().from('exam_written_docs').select(`${LIST}, draft, draft_updated_at`).eq('id', docId).maybeSingle()
  if (res.error) throw res.error
  if (!res.data) return null
  const row = res.data as unknown as DocRow & { draft: string; draft_updated_at: string }
  const used = await sheetCounts((row.exam_written_doc_versions ?? []).map((v) => v.id))
  let parsed: unknown = null
  try { parsed = JSON.parse(row.draft) } catch { parsed = null }
  return { ...summary(row, used), doc: normalizeDoc(parsed), draftUpdatedAt: row.draft_updated_at }
}

export interface SavedDraft { docId: string; draftUpdatedAt: string; checksum: string }
/** `conflict` is true when another window saved this document after `base` */
export class DraftConflictError extends Error {}

export async function saveWrittenDoc(input: { docId: string | null; examId: string | null; name: string; isTemplate: boolean; doc: WrittenDoc; base?: string | null }): Promise<SavedDraft> {
  const res = await getSupabaseClient().rpc('save_exam_written_doc', {
    p_doc_id: input.docId, p_exam_id: input.examId, p_name: input.name, p_is_template: input.isTemplate, p_content: serializeDoc(input.doc), p_base_updated_at: input.base ?? null,
  })
  if (res.error) {
    if (res.error.code === 'P0002') throw new DraftConflictError(res.error.message)
    throw res.error
  }
  const d = res.data as { doc_id: string; draft_updated_at: string; checksum: string }
  return { docId: d.doc_id, draftUpdatedAt: d.draft_updated_at, checksum: d.checksum }
}

export interface PublishedVersion { versionId: string; version: number; newVersion: boolean; checksum: string }
export async function publishWrittenDoc(docId: string, questionMap: QuestionMapEntry[], regions: Region[], pageCount: number): Promise<PublishedVersion> {
  const res = await getSupabaseClient().rpc('publish_exam_written_doc', { p_doc_id: docId, p_question_map: questionMap, p_layout_map: regions, p_page_count: pageCount })
  if (res.error) throw res.error
  const d = res.data as { version_id: string; version: number; new_version: boolean; checksum: string }
  return { versionId: d.version_id, version: d.version, newVersion: d.new_version, checksum: d.checksum }
}

/** the frozen content of a version — papers are always drawn from this, never from the draft */
export async function getWrittenVersionContent(versionId: string): Promise<WrittenDoc> {
  const res = await getSupabaseClient().from('exam_written_doc_versions').select('content').eq('id', versionId).single()
  if (res.error) throw res.error
  return normalizeDoc(JSON.parse((res.data as { content: string }).content))
}

export async function setWrittenDocStatus(docId: string, status: 'active' | 'archived'): Promise<void> {
  const res = await getSupabaseClient().rpc('set_exam_written_doc_status', { p_doc_id: docId, p_status: status })
  if (res.error) throw res.error
}

export interface IssuedWrittenSheet { sheetId: string; code: string; kind: 'personalized' | 'generic'; classroomId: string | null; studentId: string | null; reused: boolean }
export async function issueWrittenSheets(input: { examId: string; versionId: string; kind: 'personalized' | 'generic'; classroomIds?: string[]; studentIds?: string[] | null; reissue?: boolean }): Promise<IssuedWrittenSheet[]> {
  const res = await getSupabaseClient().rpc('issue_exam_written_sheets', {
    p_exam_id: input.examId, p_version_id: input.versionId, p_kind: input.kind, p_classroom_ids: input.classroomIds ?? null, p_student_ids: input.studentIds ?? null, p_reissue: input.reissue ?? false,
  })
  if (res.error) throw res.error
  return (res.data as { sheet_id: string; code: string; kind: 'personalized' | 'generic'; classroom_id: string | null; student_id: string | null; reused: boolean }[])
    .map((r) => ({ sheetId: r.sheet_id, code: r.code, kind: r.kind, classroomId: r.classroom_id, studentId: r.student_id, reused: r.reused }))
}

/** the papers of this document that are still valid (and how many were cancelled) */
export interface WrittenSheetSummary { active: { kind: 'personalized' | 'generic'; versionId: string; studentId: string | null }[]; voided: number }
export async function getWrittenSheetSummary(docId: string): Promise<WrittenSheetSummary> {
  const res = await getSupabaseClient().from('exam_written_sheets').select('kind, status, doc_version_id, student_id').eq('doc_id', docId).limit(20000)
  if (res.error) throw res.error
  const rows = res.data as { kind: 'personalized' | 'generic'; status: string; doc_version_id: string; student_id: string | null }[]
  const live = rows.filter((r) => r.status === 'active')
  return { active: live.map((r) => ({ kind: r.kind, versionId: r.doc_version_id, studentId: r.student_id })), voided: rows.length - live.length }
}

// ── pictures ─────────────────────────────────────────────────────────
/** PNG or JPEG, by the file's own first bytes (not by its name), up to 2 MB */
export function sniffImage(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  return null
}

export async function uploadExamAsset(docId: string, file: File): Promise<{ path: string; type: 'png' | 'jpg'; bytes: Uint8Array }> {
  if (file.size > ASSET_MAX_BYTES) throw new Error('ไฟล์รูปภาพใหญ่เกิน 2 MB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniffImage(bytes)
  if (!type) throw new Error('รองรับเฉพาะไฟล์รูปภาพ PNG หรือ JPG')
  const db = getSupabaseClient()
  const { data } = await db.auth.getUser()
  if (!data.user) throw new Error('กรุณาเข้าสู่ระบบ')
  const path = `${data.user.id}/${docId}/${crypto.randomUUID()}.${type}`
  const { error } = await db.storage.from(ASSET_BUCKET).upload(path, new Blob([bytes as BlobPart], { type: type === 'png' ? 'image/png' : 'image/jpeg' }), { contentType: type === 'png' ? 'image/png' : 'image/jpeg', upsert: false })
  if (error) throw error
  return { path, type, bytes }
}

export async function downloadExamAsset(path: string): Promise<{ type: 'png' | 'jpg'; bytes: Uint8Array } | null> {
  const { data, error } = await getSupabaseClient().storage.from(ASSET_BUCKET).download(path)
  if (error || !data) return null
  const bytes = new Uint8Array(await data.arrayBuffer())
  const type = sniffImage(bytes)
  return type ? { type, bytes } : null
}
