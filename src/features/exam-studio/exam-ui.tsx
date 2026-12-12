import { DatabaseZap } from 'lucide-react'

import { EXAM_STATUS_LABEL, type ExamStatus } from '@/features/exam-studio/model'
import { EmptyState, Pill, type Tone } from '@/features/student-portal-v2/ui'

const STATUS_TONE: Record<ExamStatus, Tone> = { draft: 'warning', ready: 'secondary', archived: 'muted' }

export function ExamStatusPill({ status }: { status: ExamStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{EXAM_STATUS_LABEL[status]}</Pill>
}

/**
 * Shown when the web is deployed before a migration the page needs is run: the rest of the app is
 * unaffected. `needs` names the migration(s) that are actually missing for THIS page, so the notice
 * does not point at 0047 when a later one is the missing piece.
 */
export function ExamNotInstalled({ needs = '0047', part = 'Smart Exam Studio' }: { needs?: string; part?: string }) {
  return (
    <EmptyState icon={DatabaseZap} title={`${part} ยังไม่ได้ติดตั้งในฐานข้อมูล`} testId="exam-not-installed">
      <p className="text-sm text-muted-foreground">ผู้ดูแลระบบต้องรัน Migration {needs} ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
    </EmptyState>
  )
}
