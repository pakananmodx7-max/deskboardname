import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, Megaphone, XCircle } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Notice } from '@/components/ui/notice'
import { NativeSelect } from '@/components/ui/select'
import { buildItems, newRequestKey } from '@/features/exam-studio/gradebook/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { learningErrorMessage } from '@/features/learning/errors'
import { Pill } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getGradebookChannels, resolveGradebookChannels } from '@/services/exam-gradebook-channel-service'
import { getGradebookPreview, syncToGradebook } from '@/services/exam-gradebook-service'
import { deliverExamScoreNotices, getPublicationDetail, publishExamScores, type DeliverResult, type PublishResult } from '@/services/exam-publication-service'

import { buildPublishItems, publishable, type PubDetail } from './model'
import {
  EXCEPTION_GROUPS, GROUP_LABEL, NEW_COLUMN, STEP_LABEL, buildQuickPlan, choices, failedRooms, resolveRequests, roomOutcomes, studentLine,
  type Channels, type Choice, type ResolveRoom, type RoomChannelPlan, type StepKey, type StepState,
} from './quick-publish'

type Phase = 'loading' | 'summary' | 'running' | 'result' | 'error' | 'missing'
const STEPS: StepKey[] = ['channels', 'save', 'publish', 'notify']
const idle = (): Record<StepKey, StepState> => ({ channels: 'waiting', save: 'waiting', publish: 'waiting', notify: 'waiting' })
const LOAD_STEPS = ['ตรวจคะแนนและความครบถ้วน', 'ค้นหาช่องคะแนนในสมุดคะแนน', 'เตรียมสรุปให้ตรวจ']

/**
 * เผยแพร่คะแนนในขั้นตอนเดียว — one popup: the system checks the scores, finds or prepares the gradebook
 * column of every room, shows one summary and, after a single confirmation, saves the confirmed totals
 * and publishes them (or only saves them, when publishing is switched off). Only the decisions the
 * system must not take alone are asked: a room with several matching columns. Exceptions (not confirmed,
 * absent, a different value already in the gradebook) are listed, never written, never 0.
 */
