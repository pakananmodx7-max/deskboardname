import { getSupabaseClient } from '@/lib/supabase'
import type { BlankRule, CancelPolicy, KeyDraft, PublishedKey, ScoreMode } from '@/features/exam-studio/answer-key/model'
import { toKeyPayload } from '@/features/exam-studio/answer-key/model'
import { isOptionalTableMissingError } from '@/services/student-portal-service'

/**
 * Answer keys of the objective part (migration 0050). Reads go through RLS (the exam's owner only);
 * writes go through save_exam_answer_key_draft / publish_exam_answer_key /
 * set_exam_answer_key_active_version. When 0050 is not installed, reads return `installed: false`.
 * Nothing here reads or writes a score, and nothing is reachable from a student account.
 */

export interface KeyVersionInfo {
  id: string
  version: number
  questionCount: number
  choiceCount: number
  sectionMax: number
  scoreMode: ScoreMode
  cancelledCount: number
  cancelPolicy: CancelPolicy | null
  blankRule: BlankRule
  note: string | null
  createdAt: string
}

export interface AnswerKeySummary {
  id: string
  examId: string
  /** '' when the exam has a single paper set */
  setLabel: string
  draftUpdatedAt: string
  activeVersionId: string | null
  /** newest first */
  versions: KeyVersionInfo[]
}
export interface AnswerKeyFull extends AnswerKeySummary { draft: unknown }

interface VersionRow { id: string; version: number; question_count: number; choice_count: number; section_max_score: number | string; score_mode: ScoreMode; cancelled_count: number; cancel_policy: CancelPolicy | null; blank_rule: BlankRule; note: string | null; created_at: string }
interface KeyRow { id: string; exam_id: string; set_label: string; draft_updated_at: string; active_version_id: string | null; exam_answer_key_versions: VersionRow[] | null }
// two foreign keys join these tables (key → versions, key.active_version_id → version): name the one meant
const VERSIONS = 'exam_answer_key_versions!exam_answer_key_versions_key_id_fkey(id, version, question_count, choice_count, section_max_score, score_mode, cancelled_count, cancel_policy, blank_rule, note, created_at)'
const LIST = `id, exam_id, set_label, draft_updated_at, active_version_id, ${VERSIONS}`

const summary = (r: KeyRow): AnswerKeySummary => ({
  id: r.id, examId: r.exam_id, setLabel: r.set_label, draftUpdatedAt: r.draft_updated_at, activeVersionId: r.active_version_id,
  versions: (r.exam_answer_key_versions ?? []).map((v) => ({
    id: v.id, version: v.version, questionCount: v.question_count, choiceCount: v.choice_count, sectionMax: Number(v.section_max_score), scoreMode: v.score_mode,
    cancelledCount: v.cancelled_count, cancelPolicy: v.cancel_policy, blankRule: v.blank_rule, note: v.note, createdAt: v.created_at,
  })).sort((a, b) => b.version - a.version),
})

/** Every key of the teacher's exams (one per exam and paper set), without the answers. */
export async function listAnswerKeys(): Promise<{ installed: boolean; items: AnswerKeySummary[] }> {
  const res = await getSupabaseClient().from('exam_answer_keys').select(LIST).limit(2000)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return { installed: false, items: [] }
    throw res.error
  }
  return { installed: true, items: (res.data as unknown as KeyRow[]).map(summary) }
}

/** The key of one exam and paper set with its draft, or null when none has been saved yet. */
export async function getAnswerKey(examId: string, setLabel: string): Promise<AnswerKeyFull | null> {
  const res = await getSupabaseClient().from('exam_answer_keys').select(`${LIST}, draft`).eq('exam_id', examId).eq('set_label', setLabel).maybeSingle()
  if (res.error) throw res.error
  if (!res.data) return null
  const row = res.data as unknown as KeyRow & { draft: unknown }
  return { ...summary(row), draft: row.draft }
}

/** thrown when another window saved this key after the draft this one started from */
export class KeyConflictError extends Error {}

export async function saveAnswerKeyDraft(examId: string, setLabel: string, draft: KeyDraft, base: string | null): Promise<{ keyId: string; draftUpdatedAt: string }> {
  const res = await getSupabaseClient().rpc('save_exam_answer_key_draft', { p_exam_id: examId, p_set_label: setLabel, p_draft: toKeyPayload(draft), p_base_updated_at: base })
  if (res.error) {
    if ((res.error as { code?: string }).code === 'P0002') throw new KeyConflictError(res.error.message)
    throw res.error
  }
  const d = res.data as { key_id: string; draft_updated_at: string }
  return { keyId: d.key_id, draftUpdatedAt: d.draft_updated_at }
}

/** Publishes the SAVED draft as the next version and puts it in force. Save first. */
export async function publishAnswerKey(input: { examId: string; setLabel: string; cancelPolicy: CancelPolicy | null; acknowledgeChanges: boolean; note: string }): Promise<{ versionId: string; version: number }> {
  const res = await getSupabaseClient().rpc('publish_exam_answer_key', {
    p_exam_id: input.examId, p_set_label: input.setLabel, p_cancel_policy: input.cancelPolicy, p_acknowledge_changes: input.acknowledgeChanges, p_note: input.note.trim() || null,
  })
  if (res.error) throw res.error
  const d = res.data as { version_id: string; version: number }
  return { versionId: d.version_id, version: d.version }
}

