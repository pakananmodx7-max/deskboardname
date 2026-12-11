import type { SheetTemplate } from '@/services/exam-sheet-service'
import type { ExamSession } from '@/services/exam-studio-service'

/** the objective (bubble) part of an exam, if it has one */
export const objectiveOf = (e: ExamSession) => e.sections.find((s) => s.kind === 'objective') ?? null
/** sets that need set bubbles: only when the exam has two or more */
export const setsOf = (e: ExamSession) => (e.setLabels.length > 1 ? e.setLabels : [])

/** a template fits an exam when it has the same number of questions, choices, letters and sets */
export function templateFits(t: SheetTemplate, e: ExamSession): boolean {
  const sec = objectiveOf(e)
  const v = t.versions[0]
  if (!sec || !v) return false
  const sets = setsOf(e)
  return v.spec.questionCount === sec.questionCount && v.spec.choiceCount === (sec.choiceCount ?? 4) && v.spec.choiceStyle === (sec.choiceStyle ?? 'thai')
    && v.spec.setLabels.length === sets.length && v.spec.setLabels.every((s) => sets.includes(s))
}
