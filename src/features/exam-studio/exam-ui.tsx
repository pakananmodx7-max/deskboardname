import { DatabaseZap } from 'lucide-react'

import { EXAM_STATUS_LABEL, type ExamStatus } from '@/features/exam-studio/model'
import { EmptyState, Pill, type Tone } from '@/features/student-portal-v2/ui'

const STATUS_TONE: Record<ExamStatus, Tone> = { draft: 'warning', ready: 'secondary', archived: 'muted' }

export function ExamStatusPill({ status }: { status: ExamStatus }) {
  return <Pill tone={STATUS_TONE[status]}>{EXAM_STATUS_LABEL[status]}</Pill>
}

/** Shown when the web is deployed before migration 0047 is run: the rest of the app is unaffected. */
export function ExamNotInstalled() {
  return (
    <EmptyState icon={DatabaseZap} title="Smart Exam Studio ยังไม่ได้ติดตั้งในฐานข้อมูล" testId="exam-not-installed">
      <p className="text-sm text-muted-foreground">ผู้ดูแลระบบต้องรัน Migration 0047 ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
    </EmptyState>
  )
}
