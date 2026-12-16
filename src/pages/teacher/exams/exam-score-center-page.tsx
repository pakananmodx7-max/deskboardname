import { ArrowLeft, BookCheck, Download, FileSpreadsheet, FileText, Megaphone, RefreshCw, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { FilterChip } from '@/components/ui/filter-chip'
import { Notice } from '@/components/ui/notice'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { CenterCards, CenterTable, StudentDialog } from '@/features/exam-studio/score-center/center-ui'
import {
  NO_FILTER, SORT_LABEL, STATUS_LABEL, STATUS_ORDER, applyFilter, buildCsv, countByStatus, readyToReview,
  writtenLink, type CenterFilter, type CenterStudent, type ScoreCenter, type SortKey,
} from '@/features/exam-studio/score-center/model'
import { createScoreReportPdf } from '@/features/exam-studio/score-center/report-pdf'
import { ReportPdfDialog } from '@/features/exam-studio/score-center/report-pdf-dialog'
import { initialOptions, loadSavedOptions, saveOptions, type ReportPdfOptions } from '@/features/exam-studio/score-center/report-pdf-options'
import { useReportTeacherName } from '@/features/reports-missing/use-report-teacher-name'
import { QuickPublishDialog } from '@/features/exam-studio/publication/quick-publish-dialog'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { useNarrow } from '@/features/exam-studio/written-scores/use-narrow'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { downloadBlob } from '@/lib/export/download-blob'
import { cn } from '@/lib/utils'
import { getExamSession, listExamSessions } from '@/services/exam-studio-service'
import { getScoreCenter, logScoreExport, reviewScores, withdrawReviews } from '@/services/exam-score-center-service'

/** จัดการคะแนน — pick an exam (Phase 11.8: the score centre; gradebook and publishing come later) */
export function ExamScorePickerPage() {
  const navigate = useNavigate()
  const data = useLoad(() => listExamSessions())
  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState what="คะแนน" message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  const usable = data.data.items.filter((e) => e.status !== 'archived')
  return (
    <div className="space-y-4" data-testid="center-exam-picker">
      <div>
        <h1 className="text-lg font-semibold">จัดการคะแนน</h1>
        <p className="mt-1 text-sm text-muted-foreground">รวมคะแนนปรนัยที่ยืนยันผลสแกนแล้วกับคะแนนข้อเขียนที่กรอกไว้ ให้ครูตรวจก่อน คะแนนยังเป็นข้อมูลส่วนตัว ยังไม่บันทึกลงสมุดคะแนนและยังไม่เผยแพร่</p>
      </div>
      {usable.length === 0 ? (
        <EmptyState icon={FileSpreadsheet} title="ยังไม่มีรายการสอบ">
          <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {usable.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => navigate(`${STUDIO_BASE}/${e.id}/scores`)} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="center-exam-option">
                <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                <span className="text-sm">คะแนนเต็ม {formatScore(e.maxScore)} · {e.rooms.length} ห้อง</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** the score centre of one exam: /teacher/exams/:examId/scores */
export function ExamScoreCenterPage() {
  const { examId = '' } = useParams()
  const state = useLoad(() => getScoreCenter(examId), [examId])
  const back = <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/scores`} data-testid="center-back"><ArrowLeft className="size-4" />เลือกรายการสอบอื่น</Link></Button>
  if (state.loading && !state.data) return <div className="space-y-4">{back}<SkeletonRows rows={6} /></div>
  if (state.error) {
    return <div className="space-y-4">{back}<ErrorState message={/สิทธิ์|not found|42501/.test(state.error) ? 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์ดูคะแนนของรายการสอบนี้' : state.error} onRetry={state.reload} /></div>
  }
  if (!state.data?.installed || !state.data.center) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={FileSpreadsheet} title="ศูนย์รวมคะแนนยังไม่ได้ติดตั้งในฐานข้อมูล" testId="center-not-installed">
          <p>ผู้ดูแลระบบต้องรัน Migration 0054 ก่อน (ต่อจาก 0047–0053) ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
        </EmptyState>
      </div>
    )
  }
  return <Center center={state.data.center} back={back} reload={state.reload} loading={state.loading} />
}

function Center({ center, back, reload, loading }: { center: ScoreCenter; back: React.ReactNode; reload: () => void; loading: boolean }) {
  const { toast } = useToast()
  const teacherName = useReportTeacherName()
  // a typed subject (0059) has no gradebook: hide the gradebook and publish buttons
  const examInfo = useLoad(() => getExamSession(center.examId).then((r) => r.item, () => null), [center.examId])
  const typedSubject = Boolean(examInfo.data?.typedSubject)
  const narrow = useNarrow()
  const [filter, setFilter] = useState<CenterFilter>(NO_FILTER)
  const [openId, setOpenId] = useState<string | null>(null)
  const [confirmAll, setConfirmAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [quick, setQuick] = useState(false)
  const [pdfInitial, setPdfInitial] = useState<ReportPdfOptions | null>(null)
  const [pdfExam, setPdfExam] = useState<Awaited<ReturnType<typeof getExamSession>>['item'] | null>(null)
  const rows = useMemo(() => applyFilter(center.students, filter), [center.students, filter])
  const counts = useMemo(() => countByStatus(center.students), [center.students])
  const ready = useMemo(() => readyToReview(center.students), [center.students])
  const open = center.students.find((s) => s.studentId === openId) ?? null
  const readOnly = center.status === 'archived'
  const multipage = center.students.filter((s) => s.reasons.includes('multipage')).length
  const stale = center.students.filter((s) => s.reviewStale).length
  const set = (patch: Partial<CenterFilter>) => setFilter((f) => ({ ...f, ...patch }))

  const review = async (list: CenterStudent[]) => {
    setBusy(true)
    try {
      const r = await reviewScores(center.examId, list.map((s) => ({ studentId: s.studentId, fingerprint: s.fingerprint })))
      const parts = [`ยืนยันแล้ว ${r.reviewed} คน`]
      if (r.unchanged) parts.push(`ยืนยันไว้แล้ว ${r.unchanged} คน`)
      if (r.stale) parts.push(`${r.stale} คนมีข้อมูลเปลี่ยนระหว่างนี้ จึงยังไม่ยืนยัน`)
      if (r.notReady) parts.push(`${r.notReady} คนยังไม่พร้อม`)
      toast(parts.join(' · '), r.stale || r.notReady ? 'error' : 'success')
      setConfirmAll(false)
      setOpenId(null)
      reload()
    } catch (e) { toast(learningErrorMessage(e, 'ยืนยันคะแนนไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const withdraw = async (s: CenterStudent) => {
    setBusy(true)
    try {
      await withdrawReviews(center.examId, [s.studentId], 'ครูยกเลิกการยืนยันจากศูนย์รวมคะแนน')
      toast('ยกเลิกการยืนยันแล้ว', 'success')
      setOpenId(null)
      reload()
    } catch (e) { toast(learningErrorMessage(e, 'ยกเลิกการยืนยันไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const exportCsv = async () => {
    setBusy(true)
    try {
      const scope = [filter.room !== 'all' ? `room:${center.rooms.find((r) => r.classroomId === filter.room)?.name ?? ''}` : 'all rooms', filter.status, filter.query ? 'search' : ''].filter(Boolean).join(', ')
      await logScoreExport(center.examId, rows.length, scope)
      const csv = buildCsv(rows, { title: center.title, maxScore: center.maxScore, objectiveMax: center.objectiveMax, writtenMax: center.writtenMax, exportedAt: new Date().toLocaleString('th-TH') })
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `คะแนน-${center.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)}.csv`)
      toast(`ส่งออก ${rows.length} คนแล้ว`, 'success')
    } catch (e) { toast(learningErrorMessage(e, 'ส่งออกไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  // rows for the PDF ignore the page's room filter: the teacher picks rooms in the dialog
  const pdfRows = useMemo(() => applyFilter(center.students, { ...filter, room: 'all' }), [center.students, filter])
  const pdfCount = (ids: string[]) => pdfRows.filter((s) => ids.includes(s.classroomId)).length

  const openPdf = async () => {
    setBusy(true)
    // subject, type and date fill the form; the teacher can type over them, and the form opens even if this read fails
    const exam = await getExamSession(center.examId).then((r) => r.item, () => null)
    setBusy(false)
    const term = exam?.semester || exam?.academicYear ? `ภาคเรียนที่ ${[exam?.semester, exam?.academicYear].filter(Boolean).join('/')}` : null
    setPdfExam(exam)
    setPdfInitial(initialOptions(center, filter.room, { subjectName: exam?.subjectName ?? null, subjectCode: exam?.subjectCode ?? null, termLabel: term, teacherName }, loadSavedOptions(center.examId)))
  }

  const exportPdf = async (o: ReportPdfOptions) => {
    setBusy(true)
    try {
      const ids = Object.keys(o.rooms)
      // printed room name is the teacher's text; the scores themselves are untouched
      const list = pdfRows.filter((s) => ids.includes(s.classroomId)).map((s) => ({ ...s, classroomName: o.rooms[s.classroomId]?.trim() || s.classroomName }))
      const blob = await createScoreReportPdf(list, {
        title: center.title, subjectName: o.subjectName.trim() || null, subjectCode: o.subjectCode.trim() || null,
        examTypeLabel: pdfExam ? EXAM_TYPE_LABEL[pdfExam.examType] : null, termLabel: o.termLabel.trim() || null, examDate: pdfExam?.examDate ?? null,
        maxScore: center.maxScore, objectiveMax: center.objectiveMax, writtenMax: center.writtenMax, teacherName: o.teacherName.trim() || null, generatedOn: new Date(),
      })
      saveOptions(center.examId, o)
      const names = ids.map((id) => o.rooms[id]?.trim()).filter(Boolean)
      const scope = ['pdf', `rooms:${names.join('|')}`, filter.status, filter.query ? 'search' : ''].filter(Boolean).join(', ')
      await logScoreExport(center.examId, list.length, scope).catch(() => {})
      const room = names.length === 1 ? ` ห้อง ${names[0]}` : ''
      const head = o.subjectName.trim() || center.title
      downloadBlob(blob, `รายงานคะแนน-${`${head}${room}`.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80)}.pdf`)
      toast(`ดาวน์โหลด PDF ${list.length} คนแล้ว`, 'success')
      setPdfInitial(null)
    } catch (e) { toast(learningErrorMessage(e, 'สร้าง PDF ไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-lg font-semibold leading-snug">จัดการคะแนน · {center.title}</h1>
          <p className="text-sm text-muted-foreground">
            คะแนนเต็ม {formatCents(center.maxScore)}
            {center.objectiveMax !== null && ` · ปรนัย ${formatCents(center.objectiveMax)}`}
            {center.writtenMax !== null && ` · อัตนัย ${formatCents(center.writtenMax)}`}
            {center.setLabels.length > 1 && ` · ชุด ${center.setLabels.join(' ')}`}
            {` · ${center.rooms.map((r) => r.name).join(', ') || 'ยังไม่ได้เลือกห้องเรียน'}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={reload} disabled={loading} data-testid="center-reload"><RefreshCw className={cn('size-4', loading && 'animate-spin')} />โหลดล่าสุด</Button>
          {typedSubject ? <span className="self-center text-xs text-muted-foreground" data-testid="center-typed-subject">วิชาที่พิมพ์เอง · ใช้ PDF / CSV แทนสมุดคะแนน</span> : <>
          <Button asChild size="sm" variant="outline" data-testid="center-to-gradebook"><Link to={`${STUDIO_BASE}/${center.examId}/gradebook`}><BookCheck className="size-4" />บันทึกลงสมุดคะแนน</Link></Button>
          {!readOnly && <Button size="sm" variant={ready.length > 0 ? 'outline' : 'default'} onClick={() => setQuick(true)} data-testid="center-quick-publish"><Megaphone className="size-4" />บันทึกและเผยแพร่</Button>}
          </>}
        </div>
      </div>
      {quick && <QuickPublishDialog examId={center.examId} onOpenChange={setQuick} onDone={reload} />}

      <Notice tone="private" compact testId="center-private">
        คะแนนในหน้านี้เป็นข้อมูลส่วนตัวของคุณครู ยังไม่บันทึกลงสมุดคะแนน ไม่เผยแพร่ ไม่ส่งการแจ้งเตือน และนักเรียนมองไม่เห็น คะแนนปรนัยมาจากผลสแกนที่ยืนยันแล้วเท่านั้น คะแนนที่ยืนยันแล้วบันทึกลงสมุดคะแนนได้ที่ปุ่ม "บันทึกลงสมุดคะแนน"
      </Notice>

      {!center.sectionsSupported && <Alert testId="center-sections">รายการสอบนี้มีส่วนปรนัยหรือส่วนอัตนัยมากกว่าหนึ่งส่วน ระบบยังรวมคะแนนแบบนี้ไม่ได้ จึงไม่แสดงคะแนนรวม</Alert>}
      {multipage > 0 && <Alert testId="center-multipage">มีกระดาษคำตอบปรนัยหลายหน้า {multipage} คน ระบบยังรวมคะแนนจากหลายหน้าไม่ได้ นักเรียนกลุ่มนี้จะยังไม่มีคะแนนรวมและยืนยันไม่ได้ จนกว่าจะสแกนด้วยกระดาษหน้าเดียว</Alert>}
      {(center.unidentified > 0 || center.outsideRoster > 0) && (
        <Alert testId="center-loose" tone="warning">
          มีผลสแกน{center.unidentified > 0 ? ` ${center.unidentified} ใบที่ยังไม่รู้ว่าเป็นของใคร (เช่น QR อ่านไม่ได้)` : ''}{center.unidentified > 0 && center.outsideRoster > 0 ? ' และ' : ''}{center.outsideRoster > 0 ? ` ${center.outsideRoster} ใบของนักเรียนที่ไม่อยู่ในห้องของรายการสอบนี้` : ''} ซึ่งไม่ถูกนำมารวมคะแนน
          {center.looseBatchId && <> · <Link className="underline" to={`${STUDIO_BASE}/scan/${center.looseBatchId}/review?scope=exam`}>ไปที่หน้าตรวจทานผลสแกน</Link></>}
        </Alert>
      )}
      {center.writtenMax !== null && !center.writtenTable && (
        <Alert testId="center-no-written" tone="warning">ยังไม่ได้สร้างตารางคะแนนข้อเขียน · <Link className="underline" to={writtenLink(center.examId)}>ไปที่หน้าตรวจข้อเขียน</Link></Alert>
      )}
      {stale > 0 && <Alert testId="center-stale" tone="warning">มี {stale} คนที่คะแนนต้นทางถูกแก้ไขหลังยืนยัน ระบบคำนวณใหม่แล้ว ต้องยืนยันอีกครั้ง</Alert>}

      <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามสถานะ" data-testid="center-counts">
        <CountChip active={filter.status === 'all'} onClick={() => set({ status: 'all' })} label="ทั้งหมด" n={center.students.length} />
        {STATUS_ORDER.filter((s) => counts[s] > 0 || s === 'REVIEWED' || s === 'READY_TO_REVIEW').map((s) => (
          <CountChip key={s} active={filter.status === s} onClick={() => set({ status: s })} label={STATUS_LABEL[s]} n={counts[s]} testId={`count-${s}`} />
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="relative min-w-[12rem] flex-1">
          <span className="sr-only">ค้นหานักเรียน</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter.query} onChange={(e) => set({ query: e.target.value })} placeholder="ค้นหาชื่อ รหัส หรือเลขที่" className="pl-8" data-testid="center-search" />
        </label>
        <label className="text-xs text-muted-foreground">ห้อง
          <NativeSelect value={filter.room} onChange={(e) => set({ room: e.target.value })} className="mt-1 block" data-testid="center-room">
            <option value="all">ทุกห้อง</option>
            {center.rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{r.name}</option>)}
          </NativeSelect>
        </label>
        <label className="text-xs text-muted-foreground">สถานะ
          <NativeSelect value={filter.status} onChange={(e) => set({ status: e.target.value as CenterFilter['status'] })} className="mt-1 block" data-testid="center-status">
            <option value="all">ทุกสถานะ</option>
            <option value="not_reviewed">ยังไม่ยืนยัน</option>
            {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </NativeSelect>
        </label>
        <label className="text-xs text-muted-foreground">เรียงตาม
          <NativeSelect value={filter.sort} onChange={(e) => set({ sort: e.target.value as SortKey })} className="mt-1 block" data-testid="center-sort">
            {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
          </NativeSelect>
        </label>
        <Button variant="outline" onClick={exportCsv} disabled={busy || rows.length === 0} data-testid="center-export"><Download className="size-4" />ส่งออก CSV</Button>
        <Button variant="outline" onClick={openPdf} disabled={busy || center.students.length === 0} data-testid="center-export-pdf"><FileText className="size-4" />ดาวน์โหลด PDF</Button>
        {!readOnly && <Button onClick={() => setConfirmAll(true)} disabled={busy || ready.length === 0} data-testid="center-review-all">ยืนยันคะแนนที่พร้อม ({ready.length})</Button>}
      </div>
      {readOnly && <p className="text-sm text-muted-foreground" data-testid="center-readonly">รายการสอบนี้เก็บเข้าคลังแล้ว ดูคะแนนได้อย่างเดียว</p>}

      {center.students.length === 0 ? (
        <EmptyState icon={FileSpreadsheet} title="ยังไม่มีนักเรียนในห้องเรียนของรายการสอบนี้"><p>เพิ่มนักเรียนในห้องเรียน หรือเลือกห้องเรียนในการตั้งค่ารายการสอบก่อน</p></EmptyState>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground" data-testid="center-no-match">ไม่พบนักเรียนตามที่กรอง</p>
      ) : narrow ? <CenterCards rows={rows} center={center} onOpen={(s) => setOpenId(s.studentId)} /> : <CenterTable rows={rows} center={center} onOpen={(s) => setOpenId(s.studentId)} />}
      <p className="text-xs text-muted-foreground">แสดง {rows.length} จาก {center.students.length} คน · "เบื้องต้น" คือผลรวมเฉพาะส่วนที่ตรวจแล้ว ยังไม่ใช่คะแนนรวม และไม่นับช่องที่ยังไม่ตรวจเป็น 0</p>

      <StudentDialog s={open} center={center} onClose={() => setOpenId(null)} onReview={(s) => review([s])} onWithdraw={withdraw} busy={busy} readOnly={readOnly} />

      {pdfInitial && (
        <ReportPdfDialog open onOpenChange={(v) => { if (!v) setPdfInitial(null) }} initial={pdfInitial} allRooms={center.rooms} countFor={pdfCount} busy={busy} onSubmit={exportPdf} />
      )}

      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent data-testid="center-review-dialog">
          <DialogHeader>
            <DialogTitle>ยืนยันคะแนนรวม {ready.length} คน</DialogTitle>
            <DialogDescription>
              ยืนยันเฉพาะนักเรียนที่ตรวจครบทุกส่วนแล้ว ถ้าระหว่างนี้คะแนนต้นทางของใครถูกแก้ไข ระบบจะไม่ยืนยันคนนั้นและแจ้งให้ทราบ
              การยืนยันยังไม่บันทึกลงสมุดคะแนน ไม่เผยแพร่ และไม่ส่งการแจ้งเตือน ยกเลิกการยืนยันรายคนได้ภายหลัง
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
            {ready.slice(0, 200).map((s) => <li key={s.studentId} className="flex justify-between gap-2"><span>{s.number ?? '–'}. {s.firstName} {s.lastName} · {s.classroomName}</span><span className="tabular-nums">{formatCents(s.total)}</span></li>)}
          </ul>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmAll(false)}>ยกเลิก</Button>
            <Button onClick={() => review(ready)} disabled={busy} data-testid="center-review-confirm">ยืนยัน {ready.length} คน</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Alert({ children, testId, tone = 'error' }: { children: React.ReactNode; testId: string; tone?: 'error' | 'warning' }) {
  return <Notice tone={tone === 'error' ? 'danger' : 'warning'} alert testId={testId}>{children}</Notice>
}

function CountChip({ active, onClick, label, n, testId }: { active: boolean; onClick: () => void; label: string; n: number; testId?: string }) {
  return <FilterChip active={active} onClick={onClick} label={label} count={n} testId={testId} />
}
