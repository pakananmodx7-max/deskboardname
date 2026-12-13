import { getSupabaseClient } from '@/lib/supabase'
import type { ChoiceStyle } from '@/features/exam-studio/model'
import type { MarkedQuestion, RawQuestion, ReviewRow, ReviewState } from '@/features/exam-studio/review/model'
import { SCAN_BUCKET } from '@/services/exam-scan-service'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Reviewing scan results (migration 0052). Reads go through RLS (the exam's owner only). Every
 * change goes through a server function that checks ownership, records who did what and why, and
 * recomputes the reviewed score — the browser never sends a score. The machine's reading is not
 * writable from anywhere. Nothing here writes a gradebook score or a notification.
 */

export interface ScanBatch {
  id: string; examId: string; ink: 'pencil' | 'blue_pen'; source: 'scanner' | 'camera'; profile: unknown; status: 'open' | 'finished' | 'cancelled'
  createdAt: string; finishedAt: string | null
}
type BatchRow = { id: string; exam_id: string; ink: ScanBatch['ink']; source: ScanBatch['source']; profile: unknown; status: ScanBatch['status']; created_at: string; finished_at: string | null }
const toBatch = (b: BatchRow): ScanBatch => ({ id: b.id, examId: b.exam_id, ink: b.ink, source: b.source, profile: b.profile, status: b.status, createdAt: b.created_at, finishedAt: b.finished_at })
const BATCH = 'id, exam_id, ink, source, profile, status, created_at, finished_at'

export async function getScanBatch(batchId: string): Promise<{ installed: boolean; batch: ScanBatch | null }> {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return { installed: true, batch: null }
  const db = getSupabaseClient()
  const res = await db.from('exam_scan_batches').select(BATCH).eq('id', batchId).maybeSingle()
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, batch: null }
    throw res.error
  }
  // the review columns come with migration 0052
  const probe = await db.from('exam_scan_review_log').select('id').limit(1)
  if (probe.error) {
    if (isOptionalTableMissingError(probe.error)) return { installed: false, batch: null }
    throw probe.error
  }
  return { installed: true, batch: res.data ? toBatch(res.data as BatchRow) : null }
}

export interface BatchWithCounts extends ScanBatch { total: number; todo: number; confirmed: number; setAside: number }

/** the scan batches of an exam, newest first, with how far their review is */
export async function listScanBatches(examId: string): Promise<{ installed: boolean; items: BatchWithCounts[] }> {
  const db = getSupabaseClient()
  const [b, r] = await Promise.all([
    db.from('exam_scan_batches').select(BATCH).eq('exam_id', examId).order('created_at', { ascending: false }).limit(500),
    db.from('exam_scan_results').select('batch_id, review_state, issues').eq('exam_id', examId).limit(5000),
  ])
  for (const res of [b, r]) {
    if (res.error) {
      if (isOptionalTableMissingError(res.error) || /review_state|issues/.test(res.error.message)) return { installed: false, items: [] }
      throw res.error
    }
  }
  const rows = r.data as { batch_id: string; review_state: ReviewState; issues: string[] }[]
  return {
    installed: true,
    items: (b.data as BatchRow[]).map((x) => {
      const mine = rows.filter((q) => q.batch_id === x.id)
      return { ...toBatch(x), total: mine.length, todo: mine.filter((q) => q.review_state === 'pending' && q.issues.length > 0).length, confirmed: mine.filter((q) => q.review_state === 'confirmed').length, setAside: mine.filter((q) => q.review_state === 'set_aside').length }
    }),
  }
}

const LIST = 'id, batch_id, source_name, source_page, image_path, image_removed_at, status, problem, review_state, issues, open_count, resolved_student_id, resolved_classroom_id, resolved_set_label, manual_student_id, sheet_code, preliminary_score, reviewed_score, score_detail, corrected, reread_of, set_aside_reason, created_at, geo_verdict:raw->geometry->>verdict'
type ListRow = {
  id: string; batch_id: string; source_name: string; source_page: number; image_path: string | null; image_removed_at: string | null
  status: ReviewRow['status']; problem: string | null; review_state: ReviewState; issues: string[]; open_count: number
  resolved_student_id: string | null; resolved_classroom_id: string | null; resolved_set_label: string | null; manual_student_id: string | null
  sheet_code: string | null; preliminary_score: number | null; reviewed_score: number | null; score_detail: { section_max_score?: number } | null
  corrected: Record<string, number> | null; reread_of: string | null; set_aside_reason: string | null; created_at: string
  geo_verdict?: string | null
}
interface People { students: Map<string, { name: string; number: number | null; code: string | null }>; rooms: Map<string, string> }

