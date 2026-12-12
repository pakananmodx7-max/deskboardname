import { ArrowLeft, FileText, Lock, PenLine } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { WrittenScoreSheet } from '@/features/exam-studio/written-scores/score-sheet'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { useAuth } from '@/lib/auth-context'
import { cn } from '@/lib/utils'
import { getRoster } from '@/services/exam-sheet-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'
import { getWrittenGrading, listDesignerOptions, listWrittenProgress, listWrittenScores, startWrittenGrading, type DesignerOption } from '@/services/exam-written-score-service'

const writtenOf = (e: ExamSession) => e.sections.find((s) => s.kind === 'written') ?? null

/** ตรวจข้อเขียน — the teacher marks on paper and types the marks into a table (Phase 11.7). */
export function ExamWrittenScoresPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, progress] = await Promise.all([listExamSessions(), listWrittenProgress()])
    return { exams, progress }
  })

  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed || !data.data.progress.installed) {
    return (
      <EmptyState icon={PenLine} title="เครื่องมือกรอกคะแนนข้อเขียนยังไม่ได้ติดตั้งในฐานข้อมูล" testId="written-not-installed">
        <p>ผู้ดูแลระบบต้องรัน Migration 0053 ก่อน (ต่อจาก 0047–0052) ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
      </EmptyState>
    )
  }

  const all = data.data.exams.items.filter((e) => writtenOf(e))
  const exam = all.find((e) => e.id === examId) ?? null
  if (!exam) {
    const usable = all.filter((e) => e.status !== 'archived')
    return (
      <div className="space-y-4" data-testid="written-exam-picker">
        <div>
          <h1 className="text-lg font-semibold">ตรวจข้อเขียน</h1>
          <p className="mt-1 text-sm text-muted-foreground">ตรวจข้อเขียนจากกระดาษจริง แล้วกรอกคะแนนรายข้อลงตาราง ระบบรวมคะแนนให้ คะแนนเป็นฉบับร่างส่วนตัวจนกว่าจะเผยแพร่ในขั้นตอนจัดการคะแนน</p>
        </div>
        {examId && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="written-exam-missing">ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนอัตนัย</p>}
        {usable.length === 0 ? (
          <EmptyState icon={PenLine} title="ยังไม่มีรายการสอบที่มีส่วนอัตนัย">
            <p>สร้างรายการสอบแบบอัตนัย หรือปรนัยและอัตนัย แล้วกลับมากรอกคะแนน</p>
            <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {usable.map((e) => {
              const w = writtenOf(e)!
              const p = data.data!.progress.byExam.get(e.id)
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="written-exam-option">
                    <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                    <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                    <span className="text-sm">อัตนัย {w.questionCount} ข้อ · {formatScore(w.maxScore)} คะแนน · {e.rooms.length} ห้อง</span>
                    <span className="mt-1">{p ? <Pill tone={p.complete > 0 ? 'secondary' : 'warning'}>ตรวจครบแล้ว {p.complete} คน</Pill> : <Pill tone="muted">ยังไม่ได้เริ่มกรอกคะแนน</Pill>}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }
  return <ExamScores key={exam.id} exam={exam} onPickExam={() => { setParams({}); data.reload() }} />
}

function ExamScores({ exam, onPickExam }: { exam: ExamSession; onPickExam: () => void }) {
  const { user } = useAuth()
  const [rebuild, setRebuild] = useState(false)
  const section = writtenOf(exam)!
  const state = useLoad(async () => {
    const [g, rooms, rows, options] = await Promise.all([
      getWrittenGrading(exam.id), getRoster(exam.rooms.map((r) => r.classroomId)), listWrittenScores(exam.id).catch(() => []), listDesignerOptions(exam.id).catch(() => []),
    ])
    return { grading: g.grading, rooms, rows, options }
  }, [exam.id])
  const archived = exam.status === 'archived'

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <Button variant="ghost" size="sm" onClick={onPickExam} className="-ml-2 mb-1" data-testid="written-back"><ArrowLeft className="size-4" />เลือกรายการสอบอื่น</Button>
        <h1 className="text-lg font-semibold leading-snug">ตรวจข้อเขียน · {exam.title}</h1>
        <p className="text-sm text-muted-foreground">{exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''} · อัตนัย {section.questionCount} ข้อ · คะแนนเต็ม {formatScore(section.maxScore)} · {exam.rooms.map((r) => r.classroomName).join(', ') || 'ยังไม่ได้เลือกห้องเรียน'}</p>
      </div>
      <ExamStatusPill status={exam.status} />
    </div>
  )
  const notice = (
    <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="written-private">
      <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
      คะแนนในหน้านี้เป็นฉบับร่างส่วนตัวของคุณครู ยังไม่ถูกบันทึกลงสมุดคะแนน ไม่ส่งการแจ้งเตือน และนักเรียนมองไม่เห็น
    </p>
  )

  if (state.loading && !state.data) return <div className="space-y-4">{header}<SkeletonRows rows={6} /></div>
  if (state.error || !state.data) return <div className="space-y-4">{header}<ErrorState message={state.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={state.reload} /></div>
  const { grading, rooms, rows, options } = state.data
  const anyMarks = rows.some((r) => Object.keys(r.marks).length > 0)
  const roomNames = new Map(exam.rooms.map((r) => [r.classroomId, r.classroomName]))
  const studentCount = rooms.reduce((n, r) => n + r.students.length, 0)
  const sectionMax = Math.round(section.maxScore * 100)
  const outdated = Boolean(grading && grading.totalMax !== sectionMax)

  if (!grading || rebuild) {
    return (
      <div className="space-y-4">
        {header}
        {notice}
        <SetupCard exam={exam} options={options} current={grading ? { source: grading.source, versionId: grading.docVersionId } : null}
          archived={archived} onCancel={grading ? () => setRebuild(false) : null} onDone={() => { setRebuild(false); state.reload() }} />
      </div>
    )
  }

  const source = grading.source === 'designer'
    ? `ข้อจากเอกสาร "${options.find((o) => o.versionId === grading.docVersionId)?.docName ?? 'ข้อสอบอัตนัย'}"`
    : 'ข้อตามที่รายการสอบกำหนด'
  return (
    <div className="space-y-4">
      {header}
      {notice}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="grading-source">
        <span>ตารางคะแนน {grading.items.length} ช่อง · {source} · นักเรียน {studentCount} คน</span>
        {!archived && !anyMarks && <Button variant="outline" size="sm" onClick={() => setRebuild(true)} data-testid="grading-rebuild">เปลี่ยนที่มาของข้อ</Button>}
      </div>
      {outdated && (
        <p className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive" role="alert" data-testid="grading-outdated">
          คะแนนเต็มอัตนัยของรายการสอบตอนนี้คือ {formatScore(section.maxScore)} แต่ตารางคะแนนสร้างไว้ที่ {formatCents(grading.totalMax)} คะแนน
          {anyMarks ? ' ตั้งค่ารายการสอบกลับเป็นค่าเดิมก่อน จึงจะกรอกคะแนนต่อได้' : ' กด "เปลี่ยนที่มาของข้อ" เพื่อสร้างตารางใหม่'}
        </p>
      )}
      {studentCount === 0 ? (
        <EmptyState icon={PenLine} title="ยังไม่มีนักเรียนในห้องเรียนของรายการสอบนี้">
          <p>เพิ่มนักเรียนในห้องเรียน หรือเลือกห้องเรียนในการตั้งค่ารายการสอบก่อน</p>
        </EmptyState>
      ) : (
        <WrittenScoreSheet key={grading.updatedAt} examId={exam.id} userId={user?.id ?? 'anon'} grading={grading} rooms={rooms} roomNames={roomNames}
          initialRows={rows} readOnlyNote={archived ? 'รายการสอบนี้เก็บเข้าคลังแล้ว ดูคะแนนได้อย่างเดียว' : outdated ? 'ดูคะแนนได้อย่างเดียวจนกว่าคะแนนเต็มอัตนัยของรายการสอบจะตรงกับตารางคะแนน' : null} />
      )}
    </div>
  )
}

function SetupCard({ exam, options, current, archived, onCancel, onDone }: {
  exam: ExamSession
  options: DesignerOption[]
  current: { source: 'config' | 'designer'; versionId: string | null } | null
  archived: boolean
  onCancel: (() => void) | null
  onDone: () => void
}) {
  const { toast } = useToast()
  const section = writtenOf(exam)!
  const [choice, setChoice] = useState<string>(current?.versionId ?? 'config')
  const [busy, setBusy] = useState(false)
  const each = section.questionScores ? section.questionScores.map((n) => formatScore(n)).join(', ') : `ข้อละประมาณ ${formatScore(Math.floor((section.maxScore * 100) / section.questionCount) / 100)}`
  const start = async () => {
    setBusy(true)
    try {
      await startWrittenGrading(exam.id, choice === 'config' ? null : choice)
      toast('สร้างตารางคะแนนแล้ว', 'success')
      onDone()
    } catch (e) { toast(learningErrorMessage(e, 'สร้างตารางคะแนนไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const opt = (value: string, title: string, detail: string, testId: string, warn?: string) => (
    <label className={cn('flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm', choice === value ? 'border-primary bg-primary/5' : 'border-border')} data-testid={testId}>
      <input type="radio" name="grading-source" value={value} checked={choice === value} onChange={() => setChoice(value)} className="mt-1" />
      <span className="min-w-0">
        <span className="block font-medium">{title}</span>
        <span className="block text-muted-foreground">{detail}</span>
        {warn && <span className="block text-destructive">{warn}</span>}
      </span>
    </label>
  )
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="grading-setup">
      <h2 className="font-semibold">{current ? 'เปลี่ยนที่มาของข้อในตารางคะแนน' : 'สร้างตารางกรอกคะแนนข้อเขียน'}</h2>
      <p className="text-sm text-muted-foreground">เลือกว่าคอลัมน์คะแนนมาจากไหน ไม่ต้องกรอกโจทย์ ระบบใช้จำนวนข้อและคะแนนเต็มที่ตั้งไว้แล้ว</p>
      <div className="space-y-2" role="radiogroup" aria-label="ที่มาของข้อ">
        {opt('config', 'ตามที่รายการสอบกำหนด', `${section.questionCount} ข้อ รวม ${formatScore(section.maxScore)} คะแนน (${each})`, 'source-config')}
        {options.map((o) => opt(o.versionId, `เอกสารข้อสอบอัตนัย "${o.docName}" ฉบับที่ ${o.version}`,
          `${o.questions} ข้อ${o.columns !== o.questions ? ` แยกข้อย่อยเป็น ${o.columns} ช่อง` : ''} รวม ${formatCents(o.total)} คะแนน`, 'source-designer',
          o.questions !== section.questionCount || o.total !== Math.round(section.maxScore * 100) ? 'จำนวนข้อหรือคะแนนรวมไม่ตรงกับรายการสอบ ใช้ไม่ได้' : undefined))}
        {options.length === 0 && <p className="flex items-center gap-2 text-xs text-muted-foreground"><FileText className="size-4" />ยังไม่มีเอกสารข้อสอบอัตนัยที่เผยแพร่แล้วของรายการสอบนี้ ใช้ข้อตามรายการสอบได้เลย</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <Button variant="outline" onClick={onCancel}>ยกเลิก</Button>}
        <Button onClick={start} disabled={busy || archived} data-testid="grading-start">{current ? 'สร้างตารางใหม่' : 'สร้างตารางคะแนน'}</Button>
      </div>
    </section>
  )
}
