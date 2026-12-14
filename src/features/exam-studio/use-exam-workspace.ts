import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'

import { examIdOfLocation, keepsRememberedExam, nextAction, progressOf, stepStates, type WorkflowFacts } from '@/features/exam-studio/workflow'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'
import { getExamWorkflowFacts } from '@/services/exam-workflow-service'

const KEY = 'classn.exam-studio.exam'
function remembered(): string | null {
  try { return window.sessionStorage.getItem(KEY) } catch { return null }
}
function remember(id: string) {
  try { window.sessionStorage.setItem(KEY, id) } catch { /* private mode: the URL still carries the exam */ }
}

/**
 * The exam the teacher is working on across the Studio's tools, read from the URL the tools already
 * use (`?exam=` or `/:examId/…`). Nothing new is stored on the server; the last exam is only kept in
 * this tab for the few pages whose URL names a batch or a paper instead of the exam.
 */
export function useExamWorkspace() {
  const { pathname, search } = useLocation()
  const fromUrl = examIdOfLocation(pathname, search)
  useEffect(() => { if (fromUrl) remember(fromUrl) }, [fromUrl])
  const last = useMemo(() => remembered(), [pathname, search]) // eslint-disable-line react-hooks/exhaustive-deps
  const examId = fromUrl ?? (keepsRememberedExam(pathname) ? last : null)

  // read again on every move inside the Studio, so an exam that was just created, edited or archived shows at once;
  // the page under the header asks for the same list at the same moment and the two share one request
  const exams = useLoad(listExamSessions, [pathname])
  const items = useMemo(() => exams.data?.items ?? [], [exams.data])
  const exam: ExamSession | null = examId ? items.find((e) => e.id === examId) ?? null : null
  const lastExam = !exam && last ? items.find((e) => e.id === last && e.status !== 'archived') ?? null : null

  // facts are re-read when the teacher moves to another tool or comes back to the tab
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onFocus = () => { if (document.visibilityState === 'visible') setTick((t) => t + 1) }
    document.addEventListener('visibilitychange', onFocus)
    return () => document.removeEventListener('visibilitychange', onFocus)
  }, [])
  const examKey = exam ? `${exam.id}:${exam.status}:${exam.updatedAt}` : ''
  // the tool below reads its own data first: the header's status waits a moment so it never competes with the page
  const facts = useLoad<WorkflowFacts | null>(async () => {
    if (!exam) return null
    await new Promise((r) => setTimeout(r, 400))
    return getExamWorkflowFacts(exam)
  }, [examKey, pathname, tick])
  const data = exam && facts.data ? facts.data : null
  const steps = useMemo(() => (data ? stepStates(data) : null), [data])

  return {
    exam, lastExam, examId,
    exams: items.filter((e) => e.status !== 'archived' || e.id === examId),
    steps,
    progress: steps ? progressOf(steps) : null,
    next: data ? nextAction(data) : null,
    loadingFacts: !!exam && facts.loading && !facts.data,
  }
}
