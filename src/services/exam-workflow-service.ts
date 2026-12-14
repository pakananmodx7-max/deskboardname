import type { WorkflowFacts } from '@/features/exam-studio/workflow'
import { listAnswerKeys } from '@/services/exam-key-service'
import { getPublicationOverview } from '@/services/exam-publication-service'
import { getExamSheetSummary } from '@/services/exam-sheet-service'
import type { ExamSession } from '@/services/exam-studio-service'
import { listWrittenProgress } from '@/services/exam-written-score-service'
import { getSupabaseClient } from '@/lib/supabase'

/**
 * Smart Exam Studio — how far one exam is on each workflow step (Phase 12.2).
 *
 * Read-only, and made only of reads the Studio's own tools already do under the same owner-only
 * policies: issued sheets, answer keys, scan results, written-score progress and the publication
 * overview. Each group is read on its own; a group that is not installed or fails comes back as
 * null, so the header says nothing about that step instead of guessing.
 */
async function quiet<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read() } catch { return null }
}

/** a light count of the exam's scan results (no images, no names) */
async function scanCounts(examId: string): Promise<WorkflowFacts['scan']> {
  const res = await getSupabaseClient().from('exam_scan_results').select('status, review_state, issues, resolved_student_id').eq('exam_id', examId).limit(5000)
  if (res.error) throw res.error
  const rows = res.data as { status: string; review_state: string; issues: string[] | null; resolved_student_id: string | null }[]
  const kept = rows.filter((r) => r.review_state !== 'set_aside')
  return {
    results: kept.length,
    scannedStudents: new Set(kept.flatMap((r) => (r.resolved_student_id ? [r.resolved_student_id] : []))).size,
    // the same rule the review list uses for "waiting for the teacher"
    todo: kept.filter((r) => r.review_state === 'pending' && (r.issues ?? []).length > 0 && r.status !== 'unreadable').length,
    unreadable: kept.filter((r) => r.review_state === 'pending' && r.status === 'unreadable').length,
  }
}

export async function getExamWorkflowFacts(exam: ExamSession): Promise<WorkflowFacts> {
  const hasObjective = exam.sections.some((s) => s.kind === 'objective')
  const hasWritten = exam.sections.some((s) => s.kind === 'written')
  const [sheets, keys, scan, written, pub] = await Promise.all([
    hasObjective ? quiet(() => getExamSheetSummary(exam.id)) : null,
    hasObjective ? quiet(listAnswerKeys) : null,
    hasObjective ? quiet(() => scanCounts(exam.id)) : null,
    hasWritten ? quiet(listWrittenProgress) : null,
    quiet(getPublicationOverview),
  ])
  const overview = pub?.installed ? pub.exams.find((e) => e.examId === exam.id) ?? null : null
  const progress = written?.installed ? written.byExam.get(exam.id) ?? null : null
  return {
    status: exam.status,
    hasObjective,
    hasWritten,
    setCount: Math.max(exam.setLabels.length, 1),
    students: overview ? overview.students : null,
    sheets: sheets ? { active: sheets.active } : null,
    keys: keys?.installed ? { published: keys.items.filter((k) => k.examId === exam.id && k.activeVersionId !== null).length } : null,
    scan,
    written: written?.installed ? { started: progress !== null, students: progress?.students ?? 0, complete: progress?.complete ?? 0 } : null,
    publication: overview ? { students: overview.students, ready: overview.ready, pending: overview.pending, incomplete: overview.incomplete, exception: overview.exception, published: overview.published, outdated: overview.outdated } : null,
  }
}
