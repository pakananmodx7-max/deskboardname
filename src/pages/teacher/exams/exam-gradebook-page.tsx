import { ArrowLeft, BookCheck, RefreshCw, Search, Wand2 } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { FilterChip } from '@/components/ui/filter-chip'
import { Notice } from '@/components/ui/notice'
import { Stepper } from '@/components/ui/stepper'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { GbCards, GbTable, ResultPanel, RoomCard, SyncHistory } from '@/features/exam-studio/gradebook/gradebook-ui'
import {
  NO_FILTER, STATE_LABEL, STATE_ORDER, applyFilter, buildItems, countByState, newRequestKey, planByRoom, selectable,
  type GbFilter, type GradebookPreview, type StateFilter, type SyncResult,
} from '@/features/exam-studio/gradebook/model'
import { QuickPublishDialog } from '@/features/exam-studio/publication/quick-publish-dialog'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { useNarrow } from '@/features/exam-studio/written-scores/use-narrow'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { TypedSubjectGate } from '@/features/exam-studio/typed-subject-gate'
import { cn } from '@/lib/utils'
import { getGradebookPreview, setGradebookColumn, syncToGradebook } from '@/services/exam-gradebook-service'

/** บันทึกลงสมุดคะแนน — /teacher/exams/:examId/gradebook (Phase 11.9; still private, nothing is published) */
export function ExamGradebookPage() {
  const { examId = '' } = useParams()
  return <TypedSubjectGate examId={examId} what="การบันทึกลงสมุดคะแนน"><ExamGradebookPageInner /></TypedSubjectGate>
}

