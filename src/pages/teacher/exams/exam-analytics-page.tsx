import { AlertTriangle, ArrowLeft, BarChart3, Download, Info, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/toast'
import {
  BASIS_LABEL, EXCLUDED_LABEL, FLAG_LABEL, VERDICT_LABEL, analyze, buildAnalyticsCsv, choiceLabel, fmtIndex, fmtPoints, fmtShare, reliabilityLabel,
  type Analysis, type Basis, type ExcludedReason, type SetStats,
} from '@/features/exam-studio/analytics/model'
import { CAUTION_N, D_LOW, DISTRACTOR_MIN_SHARE, MIN_N_FLAGS, MIN_N_INDICES, P_EASY, P_HARD, type ItemVerdict, type Summary } from '@/features/exam-studio/analytics/stats'
import { ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { downloadBlob } from '@/lib/export/download-blob'
import { cn } from '@/lib/utils'
import { getAnalyticsData, logAnalyticsExport, type AnalyticsData } from '@/services/exam-analytics-service'
import { listExamSessions } from '@/services/exam-studio-service'

/** วิเคราะห์ผลสอบ — pick an exam */
export function ExamAnalyticsPickerPage() {
  const navigate = useNavigate()
  const data = useLoad(() => listExamSessions())
  if (data.loading && !data.data) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState what="ผลวิเคราะห์" message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  const items = data.data.items
  return (
    <div className="space-y-4" data-testid="analytics-exam-picker">
      <div>
        <h1 className="text-lg font-semibold">วิเคราะห์ผลสอบ</h1>
        <p className="mt-1 text-sm text-muted-foreground">สถิติคะแนนรวม แยกห้อง และวิเคราะห์ข้อสอบรายข้อ จากคะแนนที่ตรวจครบแล้วหรือคะแนนที่เผยแพร่แล้ว เห็นได้เฉพาะครูเจ้าของรายการสอบ</p>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={BarChart3} title="ยังไม่มีรายการสอบ">
          <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => navigate(`${STUDIO_BASE}/${e.id}/analytics`)} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="analytics-exam-option">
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

/** วิเคราะห์ผลสอบของรายการเดียว: /teacher/exams/:examId/analytics */
export function ExamAnalyticsPage() {
  const { examId = '' } = useParams()
  const state = useLoad(() => getAnalyticsData(examId), [examId])
  const back = <Button asChild variant="ghost" size="sm" className="-ml-2"><Link to={`${STUDIO_BASE}/analytics`} data-testid="analytics-back"><ArrowLeft className="size-4" />เลือกรายการสอบอื่น</Link></Button>
  if (state.loading && !state.data) return <div className="space-y-4">{back}<SkeletonRows rows={6} /></div>
  if (state.error) {
    return <div className="space-y-4">{back}<ErrorState message={/สิทธิ์|not found|42501/.test(state.error) ? 'ไม่พบรายการสอบนี้ หรือคุณไม่มีสิทธิ์ดูผลสอบของรายการสอบนี้' : state.error} onRetry={state.reload} /></div>
  }
  if (!state.data?.installed || !state.data.center) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState icon={BarChart3} title="ระบบรวมคะแนนยังไม่ได้ติดตั้งในฐานข้อมูล" testId="analytics-not-installed">
          <p>การวิเคราะห์ใช้ข้อมูลจากหน้าจัดการคะแนน ผู้ดูแลระบบต้องรัน Migration 0054 ก่อน</p>
        </EmptyState>
      </div>
    )
  }
  return <AnalyticsView data={state.data} back={back} reload={state.reload} loading={state.loading} />
}

function AnalyticsView({ data, back, reload, loading }: { data: AnalyticsData; back: React.ReactNode; reload: () => void; loading: boolean }) {
  const { toast } = useToast()
  const center = data.center!
  const [basis, setBasis] = useState<Basis>('draft')
  const [passText, setPassText] = useState('50')
  const passPercent = Math.min(100, Math.max(0, Number(passText) || 0))
  const a = useMemo(() => analyze({ ...data, center, basis, passPercent }), [data, center, basis, passPercent])
  const [busy, setBusy] = useState(false)

  const exportCsv = async () => {
    setBusy(true)
    try {
      await logAnalyticsExport(center.examId, a.included, basis)
      const csv = buildAnalyticsCsv(a, { title: center.title, exportedAt: new Date().toLocaleString('th-TH'), passPercent })
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `วิเคราะห์ผลสอบ-${center.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 60)}.csv`)
      toast('ส่งออกรายงานแล้ว (เฉพาะสถิติ ไม่มีชื่อหรือคะแนนรายบุคคล)', 'success')
    } catch (e) { toast(learningErrorMessage(e, 'ส่งออกไม่สำเร็จ'), 'error') } finally { setBusy(false) }
  }

  const basisOptions: { key: Basis; label: string; count?: number }[] = [{ key: 'draft', label: 'ตรวจครบแล้ว (ร่าง)' }]
  if (data.published) basisOptions.push({ key: 'published', label: 'เผยแพร่แล้ว', count: data.published.size })

  return (
    <div className="space-y-5" data-testid="analytics-page" data-basis={basis}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {back}
          <h1 className="text-lg font-semibold leading-snug">วิเคราะห์ผลสอบ · {center.title}</h1>
          <p className="text-sm text-muted-foreground">คะแนนเต็ม {formatCents(center.maxScore)}{center.objectiveMax !== null ? ` · ปรนัย ${formatCents(center.objectiveMax)}` : ''}{center.writtenMax !== null ? ` · อัตนัย ${formatCents(center.writtenMax)}` : ''} · {center.rooms.length} ห้อง</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={reload} disabled={loading}><RefreshCw className={cn('size-4', loading && 'animate-spin')} />โหลดใหม่</Button>
          <Button size="sm" onClick={exportCsv} disabled={busy || a.included === 0} data-testid="analytics-export"><Download className="size-4" />ส่งออกรายงาน CSV</Button>
        </div>
      </div>

      <section className="flex flex-wrap items-end gap-4 rounded-2xl border border-border bg-card p-4" aria-label="ตัวเลือกการวิเคราะห์">
        <div className="space-y-1.5" data-testid="analytics-basis">
          <p className="text-sm font-medium">ข้อมูลที่ใช้คำนวณ</p>
          <Chips label="ข้อมูลที่ใช้คำนวณ" value={basis} options={basisOptions} onChange={setBasis} />
        </div>
        <label className="space-y-1.5 text-sm font-medium">
          <span className="block">เกณฑ์ผ่าน (% ของคะแนนเต็ม)</span>
          <Input type="number" min={0} max={100} step={1} inputMode="numeric" value={passText} onChange={(e) => setPassText(e.target.value)} className="w-28" data-testid="analytics-pass" />
        </label>
        <p className="min-w-[14rem] flex-1 text-sm text-muted-foreground">
          {basis === 'draft'
            ? 'ใช้เฉพาะนักเรียนที่คะแนนครบทุกส่วนในหน้าจัดการคะแนน ยังเป็นข้อมูลส่วนตัวของครู นักเรียนไม่เห็น'
            : 'ใช้เฉพาะคะแนนฉบับที่นักเรียนเห็นอยู่ตอนนี้ (ฉบับที่เผยแพร่ล่าสุด)'}
          {' '}เกณฑ์ผ่านใช้คำนวณในหน้านี้เท่านั้น ไม่ถูกบันทึกและไม่เปลี่ยนคะแนนใด ๆ
        </p>
      </section>

      <Coverage a={a} />

      {a.included === 0 ? (
        <EmptyState icon={BarChart3} title={basis === 'draft' ? 'ยังไม่มีนักเรียนที่คะแนนครบทุกส่วน' : 'ยังไม่มีคะแนนที่เผยแพร่'} testId="analytics-empty">
          <p>{basis === 'draft' ? 'ยืนยันผลสแกนและกรอกคะแนนข้อเขียนให้ครบก่อน แล้วกลับมาที่หน้านี้' : 'เผยแพร่คะแนนจากเมนู “เผยแพร่คะแนนสอบ” ก่อน หรือเลือกดูคะแนนที่ตรวจครบแล้ว'}</p>
        </EmptyState>
      ) : (
        <>
          <SummaryTiles a={a} />
          <div className="grid gap-5 lg:grid-cols-2">
            <DistributionChart a={a} />
            <PassAndRooms a={a} />
          </div>
          {a.sets.map((s) => <ChoiceSet key={s.setLabel || 'single'} s={s} />)}
          {a.sets.length === 0 && center.objectiveMax !== null && (
            <p className="rounded-xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground" data-testid="analytics-no-items">ยังไม่มีผลสแกนที่ยืนยันแล้วของนักเรียนกลุ่มนี้ จึงยังวิเคราะห์ข้อปรนัยรายข้อไม่ได้</p>
          )}
          {a.writtenItems && <WrittenItems a={a} />}
        </>
      )}
      <Methods />
    </div>
  )
}

