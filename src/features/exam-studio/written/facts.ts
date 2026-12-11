import type { ExamSession } from '@/services/exam-studio-service'

import type { WrittenFacts } from './model'

/** what a written document takes from the exam's configuration */
export const writtenSectionOf = (e: ExamSession) => e.sections.find((s) => s.kind === 'written') ?? null
export function factsOf(e: ExamSession): WrittenFacts | null {
  const sec = writtenSectionOf(e)
  if (!sec) return null
  const term = [e.semester ? `ภาคเรียนที่ ${e.semester}` : '', e.academicYear ? `ปีการศึกษา ${e.academicYear}` : ''].filter(Boolean).join(' ')
  return { title: e.title, subject: `${e.subjectName}${e.subjectCode ? ` (${e.subjectCode})` : ''}`, term, questionCount: sec.questionCount, maxScore: sec.maxScore, questionScores: sec.questionScores }
}