async function peopleOf(studentIds: string[], roomIds: string[]): Promise<People> {
  const db = getSupabaseClient()
  const students: People['students'] = new Map(); const rooms: People['rooms'] = new Map()
  if (studentIds.length) {
    const s = await db.from('students').select('id, first_name, last_name, number, student_code').in('id', studentIds)
    if (s.error) throw s.error
    for (const x of s.data as { id: string; first_name: string; last_name: string; number: number | null; student_code: string | null }[]) students.set(x.id, { name: `${x.first_name} ${x.last_name}`.trim(), number: x.number, code: x.student_code })
  }
  if (roomIds.length) {
    const c = await db.from('classrooms').select('id, name').in('id', roomIds)
    if (c.error) throw c.error
    for (const x of c.data as { id: string; name: string }[]) rooms.set(x.id, x.name)
  }
  return { students, rooms }
}

const num = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v))
const toRow = (r: ListRow, p: People): ReviewRow => {
  const st = r.resolved_student_id ? p.students.get(r.resolved_student_id) : undefined
  return {
    id: r.id, batchId: r.batch_id, sourceName: r.source_name, sourcePage: r.source_page, imagePath: r.image_path, imageRemoved: r.image_removed_at !== null,
    status: r.status, problem: r.problem, reviewState: r.review_state, issues: r.issues ?? [], openCount: r.open_count,
    studentId: r.resolved_student_id, studentName: st?.name ?? null, studentNumber: st?.number ?? null, studentCode: st?.code ?? null,
    classroomId: r.resolved_classroom_id, classroomName: r.resolved_classroom_id ? p.rooms.get(r.resolved_classroom_id) ?? null : null,
    setLabel: r.resolved_set_label, sheetCode: r.sheet_code, manualIdentity: r.manual_student_id !== null,
    preliminaryScore: num(r.preliminary_score), reviewedScore: num(r.reviewed_score), sectionMax: num(r.score_detail?.section_max_score),
    corrections: r.corrected ? Object.keys(r.corrected).length : 0, rereadOf: r.reread_of, setAsideReason: r.set_aside_reason, createdAt: r.created_at,
    geometryVerdict: r.geo_verdict ?? null,
  }
}

/** results of one batch, or of the whole exam */
export async function listReviewResults(scope: { examId: string; batchId?: string }): Promise<ReviewRow[]> {
  const db = getSupabaseClient()
  let q = db.from('exam_scan_results').select(LIST).eq('exam_id', scope.examId)
  if (scope.batchId) q = q.eq('batch_id', scope.batchId)
  const res = await q.order('created_at', { ascending: true }).limit(5000)
  if (res.error) throw res.error
  const rows = res.data as unknown as ListRow[]
  const people = await peopleOf([...new Set(rows.flatMap((r) => (r.resolved_student_id ? [r.resolved_student_id] : [])))], [...new Set(rows.flatMap((r) => (r.resolved_classroom_id ? [r.resolved_classroom_id] : [])))])
  return rows.map((r) => toRow(r, people))
}

export interface ReviewLogEntry {
  id: number; resultId: string; action: string; question: number | null; original: unknown; previous: unknown; value: unknown
  reason: string | null; previousScore: number | null; newScore: number | null; actorName: string | null; createdAt: string
}
type LogRow = { id: number; result_id: string; action: string; question_index: number | null; original: unknown; previous: unknown; value: unknown; reason: string | null; previous_score: number | null; new_score: number | null; actor_id: string | null; created_at: string }

