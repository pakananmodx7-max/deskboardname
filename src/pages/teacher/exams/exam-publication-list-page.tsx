import { ChevronRight, Megaphone, RefreshCw, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { EXAM_TYPE_LABEL } from '@/features/exam-studio/model'
import {
  EXAM_STATUS_LABEL as PUB_STATUS_LABEL, NO_OVERVIEW_FILTER, ROOM_STATUS_LABEL, examStatus, filterOverview, roomStatus, when,
  type ExamPubStatus, type OverviewExam, type OverviewFilter,
} from '@/features/exam-studio/publication/model'
import { QuickPublishDialog } from '@/features/exam-studio/publication/quick-publish-dialog'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { EmptyState, ErrorState, PageHeader, Pill, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getPublicationOverview } from '@/services/exam-publication-service'

const STATUS_TONE: Record<ExamPubStatus, Tone> = { ready: 'blue', partial: 'warning', published: 'secondary', outdated: 'warning', waiting: 'muted' }
const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort()

/** เผยแพร่คะแนนสอบ — /teacher/exams/publication (Phase 11.10): every exam, what may be published, what students see */
export function ExamPublicationListPage() {
  const state = useLoad(() => getPublicationOverview())
  const [filter, setFilter] = useState<OverviewFilter>(NO_OVERVIEW_FILTER)
  const [quick, setQuick] = useState<string | null>(null)
  const exams = useMemo(() => (state.data?.exams ?? []), [state.data])
  const rows = useMemo(() => filterOverview(exams, filter), [exams, filter])
  const set = (patch: Partial<OverviewFilter>) => setFilter((f) => ({ ...f, ...patch }))
  const subjects = useMemo(() => { const m = new Map<string, string>(); for (const e of exams) m.set(e.subject.id, e.subject.code ? `${e.subject.name} (${e.subject.code})` : e.subject.name); return [...m] }, [exams])
  const rooms = useMemo(() => { const m = new Map<string, string>(); for (const e of exams) for (const r of e.rooms) m.set(r.classroomId, r.name); return [...m].sort((a, b) => a[1].localeCompare(b[1], 'th')) }, [exams])

  const header = (
    <PageHeader icon={Megaphone} title="เผยแพร่คะแนนสอบ"
      description="นักเรียนจะเห็นคะแนนสอบก็ต่อเมื่อครูกดเผยแพร่ที่นี่ การตรวจเสร็จหรือบันทึกลงสมุดคะแนนยังไม่ทำให้นักเรียนเห็น" />
  )
  if (state.loading && !state.data) return <div className="space-y-4">{header}<SkeletonRows rows={5} /></div>
  if (state.error) return <div className="space-y-4">{header}<ErrorState what="รายการเผยแพร่คะแนน" message={state.error} onRetry={state.reload} /></div>
  if (!state.data?.installed) {
    return (
      <div className="space-y-4">
        {header}
        <EmptyState icon={Megaphone} title="การเผยแพร่คะแนนสอบยังไม่ได้ติดตั้งในฐานข้อมูล" testId="publist-not-installed">
          <p>ผู้ดูแลระบบต้องรัน Migration 0056 ก่อน (ต่อจาก 0055) ส่วนอื่นของระบบใช้งานได้ตามปกติ</p>
        </EmptyState>
      </div>
    )
  }
  return (
    <div className="space-y-4" data-testid="publist">
      <div className="flex flex-wrap items-start justify-between gap-3">
        {header}
        <Button variant="outline" size="sm" onClick={state.reload} disabled={state.loading} data-testid="publist-reload"><RefreshCw className={cn('size-4', state.loading && 'animate-spin')} />โหลดล่าสุด</Button>
      </div>

      <div className="grid grid-cols-2 items-end gap-x-2 gap-y-2.5 rounded-xl border border-border bg-card p-3 md:grid-cols-4 xl:grid-cols-8" role="group" aria-label="ตัวกรองรายการสอบ">
        <label className="relative col-span-2">
          <span className="sr-only">ค้นหารายการสอบ</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={filter.query} onChange={(e) => set({ query: e.target.value })} placeholder="ค้นหาชื่อการสอบหรือรายวิชา" className="pl-8" data-testid="publist-search" />
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">รายวิชา
          <NativeSelect value={filter.subject} onChange={(e) => set({ subject: e.target.value })} className="mt-1 block w-full" data-testid="publist-subject">
            <option value="all">ทุกวิชา</option>
            {subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </NativeSelect>
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">ห้องเรียน
          <NativeSelect value={filter.room} onChange={(e) => set({ room: e.target.value })} className="mt-1 block w-full" data-testid="publist-room">
            <option value="all">ทุกห้อง</option>
            {rooms.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </NativeSelect>
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">ประเภท
          <NativeSelect value={filter.type} onChange={(e) => set({ type: e.target.value })} className="mt-1 block w-full" data-testid="publist-type">
            <option value="all">ทุกประเภท</option>
            {uniq(exams.map((e) => e.examType)).map((t) => <option key={t} value={t}>{EXAM_TYPE_LABEL[t as keyof typeof EXAM_TYPE_LABEL] ?? t}</option>)}
          </NativeSelect>
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">ปีการศึกษา
          <NativeSelect value={filter.year} onChange={(e) => set({ year: e.target.value })} className="mt-1 block w-full" data-testid="publist-year">
            <option value="all">ทุกปี</option>
            {uniq(exams.map((e) => e.academicYear)).map((y) => <option key={y} value={y}>{y}</option>)}
          </NativeSelect>
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">ภาคเรียน
          <NativeSelect value={filter.semester} onChange={(e) => set({ semester: e.target.value })} className="mt-1 block w-full" data-testid="publist-semester">
            <option value="all">ทุกภาค</option>
            {uniq(exams.map((e) => e.semester)).map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
        </label>
        <label className="min-w-0 text-xs text-muted-foreground">สถานะการเผยแพร่
          <NativeSelect value={filter.status} onChange={(e) => set({ status: e.target.value as OverviewFilter['status'] })} className="mt-1 block w-full" data-testid="publist-status">
            <option value="all">ทุกสถานะ</option>
            {(Object.keys(PUB_STATUS_LABEL) as ExamPubStatus[]).map((s) => <option key={s} value={s}>{PUB_STATUS_LABEL[s]}</option>)}
          </NativeSelect>
        </label>
      </div>

      {exams.length === 0 ? (
        <EmptyState icon={Megaphone} title="ยังไม่มีรายการสอบ" testId="publist-empty">
          <p>สร้างรายการสอบใน Smart Exam Studio แล้วกลับมาเผยแพร่คะแนนที่นี่เมื่อตรวจเสร็จ</p>
        </EmptyState>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground" data-testid="publist-no-match">ไม่พบรายการสอบตามที่กรอง</p>
      ) : (
        <ul className="space-y-3" data-testid="publist-exams">
          {rows.map((e) => <ExamCard key={e.examId} exam={e} onPublish={() => setQuick(e.examId)} />)}
        </ul>
      )}
      {quick && <QuickPublishDialog examId={quick} onOpenChange={(o) => { if (!o) setQuick(null) }} onDone={state.reload} />}
      <p className="text-xs text-muted-foreground">แสดง {rows.length} จาก {exams.length} รายการสอบ · คนที่ยังไม่ตรวจ ขาดสอบ หรือรอสอบเพิ่ม จะไม่ถูกเผยแพร่และไม่ถูกนับเป็น 0</p>
    </div>
  )
}

function ExamCard({ exam, onPublish }: { exam: OverviewExam; onPublish: () => void }) {
  const st = examStatus(exam)
  const term = [exam.academicYear && `ปี ${exam.academicYear}`, exam.semester && `ภาค ${exam.semester}`].filter(Boolean).join(' ')
  return (
    <li className="rounded-2xl border border-border bg-card p-4" data-testid="publist-exam">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`${STUDIO_BASE}/${exam.examId}/publication`} className="font-semibold hover:underline" data-testid="publist-open">{exam.title}</Link>
          <p className="text-sm text-muted-foreground">
            {exam.subject.name}{exam.subject.code ? ` (${exam.subject.code})` : ''} · {EXAM_TYPE_LABEL[exam.examType as keyof typeof EXAM_TYPE_LABEL] ?? exam.examType}
            {term ? ` · ${term}` : ''} · คะแนนเต็ม {formatCents(exam.maxScore)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={STATUS_TONE[st]} className="shrink-0">{PUB_STATUS_LABEL[st]}</Pill>
          {exam.status !== 'archived' && <Button size="sm" onClick={onPublish} data-testid="publist-quick"><Megaphone className="size-4" />เผยแพร่</Button>}
          <Button asChild size="sm" variant="outline"><Link to={`${STUDIO_BASE}/${exam.examId}/publication`}>เปิด<ChevronRight className="size-4" /></Link></Button>
        </div>
      </div>
      <dl className="mt-3 grid auto-rows-fr grid-cols-2 gap-2 text-sm sm:grid-cols-5" data-testid="publist-exam-counts">
        <Count label="นักเรียน" n={exam.students} />
        <Count label="พร้อมเผยแพร่" n={exam.ready} tone={exam.ready ? 'blue' : 'muted'} />
        <Count label="เผยแพร่แล้ว" n={exam.published} tone={exam.published ? 'secondary' : 'muted'} />
        <Count label="รอตรวจ/ไม่ครบ" n={exam.pending + exam.incomplete} />
        <Count label="คะแนนเปลี่ยนหลังเผยแพร่" n={exam.outdated} tone={exam.outdated ? 'warning' : 'muted'} />
      </dl>
      {exam.rooms.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label="สถานะรายห้อง">
          {exam.rooms.map((r) => {
            const rs = roomStatus(r)
            return (
              <li key={r.classroomId} className="rounded-[var(--radius-chip)] border border-border px-2 py-0.5 text-muted-foreground" data-testid="publist-room-pill">
                {r.name}: {ROOM_STATUS_LABEL[rs]}{rs === 'partial' ? ` (${r.published}/${r.students})` : ''}
              </li>
            )
          })}
        </ul>
      )}
      {exam.lastPublishedAt && <p className="mt-1 text-xs text-muted-foreground">เผยแพร่ล่าสุด {when(exam.lastPublishedAt)}</p>}
    </li>
  )
}

function Count({ label, n, tone = 'muted' }: { label: string; n: number; tone?: Tone }) {
  return (
    <div className="flex flex-col justify-between gap-1 rounded-lg border border-border p-2">
      <dt className="kc-label text-xs leading-snug text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums"><Pill tone={n > 0 ? tone : 'muted'}>{n}</Pill></dd>
    </div>
  )
}