export async function setActiveKeyVersion(keyId: string, versionId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_exam_answer_key_active_version', { p_key_id: keyId, p_version_id: versionId })
  if (error) throw error
}

/** One published version with its answers. */
export async function getKeyVersion(info: KeyVersionInfo): Promise<PublishedKey> {
  const res = await getSupabaseClient().from('exam_answer_key_items').select('question_index, correct_choice, max_score, rule').eq('version_id', info.id).order('question_index').limit(500)
  if (res.error) throw res.error
  return {
    questionCount: info.questionCount, choiceCount: info.choiceCount, sectionMax: info.sectionMax, scoreMode: info.scoreMode, cancelPolicy: info.cancelPolicy, blankRule: info.blankRule,
    items: (res.data as { question_index: number; correct_choice: number | null; max_score: number | string; rule: 'single' | 'cancelled' }[])
      .map((i) => ({ question: i.question_index, correct: i.correct_choice, maxScore: Number(i.max_score), rule: i.rule })),
  }
}

/** A published key as an editable draft (to restore an old version, or to copy a key). */
export function keyAsDraft(k: PublishedKey): KeyDraft {
  return {
    answers: k.items.map((i) => i.correct ?? 0),
    scoreMode: k.scoreMode,
    scores: k.scoreMode === 'custom' ? k.items.map((i) => String(Math.round(i.maxScore * 100) / 100)) : null,
    cancelled: k.items.filter((i) => i.rule === 'cancelled').map((i) => i.question),
    cancelPolicy: k.cancelPolicy,
    blankRule: k.blankRule,
  }
}

export interface SheetPrintGroup { templateVersionId: string; questionCount: number; choiceCount: number; setLabel: string | null; kind: 'personalized' | 'generic'; count: number }

/** The answer sheets in force for an exam, grouped by the template version and paper set they were printed with. */
export async function getSheetPrintGroups(examId: string): Promise<SheetPrintGroup[]> {
  const res = await getSupabaseClient().from('exam_sheets')
    .select('kind, set_label, template_version_id, exam_sheet_template_versions(question_count, choice_count)')
    .eq('exam_id', examId).eq('status', 'active').limit(20000)
  if (res.error) {
    if (isOptionalTableMissingError(res.error)) return []
    throw res.error
  }
  type V = { question_count: number; choice_count: number }
  const groups = new Map<string, SheetPrintGroup>()
  for (const r of res.data as unknown as { kind: 'personalized' | 'generic'; set_label: string | null; template_version_id: string; exam_sheet_template_versions: V | V[] | null }[]) {
    const v = Array.isArray(r.exam_sheet_template_versions) ? r.exam_sheet_template_versions[0] : r.exam_sheet_template_versions
    if (!v) continue
    const k = `${r.template_version_id}|${r.set_label ?? ''}|${r.kind}`
    const g = groups.get(k) ?? { templateVersionId: r.template_version_id, questionCount: v.question_count, choiceCount: v.choice_count, setLabel: r.set_label, kind: r.kind, count: 0 }
    g.count += 1
    groups.set(k, g)
  }
  return [...groups.values()]
}

export type ResolvedKey =
  | { status: 'ok'; sheetId: string; examId: string; setLabel: string; templateVersionId: string; keyVersionId: string; keyVersion: number; key: PublishedKey }
  | { status: 'sheet_not_found' | 'sheet_void' | 'set_unknown' | 'set_mismatch' | 'no_key' | 'incompatible'; detail: Record<string, unknown> }

/**
 * Which key reads this sheet (for the reader of Phase 11.5). Never falls back to another paper set
 * or to "the newest" key: anything but `ok` means the sheet must not be marked automatically.
 */
export async function resolveSheetAnswerKey(sheetCode: string, readSetLabel: string | null = null): Promise<ResolvedKey> {
  const res = await getSupabaseClient().rpc('resolve_exam_sheet_answer_key', { p_sheet_code: sheetCode, p_read_set_label: readSetLabel })
  if (res.error) throw res.error
  const d = res.data as Record<string, unknown> & { status: ResolvedKey['status'] }
  if (d.status !== 'ok') return { status: d.status, detail: d }
  const items = d.items as { question_index: number; correct_choice: number | null; max_score: number | string; rule: 'single' | 'cancelled' }[]
  return {
    status: 'ok', sheetId: d.sheet_id as string, examId: d.exam_id as string, setLabel: d.set_label as string, templateVersionId: d.template_version_id as string,
    keyVersionId: d.key_version_id as string, keyVersion: d.key_version as number,
    key: {
      questionCount: d.question_count as number, choiceCount: d.choice_count as number, sectionMax: Number(d.section_max_score), scoreMode: d.score_mode as ScoreMode,
      cancelPolicy: (d.cancel_policy as CancelPolicy | null) ?? null, blankRule: d.blank_rule as BlankRule,
      items: items.map((i) => ({ question: i.question_index, correct: i.correct_choice, maxScore: Number(i.max_score), rule: i.rule })),
    },
  }
}