async function logOf(filter: { resultId?: string; examId?: string }, limit: number): Promise<ReviewLogEntry[]> {
  const db = getSupabaseClient()
  let q = db.from('exam_scan_review_log').select('id, result_id, action, question_index, original, previous, value, reason, previous_score, new_score, actor_id, created_at')
  q = filter.resultId ? q.eq('result_id', filter.resultId) : q.eq('exam_id', filter.examId!)
  const res = await q.order('id', { ascending: false }).limit(limit)
  if (res.error) throw res.error
  const rows = res.data as LogRow[]
  const ids = [...new Set(rows.flatMap((r) => (r.actor_id ? [r.actor_id] : [])))]
  const names = new Map<string, string>()
  if (ids.length) {
    const p = await db.from('profiles').select('id, display_name').in('id', ids)
    if (!p.error) for (const x of p.data as { id: string; display_name: string | null }[]) names.set(x.id, x.display_name ?? '')
  }
  return rows.map((r) => ({ id: r.id, resultId: r.result_id, action: r.action, question: r.question_index, original: r.original, previous: r.previous, value: r.value, reason: r.reason, previousScore: num(r.previous_score), newScore: num(r.new_score), actorName: r.actor_id ? names.get(r.actor_id) || 'คุณครู' : null, createdAt: r.created_at }))
}
export const listExamReviewLog = (examId: string) => logOf({ examId }, 500)

export interface ReviewDetail {
  row: ReviewRow
  /** the machine's record — shown, never written */
  raw: { quality?: { warnings?: string[]; brightness?: number; contrast?: number; sharpness?: number; pxPerMm?: number }; set?: { label: string | null; cls: string } | null; questions: RawQuestion[] }
  answers: Record<string, number>
  corrected: Record<string, number> | null
  marked: MarkedQuestion[] | null
  summary: { correct: number; wrong: number; blank: number; void: number; missing: number; keyVersion: number | null } | null
  qr: { studentId: string | null; setLabel: string | null; readSetLabel: string | null; sheetPage: number | null }
  sheet: { id: string; kind: 'personalized' | 'generic'; code: string } | null
  template: { id: string; version: number; geometry: string; questionCount: number; choiceCount: number; choiceStyle: ChoiceStyle; pages: number } | null
  key: { id: string; version: number; cancelPolicy: 'full_marks' | 'drop' | null; isActive: boolean } | null
  manualSheetId: string | null
  reviewedAt: string | null; exceptionReason: string | null; identifiedAt: string | null
  /** other scans of the same student or the same personal sheet */
  siblings: ReviewRow[]
  log: ReviewLogEntry[]
}

