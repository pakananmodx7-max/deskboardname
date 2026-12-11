import { useState } from 'react'
import { HardDrive, History, Lock, ScanLine, SearchCheck, Trash2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { objectiveOf } from '@/features/exam-studio/omr/template-fit'
import { formatBytes } from '@/features/exam-studio/review/model'
import { ReasonDialog } from '@/features/exam-studio/review/reason-dialog'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { deleteUnneededImages, getStorageSummary, listScanBatches } from '@/services/exam-review-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'

const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

/** ตรวจทานผล — pick an exam, then a scan batch to review; also where the stored pictures are looked after. */
export function ExamReviewPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, probe] = await Promise.all([listExamSessions(), listScanBatches('00000000-0000-0000-0000-000000000000')])
    return { exams, installed: probe.installed }
  })

  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed || !data.data.installed) {
    return (
      <EmptyState icon={SearchCheck} title="เครื่องมือตรวจทานผลยังไม่ได้ติดตั้งในฐานข้อมูล" testId="review-not-installed">
        <p>ผู้ดูแลระบบต้องรัน Migration 0051 และ 0052 ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
      </EmptyState>
    )
  }
  const all = data.data.exams.items.filter((e) => objectiveOf(e))
  const exam = all.find((e) => e.id === examId) ?? null
  if (!exam) {
    return (
      <div className="space-y-4" data-testid="review-exam-picker">
        <div>
          <h1 className="text-lg font-semibold">ตรวจทานผล</h1>
          <p className="mt-1 text-sm text-muted-foreground">เลือกรายการสอบ เพื่อตรวจข้อที่เครื่องอ่านไม่ชัดเทียบกับภาพกระดาษจริง ระบุกระดาษที่อ่าน QR ไม่ได้ เลือกผลของกระดาษที่สแกนซ้ำ แล้วยืนยันผลทีละใบ</p>
        </div>
        {examId && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert">ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนปรนัย</p>}
        {all.length === 0 ? (
          <EmptyState icon={SearchCheck} title="ยังไม่มีรายการสอบที่มีส่วนปรนัย"><p>สร้างรายการสอบ พิมพ์กระดาษคำตอบ กำหนดเฉลย และสแกนก่อน</p></EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {all.map((e) => {
              const sec = objectiveOf(e)!
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="review-exam-option">
                    <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                    <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                    <span className="text-sm">ปรนัย {sec.questionCount} ข้อ · {formatScore(sec.maxScore)} คะแนน</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }
  return <ExamReview key={exam.id} exam={exam} onBack={() => setParams({})} />
}

function ExamReview({ exam, onBack }: { exam: ExamSession; onBack: () => void }) {
  const { toast } = useToast()
  const batches = useLoad(() => listScanBatches(exam.id), [exam.id])
  const storage = useLoad(() => getStorageSummary(exam.id), [exam.id])
  const [remove, setRemove] = useState(false)
  const items = (batches.data?.items ?? []).filter((b) => b.total > 0)
  const archived = exam.status === 'archived'
  const s = storage.data
  const deletable = s ? s.notNeeded.files + s.released.files + s.unattached.files : 0
  const deletableBytes = s ? s.notNeeded.bytes + s.released.bytes + s.unattached.bytes : 0

  return (
    <div className="space-y-5" data-testid="review-hub">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-snug">ตรวจทานผล · {exam.title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild><Link to={`${STUDIO_BASE}/history?exam=${exam.id}`} data-testid="hub-history"><History className="size-4" />ประวัติการตรวจ</Link></Button>
          <Button variant="outline" size="sm" onClick={onBack} data-testid="hub-change-exam">เปลี่ยนรายการสอบ</Button>
        </div>
      </div>
      <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
        <Lock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <span>การตรวจทานและการยืนยันกระดาษ<strong>ยังไม่</strong>บันทึกคะแนนลงสมุดคะแนน ไม่แจ้งเตือน และไม่เผยแพร่ให้นักเรียน</span>
      </p>

      <section className="space-y-3" aria-label="ชุดสแกน">
        <h2 className="font-semibold">ชุดสแกนของรายการสอบนี้</h2>
        {batches.error ? <ErrorState message={batches.error} onRetry={batches.reload} /> : batches.loading && !batches.data ? <SkeletonRows rows={3} /> : items.length === 0 ? (
          <EmptyState icon={ScanLine} title="ยังไม่มีผลสแกนของรายการสอบนี้" testId="hub-empty"><p>สแกนกระดาษคำตอบก่อน แล้วกลับมาตรวจทาน</p>{!archived && <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/scan?exam=${exam.id}`}>ไปสแกนข้อสอบ</Link></Button>}</EmptyState>
        ) : (
          <>
            <ul className="space-y-2" data-testid="hub-batches">
              {items.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="hub-batch">
                  <div className="min-w-0">
                    <p className="font-medium">สแกนเมื่อ {when(b.createdAt)}</p>
                    <p className="text-sm text-muted-foreground">{b.ink === 'pencil' ? 'ดินสอ' : 'ปากกาน้ำเงิน'} · {b.source === 'camera' ? 'กล้อง' : 'สแกนเนอร์/ไฟล์'} · {b.total} ใบ · ยืนยันแล้ว {b.confirmed}{b.setAside ? ` · ไม่ใช้ ${b.setAside}` : ''}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {b.todo > 0 ? <Pill tone="warning">รอตรวจทาน {b.todo} ใบ</Pill> : b.confirmed + b.setAside === b.total ? <Pill tone="secondary">ตรวจทานครบ</Pill> : <Pill tone="primary">พร้อมยืนยัน</Pill>}
                    <Button asChild size="sm"><Link to={`${STUDIO_BASE}/scan/${b.id}/review`} data-testid="hub-open-batch">ตรวจทาน</Link></Button>
                  </div>
                </li>
              ))}
            </ul>
            <Button asChild variant="outline" size="sm"><Link to={`${STUDIO_BASE}/scan/${items[0].id}/review?scope=exam`} data-testid="hub-open-exam">ดูผลสแกนทั้งรายการสอบในหน้าเดียว</Link></Button>
          </>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" aria-label="ไฟล์ภาพที่เก็บไว้" data-testid="hub-storage">
        <h2 className="flex items-center gap-2 font-semibold"><HardDrive className="size-4" aria-hidden />ภาพกระดาษคำตอบที่เก็บไว้</h2>
        {storage.error ? <ErrorState message={storage.error} onRetry={storage.reload} /> : !s ? <SkeletonRows rows={2} /> : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">ไฟล์ทั้งหมด</dt><dd className="font-semibold tabular-nums" data-testid="storage-files">{s.files} ไฟล์ · {formatBytes(s.bytes)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">ใช้ตรวจสอบย้อนหลัง (ลบไม่ได้)</dt><dd className="tabular-nums" data-testid="storage-in-use">{s.inUse.files} ไฟล์ · {formatBytes(s.inUse.bytes)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">ของผลที่ไม่ใช้แล้ว</dt><dd className="tabular-nums" data-testid="storage-not-needed">{s.notNeeded.files + s.released.files} ไฟล์ · {formatBytes(s.notNeeded.bytes + s.released.bytes)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">ไฟล์ที่ไม่มีผลสแกนอ้างถึง</dt><dd className="tabular-nums" data-testid="storage-unattached">{s.unattached.files} ไฟล์ · {formatBytes(s.unattached.bytes)}</dd></div>
            </dl>
            {s.missing > 0 && <p className="text-sm text-warning" role="alert">มีผลสแกน {s.missing} รายการที่ไฟล์ภาพหายไปโดยไม่ได้ผ่านการลบในระบบ</p>}
            <p className="text-sm text-muted-foreground" data-testid="storage-retention">
              {s.retention.autoDelete && s.retention.keepDays !== null ? `นโยบายที่อนุมัติแล้ว: เก็บ ${s.retention.keepDays} วัน` : 'ยังไม่มีนโยบายระยะเวลาเก็บรักษาที่ได้รับอนุมัติ ระบบจึงไม่ลบไฟล์ใดตามเวลาโดยอัตโนมัติ'} ภาพของผลที่ยังใช้งานหรือยืนยันแล้วลบไม่ได้ เพราะต้องใช้ตรวจสอบย้อนหลัง ลบได้เฉพาะภาพของผลที่คุณครูเลือก "ไม่ใช้ผลนี้" และไฟล์ที่ไม่มีผลสแกนอ้างถึง
            </p>
            {!archived && <Button variant="outline-destructive" size="sm" onClick={() => setRemove(true)} disabled={deletable === 0} data-testid="storage-delete"><Trash2 className="size-4" />ลบภาพที่ไม่จำเป็น ({deletable} ไฟล์ · {formatBytes(deletableBytes)})</Button>}
          </>
        )}
      </section>

      <ReasonDialog open={remove} onOpenChange={setRemove} title={`ลบภาพที่ไม่จำเป็น ${deletable} ไฟล์`} confirmLabel="ลบภาพเหล่านี้ถาวร" presets={['ผลเหล่านี้ไม่ใช้แล้ว', 'สแกนใหม่แล้ว ภาพเดิมไม่จำเป็น']} testId="storage-dialog"
        description={`จะลบถาวรเฉพาะภาพของผลที่ "ไม่ใช้ผลนี้" และไฟล์ที่ไม่มีผลสแกนอ้างถึง รวม ${formatBytes(deletableBytes)}\nผลกระทบ: ผลสแกนที่ไม่ใช้แล้วจะนำกลับมาใช้ได้ แต่จะไม่มีภาพให้ดู ภาพของผลที่ใช้งานอยู่ ${s?.inUse.files ?? 0} ไฟล์ไม่ถูกแตะต้อง\nการลบถูกบันทึกในประวัติ และย้อนกลับไม่ได้`}
        onConfirm={async (reason) => {
          try {
            const out = await deleteUnneededImages(exam.id, reason)
            toast(out.failed ? `ลบแล้ว ${out.deleted} ไฟล์ ลบไม่สำเร็จ ${out.failed} ไฟล์` : `ลบแล้ว ${out.deleted} ไฟล์`, out.failed ? 'error' : 'success')
            setRemove(false); storage.reload()
          } catch (e) { toast(learningErrorMessage(e, 'ลบภาพไม่สำเร็จ'), 'error') }
        }} />
    </div>
  )
}
