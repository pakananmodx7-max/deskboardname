import { useEffect, useMemo, useState } from 'react'
import {
  Archive, ArchiveRestore, ChevronLeft, Copy, Eye, EyeOff, FileText, Layers, Megaphone, Pencil, Plus, Send, Trash2, Upload, Users,
} from 'lucide-react'
import { Link, Navigate, useParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { dataMode } from '@/lib/data-mode'
import { LessonPlayer } from '@/features/learning/lesson-player'
import { BLOCK_LABEL, STATUS_LABEL, type BlockKind, type ContentStatus, type CourseAnnouncement, type LearningBlock, type UnitTarget } from '@/features/learning/model'
import { AddBlockMenu, BlockEditor } from '@/features/learning/studio/block-editor'
import { ReorderList } from '@/features/learning/studio/reorder-list'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Pill, ProgressBar, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { learningErrorMessage } from '@/features/learning/errors'
import { cn } from '@/lib/utils'
import {
  copyLesson, copyUnit, createBlock, createLesson, createUnit, deleteBlock, getBlocks, getLearningFileUrl, getStudio,
  getSubjectAnnouncements, getSubjectAssignments, getSubjectProgress, saveAnnouncement, saveOrder, setLessonStatus,
  setUnitStatus, setUnitTargets, updateBlock, updateLesson, updateUnit, uploadLearningFile, type UnitWithLessons,
} from '@/services/learning-content-service'
import { getSubjectById, getSubjectClassroomsWithCounts, getSubjects } from '@/services/subject-service'

const STATUS_TONE: Record<ContentStatus, Tone> = { draft: 'warning', published: 'secondary', hidden: 'muted', archived: 'muted' }
type StudioTab = 'content' | 'announcements' | 'progress'

/**
 * /teacher/subjects/:subjectId/content — จัดการเนื้อหาการเรียนรู้ (Teacher Learning Content Studio).
 *
 * Left: units and lessons (add, reorder by drag or ขึ้น/ลง). Middle: the selected unit or lesson
 * with its content blocks. Right: publishing — status, which classrooms see it (and from when),
 * last update, preview, save, publish. Everything is written through the teacher's own RLS (0043):
 * only the owner of the subject can change it, and only classrooms linked to the subject can be
 * targeted. Nothing is ever hard-deleted except a content block; units and lessons are archived.
 * The preview renders the exact student components with the teacher's own data: no student
 * account, no progress written, no role change.
 */
export function LearningStudioPage() {
  if (dataMode !== 'supabase') {
    return <EmptyState icon={Layers} title="ห้องจัดการเนื้อหาใช้ได้เมื่อเชื่อมฐานข้อมูลจริง">โหมดสาธิตไม่มีข้อมูลรายวิชาจริงให้จัดการเนื้อหา</EmptyState>
  }
  return <LearningStudio />
}

function LearningStudio() {
  const { subjectId = '' } = useParams()
  const { toast } = useToast()
  const subject = useLoad(() => getSubjectById(subjectId), [subjectId])
  const links = useLoad(async () => (await getSubjectClassroomsWithCounts(subjectId)).filter((l) => l.classroomIsActive), [subjectId])
  const studio = useLoad(() => getStudio(subjectId), [subjectId])
  const assignments = useLoad(() => getSubjectAssignments(subjectId), [subjectId])
  const [tab, setTab] = useState<StudioTab>('content')
  const [sel, setSel] = useState<{ unitId: string; lessonId: string | null } | null>(null)
  const [units, setUnits] = useState<UnitWithLessons[]>([])
  const [targets, setTargets] = useState<UnitTarget[]>([])
  useEffect(() => { if (studio.data) { setUnits(studio.data.units); setTargets(studio.data.targets) } }, [studio.data])

  const classroomName = (id: string) => links.data?.find((l) => l.classroomId === id)?.classroomName ?? 'ห้องอื่น'
  const fail = (err: unknown, fallback: string) => toast(learningErrorMessage(err, fallback))

  if (subject.loading || studio.loading) return <SkeletonRows rows={6} />
  if (subject.error) return <ErrorState message={subject.error} onRetry={subject.reload} />
  if (!subject.data) return <Navigate to="/teacher/subjects" replace />
  if (studio.error) return <ErrorState message={studio.error} onRetry={studio.reload} />

  const s = subject.data
  if (!studio.data?.installed) {
    return (
      <div className="space-y-4">
        <BackLink subjectId={subjectId} />
        <EmptyState icon={Layers} title="ระบบเนื้อหาการเรียนรู้ยังไม่ได้ติดตั้งในฐานข้อมูลนี้" testId="studio-not-installed">
          ต้องติดตั้ง Migration 0043 ก่อน (ผู้ดูแลระบบเป็นผู้ติดตั้ง) ระหว่างนี้บทเรียนเดิมในแท็บ "บทเรียน" ของแต่ละห้องยังใช้งานได้ตามปกติ
        </EmptyState>
      </div>
    )
  }

  const live = units.filter((u) => u.status !== 'archived')
  const archived = units.filter((u) => u.status === 'archived')
  const unit = sel ? units.find((u) => u.id === sel.unitId) ?? null : null
  const lesson = unit && sel?.lessonId ? unit.lessons.find((l) => l.id === sel.lessonId) ?? null : null

  const refresh = async (keep?: { unitId: string; lessonId: string | null }) => {
    const data = await getStudio(subjectId)
    setUnits(data.units)
    setTargets(data.targets)
    if (keep) setSel(keep)
  }

  const addUnit = async (title: string) => {
    try {
      const u = await createUnit(subjectId, { title, description: null, objectives: [] }, live.length)
      await refresh({ unitId: u.id, lessonId: null })
      toast('เพิ่มหน่วยการเรียนรู้แล้ว (ฉบับร่าง)')
    } catch (err) { fail(err, 'เพิ่มหน่วยไม่สำเร็จ') }
  }
  const addLesson = async (unitId: string, title: string) => {
    try {
      const u = units.find((x) => x.id === unitId)!
      const l = await createLesson(unitId, { title, summary: null }, u.lessons.length)
      await refresh({ unitId, lessonId: l.id })
      toast('เพิ่มบทเรียนแล้ว (ฉบับร่าง)')
    } catch (err) { fail(err, 'เพิ่มบทเรียนไม่สำเร็จ') }
  }

  return (
    <div className="space-y-4" data-testid="learning-studio">
      <BackLink subjectId={subjectId} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted-foreground">จัดการเนื้อหาการเรียนรู้</p>
          <h1 className="break-words text-xl font-bold tracking-tight">{s.name}{s.subjectCode ? <span className="ml-2 text-base font-medium text-muted-foreground">{s.subjectCode}</span> : null}</h1>
          <p className="text-sm text-muted-foreground">{live.length} หน่วย · {live.reduce((n, u) => n + u.lessons.filter((l) => l.status !== 'archived').length, 0)} บทเรียน · ห้องที่สอน {(links.data ?? []).map((l) => l.classroomName).join(', ') || '-'}</p>
        </div>
        <div role="tablist" aria-label="ส่วนของห้องจัดการเนื้อหา" className="flex gap-1 rounded-full bg-muted p-1">
          {([['content', 'เนื้อหา', Layers], ['announcements', 'ประกาศ', Megaphone], ['progress', 'ความก้าวหน้า', Users]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`studio-tab-${k}`}
              className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium', tab === k ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              <Icon className="size-4" aria-hidden />{label}
            </button>
          ))}
        </div>
      </header>

      {tab === 'content' && (
        <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_17rem]">
          {/* left: outline */}
          <aside className="space-y-3 rounded-2xl border border-border bg-card p-3 lg:self-start" aria-label="หน่วยและบทเรียน" data-testid="studio-outline">
            <p className="px-1 text-sm font-semibold">หน่วยการเรียนรู้</p>
            {live.length === 0 && <p className="px-1 text-sm text-muted-foreground">ยังไม่มีหน่วย เริ่มจากเพิ่มหน่วยแรก</p>}
            <ReorderList items={live} label={(u) => u.title} testId="unit-list"
              onMove={(next, updates) => { setUnits([...next, ...archived]); void saveOrder('learning_units', updates).catch((e) => fail(e, 'จัดลำดับไม่สำเร็จ')) }}
              render={(u, i) => (
                <div>
                  <button type="button" onClick={() => setSel({ unitId: u.id, lessonId: null })} data-testid="unit-row"
                    className={cn('flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted/60', sel?.unitId === u.id && !sel.lessonId && 'bg-primary-light text-primary')}>
                    <span className="min-w-0 flex-1 break-words font-medium leading-snug">{i + 1}. {u.title}</span>
                    <Pill tone={STATUS_TONE[u.status]} className="text-[10px]">{STATUS_LABEL[u.status]}</Pill>
                  </button>
                  {sel?.unitId === u.id && (
                    <div className="ml-3 mt-1 border-l border-border pl-2">
                      <ReorderList items={u.lessons.filter((l) => l.status !== 'archived')} label={(l) => l.title}
                        onMove={(next, updates) => { setUnits(units.map((x) => (x.id === u.id ? { ...x, lessons: [...next, ...x.lessons.filter((l) => l.status === 'archived')] } : x))); void saveOrder('learning_lessons', updates).catch((e) => fail(e, 'จัดลำดับไม่สำเร็จ')) }}
                        render={(l) => (
                          <button type="button" onClick={() => setSel({ unitId: u.id, lessonId: l.id })} data-testid="lesson-row"
                            className={cn('flex w-full items-start gap-1.5 rounded-lg px-2 py-1 text-left text-sm hover:bg-muted/60', sel.lessonId === l.id && 'bg-primary-light text-primary')}>
                            <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            <span className="min-w-0 flex-1 break-words leading-snug">{l.title}</span>
                            {l.status !== 'published' && <span className="text-[10px] text-muted-foreground">{STATUS_LABEL[l.status]}</span>}
                          </button>
                        )} />
                      <QuickAdd placeholder="ชื่อบทเรียนใหม่" button="เพิ่มบทเรียน" testId="add-lesson" onAdd={(t) => addLesson(u.id, t)} />
                    </div>
                  )}
                </div>
              )} />
            <QuickAdd placeholder="ชื่อหน่วยใหม่" button="เพิ่มหน่วย" testId="add-unit" onAdd={addUnit} />
            {archived.length > 0 && (
              <details className="rounded-xl bg-muted/40 p-2 text-sm">
                <summary className="cursor-pointer text-muted-foreground">เก็บถาวร ({archived.length})</summary>
                <ul className="mt-2 space-y-1">{archived.map((u) => (
                  <li key={u.id} className="flex items-center gap-2"><span className="min-w-0 flex-1 break-words">{u.title}</span>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void setUnitStatus(u.id, 'draft').then(() => refresh({ unitId: u.id, lessonId: null }), (e) => fail(e, 'กู้คืนไม่สำเร็จ'))}><ArchiveRestore />กู้คืน</Button></li>
                ))}</ul>
              </details>
            )}
          </aside>

          {/* middle + right */}
          {!unit ? (
            <div className="xl:col-span-2"><EmptyState icon={Layers} title="เลือกหน่วยหรือบทเรียนทางซ้าย">หรือเพิ่มหน่วยการเรียนรู้ใหม่ เนื้อหาที่สร้างจะเป็นฉบับร่างจนกว่าจะกดเผยแพร่</EmptyState></div>
          ) : lesson ? (
            <LessonWorkspace key={lesson.id} subjectId={subjectId} unit={unit} lesson={lesson} units={units} targets={targets} assignments={assignments.data ?? []}
              classroomName={classroomName} onChanged={() => refresh({ unitId: unit.id, lessonId: lesson.id })} onArchived={() => refresh({ unitId: unit.id, lessonId: null })} />
          ) : (
            <UnitWorkspace key={unit.id} subjectId={subjectId} unit={unit} units={units} targets={targets} links={links.data ?? []}
              onChanged={(keep) => refresh(keep ?? { unitId: unit.id, lessonId: null })} />
          )}
        </div>
      )}

      {tab === 'announcements' && <AnnouncementsPanel subjectId={subjectId} links={links.data ?? []} />}
      {tab === 'progress' && <ProgressPanel subjectId={subjectId} units={live} targets={targets} links={links.data ?? []} />}
    </div>
  )
}