export async function getReviewDetail(resultId: string): Promise<ReviewDetail | null> {
  const db = getSupabaseClient()
  const res = await db.from('exam_scan_results')
    .select(`${LIST}, exam_id, raw, answers, reviewed_detail, student_id, set_label, read_set_label, sheet_page, sheet_id, manual_sheet_id, template_version_id, resolved_key_version_id, reviewed_at, exception_reason, identified_at`)
    .eq('id', resultId).maybeSingle()
  if (res.error) throw res.error
  if (!res.data) return null
  type Full = ListRow & {
    exam_id: string; raw: ReviewDetail['raw'] & Record<string, unknown>; answers: Record<string, number>
    reviewed_detail: null | { questions?: MarkedQuestion[]; correct: number; wrong: number; blank: number; void?: number; missing: number; key_version?: number }
    student_id: string | null; set_label: string | null; read_set_label: string | null; sheet_page: number | null; sheet_id: string | null; manual_sheet_id: string | null
    template_version_id: string | null; resolved_key_version_id: string | null; reviewed_at: string | null; exception_reason: string | null; identified_at: string | null
  }
  const r = res.data as unknown as Full
  const sheetId = r.manual_sheet_id ?? r.sheet_id
  const sheetRes = sheetId ? await db.from('exam_sheets').select('id, kind, code, template_version_id').eq('id', sheetId).maybeSingle() : null
  if (sheetRes?.error) throw sheetRes.error
  const sheet = (sheetRes?.data ?? null) as null | { id: string; kind: 'personalized' | 'generic'; code: string; template_version_id: string }
  const tplId = sheet?.template_version_id ?? r.template_version_id
  const [tpl, key, sib, log] = await Promise.all([
    tplId ? db.from('exam_sheet_template_versions').select('id, version, geometry, question_count, choice_count, choice_style').eq('id', tplId).maybeSingle() : null,
    r.resolved_key_version_id ? db.from('exam_answer_key_versions').select('id, key_id, version, cancel_policy').eq('id', r.resolved_key_version_id).maybeSingle() : null,
    // every other scan in this exam that could be the same paper or the same student
    db.from('exam_scan_results').select(LIST).eq('exam_id', r.exam_id).neq('id', r.id).neq('status', 'unreadable')
      .or([r.resolved_student_id ? `resolved_student_id.eq.${r.resolved_student_id}` : null, sheet?.kind === 'personalized' ? `sheet_id.eq.${sheet.id}` : null, sheet?.kind === 'personalized' ? `manual_sheet_id.eq.${sheet.id}` : null, `reread_of.eq.${r.id}`].filter(Boolean).join(',') || 'id.is.null').limit(50),
    logOf({ resultId: r.id }, 200),
  ])
  for (const x of [tpl, key, sib]) if (x?.error) throw x.error
  const t = (tpl?.data ?? null) as null | { id: string; version: number; geometry: string; question_count: number; choice_count: number; choice_style: ChoiceStyle }
  const k = (key?.data ?? null) as null | { id: string; key_id: string; version: number; cancel_policy: 'full_marks' | 'drop' | null }
  let isActive = false
  if (k) {
    const a = await db.from('exam_answer_keys').select('active_version_id').eq('id', k.key_id).maybeSingle()
    if (a.error) throw a.error
    isActive = (a.data as { active_version_id: string | null } | null)?.active_version_id === k.id
  }
  const sibRows = (sib.data ?? []) as unknown as ListRow[]
  const people = await peopleOf(
    [...new Set([r, ...sibRows].flatMap((x) => (x.resolved_student_id ? [x.resolved_student_id] : [])))],
    [...new Set([r, ...sibRows].flatMap((x) => (x.resolved_classroom_id ? [x.resolved_classroom_id] : [])))])
  let pages = 1
  try { pages = t ? (JSON.parse(t.geometry) as { pages?: unknown[] }).pages?.length ?? 1 : 1 } catch { pages = 1 }
  const d = r.reviewed_detail
  return {
    row: toRow(r, people),
    raw: { quality: r.raw?.quality, set: r.raw?.set ?? null, questions: Array.isArray(r.raw?.questions) ? r.raw.questions : [] },
    answers: r.answers ?? {}, corrected: r.corrected, marked: d?.questions ?? null,
    summary: d ? { correct: d.correct, wrong: d.wrong, blank: d.blank, void: d.void ?? 0, missing: d.missing, keyVersion: d.key_version ?? null } : null,
    qr: { studentId: r.student_id, setLabel: r.set_label, readSetLabel: r.read_set_label, sheetPage: r.sheet_page },
    sheet: sheet ? { id: sheet.id, kind: sheet.kind, code: sheet.code } : null,
    template: t ? { id: t.id, version: t.version, geometry: t.geometry, questionCount: t.question_count, choiceCount: t.choice_count, choiceStyle: t.choice_style, pages } : null,
    key: k ? { id: k.id, version: k.version, cancelPolicy: k.cancel_policy, isActive } : null,
    manualSheetId: r.manual_sheet_id, reviewedAt: r.reviewed_at, exceptionReason: r.exception_reason, identifiedAt: r.identified_at,
    siblings: sibRows.map((x) => toRow(x, people)), log,
  }
}

// ---- changes (all decided and recorded by the server) --------------------------------------------

export interface CorrectionOutcome { applied: boolean; changed: number[]; previousScore: number | null; newScore: number | null; open: number | null }

export async function correctAnswers(resultId: string, changes: Record<string, number | null>, reason: string | null, apply: boolean): Promise<CorrectionOutcome> {
  const { data, error } = await getSupabaseClient().rpc('correct_exam_scan_answers', { p_result_id: resultId, p_changes: changes, p_reason: reason, p_apply: apply })
  if (error) throw error
  const d = data as { applied: boolean; changed: number[]; previous_score: number | null; new_score: number | null; summary: { review?: number[] } | null }
  return { applied: d.applied, changed: d.changed ?? [], previousScore: num(d.previous_score), newScore: num(d.new_score), open: d.summary?.review ? d.summary.review.length : null }
}