function ExamGradebookPageInner() {
  const { examId = '' } = useParams()
  const state = useLoad(() => getGradebookPreview(examId), [examId])
  const back = <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/${examId}/scores`} data-testid="gb-back"><ArrowLeft className="size-4" />กลับไปหน้าจัดการคะแนน</Link></Button>
  if (state.loading && !state.data) return <div className="space-y-4">{back}<SkeletonRows rows={6} /></div>
  if (state.error) {
    return <div className="space-y-4">{back}<ErrorState message={/สิทธิ์|not found|42501/.test(state.error) ? 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์บันทึกคะแนนของรายการสอบนี้' : state.error} onRetry={state.reload} /></div>
  }
  if (!state.data?.installed || !state.data.preview) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={BookCheck} title="การบันทึกลงสมุดคะแนนยังไม่ได้ติดตั้งในฐานข้อมูล" testId="gb-not-installed">
          <p>ผู้ดูแลระบบต้องรัน Migration 0055 ก่อน (ต่อจาก 0054) ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
        </EmptyState>
      </div>
    )
  }
  return <Sync preview={state.data.preview} back={back} reload={state.reload} loading={state.loading} />
}

function Sync({ preview, back, reload, loading }: { preview: GradebookPreview; back: React.ReactNode; reload: () => void; loading: boolean }) {
  const { toast } = useToast()
  const narrow = useNarrow()
  const [filter, setFilter] = useState<GbFilter>(NO_FILTER)
  const [chosen, setChosen] = useState<Set<string>>(() => new Set())
  const [overwrite, setOverwrite] = useState<Set<string>>(() => new Set())
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SyncResult | null>(null)
  const [historyNonce, setHistoryNonce] = useState(0)
  const [quick, setQuick] = useState(false)
  // one key per confirmation: a double click or a resent request is answered from the first result
  const requestKey = useRef<string>(newRequestKey())
  const readOnly = preview.status === 'archived'

  const rows = useMemo(() => applyFilter(preview.students, filter), [preview.students, filter])
  const counts = useMemo(() => countByState(preview.students), [preview.students])
  const chosenRows = useMemo(() => preview.students.filter((s) => chosen.has(s.studentId) && selectable(s)), [preview.students, chosen])
  const plan = useMemo(() => planByRoom(preview.rooms, chosenRows, overwrite), [preview.rooms, chosenRows, overwrite])
  const toWrite = plan.reduce((n, p) => n + p.write + p.overwrite, 0)
  const set = (patch: Partial<GbFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const toggle = (setter: React.Dispatch<React.SetStateAction<Set<string>>>) => (id: string, on: boolean) =>
    setter((prev) => { const next = new Set(prev); if (on) next.add(id); else next.delete(id); return next })

  const chooseReady = () => setChosen(new Set(preview.students.filter((s) => s.state === 'READY' && (filter.room === 'all' || s.classroomId === filter.room)).map((s) => s.studentId)))
  const changeColumn = async (classroomId: string, columnId: string | null) => {
    setBusy(true)
    try {
      await setGradebookColumn(preview.examId, classroomId, columnId)
      toast(columnId ? 'เลือกช่องคะแนนปลายทางแล้ว' : 'ยกเลิกช่องคะแนนปลายทางแล้ว', 'success')
      setChosen(new Set())
      reload()
    } catch (e) { toast(learningErrorMessage(e, 'เลือกช่องคะแนนไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const openConfirm = () => { requestKey.current = newRequestKey(); setConfirm(true) }
  const save = async () => {
    setBusy(true)
    try {
      const r = await syncToGradebook(preview.examId, requestKey.current, buildItems(chosenRows, overwrite))
      setResult(r)
      setConfirm(false)
      setChosen(new Set())
      setOverwrite(new Set())
      const done = r.counts.written + r.counts.updated + r.counts.unchanged
      const bad = r.counts.failed + r.counts.conflicts
      toast(`บันทึกลงสมุดคะแนน ${done} คน${r.counts.skipped ? ` · ข้าม ${r.counts.skipped}` : ''}${bad ? ` · ยังไม่สำเร็จ ${bad}` : ''}`, bad ? 'error' : 'success')
      setHistoryNonce((n) => n + 1)
      reload()
    } catch (e) { toast(learningErrorMessage(e, 'บันทึกลงสมุดคะแนนไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }
  const retryFailed = () => {
    if (!result) return
    const again = new Set(result.rows.filter((r) => !['written', 'updated', 'unchanged', 'skipped'].includes(r.outcome)).map((r) => r.studentId))
    setChosen(again)
    set({ state: 'all' })
  }

  const term = [preview.academicYear && `ปีการศึกษา ${preview.academicYear}`, preview.semester && `ภาคเรียนที่ ${preview.semester}`].filter(Boolean).join(' ')
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-lg font-semibold leading-snug">บันทึกลงสมุดคะแนน · {preview.title}</h1>
          <p className="text-sm text-muted-foreground">
            {preview.subject ? `${preview.subject.name}${preview.subject.code ? ` (${preview.subject.code})` : ''} · ` : ''}
            คะแนนเต็ม {formatCents(preview.maxScore)}{term ? ` · ${term}` : ''} · {preview.rooms.length} ห้อง · {preview.students.length} คน
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={reload} disabled={loading} data-testid="gb-reload"><RefreshCw className={cn('size-4', loading && 'animate-spin')} />โหลดล่าสุด</Button>
          {!readOnly && <Button size="sm" onClick={() => setQuick(true)} disabled={busy} data-testid="gb-quick"><Wand2 className="size-4" />เตรียมช่องและบันทึกอัตโนมัติ</Button>}
        </div>
      </div>
      {quick && <QuickPublishDialog examId={preview.examId} onOpenChange={setQuick} onDone={() => { reload(); setHistoryNonce((n) => n + 1) }} publishByDefault={false} />}

      <Notice tone="private" compact testId="gb-private">
          คะแนนจะถูกบันทึกในช่องคะแนนของสมุดคะแนนรายวิชา ซึ่งครูเห็นเท่านั้น ยังไม่เผยแพร่ ไม่ส่งการแจ้งเตือน นักเรียนมองไม่เห็น และไม่เปลี่ยนคะแนนสะสมของนักเรียน บันทึกได้เฉพาะคะแนนที่ยืนยันแล้วในหน้าจัดการคะแนน{' '}
          เมื่อพร้อมให้นักเรียนเห็น ไปที่ <Link to={`${STUDIO_BASE}/${preview.examId}/publication`} className="font-medium text-primary underline-offset-2 hover:underline" data-testid="gb-to-publication">เผยแพร่คะแนนสอบ</Link>
      </Notice>

      <Stepper label="ขั้นตอน" testId="gb-steps" steps={GB_STEPS}
        current={result ? 4 : preview.rooms.length === 0 || preview.rooms.some((r) => !r.columnId) ? 0 : confirm ? 3 : chosen.size > 0 ? 3 : 1} />

      <section className="space-y-2">
        <h2 className="font-semibold">ช่องคะแนนปลายทางของแต่ละห้อง</h2>
        {preview.rooms.length === 0 ? (
          <EmptyState icon={BookCheck} title="รายการสอบนี้ยังไม่ได้เลือกห้องเรียน"><p>เลือกห้องเรียนในการตั้งค่ารายการสอบก่อน</p></EmptyState>
        ) : (
          <ul className={cn('grid gap-3', preview.rooms.length > 1 && 'md:grid-cols-2 xl:grid-cols-3')}>
            {preview.rooms.map((r) => <RoomCard key={r.classroomId} room={r} examMax={preview.maxScore} readOnly={readOnly} busy={busy} onColumn={(c) => changeColumn(r.classroomId, c)} />)}
          </ul>
        )}
        {preview.unplaced > 0 && <Notice tone="warning" testId="gb-unplaced">มีนักเรียน {preview.unplaced} คนที่อยู่หลายห้องของรายการสอบนี้ จะไม่ถูกบันทึกจนกว่าจะแก้ไขในหน้าจัดการคะแนน</Notice>}
      </section>

      {result && <ResultPanel result={result} preview={preview} onRetry={retryFailed} />}

      <section className="space-y-3">
        <h2 className="font-semibold">ตรวจคะแนนก่อนบันทึก</h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="กรองตามสถานะ" data-testid="gb-counts">
          <Chip active={filter.state === 'all'} onClick={() => set({ state: 'all' })} label="ทั้งหมด" n={preview.students.length} />
          {STATE_ORDER.filter((s) => counts[s] > 0 || s === 'READY').map((s) => (
            <Chip key={s} active={filter.state === s} onClick={() => set({ state: s })} label={STATE_LABEL[s]} n={counts[s]} testId={`gb-count-${s}`} />
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="relative min-w-[12rem] flex-1">
            <span className="sr-only">ค้นหานักเรียน</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={filter.query} onChange={(e) => set({ query: e.target.value })} placeholder="ค้นหาชื่อ รหัส หรือเลขที่" className="pl-8" data-testid="gb-search" />
          </label>
          <label className="text-xs text-muted-foreground">ห้อง
            <NativeSelect value={filter.room} onChange={(e) => set({ room: e.target.value })} className="mt-1 block" data-testid="gb-room-filter">
              <option value="all">ทุกห้อง</option>
              {preview.rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{r.name}</option>)}
            </NativeSelect>
          </label>
          <label className="text-xs text-muted-foreground">สถานะ
            <NativeSelect value={filter.state} onChange={(e) => set({ state: e.target.value as StateFilter })} className="mt-1 block" data-testid="gb-state-filter">
              <option value="all">ทุกสถานะ</option>
              {STATE_ORDER.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
            </NativeSelect>
          </label>
          {!readOnly && <Button variant="outline" onClick={chooseReady} disabled={busy || counts.READY === 0} data-testid="gb-choose-ready">เลือกทุกคนที่พร้อม{filter.room !== 'all' ? 'ในห้องนี้' : ''}</Button>}
          {!readOnly && <Button onClick={openConfirm} disabled={busy || chosenRows.length === 0} data-testid="gb-save"><BookCheck className="size-4" />บันทึกลงสมุดคะแนน ({chosenRows.length})</Button>}
        </div>
        {readOnly && <p className="text-sm text-muted-foreground" data-testid="gb-readonly">รายการสอบนี้เก็บเข้าคลังแล้ว ดูได้อย่างเดียว</p>}

        {preview.students.length === 0 ? (
          <EmptyState icon={BookCheck} title="ยังไม่มีนักเรียนในห้องเรียนของรายการสอบนี้" />
        ) : rows.length === 0 ? (
          <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground" data-testid="gb-no-match">ไม่พบนักเรียนตามที่กรอง</p>
        ) : narrow ? (
          <GbCards rows={rows} preview={preview} chosen={chosen} overwrite={overwrite} readOnly={readOnly} onChoose={toggle(setChosen)} onOverwrite={toggle(setOverwrite)} />
        ) : (
          <GbTable rows={rows} preview={preview} chosen={chosen} overwrite={overwrite} readOnly={readOnly} onChoose={toggle(setChosen)} onOverwrite={toggle(setOverwrite)} />
        )}
        <p className="text-xs text-muted-foreground">แสดง {rows.length} จาก {preview.students.length} คน · นักเรียนที่ยังไม่พร้อม (ยังไม่ตรวจครบ ขาดสอบ หรือยังไม่ยืนยัน) จะไม่ถูกบันทึก และไม่บันทึกเป็น 0</p>
      </section>

      <SyncHistory examId={preview.examId} preview={preview} nonce={historyNonce} />

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)}>
        <DialogContent data-testid="gb-confirm-dialog">
          <DialogHeader>
            <DialogTitle>บันทึกลงสมุดคะแนน {toWrite} คน</DialogTitle>
            <DialogDescription>
              คะแนนจะถูกบันทึกในช่องคะแนนของแต่ละห้องตามที่แสดง ยังเป็นข้อมูลส่วนตัวของครู ไม่เผยแพร่ ไม่ส่งการแจ้งเตือน
              ถ้าคะแนนในสมุดหรือคะแนนต้นทางของใครเปลี่ยนระหว่างนี้ ระบบจะไม่บันทึกคนนั้นและแจ้งให้ทราบ
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-56 space-y-2 overflow-y-auto text-sm" data-testid="gb-confirm-plan">
            {plan.map((p) => (
              <li key={p.classroomId} className="rounded-xl border border-border p-2" data-testid="gb-confirm-room">
                <span className="font-medium">{p.name}</span> → <span>{p.columnLabel ?? 'ยังไม่ได้เลือกช่อง'}</span>
                <span className="block text-xs text-muted-foreground">
                  บันทึก {p.write} คน{p.overwrite ? ` · เขียนทับคะแนนเดิม ${p.overwrite} คน` : ''}{p.skip ? ` · ข้าม (คงคะแนนเดิม) ${p.skip} คน` : ''}
                </span>
              </li>
            ))}
          </ul>
          {plan.some((p) => p.overwrite > 0) && <p className="text-sm text-destructive" data-testid="gb-confirm-overwrite">มีการเขียนทับคะแนนเดิม {plan.reduce((n, p) => n + p.overwrite, 0)} คน คะแนนเดิมจะถูกเก็บไว้ในประวัติ</p>}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy} data-testid="gb-confirm-cancel">ยกเลิก</Button>
            <Button onClick={save} disabled={busy} data-testid="gb-confirm-save">{busy ? 'กำลังบันทึก…' : 'ยืนยันบันทึก'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const GB_STEPS = [
  { key: 'column', label: 'เลือกช่องคะแนนของแต่ละห้อง' },
  { key: 'check', label: 'ตรวจคะแนนและคะแนนเดิม' },
  { key: 'choose', label: 'เลือกนักเรียน' },
  { key: 'confirm', label: 'ยืนยันบันทึก' },
  { key: 'result', label: 'ดูผลและประวัติ' },
]

function Chip({ active, onClick, label, n, testId }: { active: boolean; onClick: () => void; label: string; n: number; testId?: string }) {
  return <FilterChip active={active} onClick={onClick} label={label} count={n} testId={testId} />
}