function Coverage({ a }: { a: Analysis }) {
  const reasons = Object.entries(a.excluded) as [ExcludedReason, number][]
  return (
    <section className="space-y-2 rounded-2xl border border-border bg-card p-4" data-testid="analytics-coverage" aria-label="ข้อมูลที่นำมาคำนวณ">
      <p className="text-sm">
        <span className="font-semibold">นำมาคำนวณ {a.included} จาก {a.roster} คน</span>
        <span className="text-muted-foreground"> · {BASIS_LABEL[a.basis]}</span>
      </p>
      {reasons.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="ไม่นำมาคำนวณ">
          {reasons.map(([k, n]) => <li key={k}><Pill tone={k === 'absent' || k === 'makeup' ? 'muted' : 'warning'} className="gap-1" ><span data-testid={`excluded-${k}`}>{EXCLUDED_LABEL[k]} {n} คน</span></Pill></li>)}
        </ul>
      )}
      {reasons.length > 0 && <p className="text-xs text-muted-foreground">คนที่ยังไม่มีคะแนนครบ ขาดสอบ หรือรอสอบเพิ่ม ไม่ถูกนับเป็นศูนย์ และไม่อยู่ในสถิติด้านล่าง</p>}
      {a.small && a.included > 0 && (
        <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400" data-testid="analytics-small"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />กลุ่มตัวอย่างน้อยกว่า {CAUTION_N} คน ค่าสถิติอาจเปลี่ยนมากเมื่อมีข้อมูลเพิ่ม ควรตีความด้วยความระมัดระวัง{a.included < MIN_N_INDICES ? ` · ต่ำกว่า ${MIN_N_INDICES} คนจะไม่คำนวณค่าอำนาจจำแนกและค่าความเชื่อมั่น` : ''}{a.included < MIN_N_FLAGS ? ` · ต่ำกว่า ${MIN_N_FLAGS} คนจะไม่ระบุข้อที่ควรปรับปรุง` : ''}</p>
      )}
      {a.publishedDiffers > 0 && (
        <p className="flex items-start gap-2 text-sm text-muted-foreground" data-testid="analytics-pub-differs"><Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{a.publishedDiffers} คน คะแนนที่เผยแพร่ต่างจากคะแนนปัจจุบันในหน้าจัดการคะแนน (แก้คะแนนหลังเผยแพร่และยังไม่เผยแพร่ฉบับใหม่)</p>
      )}
      {a.basis === 'published' && a.included > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="analytics-part-note">ค่าเฉลี่ยรายส่วนและการวิเคราะห์รายข้อ ใช้นักเรียนที่เผยแพร่แล้วและคะแนนยังไม่เปลี่ยนหลังเผยแพร่ {a.partN} คน</p>
      )}
    </section>
  )
}

