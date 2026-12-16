import { useState } from 'react'
import { ArrowRight, Archive, ArchiveRestore, CalendarDays, CheckCircle2, FilePlus2, LayoutTemplate, Pencil, Search, Trash2, Undo2 } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { DeleteExamDialog } from '@/features/exam-studio/delete-exam-dialog'
import { ExamNotInstalled, ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { describeSections, EXAM_FORMAT_LABEL, EXAM_STATUS_LABEL, EXAM_TYPE_LABEL, formatScore, type ExamStatus } from '@/features/exam-studio/model'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listExamSessions, setExamSessionStatus, type ExamSession } from '@/services/exam-studio-service'

type Filter = 'live' | ExamStatus

/** รายการสอบ — the teacher's own exams: search, filter, mark ready, archive / restore, and permanent delete (0057, after a preview). */
export function ExamListPage() {
  const list = useLoad(listExamSessions)
  const { toast } = useToast()
  const [filter, setFilter] = useState<Filter>('live')
  const [query, setQuery] = useState('')
  const [subjectId, setSubjectId] = useState('all')
  const [archiving, setArchiving] = useState<ExamSession | null>(null)
  const [deleting, setDeleting] = useState<ExamSession | null>(null)

  if (list.loading) return <SkeletonRows rows={5} />
  if (list.error) return <ErrorState message={list.error} onRetry={list.reload} />
  if (!list.data?.installed) return <ExamNotInstalled />

  const items = list.data.items
  const count = (s: ExamStatus) => items.filter((e) => e.status === s).length
  const subjects = [...new Map(items.map((e) => [subjectKey(e), e.subjectName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'th'))
  const q = query.trim().toLowerCase()
  const shown = items.filter((e) =>
    (filter === 'live' ? e.status !== 'archived' : e.status === filter) &&
    (subjectId === 'all' || subjectKey(e) === subjectId) &&
    (q === '' || [e.title, e.subjectName, e.subjectCode ?? '', ...e.rooms.map((r) => r.classroomName)].join(' ').toLowerCase().includes(q)))

  const change = async (e: ExamSession, status: ExamStatus, done: string) => {
    try {
      await setExamSessionStatus(e.id, status)
      list.reload()
      toast(done)
    } catch (err) { toast(learningErrorMessage(err, 'เปลี่ยนสถานะไม่สำเร็จ'), 'error') }
  }

  return (
    <div className="space-y-4" data-testid="exam-list-page">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 flex-1 text-lg font-semibold">รายการสอบ</h1>
        <Button asChild size="lg"><Link to={`${STUDIO_BASE}/new`} data-testid="exam-new"><FilePlus2 />สร้างรายการสอบ</Link></Button>
      </div>

      <div className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[min(100%,14rem)] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาชื่อการสอบ รายวิชา หรือห้องเรียน" aria-label="ค้นหารายการสอบ" className="pl-9" data-testid="exam-search" />
          </div>
          <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)} aria-label="กรองตามรายวิชา" className="w-auto min-w-40" data-testid="exam-subject-filter">
            <option value="all">ทุกรายวิชา</option>
            {subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </NativeSelect>
        </div>
        <Chips<Filter> label="กรองตามสถานะ" value={filter} onChange={setFilter} options={[
          { key: 'live', label: 'ทั้งหมด', count: items.length - count('archived') },
          { key: 'draft', label: EXAM_STATUS_LABEL.draft, count: count('draft') },
          { key: 'ready', label: EXAM_STATUS_LABEL.ready, count: count('ready') },
          { key: 'archived', label: EXAM_STATUS_LABEL.archived, count: count('archived') },
        ]} />
      </div>

      {shown.length === 0 ? (
        <EmptyState icon={FilePlus2} title={items.length === 0 ? 'ยังไม่มีรายการสอบ' : 'ไม่พบรายการสอบตามเงื่อนไขนี้'} testId="exam-empty">
          {items.length === 0 && <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}><FilePlus2 />สร้างรายการสอบ</Link></Button>}
        </EmptyState>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {shown.map((e) => (
            <li key={e.id} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="exam-card">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="break-words text-base font-semibold leading-snug">{e.title}</h2>
                  <p className="break-words text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''}</p>
                </div>
                <Pill tone="blue">{EXAM_TYPE_LABEL[e.examType]}</Pill>
                <ExamStatusPill status={e.status} />
              </div>
              <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted-foreground">รูปแบบ</dt><dd>{EXAM_FORMAT_LABEL[e.format]}</dd></div>
                <div><dt className="text-xs text-muted-foreground">คะแนนเต็ม</dt><dd className="tabular-nums">{formatScore(e.maxScore)} คะแนน</dd></div>
                <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">ส่วนของข้อสอบ</dt><dd className="break-words">{describeSections(e.sections)}{e.setLabels.length > 0 ? ` · ชุด ${e.setLabels.join(', ')}` : ''}</dd></div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">ห้องเรียนและช่องคะแนนปลายทาง</dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {e.rooms.map((r) => (
                      <span key={r.classroomId} className="rounded-lg border border-border px-2 py-0.5 text-xs">
                        {r.classroomName} <span className="text-muted-foreground">→ {r.sgsColumnLabel ?? 'ยังไม่เลือกช่องคะแนน'}</span>
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>
              <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <span className="mr-auto inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden="true" />{e.examDate ? `สอบ ${thaiDate(e.examDate)}` : 'ยังไม่กำหนดวันสอบ'}
                </span>
                {e.status !== 'archived' && <Button asChild size="sm"><Link to={`${STUDIO_BASE}?exam=${e.id}`} data-testid="exam-open"><ArrowRight />เปิดงาน</Link></Button>}
                {e.status !== 'archived' && <Button asChild size="sm" variant="outline"><Link to={`${STUDIO_BASE}/${e.id}/edit`} data-testid="exam-edit"><Pencil />แก้ไข</Link></Button>}
                {e.status !== 'archived' && e.sections.some((x) => x.kind === 'objective') && <Button asChild size="sm" variant="outline"><Link to={`${STUDIO_BASE}/sheets?exam=${e.id}`} data-testid="exam-sheets"><LayoutTemplate />กระดาษคำตอบ</Link></Button>}
                {e.status === 'draft' && <Button type="button" size="sm" variant="ghost" onClick={() => change(e, 'ready', 'ตั้งเป็นพร้อมใช้งานแล้ว')} data-testid="exam-mark-ready"><CheckCircle2 />พร้อมใช้งาน</Button>}
                {e.status === 'ready' && <Button type="button" size="sm" variant="ghost" onClick={() => change(e, 'draft', 'กลับเป็นฉบับร่างแล้ว')}><Undo2 />กลับเป็นฉบับร่าง</Button>}
                {e.status !== 'archived'
                  ? <Button type="button" size="sm" variant="ghost" onClick={() => setArchiving(e)} data-testid="exam-archive"><Archive />เก็บถาวร</Button>
                  : <Button type="button" size="sm" variant="ghost" onClick={() => change(e, 'draft', 'นำกลับมาเป็นฉบับร่างแล้ว')} data-testid="exam-restore"><ArchiveRestore />นำกลับมาใช้</Button>}
                <Button type="button" size="sm" variant="outline-destructive" onClick={() => setDeleting(e)} data-testid="exam-delete"><Trash2 />ลบถาวร</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(open) => { if (!open) setArchiving(null) }}
        title="เก็บรายการสอบนี้เข้าคลังถาวร?"
        description={`"${archiving?.title ?? ''}" จะไม่แสดงในรายการปกติ ข้อมูลไม่ถูกลบ และนำกลับมาใช้ได้ภายหลัง`}
        confirmLabel="เก็บถาวร"
        onConfirm={async () => { if (archiving) await change(archiving, 'archived', 'เก็บถาวรแล้ว'); setArchiving(null) }}
      />

      <DeleteExamDialog
        exam={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(r) => {
          setDeleting(null)
          list.reload()
          toast(r.left.length === 0 ? `ลบ "${r.title}" ถาวรแล้ว` : `ลบ "${r.title}" แล้ว ยังเหลือไฟล์ภาพ ${r.left.length} ไฟล์ที่ลบไม่สำเร็จ`, r.left.length === 0 ? undefined : 'error')
        }}
      />
    </div>
  )
}

/** typed subjects (no subject id) group by their typed name */
const subjectKey = (e: { subjectId: string | null; subjectName: string }) => e.subjectId ?? `typed:${e.subjectName}`