export interface IdentifyConflict { id: string; batchId: string; sourceName: string; sourcePage: number; reviewState: ReviewState; reviewedScore: number | null; createdAt: string }
export type IdentifyOutcome =
  | { status: 'ok'; needsReread: boolean; sheetId: string | null; templateVersionId: string | null }
  | { status: 'conflict'; existing: IdentifyConflict[] }
  | { status: 'choose_sheet'; sheets: { sheetId: string; templateVersionId: string }[] }

export async function identifyStudent(input: { resultId: string; studentId: string; classroomId: string; sheetId?: string | null; reason?: string | null; replace?: boolean }): Promise<IdentifyOutcome> {
  const { data, error } = await getSupabaseClient().rpc('identify_exam_scan_result', {
    p_result_id: input.resultId, p_student_id: input.studentId, p_classroom_id: input.classroomId, p_sheet_id: input.sheetId ?? null,
    p_reason: input.reason ?? null, p_on_conflict: input.replace ? 'replace' : 'stop',
  })
  if (error) throw error
  const d = data as { status: string; needs_reread?: boolean; sheet_id?: string | null; template_version_id?: string | null; existing?: { id: string; batch_id: string; source_name: string; source_page: number; review_state: ReviewState; reviewed_score: number | null; created_at: string }[]; sheets?: { sheet_id: string; template_version_id: string }[] }
  if (d.status === 'conflict') return { status: 'conflict', existing: (d.existing ?? []).map((x) => ({ id: x.id, batchId: x.batch_id, sourceName: x.source_name, sourcePage: x.source_page, reviewState: x.review_state, reviewedScore: num(x.reviewed_score), createdAt: x.created_at })) }
  if (d.status === 'choose_sheet') return { status: 'choose_sheet', sheets: (d.sheets ?? []).map((x) => ({ sheetId: x.sheet_id, templateVersionId: x.template_version_id })) }
  return { status: 'ok', needsReread: !!d.needs_reread, sheetId: d.sheet_id ?? null, templateVersionId: d.template_version_id ?? null }
}

export async function saveReread(resultId: string, read: { raw: unknown; answers: Record<string, number>; read_set: string | null; quality: boolean }): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_exam_scan_reread', { p_result_id: resultId, p_read: read })
  if (error) throw error
  return (data as { id: string }).id
}

export async function chooseSet(resultId: string, setLabel: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_exam_scan_result_set', { p_result_id: resultId, p_set_label: setLabel, p_reason: reason })
  if (error) throw error
}

export interface RekeyItem { id: string; status: 'change' | 'current' | 'no_key' | 'incompatible' | 'not_ready' | 'confirmed' | 'set_aside' | 'pending'; previousScore: number | null; newScore: number | null; open: number | null; toVersion: number | null }
export async function rekeyResults(resultIds: string[], apply: boolean, reason: string | null): Promise<{ changed: number; items: RekeyItem[] }> {
  const { data, error } = await getSupabaseClient().rpc('rekey_exam_scan_results', { p_result_ids: resultIds, p_apply: apply, p_reason: reason })
  if (error) throw error
  const d = data as { changed: number; items: { id: string; status: RekeyItem['status']; previous_score?: number | null; new_score?: number | null; open?: number; to_version?: number }[] }
  return { changed: d.changed, items: d.items.map((x) => ({ id: x.id, status: x.status, previousScore: num(x.previous_score), newScore: num(x.new_score), open: x.open ?? null, toVersion: x.to_version ?? null })) }
}

export async function pickThisResult(resultId: string, reason: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('use_exam_scan_result', { p_result_id: resultId, p_reason: reason })
  if (error) throw error
  return data as number
}

export async function setAsideResults(resultIds: string[], reason: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('set_aside_exam_scan_results', { p_result_ids: resultIds, p_reason: reason })
  if (error) throw error
  return data as number
}

export async function restoreResult(resultId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_exam_scan_result', { p_result_id: resultId })
  if (error) throw error
}

export async function confirmResult(resultId: string, exceptionReason: string | null): Promise<void> {
  const { error } = await getSupabaseClient().rpc('confirm_exam_scan_result', { p_result_id: resultId, p_exception_reason: exceptionReason })
  if (error) throw error
}

