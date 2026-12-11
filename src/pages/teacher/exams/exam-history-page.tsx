import { useMemo, useState } from 'react'
import { History } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { CHOICE_LETTERS, formatScore } from '@/features/exam-studio/model'
import { objectiveOf } from '@/features/exam-studio/omr/template-fit'
import { describeLog, LOG_LABEL } from '@/features/exam-studio/review/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listExamReviewLog, listReviewResults, listScanBatches } from '@/services/exam-review-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'

const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

/** ประวัติการตรวจ — every decision a teacher made on scanned sheets: what, who, when and why. Read-only. */
export function ExamHistoryPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, probe] = await Promise.all([listExamSessions(), listScanBatches('00000000-0000-0000-0000-000000000000')])
    return { exams, installed: probe.installed }
  })
  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed || !data.data.installed) {
    return <EmptyState icon={History} title="ประวัติการตรวจยังไม่ได้ติดตั้งในฐานข้อมูล" testId="history-not-installed"><p>ผู้ดูแลระบบต้องรัน Migration 0051 และ 0052 ก่อน</p></EmptyState>
  }
  const all = data.data.exams.items.filter((e) => objectiveOf(e))
  const exam = all.find((e) => e.id === examId) ?? null
  if (!exam) {
    return (
      <div className="space-y-4" data-testid="history-exam-picker">
        <div>
          <h1 className="text-lg font-semibold">ประวัติการตรวจ</h1>
          <p className="mt-1 text-sm text-muted-foreground">เลือกรายการสอบ เพื่อดูว่าใครแก้ไขหรือยืนยันผลสแกนอะไร เมื่อใด ด้วยเหตุผลใด ประวัตินี้แก้ไขหรือลบไม่ได้</p>
        </div>
        {all.length === 0 ? <EmptyState icon={History} title="ยังไม่มีรายการสอบที่มีส่วนปรนัย" /> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {all.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="history-exam-option">
                  <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                  <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    )
  }
  return <ExamHistory key={exam.id} exam={exam} onBack={() => setParams({})} />
}

function ExamHistory({ exam, onBack }: { exam: ExamSession; onBack: () => void }) {
  const [action, setAction] = useState('')
  const log = useLoad(async () => {
    const [entries, rows] = await Promise.all([listExamReviewLog(exam.id), listReviewResults({ examId: exam.id })])
    return { entries, rows: new Map(rows.map((r) => [r.id, r])) }
  }, [exam.id])
  const sec = objectiveOf(exam)
  const letters = useMemo(() => CHOICE_LETTERS[sec?.choiceStyle ?? 'thai'].slice(0, sec?.choiceCount ?? 4), [sec])
  const entries = (log.data?.entries ?? []).filter((e) => !action || e.action === action)
  return (
    <div className="space-y-4" data-testid="history-page">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-snug">ประวัติการตรวจ · {exam.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">บันทึกการตัดสินใจของคุณครูต่อผลสแกน แก้ไขหรือลบไม่ได้ แสดงล่าสุด 500 รายการ</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <NativeSelect value={action} onChange={(e) => setAction(e.target.value)} aria-label="กรองตามประเภท" data-testid="history-filter">
            <option value="">ทุกประเภท</option>
            {Object.entries(LOG_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </NativeSelect>
          <Button variant="outline" size="sm" onClick={onBack}>เปลี่ยนรายการสอบ</Button>
        </div>
      </div>
      {log.error ? <ErrorState message={log.error} onRetry={log.reload} /> : log.loading && !log.data ? <SkeletonRows rows={5} /> : entries.length === 0 ? (
        <EmptyState icon={History} title="ยังไม่มีประวัติการตรวจทาน" testId="history-empty"><p>เมื่อคุณครูแก้คำตอบ ระบุตัวนักเรียน หรือยืนยันกระดาษ รายการจะปรากฏที่นี่</p></EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-soft">
          <table className="w-full min-w-[680px] text-sm" data-testid="history-table">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">เวลา</th><th className="px-3 py-2 font-medium">ผู้ทำ</th><th className="px-3 py-2 font-medium">นักเรียน</th><th className="px-3 py-2 font-medium">รายการ</th><th className="px-3 py-2 font-medium">คะแนน</th><th className="px-3 py-2 font-medium">เหตุผล</th></tr></thead>
            <tbody className="divide-y divide-border">
              {entries.map((e) => {
                const r = log.data?.rows.get(e.resultId)
                return (
                  <tr key={e.id} data-testid="history-row" data-action={e.action}>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{when(e.createdAt)}</td>
                    <td className="px-3 py-2">{e.actorName ?? 'ระบบ'}</td>
                    <td className="px-3 py-2">{r ? <Link className="text-primary underline-offset-2 hover:underline" to={`${STUDIO_BASE}/scan/${r.batchId}/review?scope=exam&sheet=${r.id}`}>{r.studentName ?? r.sourceName}</Link> : '–'}</td>
                    <td className="px-3 py-2">{describeLog(e, letters)}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{e.previousScore !== null || e.newScore !== null ? `${e.previousScore !== null ? formatScore(e.previousScore) : '–'} → ${e.newScore !== null ? formatScore(e.newScore) : '–'}` : '–'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{e.reason ?? '–'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