export function QuickPublishDialog({ examId, onOpenChange, onDone, publishByDefault = true }: {
  examId: string; onOpenChange: (open: boolean) => void; onDone?: () => void; publishByDefault?: boolean
}) {
  // the dialog is mounted when opened (and unmounted when closed): every opening starts from fresh data
  const load = useLoad(async () => {
    const [channels, pd] = await Promise.all([getGradebookChannels(examId), getPublicationDetail(examId)])
    return channels && pd.installed && pd.detail ? { channels, detail: pd.detail } : null
  }, [examId])
  const channels: Channels | null = load.data?.channels ?? null
  const detail: PubDetail | null = load.data?.detail ?? null
  const [run_, setRun] = useState<'idle' | 'running' | 'result'>('idle')
  const phase: Phase = run_ !== 'idle' ? run_ : load.loading ? 'loading' : load.error ? 'error' : !load.data ? 'missing' : 'summary'
  const [picks, setPicks] = useState<Record<string, Choice>>({})
  const [publishOn, setPublishOn] = useState(publishByDefault)
  const [notify, setNotify] = useState(true)
  const [steps, setSteps] = useState(idle)
  const [resolved, setResolved] = useState<ResolveRoom[]>([])
  const [saved, setSaved] = useState<{ studentId: string; classroomId: string | null; outcome: string }[]>([])
  const [published, setPublished] = useState<Set<string>>(() => new Set())
  const [pubResult, setPubResult] = useState<PublishResult | null>(null)
  const [delivered, setDelivered] = useState<DeliverResult | null>(null)
  const [runError, setRunError] = useState('')
  // one key per step of one confirmation: "ลองใหม่" after a lost answer resends the same keys (the server
  // answers from the first result); retrying only the failed rooms starts new keys
  const keys = useRef({ channels: newRequestKey(), save: newRequestKey(), publish: newRequestKey() })
  const scope = useRef<string[] | null>(null)

  const plan = useMemo(() => (channels && detail ? buildQuickPlan(channels, detail, picks) : null), [channels, detail, picks])
  const readOnly = detail?.status === 'archived'
  const requests = plan ? resolveRequests(plan) : []
  const canRun = !!plan && !readOnly && !plan.waiting && !plan.nothingToDo && (plan.expected > 0 || requests.length > 0)
  const primary = !plan ? '' : plan.expected === 0 ? 'เตรียมช่องคะแนน' : publishOn ? `บันทึกและเผยแพร่ ${plan.expected} คน` : `บันทึกลงสมุดคะแนน ${plan.expected} คน`

  const mark = (k: StepKey, s: StepState) => setSteps((prev) => ({ ...prev, [k]: s }))
  const run = async (onlyRooms: string[] | null) => {
    if (!plan || !channels) return
    setRun('running'); setRunError(''); setSteps(idle())
    const rooms = new Set(onlyRooms ?? plan.activeRooms)
    let current: StepKey = 'channels'
    try {
      // 1. columns
      const reqs = requests.filter((r) => rooms.has(r.classroom_id))
      let got: ResolveRoom[] = []
      if (reqs.length > 0) {
        mark('channels', 'running')
        got = (await resolveGradebookChannels(examId, keys.current.channels, reqs)).rooms
        setResolved((prev) => [...prev.filter((x) => !got.some((g) => g.classroomId === x.classroomId)), ...got])
        mark('channels', got.some((x) => x.outcome === 'failed') ? 'failed' : 'done')
      } else mark('channels', 'skipped')
      for (const f of failedRooms(got)) rooms.delete(f)
      // 2. save the READY totals of the rooms whose column is in place (never an overwrite)
      current = 'save'
      mark('save', 'running')
      const pv = await getGradebookPreview(examId)
      const inRooms = (pv.preview?.students ?? []).filter((s) => !!s.classroomId && rooms.has(s.classroomId))
      const ready = inRooms.filter((s) => s.state === 'READY')
      // a different value already in the column: never sent, but counted so the teacher sees it
      const kept = inRooms.filter((s) => s.state === 'CONFLICT').map((s) => ({ studentId: s.studentId, classroomId: s.classroomId, outcome: 'conflict' }))
      setSaved((prev) => [...prev.filter((x) => !kept.some((k) => k.studentId === x.studentId)), ...kept])
      if (ready.length > 0) {
        const r = await syncToGradebook(examId, keys.current.save, buildItems(ready, new Set()))
        setSaved((prev) => [...prev.filter((x) => !r.rows.some((y) => y.studentId === x.studentId)), ...r.rows.map((x) => ({ studentId: x.studentId, classroomId: x.classroomId, outcome: x.outcome }))])
        mark('save', 'done')
      } else mark('save', 'skipped')
      // 3. publish exactly what the server now calls ready, in these rooms
      current = 'publish'
      if (!publishOn) { mark('publish', 'skipped'); mark('notify', 'skipped') } else {
        mark('publish', 'running')
        const fresh = await getPublicationDetail(examId)
        const teacherRooms = new Set((fresh.detail?.rooms ?? []).filter((r) => r.isTeacher).map((r) => r.classroomId))
        const toPublish = (fresh.detail?.students ?? []).filter((s) => publishable(s) && !!s.classroomId && rooms.has(s.classroomId) && teacherRooms.has(s.classroomId))
        if (toPublish.length === 0) { mark('publish', 'skipped'); mark('notify', 'skipped') } else {
          const scopeRooms = scope.current ?? [...new Set(toPublish.map((s) => s.classroomId as string))]
          scope.current = scopeRooms
          const r = await publishExamScores(examId, keys.current.publish, scopeRooms, buildPublishItems(toPublish), true, notify)
          setPubResult(r)
          setPublished((prev) => new Set([...prev, ...toPublish.map((s) => s.studentId)]))
          mark('publish', 'done')
          // 4. notices only after the publication committed; a failure keeps them queued for later
          current = 'notify'
          if (notify && r.notices > 0) {
            mark('notify', 'running')
            try { setDelivered(await deliverExamScoreNotices(examId)); mark('notify', 'done') } catch { mark('notify', 'failed') }
          } else mark('notify', 'skipped')
        }
      }
      setRun('result')
    } catch (e) {
      mark(current, 'failed')
      setRunError(learningErrorMessage(e, 'ทำรายการไม่สำเร็จ'))
      setRun('result')
    } finally {
      onDone?.()
    }
  }
  const retryFailedRooms = () => {
    keys.current = { channels: newRequestKey(), save: newRequestKey(), publish: newRequestKey() }
    scope.current = null
    void run(failedRooms(resolved))
  }

  const outcomes = plan && detail ? roomOutcomes(plan, resolved, saved, published, detail.students) : []
  const failed = failedRooms(resolved)
  const busy = phase === 'running' || phase === 'loading'
  return (
    <Dialog open onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl" data-testid="qp-dialog" data-phase={phase}>
        <DialogHeader>
          <DialogTitle>{publishByDefault ? 'เผยแพร่คะแนน' : 'บันทึกลงสมุดคะแนน'}{channels ? ` · ${channels.title}` : ''}</DialogTitle>
          <DialogDescription>
            {channels ? `${channels.subject?.name ?? ''} · คะแนนเต็ม ${formatCents(channels.maxScore)} · ${channels.rooms.length} ห้อง` : 'ระบบตรวจคะแนนและเตรียมช่องคะแนนให้ ครูยืนยันครั้งเดียว'}
          </DialogDescription>
        </DialogHeader>

        {phase === 'loading' && (
          <ul className="space-y-2 text-sm" data-testid="qp-loading" aria-live="polite">
            {LOAD_STEPS.map((t) => <li key={t} className="flex items-center gap-2"><Loader2 className="size-4 animate-spin text-primary" />{t}</li>)}
          </ul>
        )}

        {phase === 'error' && (
          <Notice tone="danger" title="โหลดข้อมูลไม่สำเร็จ" testId="qp-error" alert>
            <p>{load.error}</p>
            <Button size="sm" variant="outline" className="mt-2" onClick={load.reload} data-testid="qp-reload">ลองใหม่</Button>
          </Notice>
        )}

        {phase === 'missing' && (
          <Notice tone="warning" title="ยังเตรียมช่องคะแนนอัตโนมัติไม่ได้" testId="qp-missing">
            ฐานข้อมูลยังไม่ได้ติดตั้ง Migration 0058 (หรือ 0056) ยังเลือกช่องคะแนนเองได้ที่
            <Link to={`${STUDIO_BASE}/${examId}/gradebook`} className="mx-1 font-medium text-primary underline">หน้าบันทึกลงสมุดคะแนน</Link>
          </Notice>
        )}

        {phase === 'summary' && plan && detail && (
          <div className="space-y-4" data-testid="qp-summary">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-xl border border-border bg-muted/30 p-3">
              <span className="text-3xl font-semibold tabular-nums" data-testid="qp-expected">{plan.expected}</span>
              <span className="text-sm">คน พร้อม{publishOn ? 'บันทึกและเผยแพร่' : 'บันทึกลงสมุดคะแนน'}</span>
              {plan.groups.already.length > 0 && <span className="text-xs text-muted-foreground">· เผยแพร่ไว้แล้ว {plan.groups.already.length} คน</span>}
            </div>

            <section className="space-y-2">
              <h3 className="text-sm font-semibold">ช่องคะแนนของแต่ละห้อง</h3>
              <ul className="space-y-2">
                {plan.rooms.map((r) => (
                  <RoomRow key={r.classroomId} plan={r} room={channels!.rooms.find((x) => x.classroomId === r.classroomId)!}
                    count={[...plan.groups.publish, ...plan.groups.republish].filter((s) => s.classroomId === r.classroomId).length}
                    pick={picks[r.classroomId]} onPick={(v) => setPicks((p) => ({ ...p, [r.classroomId]: v }))} />
                ))}
              </ul>
            </section>

            {EXCEPTION_GROUPS.some((g) => plan.groups[g].length > 0) && (
              <section className="space-y-1.5" data-testid="qp-exceptions">
                <h3 className="text-sm font-semibold">รายการที่ยังไม่ได้รับคะแนนครั้งนี้</h3>
                {EXCEPTION_GROUPS.filter((g) => plan.groups[g].length > 0).map((g) => (
                  <details key={g} className="rounded-lg border border-border px-3 py-2 text-sm" data-testid="qp-group" data-group={g}>
                    <summary className="cursor-pointer"><span className="font-medium">{GROUP_LABEL[g]}</span> <span className="tabular-nums text-muted-foreground">({plan.groups[g].length})</span></summary>
                    <ul className="mt-1 max-h-36 space-y-0.5 overflow-y-auto text-xs text-muted-foreground">
                      {plan.groups[g].map((s) => <li key={s.studentId}>{studentLine(s)}</li>)}
                    </ul>
                  </details>
                ))}
                <p className="text-xs text-muted-foreground">ไม่เขียนทับคะแนนเดิมในสมุดคะแนน ไม่ใส่ 0 ให้คนขาดสอบหรือยังไม่ตรวจ คนเหล่านี้จัดการภายหลังแล้วเปิดหน้าต่างนี้อีกครั้งได้</p>
              </section>
            )}

            <section className="space-y-2 rounded-xl border border-border p-3 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={publishOn} onChange={(e) => setPublishOn(e.target.checked)} data-testid="qp-publish-on" />
                <span>เผยแพร่ให้นักเรียนเห็นคะแนนทันทีหลังบันทึก<span className="block text-xs text-muted-foreground">ไม่เลือก = บันทึกลงสมุดคะแนนอย่างเดียว นักเรียนยังไม่เห็น</span></span>
              </label>
              {publishOn && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={notify} onChange={(e) => setNotify(e.target.checked)} data-testid="qp-notify" />
                  <span>ส่งการแจ้งเตือนถึงนักเรียน <span className="block text-xs text-muted-foreground">“{detail.noticeText}” — ไม่มีคะแนนในข้อความ ส่งหลังเผยแพร่สำเร็จเท่านั้น</span></span>
                </label>
              )}
            </section>

            {readOnly && <Notice tone="warning" testId="qp-readonly">รายการสอบนี้เก็บเข้าคลังแล้ว ดูได้อย่างเดียว</Notice>}
            {plan.waiting && <Notice tone="warning" testId="qp-waiting">เลือกช่องคะแนนของห้องที่พบช่องซ้ำก่อน</Notice>}
            {plan.nothingToDo && <Notice tone="warning" testId="qp-nothing">ไม่มีห้องที่บันทึกคะแนนได้</Notice>}

            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">ทำทีละขั้นเอง (ขั้นสูง)</summary>
              <p className="mt-1">เลือกช่องคะแนนเองและเลือกนักเรียนทีละคนได้ที่
                <Link to={`${STUDIO_BASE}/${examId}/gradebook`} className="mx-1 text-primary underline">บันทึกลงสมุดคะแนน</Link>และ
                <Link to={`${STUDIO_BASE}/${examId}/publication`} className="mx-1 text-primary underline">เผยแพร่คะแนน</Link>
              </p>
            </details>
          </div>
        )}

        {(phase === 'running' || phase === 'result') && plan && (
          <div className="space-y-3" data-testid="qp-run">
            <ol className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4" aria-live="polite">
              {STEPS.map((k) => (
                <li key={k} className="flex items-center gap-1.5 rounded-lg border border-border px-2 py-1.5" data-testid="qp-step" data-step={k} data-state={steps[k]}>
                  <StepIcon state={steps[k]} />
                  <span className={cn('leading-tight', (steps[k] === 'waiting' || steps[k] === 'skipped') && 'text-muted-foreground')}>{STEP_LABEL[k]}{steps[k] === 'skipped' ? ' (ข้าม)' : ''}</span>
                </li>
              ))}
            </ol>
            {phase === 'result' && (
              <>
                {runError && <Notice tone="danger" title="ทำรายการไม่สำเร็จบางขั้น" testId="qp-run-error" alert>{runError}<span className="block text-xs">กด “ลองใหม่” ได้อย่างปลอดภัย ขั้นที่สำเร็จแล้วจะไม่ถูกทำซ้ำ</span></Notice>}
                {!runError && (
                  <Notice tone={failed.length ? 'warning' : 'success'} testId="qp-done" title={publishOn
                    ? `เผยแพร่แล้ว ${published.size} คน${pubResult ? ` (ฉบับที่ ${pubResult.version})` : ''}`
                    : `บันทึกลงสมุดคะแนนแล้ว ${saved.filter((x) => x.outcome === 'written' || x.outcome === 'updated').length} คน`}>
                    {delivered ? `ส่งการแจ้งเตือน ${delivered.sent} คน${delivered.failed ? ` · ไม่สำเร็จ ${delivered.failed}` : ''}` : publishOn ? 'ไม่มีการแจ้งเตือนที่ต้องส่ง' : 'นักเรียนยังไม่เห็นคะแนน'}
                  </Notice>
                )}
                <ul className="space-y-1.5 text-sm" data-testid="qp-result-rooms">
                  {outcomes.map((o) => (
                    <li key={o.classroomId} className="rounded-lg border border-border px-3 py-2" data-testid="qp-result-room" data-room={o.classroomId} data-column={o.column}>
                      <span className="font-medium">{o.name}</span>
                      <span className="ml-2 text-xs">{o.column === 'created' ? `สร้างช่องใหม่ “${o.columnLabel}”` : o.column === 'used' ? `ใช้ช่อง “${o.columnLabel}”` : o.column === 'kept' ? 'ใช้ช่องเดิม' : o.column === 'failed' ? 'สร้างช่องไม่สำเร็จ' : 'ไม่ได้บันทึก'}</span>
                      <span className="block text-xs text-muted-foreground">บันทึก {o.saved} · เผยแพร่ {o.published}{o.conflicts ? ` · คะแนนเดิมไม่ตรง ไม่เขียนทับ ${o.conflicts}` : ''}{o.message ? ` · ${o.message}` : ''}</span>
                    </li>
                  ))}
                </ul>
                {saved.some((x) => x.outcome === 'conflict' || x.outcome === 'changed') && (
                  <p className="text-xs text-muted-foreground">คะแนนที่ไม่ตรงกับสมุดคะแนนจัดการได้ที่ <Link to={`${STUDIO_BASE}/${examId}/gradebook`} className="text-primary underline">บันทึกลงสมุดคะแนน</Link></p>
                )}
              </>
            )}
          </div>
        )}

        <DialogFooter className="gap-2">
          {phase === 'summary' && (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)} data-testid="qp-cancel">ยกเลิก</Button>
              <Button onClick={() => void run(null)} disabled={!canRun} data-testid="qp-go"><Megaphone className="size-4" />{primary}</Button>
            </>
          )}
          {phase === 'running' && <Button disabled data-testid="qp-busy"><Loader2 className="size-4 animate-spin" />กำลังทำรายการ…</Button>}
          {phase === 'result' && (
            <>
              {runError && <Button variant="outline" onClick={() => void run(null)} data-testid="qp-retry">ลองใหม่</Button>}
              {!runError && failed.length > 0 && <Button variant="outline" onClick={retryFailedRooms} data-testid="qp-retry-failed">ลองใหม่เฉพาะห้องที่ล้มเหลว ({failed.length})</Button>}
              <Button onClick={() => onOpenChange(false)} data-testid="qp-close">ปิด</Button>
            </>
          )}
          {(phase === 'error' || phase === 'missing') && <Button variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StepIcon({ state }: { state: StepState }) {
  if (state === 'running') return <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
  if (state === 'done') return <CheckCircle2 className="size-4 shrink-0 text-success" />
  if (state === 'failed') return <XCircle className="size-4 shrink-0 text-destructive" />
  return <CircleDashed className="size-4 shrink-0 text-muted-foreground" />
}

const TONE_PILL = { ok: 'primary', new: 'blue', ask: 'warning', blocked: 'muted' } as const
function RoomRow({ plan, room, count, pick, onPick }: {
  plan: RoomChannelPlan; room: Channels['rooms'][number]; count: number; pick: Choice | undefined; onPick: (v: Choice) => void
}) {
  const offered = choices(room)
  const asking = room.proposal === 'choose'
  return (
    <li className={cn('rounded-lg border p-3 text-sm', plan.tone === 'blocked' ? 'border-warning/50 bg-warning/5' : 'border-border')} data-testid="qp-room" data-room={plan.classroomId} data-tone={plan.tone}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{plan.name}</span>
        <span className="flex items-center gap-2"><Pill tone={TONE_PILL[plan.tone]}>{plan.title}</Pill>{plan.tone !== 'blocked' && <span className="text-xs tabular-nums text-muted-foreground">{count} คน</span>}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{plan.detail}</p>
      {plan.mismatch && <p className="mt-1 flex items-start gap-1 text-xs text-[color-mix(in_oklab,var(--warning)_65%,black)] dark:text-warning" data-testid="qp-mismatch"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{plan.mismatch} — จะไม่ใช้ช่องนี้</p>}
      {asking && (
        <label className="mt-2 block text-xs text-muted-foreground">ช่องคะแนนที่จะใช้
          <NativeSelect value={pick ?? ''} onChange={(e) => onPick(e.target.value)} className="mt-1 block w-full" data-testid="qp-choose">
            <option value="" disabled>เลือกช่องคะแนน…</option>
            {offered.map((c) => <option key={c.id} value={c.id}>{c.label} (เต็ม {formatCents(c.maxScore)}){c.linked ? ' — สร้างไว้สำหรับรายการสอบนี้' : c.named ? ' — ชื่อตรงกับรายการสอบ' : ''}</option>)}
            <option value={NEW_COLUMN}>สร้างช่องคะแนนใหม่ “{room.newLabel}”</option>
          </NativeSelect>
        </label>
      )}
    </li>
  )
}