export async function confirmCleanResults(batchId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('confirm_exam_scan_batch', { p_batch_id: batchId })
  if (error) throw error
  return data as number
}

export async function reopenResult(resultId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('reopen_exam_scan_result', { p_result_id: resultId, p_reason: reason })
  if (error) throw error
}

// ---- stored pictures --------------------------------------------------------------------------

export interface StorageShare { files: number; bytes: number }
export interface StorageSummary {
  files: number; bytes: number
  /** pictures of results in use: kept */
  inUse: StorageShare
  /** pictures of results set aside: may be released */
  notNeeded: StorageShare
  /** released, file still stored: may be deleted now */
  released: StorageShare
  /** files no result points to (an upload whose result was never saved): may be deleted now */
  unattached: StorageShare
  /** results whose picture is gone although it was never released */
  missing: number
  retention: { keepDays: number | null; autoDelete: boolean; approvedAt: string | null }
}

export async function getStorageSummary(examId: string): Promise<StorageSummary> {
  const { data, error } = await getSupabaseClient().rpc('exam_scan_storage_summary', { p_exam_id: examId })
  if (error) throw error
  type S = { files: number; bytes: number }
  const d = data as { files: number; bytes: number; in_use: S; not_needed: S; released: S; unattached: S; missing: number; retention: { keep_days: number | null; auto_delete: boolean; approved_at: string | null } | null }
  const share = (s: S): StorageShare => ({ files: Number(s.files), bytes: Number(s.bytes) })
  return {
    files: Number(d.files), bytes: Number(d.bytes), inUse: share(d.in_use), notNeeded: share(d.not_needed), released: share(d.released), unattached: share(d.unattached), missing: Number(d.missing),
    retention: { keepDays: d.retention?.keep_days ?? null, autoDelete: d.retention?.auto_delete ?? false, approvedAt: d.retention?.approved_at ?? null },
  }
}

/**
 * Releases the pictures of results that are set aside, then deletes every file the server lists
 * as free. The storage policy refuses any other file, whatever this function asks for.
 */
export async function deleteUnneededImages(examId: string, reason: string): Promise<{ released: number; deleted: number; failed: number }> {
  const db = getSupabaseClient()
  const { data, error } = await db.rpc('release_exam_scan_images', { p_exam_id: examId, p_reason: reason, p_release: true })
  if (error) throw error
  const d = data as { released: number; paths: string[] }
  let deleted = 0; let failed = 0
  for (let i = 0; i < d.paths.length; i += 100) {
    const chunk = d.paths.slice(i, i + 100)
    const res = await db.storage.from(SCAN_BUCKET).remove(chunk)
    if (res.error) failed += chunk.length
    else { deleted += res.data?.length ?? 0; failed += chunk.length - (res.data?.length ?? 0) }
  }
  return { released: d.released, deleted, failed }
}

/** a short-lived link to a stored picture; `download` names the file the browser saves */
export async function reviewImageUrl(path: string, download?: string): Promise<string> {
  const { data, error } = await getSupabaseClient().storage.from(SCAN_BUCKET).createSignedUrl(path, 600, download ? { download } : undefined)
  if (error) throw error
  return data.signedUrl
}

/** the stored picture itself, fetched with the teacher's own sign-in (the storage policy decides) */
export async function downloadScanImage(path: string): Promise<Blob> {
  const { data, error } = await getSupabaseClient().storage.from(SCAN_BUCKET).download(path)
  if (error || !data) throw error ?? new Error('เปิดภาพที่เก็บไว้ไม่สำเร็จ')
  return data
}

/** the templates behind the unnamed sheets of an exam, for the teacher to tell them apart */
export async function templateVersionLabels(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (!ids.length) return out
  const res = await getSupabaseClient().from('exam_sheet_template_versions').select('id, version, question_count, choice_count').in('id', ids)
  if (res.error) throw res.error
  for (const x of res.data as { id: string; version: number; question_count: number; choice_count: number }[]) out.set(x.id, `แม่แบบเวอร์ชัน ${x.version} · ${x.question_count} ข้อ · ${x.choice_count} ตัวเลือก`)
  return out
}