const Tile = ({ label, value, sub, testId }: { label: string; value: string; sub?: string; testId: string }) => (
  <div className="rounded-2xl border border-border bg-card p-3" data-testid={testId}>
    <p className="text-xs text-muted-foreground">{label}</p>
    <p className="mt-0.5 text-xl font-semibold tabular-nums">{value}</p>
    {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
  </div>
)

function SummaryTiles({ a }: { a: Analysis }) {
  const t = a.total
  const part = (s: Summary | null, max: number | null) => (s ? `${fmtPoints(s.mean)} / ${formatCents(max)}` : '—')
  return (
    <section className="grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4" data-testid="analytics-summary" aria-label="สรุปคะแนนรวม">
      <Tile label="ผู้เข้าสอบที่นำมาคำนวณ" value={String(a.included)} sub={`จาก ${a.roster} คน`} testId="stat-n" />
      <Tile label="ขาดสอบ" value={String(a.absent)} sub={a.makeup ? `รอสอบเพิ่ม ${a.makeup}` : undefined} testId="stat-absent" />
      <Tile label="ค่าเฉลี่ย" value={fmtPoints(t?.mean)} sub={`เต็ม ${formatCents(a.maxScore)}`} testId="stat-mean" />
      <Tile label="ส่วนเบี่ยงเบนมาตรฐาน" value={fmtPoints(t?.sd)} sub="S.D. (n − 1)" testId="stat-sd" />
      <Tile label="สูงสุด" value={fmtPoints(t?.max)} testId="stat-max" />
      <Tile label="ต่ำสุด" value={fmtPoints(t?.min)} testId="stat-min" />
      <Tile label="มัธยฐาน" value={fmtPoints(t?.median)} testId="stat-median" />
      <Tile label="เฉลี่ยรายส่วน" value={a.objectiveMax !== null ? part(a.objective, a.objectiveMax) : part(a.written, a.writtenMax)} sub={a.objectiveMax !== null && a.writtenMax !== null ? `อัตนัย ${part(a.written, a.writtenMax)}` : a.objectiveMax !== null ? 'ปรนัย' : 'อัตนัย'} testId="stat-parts" />
    </section>
  )
}

function DistributionChart({ a }: { a: Analysis }) {
  const peak = Math.max(1, ...a.distribution.map((b) => b.count))
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" data-testid="analytics-dist" aria-label="การกระจายคะแนน">
      <div>
        <h2 className="text-sm font-semibold">การกระจายคะแนนรวม</h2>
        <p className="text-xs text-muted-foreground">จำนวนนักเรียนในแต่ละช่วง (% ของคะแนนเต็ม) · ช่วงสุดท้ายรวมคะแนนเต็ม</p>
      </div>
      <div className="flex h-40 items-end gap-[2px] border-b border-border" role="img" aria-label={a.distribution.map((b) => `${b.fromPct}–${b.toPct}%: ${b.count} คน`).join(', ')}>
        {a.distribution.map((b) => (
          <div key={b.fromPct} className="group relative flex h-full flex-1 items-end" tabIndex={0} aria-label={`${b.fromPct}–${b.toPct}%: ${b.count} คน`} data-testid="dist-bar" data-count={b.count}>
            <div className="w-full rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80" style={{ height: b.count ? `${(b.count / peak) * 100}%` : 0, minHeight: b.count ? 2 : 0 }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm group-hover:block group-focus-visible:block">{b.fromPct}–{b.toPct}% · {b.count} คน</span>
          </div>
        ))}
      </div>
      <div className="flex gap-[2px] text-center text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
        {a.distribution.map((b) => <div key={b.fromPct} className="flex-1"><div>{b.fromPct}</div><div className="font-medium text-foreground">{b.count}</div></div>)}
      </div>
    </section>
  )
}

function PassAndRooms({ a }: { a: Analysis }) {
  const maxMean = Math.max(1, ...a.rooms.map((r) => r.summary?.mean ?? 0))
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" data-testid="analytics-rooms" aria-label="ผ่านเกณฑ์และสถิติแยกห้อง">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">ผ่านเกณฑ์และแยกห้องเรียน</h2>
        <p className="text-sm" data-testid="analytics-pass-result">ผ่าน <b className="tabular-nums">{a.pass.pass}</b> คน ({fmtShare(a.pass.passShare)}) · ไม่ผ่าน <b className="tabular-nums">{a.pass.fail}</b> คน <span className="text-muted-foreground">(ผ่าน = ได้ ≥ {formatCents(a.passMark)})</span></p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="py-1.5 pr-2 font-medium">ห้อง</th><th className="px-2 font-medium">นำมาคำนวณ</th><th className="px-2 font-medium">ขาดสอบ</th><th className="px-2 font-medium">ค่าเฉลี่ย</th><th className="px-2 font-medium">S.D.</th><th className="px-2 font-medium">ต่ำสุด–สูงสุด</th><th className="pl-2 font-medium">ผ่าน</th></tr>
          </thead>
          <tbody>
            {a.rooms.map((r) => (
              <tr key={r.classroomId} className="border-t border-border" data-testid="room-row" data-room={r.name}>
                <td className="py-2 pr-2 font-medium">{r.name}</td>
                <td className="px-2 tabular-nums">{r.summary?.n ?? 0} / {r.roster}</td>
                <td className="px-2 tabular-nums">{r.absent}</td>
                <td className="px-2">
                  <span className="flex items-center gap-2 tabular-nums">
                    <span className="w-12">{fmtPoints(r.summary?.mean)}</span>
                    <span className="hidden h-2 w-20 rounded-full bg-muted sm:block" aria-hidden="true"><span className="block h-2 rounded-full bg-primary" style={{ width: `${((r.summary?.mean ?? 0) / maxMean) * 100}%` }} /></span>
                  </span>
                </td>
                <td className="px-2 tabular-nums">{fmtPoints(r.summary?.sd)}</td>
                <td className="px-2 tabular-nums">{r.summary ? `${fmtPoints(r.summary.min)}–${fmtPoints(r.summary.max)}` : '—'}</td>
                <td className="pl-2 tabular-nums">{r.pass.pass} ({fmtShare(r.pass.passShare)})</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {a.rooms.some((r) => (r.summary?.n ?? 0) > 0 && (r.summary?.n ?? 0) < MIN_N_INDICES) && (
        <p className="text-xs text-muted-foreground">บางห้องมีผู้สอบน้อยกว่า {MIN_N_INDICES} คน การเปรียบเทียบค่าเฉลี่ยระหว่างห้องควรระวัง</p>
      )}
    </section>
  )
}

const VERDICT_TONE: Record<ItemVerdict, Tone> = { good: 'primary', review: 'warning', improve: 'error', insufficient: 'muted' }

function ChoiceSet({ s }: { s: SetStats }) {
  const [onlyFlagged, setOnlyFlagged] = useState(false)
  const items = onlyFlagged ? s.items.filter((i) => i.verdict === 'improve' || i.verdict === 'review') : s.items
  const toImprove = s.items.filter((i) => i.verdict === 'improve').length
  const toReview = s.items.filter((i) => i.verdict === 'review').length
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" data-testid={`analytics-set-${s.setLabel || 'single'}`} aria-label={`วิเคราะห์ข้อปรนัย${s.setLabel ? ` ชุด ${s.setLabel}` : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">วิเคราะห์ข้อปรนัยรายข้อ{s.setLabel ? ` · ชุด ${s.setLabel}` : ''}</h2>
          <p className="text-xs text-muted-foreground">
            ผลสแกนที่ยืนยันแล้ว {s.n} แผ่น · เฉลยฉบับที่ {s.keyVersions.join(', ') || '—'}
            {s.cancelled.length > 0 && ` · ข้อที่ยกเลิก (ไม่นำมาวิเคราะห์): ${s.cancelled.join(', ')}`}
          </p>
        </div>
        <div className="text-right text-sm" data-testid="set-kr20">
          <span className="text-muted-foreground">ความเชื่อมั่น KR-20 </span>
          <b className="tabular-nums">{fmtIndex(s.kr20)}</b>
          <span className="text-muted-foreground"> ({reliabilityLabel(s.kr20)}{s.kr20 !== null ? ` · จาก ${s.krN} คน` : s.krN < MIN_N_INDICES ? ` · ต้องมีอย่างน้อย ${MIN_N_INDICES} คนที่ตอบครบ` : ''})</span>
        </div>
      </div>
      {s.keyChanged.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">ข้อ {s.keyChanged.join(', ')} มีเฉลยต่างกันระหว่างฉบับ ระบบใช้ผลถูก/ผิดตามฉบับที่ใช้ตรวจแต่ละแผ่น</p>}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Pill tone="error">ควรปรับปรุง {toImprove} ข้อ</Pill>
        <Pill tone="warning">ควรพิจารณา {toReview} ข้อ</Pill>
        <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} className="size-4 accent-[var(--primary)]" data-testid="set-only-flagged" />แสดงเฉพาะข้อที่ควรปรับปรุงหรือพิจารณา</label>
      </div>
      <div className="max-h-[32rem] overflow-auto rounded-xl border border-border">
        <table className="w-full min-w-[46rem] text-sm">
          <thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-2 font-medium">ข้อ</th><th className="px-2 font-medium">เฉลย</th><th className="px-2 font-medium">P</th><th className="px-2 font-medium">D</th><th className="px-2 font-medium">r</th>
              <th className="px-2 font-medium">ตัวเลือก: จำนวน (กลุ่มสูง/กลุ่มต่ำ)</th><th className="px-2 font-medium">ว่าง/หลายช่อง</th><th className="px-2 font-medium">ผล</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.question} className="border-t border-border align-top" data-testid="item-row" data-q={it.question} data-verdict={it.verdict}>
                <td className="px-2 py-2 font-medium tabular-nums">{it.question}</td>
                <td className="px-2 py-2">{it.correctChoice === null ? '—' : choiceLabel(it.correctChoice, s.choiceStyle)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtIndex(it.p)}</td>
                <td className={cn('px-2 py-2 tabular-nums', it.d !== null && it.d < 0 && 'font-semibold text-destructive')}>{fmtIndex(it.d)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtIndex(it.r)}</td>
                <td className="px-2 py-2">
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {it.choices.map((c) => (
                      <span key={c.choice} className={cn('tabular-nums', c.isKey && 'font-semibold text-primary')} data-testid="choice-cell" data-choice={c.choice}>
                        {choiceLabel(c.choice, s.choiceStyle)}{c.isKey ? '✓' : ''} {c.count} <span className="text-muted-foreground">({c.upper}/{c.lower})</span>
                      </span>
                    ))}
                  </span>
                </td>
                <td className="px-2 py-2 tabular-nums">{it.blank}/{it.multiple}</td>
                <td className="px-2 py-2">
                  <Pill tone={VERDICT_TONE[it.verdict]}>{VERDICT_LABEL[it.verdict]}</Pill>
                  {it.flags.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{it.flags.map((f) => <li key={f}>{FLAG_LABEL[f]}</li>)}</ul>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function WrittenItems({ a }: { a: Analysis }) {
  const w = a.writtenItems!
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-4" data-testid="analytics-written" aria-label="วิเคราะห์ข้ออัตนัย">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">วิเคราะห์ข้ออัตนัยรายข้อ</h2>
          <p className="text-xs text-muted-foreground">จากคะแนนที่ครูกรอกครบทุกข้อ {w.n} คน</p>
        </div>
        <div className="text-sm" data-testid="written-alpha">
          <span className="text-muted-foreground">ความเชื่อมั่น Cronbach&apos;s alpha </span><b className="tabular-nums">{fmtIndex(w.alpha)}</b>
          <span className="text-muted-foreground"> ({reliabilityLabel(w.alpha)})</span>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[36rem] text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground">
            <tr><th className="px-2 py-2 font-medium">ข้อ</th><th className="px-2 font-medium">เต็ม</th><th className="px-2 font-medium">ค่าเฉลี่ย</th><th className="px-2 font-medium">S.D.</th><th className="px-2 font-medium">P</th><th className="px-2 font-medium">D</th><th className="px-2 font-medium">r</th><th className="px-2 font-medium">ผล</th></tr>
          </thead>
          <tbody>
            {w.items.map((it) => (
              <tr key={it.key} className="border-t border-border align-top" data-testid="witem-row" data-key={it.key} data-verdict={it.verdict}>
                <td className="px-2 py-2 font-medium">{it.label}</td>
                <td className="px-2 py-2 tabular-nums">{formatCents(it.max)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtPoints(it.mean)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtPoints(it.sd)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtIndex(it.p)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtIndex(it.d)}</td>
                <td className="px-2 py-2 tabular-nums">{fmtIndex(it.r)}</td>
                <td className="px-2 py-2"><Pill tone={VERDICT_TONE[it.verdict]}>{VERDICT_LABEL[it.verdict]}</Pill>{it.flags.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">{it.flags.map((f) => <li key={f}>{FLAG_LABEL[f]}</li>)}</ul>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function Methods() {
  return (
    <details className="rounded-2xl border border-border bg-card p-4 text-sm" data-testid="analytics-methods">
      <summary className="cursor-pointer font-semibold">วิธีคำนวณและข้อจำกัด</summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
        <li>คำนวณจากคะแนนเป็นหน่วยหนึ่งในร้อยของคะแนน ผลรวมจึงตรงทุกหลัก ค่าเฉลี่ยและดัชนีปัดเป็นทศนิยม 2 ตำแหน่งเฉพาะตอนแสดงผล</li>
        <li>ส่วนเบี่ยงเบนมาตรฐาน (S.D.) แบบกลุ่มตัวอย่าง หารด้วย n − 1 (ตรงกับ STDEV.S ใน Excel)</li>
        <li>กลุ่มสูงและกลุ่มต่ำ = 27% บนและล่างของผู้สอบ เรียงตามคะแนนส่วนเดียวกัน (ปรนัย: จำนวนข้อที่ตอบถูกในชุดเดียวกัน · อัตนัย: คะแนนข้อเขียนรวม) ถ้าคะแนนเท่ากันตรงรอยตัดจะเรียงด้วยลำดับคงที่</li>
        <li>P (ความยาก) = สัดส่วนผู้ตอบถูก · ข้ออัตนัย = คะแนนเฉลี่ย ÷ คะแนนเต็มของข้อ · เกณฑ์ที่ใช้ทั่วไป {P_HARD.toFixed(2)}–{P_EASY.toFixed(2)}</li>
        <li>D (อำนาจจำแนก) = (ค่าเฉลี่ยกลุ่มสูง − ค่าเฉลี่ยกลุ่มต่ำ) ÷ คะแนนเต็มของข้อ · ต่ำกว่า {D_LOW.toFixed(2)} ถือว่าจำแนกต่ำ · ติดลบ = คนเก่งตอบผิดมากกว่า ควรตรวจเฉลย</li>
        <li>r = สหสัมพันธ์แบบพอยท์ไบซีเรียลที่ตัดข้อนั้นออกจากคะแนนรวม (item-rest) เพื่อไม่ให้ข้อสัมพันธ์กับตัวเอง</li>
        <li>ตัวลวง: ควรมีผู้เลือกอย่างน้อย {(DISTRACTOR_MIN_SHARE * 100).toFixed(0)}% และกลุ่มต่ำเลือกมากกว่ากลุ่มสูง (แจ้งเตือนเมื่อกลุ่มสูงเลือกมากกว่ากลุ่มต่ำตั้งแต่ 2 คนขึ้นไป)</li>
        <li>KR-20 ใช้กับข้อถูก/ผิด คำนวณจากผู้ที่มีผลทุกข้อ (ไม่รวมข้อที่ครูยกเลิกสำหรับคนนั้น) · Cronbach&apos;s alpha ใช้กับข้ออัตนัย · ทั้งสองใช้ความแปรปรวนแบบประชากร</li>
        <li>ต่ำกว่า {MIN_N_INDICES} คนจะไม่คำนวณ D, r, KR-20, alpha · ต่ำกว่า {MIN_N_FLAGS} คนจะไม่ระบุข้อที่ควรปรับปรุง (กลุ่มละไม่กี่คน D จึงขยับทีละมาก) · ต่ำกว่า {CAUTION_N} คนจะมีคำเตือนกลุ่มตัวอย่างเล็ก</li>
        <li>ข้อปรนัยวิเคราะห์แบบถูก/ผิด แม้รายการสอบจะกำหนดคะแนนรายข้อไม่เท่ากัน · ผู้ที่ครูยกเลิกข้อใดเฉพาะคน ใช้สัดส่วนข้อที่ตอบถูกจากข้อที่เหลือในการจัดกลุ่ม · ข้อที่เฉลยต่างกันระหว่างฉบับที่ใช้ตรวจ แสดงเฉพาะจำนวนผู้เลือก ไม่คำนวณดัชนี</li>
        <li>ผู้ที่ได้คะแนนเท่ากันตรงรอยตัด 27% จัดกลุ่มด้วยลำดับคงที่ ค่า D ของข้อสอบที่มีข้อน้อยจึงอาจเปลี่ยนได้เล็กน้อยตามลำดับนี้</li>
        <li>ข้อที่ยกเลิกในเฉลยไม่นำมาวิเคราะห์ · ข้อสอบหลายชุด (A/B/C/D) วิเคราะห์แยกชุด เพราะลำดับข้อไม่เหมือนกัน</li>
        <li>ผลการพิจารณาเป็นเพียงข้อบ่งชี้ทางสถิติ ครูควรอ่านโจทย์และตัวเลือกประกอบก่อนตัดสินใจแก้ข้อสอบ</li>
      </ul>
    </details>
  )
}
