import { getSupabaseClient } from '@/lib/supabase'
import type { KeyVersionMeta, ScanDetail, ScanQuestion, WrittenInput } from '@/features/exam-studio/analytics/model'
import type { ScoreCenter } from '@/features/exam-studio/score-center/model'
import { getPublicationDetail } from '@/services/exam-publication-service'
import { getScoreCenter, logScoreExport } from '@/services/exam-score-center-service'
import { getWrittenGrading, listWrittenScores } from '@/services/exam-written-score-service'

/**
 * วิเคราะห์ผลสอบ (Phase 11.11). Reads only, and only what the exam's owner can already read:
 *  - exam_score_center (0054): owner check on the server, status and totals per student;
 *  - exam_scan_results / exam_answer_key_versions: row level security "owner reads" (0050, 0051);
 *  - exam_written_gradings / exam_written_scores: owner reads (0053);
 *  - exam_publication_detail (0056): owner check on the server; the live published score.
 * No table, function or policy is added; nothing is written except the existing export history entry.
 * Students have no read path to any of these (no student policy, owner-checked functions).
 */

export interface AnalyticsData {
  installed: boolean
  center: ScoreCenter | null
  scans: ScanDetail[]
  keyVersions: KeyVersionMeta[]
  written: WrittenInput | null
  published: Map<string, number> | null
}

type RawScan = {
  id: string; resolved_student_id: string | null; resolved_set_label: string | null; resolved_key_version_id: string | null
  reviewed_detail: { questions?: { q: number; read: number | null; corrected: number | null; key: number | null; outcome: string }[] } | null
}
type RawVersion = { id: string; set_label: string; version: number; choice_count: number; choice_style: 'thai' | 'latin' }

const int = (x: unknown): number | null => (x === null || x === undefined ? null : Number.isFinite(Number(x)) ? Number(x) : null)

export async function getAnalyticsData(examId: string): Promise<AnalyticsData> {
  const { installed, center } = await getScoreCenter(examId)
  if (!installed || !center) return { installed, center: null, scans: [], keyVersions: [], written: null, published: null }
  const db = getSupabaseClient()

  const scanIds = center.students.map((s) => s.scanResultId).filter((x): x is string => !!x)
  const [scanRes, versionRes, grading, writtenRows, pub] = await Promise.all([
    scanIds.length
      ? db.from('exam_scan_results')
          .select('id, resolved_student_id, resolved_set_label, resolved_key_version_id, reviewed_detail')
          .eq('exam_id', examId).eq('review_state', 'confirmed').limit(5000)
      : Promise.resolve({ data: [] as RawScan[], error: null }),
    db.from('exam_answer_key_versions').select('id, set_label, version, choice_count, choice_style').eq('exam_id', examId).limit(500),
    getWrittenGrading(examId),
    listWrittenScores(examId),
    getPublicationDetail(examId),
  ])
  if (scanRes.error) throw scanRes.error
  if (versionRes.error) throw versionRes.error

  const scans: ScanDetail[] = (scanRes.data as RawScan[])
    .filter((r) => r.resolved_student_id && r.reviewed_detail?.questions)
    .map((r) => ({
      resultId: r.id,
      studentId: r.resolved_student_id!,
      setLabel: r.resolved_set_label ?? '',
      keyVersionId: r.resolved_key_version_id,
      questions: r.reviewed_detail!.questions!.map((q): ScanQuestion => ({
        q: Number(q.q), read: int(q.read), corrected: int(q.corrected), key: int(q.key), outcome: String(q.outcome),
      })),
    }))
  const keyVersions: KeyVersionMeta[] = (versionRes.data as RawVersion[]).map((v) => ({
    id: v.id, setLabel: v.set_label, version: v.version, choiceCount: v.choice_count, choiceStyle: v.choice_style,
  }))
  const written: WrittenInput | null = grading.grading
    ? {
        items: grading.grading.items.map((i) => ({ key: i.key, label: i.label, max: i.max })),
        rows: new Map(writtenRows.map((r) => [r.studentId, { marks: r.marks, attendance: r.attendance }])),
      }
    : null
  const published = pub.installed && pub.detail
    ? new Map(pub.detail.students.filter((s) => s.published !== null).map((s) => [s.studentId, s.published!]))
    : null
  return { installed: true, center, scans, keyVersions, written, published }
}

/** the export goes into the existing score history (0054) before the file is built */
export function logAnalyticsExport(examId: string, rows: number, basis: string): Promise<void> {
  return logScoreExport(examId, rows, `analytics:${basis}`)
}
