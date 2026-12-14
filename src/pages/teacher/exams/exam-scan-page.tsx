import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Camera, CheckCircle2, Copy, FileWarning, Image as ImageIcon, Pause, Play, QrCode, RotateCcw, ScanLine, SearchCheck, Square, Upload, Users } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { StatGrid } from '@/components/ui/stat-grid'
import { stickyCell, TableFrame, tableHeadClass } from '@/components/ui/table-frame'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useToast } from '@/components/ui/toast'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { objectiveOf } from '@/features/exam-studio/omr/template-fit'
import { ScannerDialog } from '@/features/exam-studio/scan/scanner/scanner-dialog'
import { SentLedger } from '@/features/exam-studio/scan/scanner/capture-check'
import { ACCEPT } from '@/features/exam-studio/scan/input'
import { profileFor, type InkMode, type SourceKind } from '@/features/exam-studio/scan/profiles'
import { problemDetail, summarise } from '@/features/exam-studio/scan/scan-labels'
import { useScanQueue, type QueueItem } from '@/features/exam-studio/scan/use-scan-queue'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { BatchDonePrompt, QuickReviewOverlay, type QuickScope } from '@/features/exam-studio/review/quick-review'
import { countsOf } from '@/features/exam-studio/review/quick-model'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { learningErrorMessage } from '@/features/learning/errors'
import { getScanContext, listScanResults, scanImageUrl, type ScanResultRow } from '@/services/exam-scan-service'
import { listReviewResults } from '@/services/exam-review-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'

type Filter = 'all' | 'read' | 'needs_review' | 'unreadable'