function BackLink({ subjectId }: { subjectId: string }) {
  return <Link to={`/teacher/subjects/${subjectId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />กลับไปที่รายวิชา</Link>
}

function QuickAdd({ placeholder, button, onAdd, testId }: { placeholder: string; button: string; onAdd: (title: string) => Promise<void>; testId: string }) {
  const [v, setV] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!v.trim()) return
    setBusy(true)
    await onAdd(v.trim())
    setBusy(false)
    setV('')
  }
  return (
    <form className="flex flex-wrap gap-1.5 pt-1" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <Input value={v} maxLength={200} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-8 min-w-[9rem] flex-1 text-sm" data-testid={`${testId}-input`} />
      <Button type="submit" size="sm" disabled={busy || !v.trim()} data-testid={`${testId}-button`}><Plus />{button}</Button>
    </form>
  )
}

function Side({ children }: { children: React.ReactNode }) {
  return <aside className="space-y-3 rounded-2xl border border-border bg-card p-4 lg:col-span-2 xl:col-span-1 xl:self-start" aria-label="การเผยแพร่" data-testid="publish-panel">{children}</aside>
}

// ==================================================
// Unit
// ==================================================

function UnitWorkspace({ subjectId, unit, units, targets, links, onChanged }: {
  subjectId: string
  unit: UnitWithLessons
  units: UnitWithLessons[]
  targets: { unitId: string; classroomId: string; availableFrom: string | null }[]
  links: { classroomId: string; classroomName: string | null; studentCount: number }[]
  onChanged: (keep?: { unitId: string; lessonId: string | null }) => Promise<void>
}) {
  const { toast } = useToast()
  const [title, setTitle] = useState(unit.title)
  const [description, setDescription] = useState(unit.description ?? '')
  const [objectives, setObjectives] = useState(unit.objectives.join('\n'))
  const [coverPath, setCoverPath] = useState(unit.coverPath)
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const mine = targets.filter((t) => t.unitId === unit.id)
  const [rooms, setRooms] = useState<Set<string>>(new Set(mine.map((t) => t.classroomId)))
  const [from, setFrom] = useState<Record<string, string>>(Object.fromEntries(mine.map((t) => [t.classroomId, t.availableFrom ? t.availableFrom.slice(0, 10) : ''])))
  const [busy, setBusy] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState<{ lessons: number; progress: number } | null>(null)
  const [preview, setPreview] = useState(false)
  const [copyTo, setCopyTo] = useState(false)
  const fail = (err: unknown, fallback: string) => toast(learningErrorMessage(err, fallback))

  useEffect(() => {
    let live = true
    if (coverPath) getLearningFileUrl(coverPath).then((u) => live && setCoverUrl(u), () => live && setCoverUrl(null))
    else setCoverUrl(null)
    return () => { live = false }
  }, [coverPath])

  const saveFields = () => updateUnit(unit.id, {
    title: title.trim() || unit.title,
    description: description.trim() || null,
    objectives: objectives.split('\n').map((o) => o.trim()).filter(Boolean).slice(0, 30),
    coverPath,
  })
  const run = async (work: () => Promise<unknown>, done: string, keep?: { unitId: string; lessonId: string | null }) => {
    setBusy(true)
    try {
      await work()
      await onChanged(keep)
      toast(done)
    } catch (err) {
      fail(err, 'บันทึกไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }
  const publish = () => {
    // say exactly what is missing; the generic save-failed message would hide it
    if (!rooms.size) { toast('เลือกห้องเรียนเป้าหมายอย่างน้อย 1 ห้องก่อนเผยแพร่'); return }
    return publishTo()
  }
  const publishTo = () => run(async () => {
    await saveFields()
    await setUnitTargets(unit.id, [...rooms], Object.fromEntries([...rooms].map((c) => [c, from[c] ? new Date(`${from[c]}T00:00:00`).toISOString() : null])))
    await setUnitStatus(unit.id, 'published')
    for (const l of unit.lessons) if (l.status === 'draft') await setLessonStatus(l.id, 'published')
  }, 'เผยแพร่หน่วยแล้ว')
  const askArchive = async () => {
    try {
      const progress = await getSubjectProgress(subjectId)
      const ids = new Set(unit.lessons.map((l) => l.id))
      setConfirmArchive({ lessons: unit.lessons.length, progress: progress.filter((p) => ids.has(p.lessonId)).length })
    } catch (err) { fail(err, 'ตรวจผลกระทบไม่สำเร็จ') }
  }

  const id = (k: string) => `unit-${unit.id}-${k}`
  return (
    <>
      <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-label="แก้ไขหน่วยการเรียนรู้" data-testid="unit-editor">
        <div className="flex items-center gap-2"><Pencil className="size-4 text-primary" aria-hidden /><p className="text-sm font-semibold">หน่วยการเรียนรู้</p></div>
        <div className="space-y-1.5"><Label htmlFor={id('t')}>ชื่อหน่วย</Label><Input id={id('t')} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-testid="unit-title" /></div>
        <div className="space-y-1.5"><Label htmlFor={id('d')}>คำอธิบาย</Label><Textarea id={id('d')} value={description} maxLength={4000} rows={3} onChange={(e) => setDescription(e.target.value)} data-testid="unit-description" /></div>
        <div className="space-y-1.5">
          <Label htmlFor={id('o')}>จุดประสงค์การเรียนรู้ <span className="font-normal text-muted-foreground">(บรรทัดละ 1 ข้อ)</span></Label>
          <Textarea id={id('o')} value={objectives} rows={4} onChange={(e) => setObjectives(e.target.value)} data-testid="unit-objectives" />
        </div>
        <div className="space-y-1.5">
          <Label>ภาพปก <span className="font-normal text-muted-foreground">(JPG, PNG, WebP ไม่เกิน 25 MB)</span></Label>
          <div className="flex flex-wrap items-center gap-3">
            {coverUrl ? <img src={coverUrl} alt="ภาพปกหน่วย" className="h-20 w-36 rounded-xl border border-border object-cover" /> : <div className="flex h-20 w-36 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">ยังไม่มีภาพปก</div>}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
              <Upload className="size-4" aria-hidden />เลือกรูป
              <input type="file" accept=".jpg,.jpeg,.png,.webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLearningFile(subjectId, f, 'cover').then((r) => setCoverPath(r.path), (err) => fail(err, 'อัปโหลดภาพไม่สำเร็จ')) }} />
            </label>
            {coverPath && <Button type="button" variant="ghost" size="sm" onClick={() => setCoverPath(null)}>นำภาพออก</Button>}
          </div>
        </div>
        <div className="rounded-xl bg-muted/40 p-3 text-sm">
          <p className="font-medium">บทเรียนในหน่วยนี้ {unit.lessons.filter((l) => l.status !== 'archived').length} บท</p>
          <p className="text-xs text-muted-foreground">เลือกบทเรียนจากรายการทางซ้ายเพื่อเพิ่มคลิป เอกสาร และข้อความ</p>
        </div>
      </section>

      <Side>
        <div className="flex items-center gap-2"><p className="flex-1 text-sm font-semibold">การเผยแพร่</p><Pill tone={STATUS_TONE[unit.status]}>{STATUS_LABEL[unit.status]}</Pill></div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-medium text-muted-foreground">ห้องเรียนเป้าหมาย</legend>
          {links.length === 0 && <p className="text-xs text-muted-foreground">รายวิชานี้ยังไม่ได้เชื่อมกับห้องเรียน</p>}
          {links.map((l) => (
            <div key={l.classroomId} className="rounded-lg border border-border p-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rooms.has(l.classroomId)} data-testid="target-room"
                onChange={(e) => setRooms((r) => { const n = new Set(r); if (e.target.checked) n.add(l.classroomId); else n.delete(l.classroomId); return n })} />
                <span className="min-w-0 flex-1">{l.classroomName}</span><span className="text-xs text-muted-foreground">{l.studentCount} คน</span></label>
              {rooms.has(l.classroomId) && (
                <label className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">เริ่มแสดง
                  <input type="date" value={from[l.classroomId] ?? ''} onChange={(e) => setFrom((f) => ({ ...f, [l.classroomId]: e.target.value }))} className="rounded border border-border bg-background px-1.5 py-0.5 text-xs" />
                  <span>{from[l.classroomId] ? '' : '(ทันที)'}</span></label>
              )}
            </div>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">อัปเดตล่าสุด {thaiDate(unit.updatedAt, { full: true })}</p>
        <div className="grid gap-2">
          <Button type="button" variant="outline" onClick={() => (unit.lessons.length ? setPreview(true) : toast('เพิ่มบทเรียนก่อนจึงจะดูตัวอย่างได้'))} data-testid="preview-button"><Eye />ดูตัวอย่างในมุมมองนักเรียน</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(saveFields, unit.status === 'published' ? 'บันทึกแล้ว' : 'บันทึกฉบับร่างแล้ว')} data-testid="save-draft">{unit.status === 'published' ? 'บันทึก' : 'บันทึกฉบับร่าง'}</Button>
          <Button type="button" disabled={busy} onClick={() => void publish()} data-testid="publish-unit"><Send />{unit.status === 'published' ? 'อัปเดตการเผยแพร่' : 'เผยแพร่'}</Button>
          <p className="text-[11px] leading-relaxed text-muted-foreground">เผยแพร่หน่วยแล้ว บทเรียนที่เป็นฉบับร่างในหน่วยจะเผยแพร่ด้วย บทเรียนที่ซ่อนไว้ยังซ่อนอยู่</p>
          {unit.status === 'published' && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => setUnitStatus(unit.id, 'draft'), 'ยกเลิกการเผยแพร่แล้ว')} data-testid="unpublish-unit">ยกเลิกเผยแพร่</Button>}
          {unit.status !== 'hidden' && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => setUnitStatus(unit.id, 'hidden'), 'ซ่อนหน่วยแล้ว')}><EyeOff />ซ่อน</Button>}
          <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(async () => copyUnit(unit.id, subjectId), 'ทำสำเนาแล้ว (ฉบับร่าง)')}><Copy />ทำสำเนา</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setCopyTo(true)}><Copy />คัดลอกไปยังรายวิชาอื่น</Button>
          <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void askArchive()} data-testid="archive-unit"><Archive />เก็บถาวร</Button>
        </div>
      </Side>

      {confirmArchive && (
        <ConfirmDialog open onOpenChange={(o) => !o && setConfirmArchive(null)} title="เก็บหน่วยนี้ถาวร?" confirmLabel="เก็บถาวร" destructive
          description={`หน่วยนี้มี ${confirmArchive.lessons} บทเรียน และมีข้อมูลความก้าวหน้าของนักเรียน ${confirmArchive.progress} รายการ นักเรียนจะไม่เห็นหน่วยนี้อีก แต่ข้อมูลทั้งหมดยังเก็บไว้และกู้คืนได้จาก "เก็บถาวร" (ระบบไม่ลบถาวร)`}
          onConfirm={() => run(() => setUnitStatus(unit.id, 'archived'), 'เก็บถาวรแล้ว').then(() => setConfirmArchive(null))} />
      )}
      {preview && <PreviewDialog units={units} startLessonId={unit.lessons.find((l) => l.status !== 'archived')?.id ?? null} onClose={() => setPreview(false)} />}
      {copyTo && <CopyUnitDialog subjectId={subjectId} onClose={() => setCopyTo(false)} onCopy={(target) => run(() => copyUnit(unit.id, target), 'คัดลอกไปยังรายวิชาที่เลือกแล้ว (ฉบับร่าง)').then(() => setCopyTo(false))} />}
    </>
  )
}

function CopyUnitDialog({ subjectId, onClose, onCopy }: { subjectId: string; onClose: () => void; onCopy: (target: string) => Promise<void> }) {
  const subjects = useLoad(getSubjects)
  const [target, setTarget] = useState('')
  const others = (subjects.data ?? []).filter((s) => s.id !== subjectId)
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>คัดลอกหน่วยไปยังรายวิชาอื่น</DialogTitle><DialogDescription>หน่วยที่คัดลอกจะเป็นฉบับร่าง และยังไม่เผยแพร่ให้ห้องใดจนกว่าจะเลือก งานที่เชื่อมไว้จะไม่ถูกคัดลอกข้ามรายวิชา</DialogDescription></DialogHeader>
        {subjects.loading ? <SkeletonRows rows={1} /> : others.length === 0 ? <p className="text-sm text-muted-foreground">ไม่มีรายวิชาอื่นที่ครูสอน</p> : (
          <NativeSelect value={target} onChange={(e) => setTarget(e.target.value)} aria-label="รายวิชาปลายทาง"><option value="">เลือกรายวิชา</option>{others.map((s) => <option key={s.id} value={s.id}>{s.name}{s.subjectCode ? ` (${s.subjectCode})` : ''}</option>)}</NativeSelect>
        )}
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>ยกเลิก</Button><Button type="button" disabled={!target} onClick={() => void onCopy(target)}>คัดลอก</Button></div>
      </DialogContent>
    </Dialog>
  )
}

// ==================================================
// Lesson
// ==================================================

function LessonWorkspace({ subjectId, unit, lesson, units, targets, assignments, classroomName, onChanged, onArchived }: {
  subjectId: string
  unit: UnitWithLessons
  lesson: UnitWithLessons['lessons'][number]
  units: UnitWithLessons[]
  targets: { unitId: string; classroomId: string }[]
  assignments: Awaited<ReturnType<typeof getSubjectAssignments>>
  classroomName: (id: string) => string
  onChanged: () => Promise<void>
  onArchived: () => Promise<void>
}) {
  const { toast } = useToast()
  const [title, setTitle] = useState(lesson.title)
  const [summary, setSummary] = useState(lesson.summary ?? '')
  const blocks = useLoad(() => getBlocks(lesson.id), [lesson.id])
  const [list, setList] = useState<LearningBlock[]>([])
  useEffect(() => { if (blocks.data) setList(blocks.data) }, [blocks.data])
  const [adding, setAdding] = useState<BlockKind | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<LearningBlock | null>(null)
  const blockSummary = (b: LearningBlock) => b.kind === 'assignment'
    ? (assignments.find((a) => a.id === b.assignmentId)?.title ?? 'งานที่ถูกลบหรือไม่อยู่ในรายวิชานี้แล้ว')
    : b.title || b.fileName || b.url || (b.body ?? '').replace(/^#+\s*|^-\s*/gm, '').replace(/\s+/g, ' ').slice(0, 80)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [confirmArchive, setConfirmArchive] = useState<number | null>(null)
  const [copyTarget, setCopyTarget] = useState('')
  const fail = (err: unknown, fallback: string) => toast(learningErrorMessage(err, fallback))
  const rooms = targets.filter((t) => t.unitId === unit.id).map((t) => classroomName(t.classroomId))

  const run = async (work: () => Promise<unknown>, done: string, after: () => Promise<void> = onChanged) => {
    setBusy(true)
    try { await work(); await after(); toast(done) } catch (err) { fail(err, 'บันทึกไม่สำเร็จ') } finally { setBusy(false) }
  }
  const saveFields = () => updateLesson(lesson.id, { title: title.trim() || lesson.title, summary: summary.trim() || null })

  return (
    <>
      <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-label="แก้ไขบทเรียน" data-testid="lesson-editor">
        <p className="text-xs text-muted-foreground">หน่วย: {unit.title}</p>
        <div className="space-y-1.5"><Label htmlFor="lesson-title">ชื่อบทเรียน</Label><Input id="lesson-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} data-testid="lesson-title-input" /></div>
        <div className="space-y-1.5"><Label htmlFor="lesson-summary">คำอธิบาย</Label><Textarea id="lesson-summary" value={summary} maxLength={4000} rows={2} onChange={(e) => setSummary(e.target.value)} /></div>

        <div className="space-y-2">
          <p className="text-sm font-semibold">เนื้อหาในบทเรียน</p>
          {blocks.loading ? <SkeletonRows rows={2} /> : blocks.error ? <ErrorState message={blocks.error} onRetry={blocks.reload} /> : list.length === 0 && !adding ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">ยังไม่มีเนื้อหา เพิ่มคลิป เอกสาร หรือข้อความด้านล่าง</p>
          ) : (
            <ReorderList items={list} label={(b) => b.title || BLOCK_LABEL[b.kind]} testId="block-list"
              onMove={(next, updates) => { setList(next); void saveOrder('learning_blocks', updates).catch((e) => fail(e, 'จัดลำดับไม่สำเร็จ')) }}
              render={(b) => editing === b.id ? (
                <BlockEditor kind={b.kind} subjectId={subjectId} initial={b} assignments={assignments} classroomName={classroomName} onCancel={() => setEditing(null)}
                  onSave={async (input) => { const nb = await updateBlock(b.id, input); setList((l) => l.map((x) => (x.id === b.id ? nb : x))); setEditing(null); toast('บันทึกเนื้อหาแล้ว') }} />
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2" data-testid="block-row">
                  <Pill tone="primary" className="text-[10px]">{BLOCK_LABEL[b.kind]}</Pill>
                  <span className="min-w-0 flex-1 break-words text-sm">{blockSummary(b)}</span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(b.id)} aria-label="แก้ไขเนื้อหานี้"><Pencil /></Button>
                  <Button type="button" size="sm" variant="ghost" className="text-destructive" aria-label="ลบเนื้อหานี้"
                    onClick={() => setRemoving(b)} data-testid="block-delete"><Trash2 /></Button>
                </div>
              )} />
          )}
          {adding ? (
            <BlockEditor kind={adding} subjectId={subjectId} assignments={assignments} classroomName={classroomName} onCancel={() => setAdding(null)}
              onSave={async (input) => { const nb = await createBlock(lesson.id, input, list.length); setList((l) => [...l, nb]); setAdding(null); toast('เพิ่มเนื้อหาแล้ว') }} />
          ) : (
            <div className="rounded-xl bg-muted/40 p-3"><p className="mb-2 text-xs font-medium text-muted-foreground">เพิ่มเนื้อหา</p><AddBlockMenu onPick={setAdding} /></div>
          )}
        </div>
      </section>

      <Side>
        <div className="flex items-center gap-2"><p className="flex-1 text-sm font-semibold">บทเรียนนี้</p><Pill tone={STATUS_TONE[lesson.status]}>{STATUS_LABEL[lesson.status]}</Pill></div>
        <div className="rounded-lg bg-muted/40 p-2 text-xs leading-relaxed text-muted-foreground">
          ห้องเป้าหมายกำหนดที่หน่วย: {rooms.length ? rooms.join(', ') : 'ยังไม่ได้เลือกห้อง'}<br />หน่วย: {STATUS_LABEL[unit.status]} — นักเรียนเห็นบทเรียนเมื่อทั้งหน่วยและบทเรียนเผยแพร่แล้ว
        </div>
        <p className="text-xs text-muted-foreground">อัปเดตล่าสุด {thaiDate(lesson.updatedAt, { full: true })}</p>
        <div className="grid gap-2">
          <Button type="button" variant="outline" onClick={() => setPreview(true)} data-testid="preview-button"><Eye />ดูตัวอย่างในมุมมองนักเรียน</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => void run(saveFields, lesson.status === 'published' ? 'บันทึกแล้ว' : 'บันทึกฉบับร่างแล้ว')} data-testid="save-draft">{lesson.status === 'published' ? 'บันทึก' : 'บันทึกฉบับร่าง'}</Button>
          {lesson.status !== 'published'
            ? <Button type="button" disabled={busy} onClick={() => void run(async () => { await saveFields(); await setLessonStatus(lesson.id, 'published') }, unit.status === 'published' ? 'เผยแพร่บทเรียนแล้ว' : 'ตั้งบทเรียนเป็นเผยแพร่แล้ว — เผยแพร่หน่วยด้วยเพื่อให้นักเรียนเห็น')} data-testid="publish-lesson"><Send />เผยแพร่บทเรียน</Button>
            : <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => setLessonStatus(lesson.id, 'draft'), 'ยกเลิกเผยแพร่บทเรียนแล้ว')}>ยกเลิกเผยแพร่</Button>}
          {lesson.status !== 'hidden' && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(() => setLessonStatus(lesson.id, 'hidden'), 'ซ่อนบทเรียนแล้ว')}><EyeOff />ซ่อน</Button>}
          <div className="flex gap-1.5">
            <NativeSelect value={copyTarget} onChange={(e) => setCopyTarget(e.target.value)} aria-label="คัดลอกบทเรียนไปยังหน่วย" className="h-9 min-w-0 flex-1 text-sm">
              <option value="">คัดลอกไปยังหน่วย…</option>
              {units.filter((u) => u.status !== 'archived').map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
            </NativeSelect>
            <Button type="button" size="sm" variant="outline" disabled={!copyTarget || busy} onClick={() => void run(() => copyLesson(lesson.id, copyTarget), 'คัดลอกบทเรียนแล้ว (ฉบับร่าง)')} aria-label="คัดลอกบทเรียน"><Copy /></Button>
          </div>
          <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void getSubjectProgress(subjectId).then((p) => setConfirmArchive(p.filter((x) => x.lessonId === lesson.id).length), (e) => fail(e, 'ตรวจผลกระทบไม่สำเร็จ'))}><Archive />เก็บถาวร</Button>
        </div>
      </Side>

      {confirmArchive !== null && (
        <ConfirmDialog open onOpenChange={(o) => !o && setConfirmArchive(null)} title="เก็บบทเรียนนี้ถาวร?" confirmLabel="เก็บถาวร" destructive
          description={`มีข้อมูลความก้าวหน้าของนักเรียนในบทเรียนนี้ ${confirmArchive} รายการ นักเรียนจะไม่เห็นบทเรียนนี้อีก แต่ข้อมูลยังเก็บไว้ (ระบบไม่ลบถาวร)`}
          onConfirm={() => run(() => setLessonStatus(lesson.id, 'archived'), 'เก็บถาวรแล้ว', onArchived).then(() => setConfirmArchive(null))} />
      )}
      {removing && (
        <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} title="ลบเนื้อหานี้ออกจากบทเรียน?" confirmLabel="ลบ" destructive
          description={`"${blockSummary(removing)}" จะหายจากบทเรียนนี้ทันที${lesson.status === 'published' ? ' รวมถึงในมุมมองนักเรียน' : ''} ความก้าวหน้าของนักเรียนไม่ได้รับผลกระทบ`}
          onConfirm={() => deleteBlock(removing.id).then(() => { setList((l) => l.filter((x) => x.id !== removing.id)); setRemoving(null); toast('ลบเนื้อหาแล้ว') }, (e) => fail(e, 'ลบไม่สำเร็จ'))} />
      )}
      {preview && <PreviewDialog units={units} startLessonId={lesson.id} assignments={assignments} onClose={() => setPreview(false)} />}
    </>
  )
}

// ==================================================
// Preview — the student components with the teacher's data; nothing is recorded
// ==================================================

function PreviewDialog({ units, startLessonId, assignments = [], onClose }: { units: UnitWithLessons[]; startLessonId: string | null; assignments?: Awaited<ReturnType<typeof getSubjectAssignments>>; onClose: () => void }) {
  const shown = useMemo(() => units.filter((u) => u.status !== 'archived' && u.status !== 'hidden')
    .map((u) => ({ ...u, lessons: u.lessons.filter((l) => l.status !== 'archived' && l.status !== 'hidden') })), [units])
  const [lessonId, setLessonId] = useState(startLessonId)
  const lesson = shown.flatMap((u) => u.lessons).find((l) => l.id === lessonId) ?? null
  const unit = lesson ? shown.find((u) => u.id === lesson.unitId) ?? null : null
  const blocks = useLoad(() => (lessonId ? getBlocks(lessonId) : Promise.resolve([])), [lessonId])
  const asg = new Map(assignments.map((a) => [a.id, a]))
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="h-[92vh] max-h-[92vh] w-[96vw] max-w-6xl overflow-y-auto bg-background p-4 sm:p-6" data-testid="student-preview">
        <DialogHeader className="sr-only"><DialogTitle>ตัวอย่างมุมมองนักเรียน</DialogTitle><DialogDescription>แสดงเนื้อหาแบบที่นักเรียนเห็น ไม่บันทึกความก้าวหน้า</DialogDescription></DialogHeader>
        {!lesson || !unit ? <EmptyState icon={Eye} title="ไม่มีบทเรียนให้ดูตัวอย่าง">บทเรียนที่ซ่อนหรือเก็บถาวรจะไม่แสดงในมุมมองนักเรียน</EmptyState>
          : blocks.loading ? <SkeletonRows rows={3} /> : blocks.error ? <ErrorState message={blocks.error} onRetry={blocks.reload} /> : (
            <div className="student-portal rounded-2xl">
              <LessonPlayer
                view={{ lesson, unit, blocks: blocks.data ?? [] }}
                units={shown}
                progress={new Map()}
                go={{ onSelect: setLessonId }}
                resolveAssignment={(id) => { const a = asg.get(id); return a ? { title: a.title, href: null, sub: 'งานจากระบบงานเดิม' } : null }}
                banner={
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--sp-warning)]/50 bg-[color-mix(in_oklab,var(--sp-warning)_12%,transparent)] px-3 py-2 text-sm" role="note">
                    <Eye className="size-4" aria-hidden /><span className="min-w-0 flex-1">ตัวอย่างมุมมองนักเรียน — ไม่บันทึกความก้าวหน้า และไม่เปลี่ยนสิทธิ์ของบัญชีครู</span>
                    {(unit.status !== 'published' || lesson.status !== 'published') && <Pill tone="warning">ยังไม่เผยแพร่</Pill>}
                  </div>
                }
              />
            </div>
          )}
      </DialogContent>
    </Dialog>
  )
}

// ==================================================
// Announcements
// ==================================================

function AnnouncementsPanel({ subjectId, links }: { subjectId: string; links: { classroomId: string; classroomName: string | null }[] }) {
  const { toast } = useToast()
  const list = useLoad(() => getSubjectAnnouncements(subjectId), [subjectId])
  const [form, setForm] = useState<{ id?: string; title: string; body: string; classroomId: string; pinned: boolean } | null>(null)
  const save = async (status: CourseAnnouncement['status']) => {
    if (!form?.title.trim()) return toast('ใส่หัวข้อประกาศก่อน')
    try {
      await saveAnnouncement(subjectId, { id: form.id, title: form.title, body: form.body.trim() || null, classroomId: form.classroomId || null, pinned: form.pinned, status })
      toast(status === 'published' ? 'เผยแพร่ประกาศแล้ว' : status === 'archived' ? 'เก็บประกาศแล้ว' : 'บันทึกฉบับร่างแล้ว')
      setForm(null)
      list.reload()
    } catch (err) { toast(learningErrorMessage(err, 'บันทึกประกาศไม่สำเร็จ')) }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]" data-testid="studio-announcements">
      <section className="space-y-2">
        {list.loading ? <SkeletonRows rows={3} /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : (list.data ?? []).length === 0 ? <EmptyState icon={Megaphone} title="ยังไม่มีประกาศ" /> : (
          (list.data ?? []).map((a) => (
            <article key={a.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2"><p className="min-w-0 flex-1 break-words font-medium">{a.title}</p>{a.pinned && <Pill tone="warning">ปักหมุด</Pill>}<Pill tone={a.status === 'published' ? 'secondary' : 'warning'}>{a.status === 'published' ? 'เผยแพร่แล้ว' : 'ฉบับร่าง'}</Pill></div>
              {a.body && <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{a.body}</p>}
              <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"><span className="flex-1">{a.classroomId ? links.find((l) => l.classroomId === a.classroomId)?.classroomName ?? 'ห้องอื่น' : 'ทุกห้องของรายวิชา'} · {thaiDate(a.updatedAt, { full: true })}</span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setForm({ id: a.id, title: a.title, body: a.body ?? '', classroomId: a.classroomId ?? '', pinned: a.pinned })}><Pencil />แก้ไข</Button></div>
            </article>
          ))
        )}
      </section>
      <aside className="space-y-3 rounded-2xl border border-border bg-card p-4 lg:self-start">
        {!form ? <Button type="button" className="w-full" onClick={() => setForm({ title: '', body: '', classroomId: '', pinned: false })} data-testid="new-announcement"><Plus />ประกาศใหม่</Button> : (
          <>
            <p className="text-sm font-semibold">{form.id ? 'แก้ไขประกาศ' : 'ประกาศใหม่'}</p>
            <div className="space-y-1.5"><Label htmlFor="ann-title">หัวข้อ</Label><Input id="ann-title" value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="announcement-title" /></div>
            <div className="space-y-1.5"><Label htmlFor="ann-body">รายละเอียด</Label><Textarea id="ann-body" value={form.body} maxLength={4000} rows={5} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="ann-room">ประกาศถึง</Label>
              <NativeSelect id="ann-room" value={form.classroomId} onChange={(e) => setForm({ ...form, classroomId: e.target.value })}><option value="">ทุกห้องของรายวิชา</option>{links.map((l) => <option key={l.classroomId} value={l.classroomId}>{l.classroomName}</option>)}</NativeSelect></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />ปักหมุดไว้ด้านบน</label>
            <div className="grid gap-2">
              <Button type="button" onClick={() => void save('published')} data-testid="publish-announcement"><Send />เผยแพร่</Button>
              <Button type="button" variant="outline" onClick={() => void save('draft')}>บันทึกฉบับร่าง</Button>
              {form.id && <Button type="button" variant="ghost" className="text-destructive" onClick={() => void save('archived')}><Archive />เก็บประกาศ</Button>}
              <Button type="button" variant="ghost" onClick={() => setForm(null)}>ยกเลิก</Button>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}

// ==================================================
// Progress — counts per lesson and classroom (no score, no ranking)
// ==================================================

function ProgressPanel({ subjectId, units, targets, links }: { subjectId: string; units: UnitWithLessons[]; targets: { unitId: string; classroomId: string }[]; links: { classroomId: string; classroomName: string | null; studentCount: number }[] }) {
  const rows = useLoad(() => getSubjectProgress(subjectId), [subjectId])
  const [room, setRoom] = useState(links[0]?.classroomId ?? '')
  const link = links.find((l) => l.classroomId === room)
  const shown = units.filter((u) => targets.some((t) => t.unitId === u.id && t.classroomId === room))
  return (
    <section className="space-y-3" data-testid="studio-progress">
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="progress-room">ห้องเรียน</Label>
        <NativeSelect id="progress-room" value={room} onChange={(e) => setRoom(e.target.value)} className="w-auto">{links.map((l) => <option key={l.classroomId} value={l.classroomId}>{l.classroomName}</option>)}</NativeSelect>
        <span className="text-sm text-muted-foreground">{link?.studentCount ?? 0} คน</span>
      </div>
      {rows.loading ? <SkeletonRows rows={3} /> : rows.error ? <ErrorState message={rows.error} onRetry={rows.reload} /> : shown.length === 0 ? <EmptyState icon={Users} title="ยังไม่ได้เผยแพร่หน่วยให้ห้องนี้" /> : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[34rem] text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">บทเรียน</th><th className="px-3 py-2 font-medium">เปิดเรียนแล้ว</th><th className="px-3 py-2 font-medium">เรียนจบ</th><th className="w-40 px-3 py-2 font-medium" /></tr></thead>
            <tbody className="divide-y divide-border">
              {shown.flatMap((u) => [
                <tr key={u.id} className="bg-muted/20"><td colSpan={4} className="px-3 py-1.5 text-xs font-semibold">{u.title}</td></tr>,
                ...u.lessons.filter((l) => l.status !== 'archived').map((l) => {
                  const mine = (rows.data ?? []).filter((p) => p.lessonId === l.id && p.classroomId === room)
                  const done = mine.filter((p) => p.status === 'completed').length
                  const total = link?.studentCount ?? 0
                  return (
                    <tr key={l.id}>
                      <td className="px-3 py-2 break-words">{l.title}{l.status !== 'published' && <span className="ml-1 text-xs text-muted-foreground">({STATUS_LABEL[l.status]})</span>}</td>
                      <td className="px-3 py-2 tabular-nums">{mine.length} / {total}</td>
                      <td className="px-3 py-2 tabular-nums">{done} / {total}</td>
                      <td className="px-3 py-2"><ProgressBar value={total ? (done / total) * 100 : null} tone="secondary" label={`เรียนจบ ${l.title}`} /></td>
                    </tr>
                  )
                }),
              ])}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">"เรียนจบ" คือนักเรียนกดบันทึกว่าเรียนจบเอง ระบบไม่ได้ตรวจว่าดูวิดีโอครบ</p>
    </section>
  )
}
