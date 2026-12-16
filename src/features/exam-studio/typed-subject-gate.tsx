import { ArrowLeft, FileText } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getExamSession } from '@/services/exam-studio-service'

import { STUDIO_BASE } from './studio-nav'

/**
 * An exam with a typed subject (0059) has no subject gradebook: the gradebook and publication pages show
 * this instead, pointing at the score centre's PDF / CSV. The database refuses those writes as well.
 * While the exam is loading, or if it cannot be read, the page itself is shown (it handles its own errors).
 */
export function TypedSubjectGate({ examId, what, children }: { examId: string; what: string; children: React.ReactNode }) {
  const exam = useLoad(() => getExamSession(examId).then((r) => r.item, () => null), [examId])
  if (!exam.data?.typedSubject) return <>{children}</>
  return (
    <div className="space-y-4" data-testid="typed-subject-gate">
      <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/${examId}/scores`}><ArrowLeft className="size-4" />กลับหน้าจัดการคะแนน</Link></Button>
      <EmptyState icon={FileText} title={`วิชาที่พิมพ์เองใช้${what}ไม่ได้`}>
        <p className="text-sm text-muted-foreground">"{exam.data.subjectName}" ไม่ได้เป็นรายวิชาของคุณในระบบ จึงไม่มีสมุดคะแนนให้บันทึกหรือเผยแพร่ ใช้ "ดาวน์โหลด PDF" หรือ "ส่งออก CSV" ในหน้าจัดการคะแนนแทน</p>
        <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/${examId}/scores`}>ไปหน้าจัดการคะแนน</Link></Button>
      </EmptyState>
    </div>
  )
}
