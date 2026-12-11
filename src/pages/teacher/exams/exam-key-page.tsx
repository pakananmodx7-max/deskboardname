import { KeyRound } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { KeyEditor, type OtherKey } from '@/features/exam-studio/answer-key/key-editor'
import type { KeyFacts } from '@/features/exam-studio/answer-key/model'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { objectiveOf, setsOf } from '@/features/exam-studio/omr/template-fit'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listAnswerKeys, type AnswerKeySummary } from '@/services/exam-key-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'

const factsOf = (e: ExamSession): KeyFacts | null => {
  const sec = objectiveOf(e)
  return sec ? { questionCount: sec.questionCount, choiceCount: sec.choiceCount ?? 4, choiceStyle: sec.choiceStyle ?? 'thai', sectionMax: sec.maxScore, defaultScores: sec.questionScores } : null
}

/** กำหนดเฉลย — choose an exam with an objective part, then type, paste, check and publish its answer key. */
export function ExamKeyPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, keys] = await Promise.all([listExamSessions(), listAnswerKeys()])
    return { exams, keys }
  })

  // a refresh of the lists must not unmount the editor: only the first load shows the skeleton
  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed || !data.data.keys.installed) {
    return (
      <EmptyState icon={KeyRound} title="เครื่องมือกำหนดเฉลยยังไม่ได้ติดตั้งในฐานข้อมูล" testId="key-not-installed">
        <p>ผู้ดูแลระบบต้องรัน Migration 0047, 0048 และ 0050 ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
      </EmptyState>
    )
  }

  const keys = data.data.keys.items
  const all = data.data.exams.items.filter((e) => objectiveOf(e))
  const usable = all.filter((e) => e.status !== 'archived')
  // an archived exam is not offered, but a link to it still opens its key read-only
  const exam = all.find((e) => e.id === examId) ?? null
  const facts = exam ? factsOf(exam) : null

  if (!exam || !facts) {
    return (
      <div className="space-y-4" data-testid="key-exam-picker">
        <div>
          <h1 className="text-lg font-semibold">กำหนดเฉลย</h1>
          <p className="mt-1 text-sm text-muted-foreground">เลือกรายการสอบที่มีส่วนปรนัย แล้วกรอกหรือวางเฉลยได้เลย ไม่ต้องกรอกโจทย์ ระบบนำจำนวนข้อ ตัวเลือก ชุดข้อสอบ และคะแนนมาจากรายการสอบ</p>
        </div>
        {examId && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="key-exam-missing">ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนปรนัย</p>}
        {usable.length === 0 ? (
          <EmptyState icon={KeyRound} title="ยังไม่มีรายการสอบที่มีส่วนปรนัย">
            <p>สร้างรายการสอบก่อน แล้วกลับมากำหนดเฉลย</p>
            <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {usable.map((e) => {
              const sec = objectiveOf(e)!
              const sets = setsOf(e)
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="key-exam-option">
                    <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                    <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                    <span className="text-sm">ปรนัย {sec.questionCount} ข้อ · {sec.choiceCount ?? 4} ตัวเลือก · {formatScore(sec.maxScore)} คะแนน</span>
                    <span className="mt-1 flex flex-wrap gap-1.5" data-testid="key-exam-status">
                      {(sets.length ? sets : ['']).map((s) => <KeyStatus key={s} label={s} k={keys.find((x) => x.examId === e.id && x.setLabel === s)} />)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }

  const sets = setsOf(exam)
  const wanted = params.get('set') ?? ''
  const setLabel = sets.length ? (sets.includes(wanted) ? wanted : sets[0]) : ''
  const others: OtherKey[] = keys.flatMap((k) => {
    const e = all.find((x) => x.id === k.examId)
    const f = e ? factsOf(e) : null
    return e && f ? [{ summary: k, examTitle: e.title, questionCount: f.questionCount, choiceCount: f.choiceCount }] : []
  })
  return (
    <KeyEditor exam={exam} facts={facts} sets={sets} setLabel={setLabel} keys={keys} others={others}
      onPickExam={() => { setParams({}); data.reload() }} onSet={(label) => { setParams({ exam: exam.id, set: label }); data.reload() }} onChanged={data.reload} />
  )
}

function KeyStatus({ label, k }: { label: string; k: AnswerKeySummary | undefined }) {
  const v = k?.versions.find((x) => x.id === k.activeVersionId)
  const name = label ? `ชุด ${label}: ` : ''
  if (v) return <Pill tone="secondary">{name}เผยแพร่แล้ว เวอร์ชัน {v.version}</Pill>
  if (k) return <Pill tone="warning">{name}ฉบับร่าง ยังไม่เผยแพร่</Pill>
  return <Pill tone="muted">{name}ยังไม่มีเฉลย</Pill>
}