/** สแกนข้อสอบ — read the bubbles of printed answer sheets on this device; results stay private. */
export function ExamScanPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, probe] = await Promise.all([listExamSessions(), listScanResults('00000000-0000-0000-0000-000000000000')])
    return { exams, installed: probe.installed }
  })

  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState what="ข้อมูลรายการสอบ" message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed || !data.data.installed) {
    return (
      <EmptyState icon={ScanLine} title="เครื่องมือสแกนข้อสอบยังไม่ได้ติดตั้งในฐานข้อมูล" testId="scan-not-installed">
        <p>ผู้ดูแลระบบต้องรัน Migration 0047, 0048, 0050 และ 0051 ก่อน ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
      </EmptyState>
    )
  }
  const all = data.data.exams.items.filter((e) => objectiveOf(e))
  const exam = all.find((e) => e.id === examId) ?? null
  if (!exam) {
    const usable = all.filter((e) => e.status !== 'archived')
    return (
      <div className="space-y-4" data-testid="scan-exam-picker">
        <div>
          <h1 className="text-lg font-semibold">สแกนข้อสอบ</h1>
          <p className="mt-1 text-sm text-muted-foreground">เลือกรายการสอบ แล้วส่งภาพหรือ PDF ของกระดาษคำตอบที่พิมพ์จากระบบนี้ ระบบอ่านรอยฝนบนเครื่องของคุณครู ผลที่ได้เป็นผลเบื้องต้นและเห็นเฉพาะคุณครู</p>
        </div>
        {examId && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="scan-exam-missing">ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนปรนัย</p>}
        {usable.length === 0 ? (
          <EmptyState icon={ScanLine} title="ยังไม่มีรายการสอบที่มีส่วนปรนัย">
            <p>สร้างรายการสอบ พิมพ์กระดาษคำตอบ และกำหนดเฉลยก่อน แล้วกลับมาสแกน</p>
            <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {usable.map((e) => {
              const sec = objectiveOf(e)!
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="scan-exam-option">
                    <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                    <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                    <span className="text-sm">ปรนัย {sec.questionCount} ข้อ · {sec.choiceCount ?? 4} ตัวเลือก · {formatScore(sec.maxScore)} คะแนน</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }
  return <Scanner key={exam.id} exam={exam} onBack={() => setParams({})} />
}

function Scanner({ exam, onBack }: { exam: ExamSession; onBack: () => void }) {
  const { toast } = useToast()
  const [ink, setInk] = useState<InkMode>('pencil')
  const [source, setSource] = useState<SourceKind>('scanner')
  const [filter, setFilter] = useState<Filter>('all')
  const [camera, setCamera] = useState(false)
  // what the scanner already sent from this page: closing and reopening it must not forget
  const sentLedger = useRef(new SentLedger())
  const [view, setView] = useState<ScanResultRow | null>(null)
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const sec = objectiveOf(exam)!
  const archived = exam.status === 'archived'

  const ctx = useLoad(() => getScanContext(exam.id), [exam.id])
  const results = useLoad(() => listScanResults(exam.id), [exam.id])
  const reloadResults = results.reload
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  // many sheets are stored per minute: refresh the list at most about once a second
  const onStored = useCallback(() => { if (pending.current) return; pending.current = setTimeout(() => { pending.current = null; reloadResults() }, 900) }, [reloadResults])
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current) }, [])

  const profile = useMemo(() => profileFor(ink, source), [ink, source])
  // Quick Review: batches finished while the teacher was still photographing wait until the camera closes
  const [finished, setFinished] = useState<string[]>([])
  const [quick, setQuick] = useState<QuickScope | null>(null)
  const onBatchDone = useCallback((batchId: string) => setFinished((f) => (f.includes(batchId) ? f : [...f, batchId])), [setFinished])
  const clearFinished = useCallback(() => setFinished([]), [])
  const onAllRead = useCallback((sheets: number) => toast(`อ่านครบ ${sheets} แผ่น ไม่มีข้อที่ต้องตรวจทาน`, 'success'), [toast])
  const queue = useScanQueue(exam.id, ctx.data ?? null, profile, onStored, onBatchDone)
  const busy = queue.state !== 'idle'
  const rows = useMemo(() => results.data?.items ?? [], [results.data])
  const sum = useMemo(() => summarise(rows), [rows])
  const shown = filter === 'all' ? rows : rows.filter((r) => r.status === filter)
  const failed = queue.items.filter((i) => i.state === 'error')
  const done = queue.items.filter((i) => i.state === 'done').length
  const noSheets = ctx.data ? Object.keys(ctx.data.codes).length === 0 : false
  const promptScope = useMemo<QuickScope | null>(() => (finished.length > 0 && !camera && !busy && !quick ? { examId: exam.id, batchIds: finished } : null), [finished, camera, busy, quick, exam.id])
  // what is still waiting for the teacher across every batch of this exam
  const waitingLoad = useLoad(() => listReviewResults({ examId: exam.id }), [exam.id, results.data])
  const waiting = useMemo(() => countsOf(waitingLoad.data ?? []), [waitingLoad.data])

  const addFiles = (list: FileList | File[] | null) => {
    const files = [...(list ?? [])]
    if (!files.length) return
    if (archived) { toast('รายการสอบนี้เก็บเข้าคลังแล้ว สแกนเพิ่มไม่ได้', 'error'); return }
    queue.add(files)
  }

  if (ctx.loading && !ctx.data) return <SkeletonRows rows={5} />
  if (ctx.error) return <ErrorState message={ctx.error} onRetry={ctx.reload} />

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="scan-page">
      {/* the exam itself is named in the Studio header; this strip is the state of the scanning job */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="mr-auto text-base font-semibold leading-snug sm:text-lg">สแกนข้อสอบ <span className="text-sm font-normal text-muted-foreground">· ปรนัย {sec.questionCount} ข้อ · {formatScore(sec.maxScore)} คะแนน</span></h1>
        <Button variant="ghost" size="sm" className="shrink-0" onClick={onBack} disabled={busy} data-testid="scan-change-exam">เปลี่ยนรายการสอบ</Button>
      </div>
      <dl className="grid grid-cols-5 divide-x divide-border overflow-hidden rounded-[var(--radius-2xl)] border border-border bg-card text-center" aria-label="ความคืบหน้าการสแกน" data-testid="scan-workspace">
        {([
          ['sheets', 'กระดาษที่ออก', ctx.data?.activeSheets ?? 0, ''],
          ['scanned', 'สแกนแล้ว', sum.students, 'text-success'],
          ['review', 'ต้องตรวจทาน', sum.needsReview, sum.needsReview > 0 ? 'text-warning' : ''],
          ['left', 'ยังไม่สแกน', Math.max((ctx.data?.activeSheets ?? 0) - sum.students, 0), ''],
          ['unreadable', 'อ่านไม่ได้', sum.unreadable, sum.unreadable > 0 ? 'text-destructive' : ''],
        ] as const).map(([key, label, value, tone]) => (
          <div key={key} className="min-w-0 px-1 py-2 sm:px-3" data-testid={`scan-workspace-${key}`}>
            <dd className={`text-lg font-semibold tabular-nums leading-6 sm:text-2xl sm:leading-8 ${tone}`}>{results.data ? value : '–'}</dd>
            <dt className="kc-label text-[11px] leading-4 text-muted-foreground sm:text-xs">{label}</dt>
          </div>
        ))}
      </dl>

      <Notice tone="private" compact testId="scan-private-note">
        คะแนนในหน้านี้เป็น<strong>ผลเบื้องต้น</strong> เห็นเฉพาะคุณครูเจ้าของรายการสอบ ยังไม่ถูกบันทึกลงสมุดคะแนน ไม่แจ้งเตือนนักเรียน และนักเรียนมองไม่เห็น ข้อที่ระบบไม่มั่นใจจะไม่ถูกเดา แต่ส่งให้คุณครูตรวจทาน
      </Notice>

      {archived && <Notice tone="warning" alert testId="scan-archived">รายการสอบนี้เก็บเข้าคลังแล้ว ดูผลสแกนเดิมได้ แต่สแกนเพิ่มไม่ได้</Notice>}
      {noSheets && !archived && (
        <Notice tone="warning" alert testId="scan-no-sheets">
          รายการสอบนี้ยังไม่ได้ออกกระดาษคำตอบ ระบบจึงไม่รู้จัก QR ใด ๆ <Link className="font-medium text-primary underline" to={`${STUDIO_BASE}/sheets?exam=${exam.id}`}>ไปออกแบบและพิมพ์กระดาษคำตอบ</Link>
        </Notice>
      )}

      {!archived && (
        <section className="space-y-4 rounded-2xl border border-border bg-card p-3 shadow-soft sm:p-4" aria-label="ตั้งค่าและส่งไฟล์">
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
            <fieldset disabled={busy}>
              <legend className="mb-1.5 text-sm font-medium">นักเรียนฝนด้วย</legend>
              <Chips label="ชนิดหมึก" value={ink} onChange={setInk} options={[{ key: 'pencil', label: 'ดินสอ 2B' }, { key: 'blue_pen', label: 'ปากกาน้ำเงิน' }]} />
            </fieldset>
            <fieldset disabled={busy}>
              <legend className="mb-1.5 text-sm font-medium">ภาพมาจาก</legend>
              <Chips label="ที่มาของภาพ" value={source} onChange={setSource} options={[{ key: 'scanner', label: 'เครื่องสแกน / PDF' }, { key: 'camera', label: 'กล้องมือถือ' }]} />
            </fieldset>
          </div>
          <div
            onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) }}
            className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-3 text-center transition sm:p-5 ${over ? 'border-primary bg-primary/5' : 'border-border'}`} data-testid="scan-drop">
            <Upload className="hidden size-7 text-muted-foreground sm:block" aria-hidden />
            <p className="text-xs text-muted-foreground sm:text-sm sm:text-foreground">ลากไฟล์มาวาง หรือเลือกไฟล์ JPG, PNG, PDF (หลายไฟล์และ PDF หลายหน้าได้)</p>
            {/* the main action follows the chosen source: camera photos → ถ่ายด้วยกล้อง, scanner / PDF → เลือกไฟล์ */}
            <div className={`grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-center ${source === 'camera' ? '[&>*:first-child]:order-2' : ''}`}>
              <Button variant={source === 'camera' ? 'outline' : 'default'} className="max-sm:h-11" onClick={() => picker.current?.click()} data-testid="scan-pick"><Upload className="size-4" />อัปโหลดกระดาษ</Button>
              <Button variant={source === 'camera' ? 'default' : 'outline'} className="max-sm:h-11" onClick={() => { setSource('camera'); setCamera(true) }} disabled={queue.state === 'paused'} data-testid="scan-open-camera"><Camera className="size-4" />เปิดกล้องสแกน</Button>
            </div>
            <input ref={picker} type="file" accept={ACCEPT} multiple hidden data-testid="scan-file-input" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
          </div>
          <details className="text-sm text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">คำแนะนำเพื่อให้อ่านได้แม่น</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>เครื่องสแกน: ตั้งความละเอียดประมาณ 300 dpi สีหรือเทา (ไม่ใช่ขาวดำล้วน) บันทึกเป็น PDF หรือ JPG</li>
              <li>กล้องมือถือ: ให้เห็นสี่เหลี่ยมดำครบทั้งสี่มุมและ QR ถือกล้องขนานกับกระดาษ แสงสม่ำเสมอ ไม่มีเงามือ</li>
              <li>กระดาษ A4 ที่พิมพ์สองชุดสแกนทั้งแผ่นได้เลย ระบบหาแต่ละชุดจากเครื่องหมายมุมของชุดนั้นเอง</li>
              <li>ถ้านักเรียนใช้ปากกาน้ำเงิน ต้องเลือกโหมดปากกาน้ำเงินก่อนสแกน</li>
              <li>ค่าการอ่านชุดนี้ปรับจากภาพจำลอง ยังไม่ได้ปรับกับกระดาษจริงของโรงเรียน ควรเทียบกับการตรวจมือหนึ่งห้องก่อนใช้จริง</li>
            </ul>
          </details>
        </section>
      )}

      {queue.items.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" aria-label="คิวสแกน" data-testid="scan-queue">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">คิวสแกน <span className="text-sm font-normal text-muted-foreground" data-testid="scan-progress">{done}/{queue.items.length} ไฟล์{queue.engine === 'loading' ? ' · กำลังเตรียมตัวอ่าน (ครั้งแรกใช้เวลาสักครู่)' : ''}{queue.state === 'paused' ? ' · หยุดชั่วคราว' : ''}</span></h2>
            <div className="flex flex-wrap gap-2">
              {queue.state === 'running' && <Button size="sm" variant="outline" onClick={queue.pause} data-testid="scan-pause"><Pause className="size-4" />หยุดชั่วคราว</Button>}
              {queue.state === 'paused' && <Button size="sm" onClick={queue.resume} data-testid="scan-resume"><Play className="size-4" />ทำต่อ</Button>}
              {busy && <Button size="sm" variant="outline" onClick={queue.cancel} data-testid="scan-cancel"><Square className="size-4" />ยกเลิกที่เหลือ</Button>}
              {!busy && queue.items.some((i) => i.state === 'error' || i.state === 'cancelled') && <Button size="sm" variant="outline" onClick={queue.retry} data-testid="scan-retry"><RotateCcw className="size-4" />ลองใหม่</Button>}
              {!busy && <Button size="sm" variant="ghost" onClick={queue.clear} data-testid="scan-clear">ล้างคิว</Button>}
            </div>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="ความคืบหน้าการสแกน" aria-valuemin={0} aria-valuemax={queue.items.length} aria-valuenow={queue.items.filter((i) => i.state !== 'waiting' && i.state !== 'working').length}>
            <div className="h-full bg-primary transition-all" style={{ width: `${(queue.items.filter((i) => i.state !== 'waiting' && i.state !== 'working').length / queue.items.length) * 100}%` }} />
          </div>
          {queue.engine === 'failed' && <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert">เริ่มตัวอ่านบนอุปกรณ์นี้ไม่สำเร็จ ลองใช้ Chrome หรือ Edge รุ่นล่าสุด แล้วกด "ลองใหม่"</p>}
          <ul className="max-h-64 divide-y divide-border overflow-y-auto text-sm">
            {queue.items.map((i) => <QueueRow key={i.id} item={i} />)}
          </ul>
          {failed.length > 0 && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm" role="alert" data-testid="scan-errors">
              <p className="font-medium">ไฟล์ที่อ่านไม่สำเร็จ {failed.length} ไฟล์</p>
              <ul className="mt-1 list-disc pl-5">{failed.map((i) => <li key={i.id} className="break-words">{i.name}: {i.error}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      {!busy && waiting.answer_uncertain > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/50 bg-warning/5 p-3 sm:p-4" data-testid="quick-pending">
          <p className="text-sm"><strong data-testid="quick-pending-sheets">{waiting.answer_uncertain}</strong> แผ่นมีข้อที่ระบบไม่มั่นใจ รวม <strong data-testid="quick-pending-questions">{waiting.questions}</strong> ข้อ — ตรวจทีละข้อได้ในหน้านี้</p>
          <Button onClick={() => setQuick({ examId: exam.id, batchIds: null })} data-testid="quick-pending-open"><SearchCheck className="size-4" />ตรวจทานด่วน</Button>
        </div>
      )}

      <section className="space-y-3" aria-label="สรุปผลสแกนเบื้องต้น">
        <h2 className="font-semibold">สรุปผลสแกนเบื้องต้น</h2>
        {results.error ? <ErrorState what="ผลสแกน" message={results.error} onRetry={results.reload} /> : (
          <>
            <StatGrid testId="scan-summary">
              <StatCard icon={Users} label="นักเรียนที่ตรวจพบ" value={String(sum.students)} sub={`จากกระดาษ ${sum.total - sum.noSheet} ใบ`} testId="scan-stat-students" />
              <StatCard icon={CheckCircle2} label="อ่านสำเร็จ" value={String(sum.read)} sub={`มีคะแนนเบื้องต้น ${sum.scored} ใบ`} tone="secondary" testId="scan-stat-read" />
              <StatCard icon={SearchCheck} label="ต้องตรวจทาน" value={String(sum.needsReview)} sub={`รวม ${sum.reviewQuestions} ข้อ`} tone="warning" testId="scan-stat-review" />
              <StatCard icon={FileWarning} label="อ่านไม่ได้" value={String(sum.unreadable)} sub={`ไม่พบกระดาษ ${sum.noSheet} หน้า`} tone="error" testId="scan-stat-unreadable" />
              <StatCard icon={QrCode} label="QR มีปัญหา" value={String(sum.qr)} tone="warning" testId="scan-stat-qr" />
              <StatCard icon={Copy} label="กระดาษซ้ำ" value={String(sum.duplicates)} tone="warning" testId="scan-stat-duplicates" />
              <StatCard icon={AlertTriangle} label="ข้อผิดพลาดการประมวลผล" value={String(failed.length)} sub="ของคิวปัจจุบัน" tone="error" testId="scan-stat-errors" />
              <StatCard icon={ScanLine} label="ผลสแกนทั้งหมด" value={String(sum.total)} testId="scan-stat-total" />
            </StatGrid>
            {rows.length === 0 ? (
              <EmptyState icon={ScanLine} title="ยังไม่มีผลสแกนของรายการสอบนี้" testId="scan-empty"><p>ส่งไฟล์หรือถ่ายภาพกระดาษคำตอบเพื่อเริ่มต้น</p></EmptyState>
            ) : (
              <>
                <Chips label="กรองผลสแกน" value={filter} onChange={setFilter} options={[{ key: 'all', label: 'ทั้งหมด', count: rows.length }, { key: 'read', label: 'อ่านสำเร็จ', count: sum.read }, { key: 'needs_review', label: 'ต้องตรวจทาน', count: sum.needsReview }, { key: 'unreadable', label: 'อ่านไม่ได้', count: sum.unreadable }]} />
                <TableFrame label="ผลสแกน">
                  <table className="w-full min-w-[640px] text-sm" data-testid="scan-results">
                    <thead className={tableHeadClass}>
                      <tr><th className={`${stickyCell} px-3 py-2 font-medium`}>นักเรียน</th><th className="px-3 py-2 font-medium">ห้อง</th><th className="px-3 py-2 font-medium">สถานะ</th><th className="px-3 py-2 text-right font-medium">คะแนนเบื้องต้น</th><th className="px-3 py-2 font-medium">ไฟล์</th><th className="px-3 py-2"><span className="sr-only">ภาพ</span></th></tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {shown.map((r) => (
                        <tr key={r.id} data-testid="scan-row" data-status={r.status} data-problem={r.problem ?? ''}>
                          <td className={`${stickyCell} max-w-[11rem] px-3 py-2 sm:max-w-none`}>{r.studentName ? <>{r.studentNumber !== null && <span className="text-muted-foreground">เลขที่ {r.studentNumber} · </span>}{r.studentName}</> : <span className="text-muted-foreground">{r.sheetCode ? 'กระดาษไม่ระบุชื่อ' : 'ไม่ทราบ'}</span>}{r.setLabel ? <span className="text-muted-foreground"> · ชุด {r.setLabel}</span> : null}</td>
                          <td className="px-3 py-2">{r.classroomName ?? '–'}</td>
                          <td className="px-3 py-2">
                            <Pill tone={r.status === 'read' ? 'secondary' : r.status === 'needs_review' ? 'warning' : 'error'}>{r.status === 'read' ? 'อ่านสำเร็จ' : r.status === 'needs_review' ? 'ต้องตรวจทาน' : 'อ่านไม่ได้'}</Pill>
                            {(r.problem || r.reviewCount > 0) && <span className="mt-0.5 block text-xs text-muted-foreground">{[r.problem ? problemDetail(r.problem, r.noSheetStage, r.geometry) : null, r.reviewCount > 0 ? `${r.reviewCount} ข้อไม่ชัด` : null].filter(Boolean).join(' · ')}</span>}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums" data-testid="scan-score">{r.preliminaryScore !== null ? `${formatScore(r.preliminaryScore)}${r.sectionMax !== null ? ` / ${formatScore(r.sectionMax)}` : ''}` : <span className="text-muted-foreground">{r.status === 'unreadable' ? '–' : r.problem && ['no_key', 'set_unknown', 'set_mismatch', 'incompatible'].includes(r.problem) ? 'ยังไม่มีคะแนน' : 'รอตรวจทาน'}</span>}</td>
                          <td className="max-w-[12rem] truncate px-3 py-2 text-muted-foreground" title={`${r.sourceName} หน้า ${r.sourcePage}`}>{r.sourceName}{r.sourcePage > 1 ? ` (หน้า ${r.sourcePage})` : ''}</td>
                          <td className="px-3 py-2 text-right">{r.imagePath && <Button size="sm" variant="ghost" onClick={() => setView(r)} data-testid="scan-view"><ImageIcon className="size-4" />ดูภาพ</Button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableFrame>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">แก้ผลที่อ่านไม่ชัด ระบุกระดาษที่อ่าน QR ไม่ได้ และยืนยันผลได้ในเมนู "ตรวจทานผล" ผลอ่านดิบของเครื่องถูกเก็บไว้และแก้ไขไม่ได้</p>
                  <Button asChild size="sm" variant="outline"><Link to={`${STUDIO_BASE}/review?exam=${exam.id}`} data-testid="scan-to-review"><SearchCheck className="size-4" />ไปตรวจทานผล</Link></Button>
                </div>
              </>
            )}
          </>
        )}
      </section>

      <ScannerDialog key={camera ? 'camera-open' : 'camera-closed'} sent={sentLedger} open={camera} onOpenChange={setCamera} context={ctx.data ?? null} profile={profile} examTitle={exam.title}
        onConfirm={(f, note) => { if (archived) { toast('รายการสอบนี้เก็บเข้าคลังแล้ว สแกนเพิ่มไม่ได้', 'error'); return } queue.add([f], note) }}
        counts={{ waiting: queue.items.filter((i) => i.state === 'waiting' || i.state === 'working').length, read: sum.read, review: sum.needsReview, unreadable: sum.unreadable }} />
      <ImageDialog row={view} onClose={() => setView(null)} onError={(m) => toast(m, 'error')} />
      <BatchDonePrompt scope={promptScope} onLater={clearFinished} onAllRead={onAllRead} onStart={() => { setQuick(promptScope); setFinished([]) }} />
      {quick && (
        <QuickReviewOverlay scope={quick} title={exam.title}
          onClose={(changed) => { setQuick(null); if (changed) reloadResults(); else waitingLoad.reload() }}
          onRetake={() => { setQuick(null); if (archived) { toast('รายการสอบนี้เก็บเข้าคลังแล้ว สแกนเพิ่มไม่ได้', 'error'); return } setSource('camera'); setCamera(true) }} />
      )}
    </div>
  )
}

const STATE_LABEL: Record<QueueItem['state'], string> = { waiting: 'รอคิว', working: 'กำลังอ่าน', done: 'เสร็จ', error: 'ไม่สำเร็จ', cancelled: 'ยกเลิก' }

function QueueRow({ item }: { item: QueueItem }) {
  return (
    <li className="flex items-center justify-between gap-3 py-1.5" data-testid="scan-queue-item" data-state={item.state}>
      <span className="min-w-0 truncate" title={item.name}>{item.name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">
        {item.state === 'working' && item.pages > 0 ? `หน้า ${item.page}/${item.pages} · ` : ''}{item.sheets > 0 ? `${item.sheets} ใบ · ` : ''}
        <span className={item.state === 'error' ? 'text-destructive' : item.state === 'done' ? 'text-success' : ''}>{STATE_LABEL[item.state]}</span>
      </span>
    </li>
  )
}

function ImageDialog({ row, onClose, onError }: { row: ScanResultRow | null; onClose: () => void; onError: (m: string) => void }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    setUrl(null)
    if (!row?.imagePath) return
    let gone = false
    scanImageUrl(row.imagePath).then((u) => { if (!gone) setUrl(u) }).catch((e) => { if (!gone) { onError(learningErrorMessage(e, 'เปิดภาพไม่สำเร็จ')); onClose() } })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [row?.id])
  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-3xl" data-testid="scan-image">
        <DialogHeader>
          <DialogTitle>{row?.studentName ?? 'ภาพที่สแกน'}</DialogTitle>
          <DialogDescription>{row ? `${row.sourceName}${row.sourcePage > 1 ? ` หน้า ${row.sourcePage}` : ''} · ภาพที่ระบบจัดให้ตรงแล้ว เปิดได้เฉพาะคุณครูเจ้าของรายการสอบ ลิงก์หมดอายุใน 5 นาที` : ''}</DialogDescription>
        </DialogHeader>
        {url ? <img src={url} alt="ภาพกระดาษคำตอบที่สแกน" className="w-full rounded-lg border border-border" data-testid="scan-image-img" /> : <SkeletonRows rows={3} />}
      </DialogContent>
    </Dialog>
  )
}
