import { getSupabaseClient } from '@/lib/supabase'

/**
 * Permanent delete of an exam (migration 0057). The server decides everything: who owns the exam,
 * what blocks the delete (a score publication, a score saved to the gradebook), which records go and
 * which files belong to the exam. The browser only deletes the files the server listed — and the
 * storage policies let a teacher delete only inside their own folder — then asks the server to count
 * what is left. Nothing here touches sgs_scores, assignment_submissions or a student.
 */

const BUCKET = { scans: 'exam-scans', assets: 'exam-assets' } as const

export type DeletionCountKey =
  | 'classrooms' | 'sections' | 'answer_sheets' | 'written_docs' | 'written_doc_versions' | 'written_sheets'
  | 'answer_keys' | 'answer_key_versions' | 'answer_key_items' | 'scan_batches' | 'scan_results' | 'scan_review_log'
  | 'written_scores' | 'written_gradings' | 'written_score_log' | 'score_reviews' | 'score_review_log'
  | 'gradebook_attempts' | 'audit_log'

export interface DeletionBlocker { code: 'published' | 'gradebook' | string; count: number; message: string }

export interface ExamDeletionPreview {
  exam: { id: string; title: string; status: string }
  counts: Record<DeletionCountKey, number>
  files: { scans: number; scanBytes: number; assets: number; assetBytes: number }
  kept: { gradebookColumns: number; sharedDocs: number }
  blockers: DeletionBlocker[]
  canDelete: boolean
}

export interface ExamDeletionResult {
  deletionId: string
  title: string
  repeated: boolean
  /** files the server listed for this exam */
  expected: number
  /** files still stored after the browser deleted them (empty when everything went) */
  left: LeftFile[]
}

export const CONFIRM_WORD = 'DELETE'

/** the confirmation the server accepts: the exam's title (spaces at the ends ignored) or DELETE */
export const confirmMatches = (typed: string, title: string) => typed.trim() === CONFIRM_WORD || (typed.trim() !== '' && typed.trim() === title.trim())

/** 0057 not installed: the function is unknown to the API */
const notInstalled = (e: { code?: string; message?: string }) => e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(e.message ?? '')

export async function previewExamDeletion(examId: string): Promise<ExamDeletionPreview> {
  const { data, error } = await getSupabaseClient().rpc('exam_deletion_preview', { p_exam_id: examId })
  if (error && notInstalled(error)) throw new Error('ระบบลบถาวรยังไม่ได้ติดตั้งในฐานข้อมูล ผู้ดูแลระบบต้องรัน Migration 0057 ก่อน (เก็บถาวรยังใช้ได้ตามปกติ)')
  if (error) throw error
  const d = data as {
    exam: { id: string; title: string; status: string }
    counts: Record<DeletionCountKey, number>
    files: { scans: number; scan_bytes: number; assets: number; asset_bytes: number }
    kept: { gradebook_columns: number; shared_docs: number }
    blockers: DeletionBlocker[]
    can_delete: boolean
  }
  return {
    exam: d.exam,
    counts: Object.fromEntries(Object.entries(d.counts).map(([k, v]) => [k, Number(v)])) as Record<DeletionCountKey, number>,
    files: { scans: Number(d.files.scans), scanBytes: Number(d.files.scan_bytes), assets: Number(d.files.assets), assetBytes: Number(d.files.asset_bytes) },
    kept: { gradebookColumns: Number(d.kept.gradebook_columns), sharedDocs: Number(d.kept.shared_docs) },
    blockers: d.blockers ?? [],
    canDelete: Boolean(d.can_delete),
  }
}

async function removeFiles(bucket: string, paths: string[]): Promise<void> {
  const db = getSupabaseClient()
  for (let i = 0; i < paths.length; i += 100) {
    // a failed chunk is not fatal: the server counts what is left afterwards and the teacher can retry
    await db.storage.from(bucket).remove(paths.slice(i, i + 100)).catch(() => undefined)
  }
}

export interface LeftFile { bucket: string; name: string }

async function checkFiles(deletionId: string): Promise<{ expected: number; left: LeftFile[] }> {
  const { data, error } = await getSupabaseClient().rpc('exam_deletion_check_files', { p_deletion_id: deletionId })
  if (error) throw error
  const d = data as { expected: number; left: LeftFile[] }
  return { expected: Number(d.expected), left: d.left ?? [] }
}

/** deletes the exam's records in one transaction on the server, then its files, then checks what is left */
export async function deleteExamPermanently(examId: string, confirm: string): Promise<ExamDeletionResult> {
  const { data, error } = await getSupabaseClient().rpc('delete_exam_permanently', { p_exam_id: examId, p_confirm: confirm })
  if (error) throw error
  const d = data as { deletion_id: string; title: string; repeated: boolean; files: { scans: string[]; assets: string[] } }
  await removeFiles(BUCKET.scans, d.files.scans ?? [])
  await removeFiles(BUCKET.assets, d.files.assets ?? [])
  const after = await checkFiles(d.deletion_id)
  return { deletionId: d.deletion_id, title: d.title, repeated: Boolean(d.repeated), expected: after.expected, left: after.left }
}

/** tries again to delete the files a previous delete left behind (only files the server lists for it) */
export async function retryDeletionFiles(deletionId: string): Promise<{ expected: number; left: LeftFile[] }> {
  const before = await checkFiles(deletionId)
  for (const bucket of [BUCKET.scans, BUCKET.assets]) await removeFiles(bucket, before.left.filter((f) => f.bucket === bucket).map((f) => f.name))
  return checkFiles(deletionId)
}
