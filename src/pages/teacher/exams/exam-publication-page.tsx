import { ArrowLeft, History, Megaphone, RefreshCw, Search, Undo2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { FilterChip } from '@/components/ui/filter-chip'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { EXAM_TYPE_LABEL } from '@/features/exam-studio/model'
import {
  NO_FILTER, STATE_LABEL, STATE_ORDER, applyFilter, buildPublishItems, countByState, fullName, isLive, isPartial, newRequestKey, planByRoom,
  publishable, roomsOf, scoreText,
  type PubDetail, type PubFilter, type PubStudent, type StateFilter,
} from '@/features/exam-studio/publication/model'
import { NoticesCard, PrivacyNote, PubCards, PubResultPanel, PubRoomCard, PubTable } from '@/features/exam-studio/publication/publication-ui'
import { QuickPublishDialog } from '@/features/exam-studio/publication/quick-publish-dialog'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { useNarrow } from '@/features/exam-studio/written-scores/use-narrow'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { TypedSubjectGate } from '@/features/exam-studio/typed-subject-gate'
import { cn } from '@/lib/utils'
import {
  deliverExamScoreNotices, getPublicationDetail, publishExamScores, revokeExamScores,
  type DeliverResult, type PublishResult,
} from '@/services/exam-publication-service'

/** เผยแพร่คะแนนสอบ — /teacher/exams/:examId/publication (Phase 11.10; the only way students see an exam score) */
export function ExamPublicationPage() {
  const { examId = '' } = useParams()
  return <TypedSubjectGate examId={examId} what="การเผยแพร่คะแนน"><ExamPublicationPageInner /></TypedSubjectGate>
}

function ExamPublicationPageInner() {
  const { examId = '' } = useParams()
  const state = useLoad(() => getPublicationDetail(examId), [examId])
  const back = <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/publication`} data-testid="pub-back"><ArrowLeft className="size-4" />กลับไปรายการเผยแพร่คะแนน</Link></Button>
  if (state.loading && !state.data) return <div className="space-y-4">{back}<SkeletonRows rows={6} /></div>
  if (state.error) {
    return <div className="space-y-4">{back}<ErrorState message={/สิทธิ์|not found|42501/.test(state.error) ? 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์เผยแพร่คะแนนของรายการสอบนี้' : state.error} onRetry={state.reload} /></div>
  }
  if (!state.data?.installed || !state.data.detail) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={Megaphone} title="การเผยแพร่คะแนนสอบยังไม่ได้ติดตั้งในฐานข้อมูล" testId="pub-not-installed">
          <p>ผู้ดูแลระบบต้องรัน Migration 0056 ก่อน (ต่อจาก 0055) ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
        </EmptyState>
      </div>
    )
  }
  return <Publish detail={state.data.detail} back={back} reload={state.reload} loading={state.loading} />
}

function Publish({ detail, back, reload, loading }: { detail: PubDetail; back: React.ReactNode; reload: () => void; loading: boolean }) {
  const { toast } = useToast()
  const narrow = useNarrow()
  const [filter, setFilter] = useState<PubFilter>(NO_FILTER)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  const [confirm, setConfirm] = useState(false)
  const [partialOk, setPartialOk] = useState(false)
  const [notify, setNotify] = useState(true)
  const [revoking, setRevoking] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<PublishResult | null>(null)
  const [quick, setQuick] = useState(false)
  const [delivered, setDelivered] = useState<DeliverResult | null>(null)
  // one key per confirmation: a double click or a resent request is answered from the first result
  const requestKey = useRef<string>(newRequestKey())
  const readOnly = detail.status === 'archived'

  const teacherOf = useMemo(() => new Set(detail.rooms.filter((r) => r.isTeacher).map((r) => r.classroomId)), [detail.rooms])
  const canTouch = (s: PubStudent) => !!s.classroomId && teacherOf.has(s.classroomId)
  const rows = useMemo(() => applyFilter(detail.students, filter), [detail.students, filter])
  const counts = useMemo(() => countByState(detail.students), [detail.students])
  const toPublish = useMemo(() => detail.students.filter((s) => chosen.has(s.studentId) && publishable(s) && canTouch(s)), [detail.students, chosen, teacherOf]) // eslint-disable-line react-hooks/exhaustive-deps
  const toRevoke = useMemo(() => detail.students.filter((s) => chosen.has(s.studentId) && isLive(s) && canTouch(s)), [detail.students, chosen, teacherOf]) // eslint-disable-line react-hooks/exhaustive-deps
  const publishIds = useMemo(() => new Set(toPublish.map((s) => s.studentId)), [toPublish])
  const scope = useMemo(() => roomsOf(detail.students, publishIds), [detail.students, publishIds])
  const plan = useMemo(() => planByRoom(detail.rooms, detail.students, publishIds, scope), [detail.rooms, detail.students, publishIds, scope])
  const partial = isPartial(plan)
  const target = plan.reduce((n, p) => n + p.students, 0)
  const leftOut = plan.reduce((n, p) => n + p.leftOut, 0)
  const notReady = plan.reduce((n, p) => n + p.notReady, 0)
  const republish = plan.reduce((n, p) => n + p.republish, 0)
  const set = (patch: Partial<PubFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const choose = (id: string, on: boolean) => setChosen((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next })
  const chooseReady = (room?: string) => setChosen(new Set(detail.students.filter((s) => publishable(s) && canTouch(s) && (room ? s.classroomId === room : filter.room === 'all' || s.classroomId === filter.room)).map((s) => s.studentId)))

  const openConfirm = () => { requestKey.current = newRequestKey(); setPartialOk(false); setNotify(true); setConfirm(true) }
  const openRevoke = () => { requestKey.current = newRequestKey(); setReason(''); setRevoking(true) }

  const deliver = async (quiet = false) => {
    try {
      const d = await deliverExamScoreNotices(detail.examId)
      setDelivered(d)
      if (!quiet) toast(`ส่งการแจ้งเตือน ${d.sent} คน${d.failed ? ` · ไม่สำเร็จ ${d.failed}` : ''}`, d.failed ? 'error' : 'success')
      return d
    } catch (e) {
      toast(learningErrorMessage(e, 'ส่งการแจ้งเตือนไม่สำเร็จ คะแนนเผยแพร่แล้ว กดส่งซ้ำได้ภายหลัง'), 'error')
      return null
    }
  }
  const publish = async () => {
    setBusy(true)
    try {
      const r = await publishExamScores(detail.examId, requestKey.current, [...scope], buildPublishItems(toPublish), partial && partialOk, notify)
      setResult(r)
      setDelivered(null)
      setConfirm(false)
      setChosen(new Set())
      toast(`เผยแพร่คะแนน ${r.published + r.republished} คนแล้ว (ฉบับที่ ${r.version})`, 'success')
      // notices go only after the publication committed; a failure here keeps them queued for the retry
      if (r.notices > 0) await deliver(true)
      reload()
    } catch (e) {
      toast(learningErrorMessage(e, 'เผยแพร่คะแนนไม่สำเร็จ ไม่มีคะแนนใดถูกเผยแพร่'), 'error')
      reload()
    } finally { setBusy(false) }
  }
  const revoke = async () => {
    setBusy(true)
    try {
      const r = await revokeExamScores(detail.examId, requestKey.current, toRevoke.map((s) => s.studentId), reason)
      setRevoking(false)
      setChosen(new Set())
      toast(`ถอนการเผยแพร่ ${r.revoked} คนแล้ว นักเรียนจะไม่เห็นคะแนนนี้อีก`, 'success')
      reload()
    } catch (e) { toast(learningErrorMessage(e, 'ถอนการเผยแพร่ไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  const term = [detail.academicYear && `ปีการศึกษา ${detail.academicYear}`, detail.semester && `ภาคเรียนที่ ${detail.semester}`].filter(Boolean).join(' ')
  const reasonOk = reason.trim().length >= 3 && reason.trim().length <= 300
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-lg font-semibold leading-snug">เผยแพร่คะแนนสอบ · {detail.title}</h1>
          <p className="text-sm text-muted-foreground">
            {detail.subject ? `${detail.subject.name}${detail.subject.code ? ` (${detail.subject.code})` : ''} · ` : ''}
            {EXAM_TYPE_LABEL[detail.examType as keyof typeof EXAM_TYPE_LABEL] ?? detail.examType} · คะแนนเต็ม {formatCents(detail.maxScore)}{term ? ` · ${term}` : ''} · {detail.rooms.length} ห้อง · {detail.students.length} คน
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm"><Link to={`${STUDIO_BASE}/${detail.examId}/publication/history`} data-testid="pub-history-link"><History className="size-4" />ประวัติการเผยแพร่</Link></Button>
          <Button variant="outline" size="sm" onClick={reload} disabled={loading} data-testid="pub-reload"><RefreshCw className={cn('size-4', loading && 'animate-spin')} />โหลดล่าสุด</Button>
        </div>
      </div>

      <PrivacyNote />

      {!readOnly && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 p-4" data-testid="pub-quick-card">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">เผยแพร่ในขั้นตอนเดียว</p>
            <p className="text-sm text-muted-foreground">ระบบตรวจคะแนน หา/สร้างช่องคะแนนของแต่ละห้อง บันทึกลงสมุดคะแนน และเผยแพร่ให้ ครูยืนยันครั้งเดียว · หรือเลือกนักเรียนเองจากตารางด้านล่าง</p>
          </div>
          <Button onClick={() => setQuick(true)} disabled={busy} data-testid="pub-quick"><Megaphone className="size-4" />เผยแพร่คะแนน</Button>
        </section>
      )}
      {quick && <QuickPublishDialog examId={detail.examId} onOpenChange={setQuick} onDone={reload} />}

      {result && <PubResultPanel result={result} delivered={delivered} />}

      <section className="space-y-2">
        <h2 className="font-semibold">ห้องเรียน</h2>
        {detail.rooms.length === 0 ? (
          <EmptyState icon={Megaphone} title="รายการสอบนี้ยังไม่ได้เลือกห้องเรียน" />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {detail.rooms.map((r) => <PubRoomCard key={r.classroomId} room={r} readOnly={readOnly} onChooseReady={() => chooseReady(r.classroomId)} />)}
          </ul>
        )}
      </section>

      <NoticesCard notices={detail.notices} readOnly={readOnly} busy={busy} onDeliver={async () => { setBusy(true); await deliver(); setBusy(false); reload() }} />

      <section className="space-y-3">
        <h2 className="font-semibold">ความพร้อมของคะแนนรายบุคคล</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามสถานะ" data-testid="pub-counts">
          <Chip active={filter.state === 'all'} onClick={() => set({ state: 'all' })} label="ทั้งหมด" n={detail.students.length} />
          {STATE_ORDER.map((s) => <Chip key={s} active={filter.state === s} onClick={() => set({ state: s })} label={STATE_LABEL[s]} n={counts[s]} testId={`pub-count-${s}`} />)}
          <Chip active={filter.state === 'live'} onClick={() => set({ state: 'live' })} label="นักเรียนเห็นคะแนนอยู่" n={detail.students.filter(isLive).length} testId="pub-count-live" />
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">ค้นหานักเรียน</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={filter.query} onChange={(e) => set({ query: e.target.value })} placeholder="ค้นหาชื่อ รหัส หรือเลขที่" className="pl-8" data-testid="pub-search" />
          </label>
          <label className="text-xs text-muted-foreground">ห้อง
            <NativeSelect value={filter.room} onChange={(e) => set({ room: e.target.value })} className="mt-1 block" data-testid="pub-room-filter">
              <option value="all">ทุกห้อง</option>
              {detail.rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{r.name}</option>)}
            </NativeSelect>
          </label>
          <label className="text-xs text-muted-foreground">สถานะ
            <NativeSelect value={filter.state} onChange={(e) => set({ state: e.target.value as StateFilter })} className="mt-1 block" data-testid="pub-state-filter">
              <option value="all">ทุกสถานะ</option>
              {STATE_ORDER.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
              <option value="live">นักเรียนเห็นคะแนนอยู่</option>
            </NativeSelect>
          </label>
          {!readOnly && <Button variant="outline" onClick={() => chooseReady()} disabled={busy || counts.READY_TO_PUBLISH === 0} data-testid="pub-choose-ready">เลือกทุกคนที่พร้อม{filter.room !== 'all' ? 'ในห้องนี้' : ''}</Button>}
          {!readOnly && <Button onClick={openConfirm} disabled={busy || toPublish.length === 0} data-testid="pub-publish"><Megaphone className="size-4" />เผยแพร่ที่เลือก ({toPublish.length})</Button>}
          {!readOnly && toRevoke.length > 0 && <Button variant="outline" onClick={openRevoke} disabled={busy} data-testid="pub-revoke"><Undo2 className="size-4" />ถอนการเผยแพร่ ({toRevoke.length})</Button>}
        </div>
        {readOnly && <p className="text-sm text-muted-foreground" data-testid="pub-readonly">รายการสอบนี้เก็บเข้าคลังแล้ว ดูได้อย่างเดียว</p>}

        {detail.students.length === 0 ? (
          <EmptyState icon={Megaphone} title="ยังไม่มีนักเรียนในห้องเรียนของรายการสอบนี้" />
        ) : rows.length === 0 ? (
          <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground" data-testid="pub-no-match">ไม่พบนักเรียนตามที่กรอง</p>
        ) : narrow ? (
          <PubCards rows={rows} detail={detail} chosen={chosen} readOnly={readOnly} canTouch={canTouch} onChoose={choose} />
        ) : (
          <PubTable rows={rows} detail={detail} chosen={chosen} readOnly={readOnly} canTouch={canTouch} onChoose={choose} />
        )}
        <p className="text-xs text-muted-foreground">แสดง {rows.length} จาก {detail.students.length} คน · เผยแพร่ได้เฉพาะคะแนนที่ยืนยันแล้วและบันทึกลงสมุดคะแนนแล้วด้วยค่าเดียวกัน คนที่ยังไม่ตรวจ ขาดสอบ หรือรอสอบเพิ่ม จะไม่ถูกเผยแพร่ และไม่ถูกนับเป็น 0</p>
      </section>

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto" data-testid="pub-confirm-dialog">
          <DialogHeader>
            <DialogTitle>ยืนยันเผยแพร่คะแนน {toPublish.length} คน</DialogTitle>
            <DialogDescription>
              {detail.title}{detail.subject ? ` · ${detail.subject.name}` : ''} · คะแนนเต็ม {formatCents(detail.maxScore)}
              <span className="block">เมื่อยืนยัน นักเรียนที่เลือกจะเห็นคะแนนของตนเองทันที ถ้าคะแนนของใครเปลี่ยนระหว่างนี้ ระบบจะไม่เผยแพร่คะแนนใดเลยและแจ้งให้ทราบ</span>
            </DialogDescription>
          </DialogHeader>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" data-testid="pub-confirm-summary">
            <div className="rounded-xl border border-border p-2"><dt className="text-xs text-muted-foreground">นักเรียนในห้องที่เลือก</dt><dd className="font-semibold tabular-nums" data-testid="pub-confirm-target">{target}</dd></div>
            <div className="rounded-xl border border-border p-2"><dt className="text-xs text-muted-foreground">จะเผยแพร่ (คะแนนครบ)</dt><dd className="font-semibold tabular-nums" data-testid="pub-confirm-count">{toPublish.length}</dd></div>
            <div className="rounded-xl border border-border p-2"><dt className="text-xs text-muted-foreground">ยังไม่พร้อม</dt><dd className="font-semibold tabular-nums" data-testid="pub-confirm-notready">{notReady}</dd></div>
            <div className="rounded-xl border border-border p-2"><dt className="text-xs text-muted-foreground">ฉบับใหม่แทนฉบับเดิม</dt><dd className="font-semibold tabular-nums">{republish}</dd></div>
          </dl>
          <ul className="max-h-40 space-y-2 overflow-y-auto text-sm" data-testid="pub-confirm-plan">
            {plan.map((p) => (
              <li key={p.classroomId} className="rounded-xl border border-border p-2" data-testid="pub-confirm-room">
                <span className="font-medium">{p.name}</span> → ช่อง <span>{p.columnLabel ?? '–'}</span>
                <span className="block text-xs text-muted-foreground">
                  เผยแพร่ {p.chosen} คน{p.republish ? ` (ฉบับใหม่ ${p.republish})` : ''} · เผยแพร่ไว้แล้ว {p.already} · ยังไม่ได้รับคะแนน {p.leftOut}{p.notReady ? ` (ยังไม่พร้อม ${p.notReady})` : ''}
                </span>
              </li>
            ))}
          </ul>
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">รายชื่อที่จะเผยแพร่ ({toPublish.length})</summary>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-xs" data-testid="pub-confirm-list">
              {toPublish.map((s) => <li key={s.studentId}>{s.classroomName} · {s.number ?? '–'}. {fullName(s)} — {scoreText(s.total)}{s.publishedVersion !== null ? ` (เดิม ${scoreText(s.published)})` : ''}</li>)}
            </ul>
          </details>
          <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={notify} onChange={(e) => setNotify(e.target.checked)} data-testid="pub-confirm-notify" />
              <span>ส่งการแจ้งเตือนถึงนักเรียนที่ได้คะแนนใหม่หรือคะแนนเปลี่ยน
                <span className="mt-1 block rounded-lg bg-card px-2 py-1 text-xs" data-testid="pub-confirm-notice">“{detail.noticeText}”</span>
                <span className="block text-xs text-muted-foreground">ไม่มีคะแนนในข้อความ ส่งหลังเผยแพร่สำเร็จเท่านั้น</span>
              </span>
            </label>
          </div>
          {partial && (
            <label className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm" data-testid="pub-confirm-partial">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={partialOk} onChange={(e) => setPartialOk(e.target.checked)} data-testid="pub-confirm-partial-ok" />
              <span>เผยแพร่บางส่วน: มีนักเรียน {leftOut} คนในห้องที่เลือกที่จะยังไม่ได้รับคะแนนในครั้งนี้ (ไม่ถูกนับเป็น 0) ฉันเข้าใจและต้องการเผยแพร่เฉพาะคนที่เลือก</span>
            </label>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy} data-testid="pub-confirm-cancel">ยกเลิก</Button>
            <Button onClick={publish} disabled={busy || toPublish.length === 0 || (partial && !partialOk)} data-testid="pub-confirm-go">{busy ? 'กำลังเผยแพร่…' : 'ยืนยันเผยแพร่'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revoking} onOpenChange={(o) => !busy && setRevoking(o)}>
        <DialogContent data-testid="pub-revoke-dialog">
          <DialogHeader>
            <DialogTitle>ถอนการเผยแพร่ {toRevoke.length} คน</DialogTitle>
            <DialogDescription>นักเรียนที่เลือกจะไม่เห็นคะแนนสอบนี้อีก ประวัติและคะแนนในสมุดคะแนนยังอยู่ครบ เผยแพร่ใหม่ได้ภายหลัง ไม่มีการแจ้งเตือนนักเรียน</DialogDescription>
          </DialogHeader>
          <ul className="max-h-40 space-y-0.5 overflow-y-auto text-xs" data-testid="pub-revoke-list">
            {toRevoke.map((s) => <li key={s.studentId}>{s.classroomName} · {s.number ?? '–'}. {fullName(s)} — ฉบับที่ {s.publishedVersion} ({scoreText(s.published)})</li>)}
          </ul>
          <label className="block text-sm">เหตุผล (จำเป็น 3–300 ตัวอักษร)
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} className="mt-1" data-testid="pub-revoke-reason" />
          </label>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRevoking(false)} disabled={busy}>ยกเลิก</Button>
            <Button variant="destructive" onClick={revoke} disabled={busy || !reasonOk} data-testid="pub-revoke-go">{busy ? 'กำลังถอน…' : 'ยืนยันถอนการเผยแพร่'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Chip({ active, onClick, label, n, testId }: { active: boolean; onClick: () => void; label: string; n: number; testId?: string }) {
  return <FilterChip active={active} onClick={onClick} label={label} count={n} testId={testId} />
}
