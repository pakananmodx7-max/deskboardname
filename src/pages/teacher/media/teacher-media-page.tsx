import { useState } from 'react'
import { Archive, ArchiveRestore, BarChart3, Eye, EyeOff, Gamepad2, MousePointerClick, Pencil, Plus, Search, Send, Star, Users } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { ReorderList } from '@/features/learning/studio/reorder-list'
import { MediaCover } from '@/features/media/media-ui'
import { AUDIENCE_LABEL, CATEGORY_LABEL, MEDIA_CATEGORIES, MEDIA_STATUS_LABEL, type MediaCategory, type MediaStatus } from '@/features/media/model'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows, StatCard, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import {
  getMediaClassroomStats, getMyMedia, saveMediaOrder, setMediaStatus, type MediaWithCover, type TeacherMediaStats,
} from '@/services/learning-media-service'

/**
 * จัดการสื่อการเรียนรู้ (Learning Media Center, 0045) — the teacher's own media items: order
 * (drag or ขึ้น/ลง), status, and how often students opened each one. Every figure counts OPENINGS
 * only; nothing here says a student finished a game or passed a quiz, because no result comes back
 * from external sites.
 */

const MEDIA_STATUS_TONE: Record<MediaStatus, Tone> = { draft: 'warning', published: 'secondary', hidden: 'muted', archived: 'muted' }

export function TeacherMediaPage() {
  const list = useLoad(getMyMedia)
  const { toast } = useToast()
  const [filter, setFilter] = useState<'all' | MediaStatus>('all')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'all' | MediaCategory>('all')
  const [subjectId, setSubjectId] = useState('all')
  const [order, setOrder] = useState<MediaWithCover[] | null>(null)
  const [statsFor, setStatsFor] = useState<string | null>(null)
  const [archiving, setArchiving] = useState<MediaWithCover | null>(null)
  const fail = (err: unknown, fallback: string) => toast(learningErrorMessage(err, fallback), 'error')

  const items = order ?? list.data?.items ?? []
  const live = items.filter((m) => m.status !== 'archived')
  const archived = items.filter((m) => m.status === 'archived')
  const stats = list.data?.stats ?? new Map<string, TeacherMediaStats>()
  const byStatus = filter === 'all' ? live : items.filter((m) => m.status === filter)
  const subjectNames = new Map<string, string>()
  for (const m of items) for (const s of m.subjects) if (!subjectNames.has(s.id)) subjectNames.set(s.id, s.name ?? 'รายวิชา')
  const subjects = [...subjectNames].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'th'))
  const categoriesInUse = MEDIA_CATEGORIES.filter((c) => items.some((m) => m.category === c))
  const q = query.trim().toLowerCase()
  const narrowed = q !== '' || category !== 'all' || subjectId !== 'all'
  const shown = byStatus.filter((m) =>
    (category === 'all' || m.category === category) &&
    (subjectId === 'all' || m.subjects.some((s) => s.id === subjectId)) &&
    (q === '' || [m.title, m.description ?? '', ...m.subjects.map((s) => s.name ?? '')].join(' ').toLowerCase().includes(q)))
  const totals = (() => {
    let opens = 0
    let top: { title: string; opens: number } | null = null
    for (const m of items) {
      const s = stats.get(m.id)
      if (!s) continue
      opens += s.openCount
      if (!top || s.openCount > top.opens) top = { title: m.title, opens: s.openCount }
    }
    return { opens, top }
  })()

  const changeStatus = async (m: MediaWithCover, status: MediaStatus, done: string) => {
    try {
      await setMediaStatus(m.id, status)
      setOrder(null)
      list.reload()
      toast(done)
    } catch (err) { fail(err, 'เปลี่ยนสถานะไม่สำเร็จ') }
  }

  if (list.loading) return <SkeletonRows rows={5} />
  if (list.error) return <ErrorState message={list.error} onRetry={list.reload} />

  return (
    <div className="space-y-5" data-testid="teacher-media-page">
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-[min(100%,16rem)] flex-1">
          <h1 className="text-xl font-bold tracking-tight">จัดการสื่อการเรียนรู้</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">รวบรวมเกมการศึกษา เว็บแอป และสื่ออินเทอร์แอกทีฟจากภายนอก แล้วเผยแพร่ให้ห้องเรียนที่คุณสอน โดยไม่ต้องสร้างซ้ำทุกห้อง</p>
        </div>
        {list.data?.installed && <Button asChild size="lg"><Link to="/teacher/media/new" data-testid="media-new"><Plus />เพิ่มสื่อการเรียนรู้</Link></Button>}
      </header>

      {!list.data?.installed ? (
        <EmptyState icon={Gamepad2} title="ยังไม่ได้ติดตั้งระบบสื่อการเรียนรู้">ต้องติดตั้ง Migration 0045 ก่อน (ผู้ดูแลระบบ) จากนั้นเมนูนี้จะใช้งานได้ทันที</EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard icon={Gamepad2} label="สื่อทั้งหมด" value={live.length} sub={`เก็บถาวร ${archived.length}`} />
            <StatCard icon={Send} label="เผยแพร่แล้ว" value={items.filter((m) => m.status === 'published').length} tone="secondary" />
            <StatCard icon={MousePointerClick} label="จำนวนครั้งที่เปิด" value={totals.opens} tone="blue" basis="นับเมื่อนักเรียนกดเริ่มหรือเปิดสื่อ ไม่ใช่การเล่นจบ" />
            <StatCard icon={Star} label="ได้รับความสนใจมากที่สุด" value={<span className="line-clamp-2 text-base" title={totals.top?.title}>{totals.top?.title ?? '-'}</span>} sub={totals.top ? `เปิด ${totals.top.opens} ครั้ง` : 'ยังไม่มีการเปิด'} tone="warning" />
          </div>

          {items.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-border bg-card p-3 shadow-soft">
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative min-w-[min(100%,16rem)] flex-1">
                  <span className="sr-only">ค้นหาสื่อ</span>
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาชื่อสื่อ คำอธิบาย หรือรายวิชา" className="pl-9" data-testid="teacher-media-search" />
                </label>
                <NativeSelect value={category} onChange={(e) => setCategory(e.target.value as 'all' | MediaCategory)} aria-label="กรองตามประเภทสื่อ" className="w-auto min-w-40" data-testid="teacher-media-category">
                  <option value="all">ทุกประเภท</option>
                  {categoriesInUse.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                </NativeSelect>
                <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)} aria-label="กรองตามรายวิชา" className="w-auto min-w-40" data-testid="teacher-media-subject">
                  <option value="all">ทุกรายวิชา</option>
                  {subjects.map((sj) => <option key={sj.id} value={sj.id}>{sj.name}</option>)}
                </NativeSelect>
              </div>
              <Chips label="สถานะ" value={filter} onChange={setFilter} options={[
                { key: 'all', label: 'ทั้งหมด', count: live.length },
                ...(['published', 'draft', 'hidden', 'archived'] as const).map((st) => ({ key: st, label: MEDIA_STATUS_LABEL[st], count: items.filter((m) => m.status === st).length })),
              ]} />
            </div>
          )}

          {items.length === 0 ? (
            <EmptyState icon={Gamepad2} title="ยังไม่มีสื่อการเรียนรู้" testId="teacher-media-empty">กด "เพิ่มสื่อการเรียนรู้" แล้ววางลิงก์ของเกมหรือเว็บไซต์ (https://) ใส่ภาพปก เลือกห้องเรียน และเผยแพร่ — ไม่ต้องแก้โค้ดหรือ Deploy ระบบใหม่</EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState title={narrowed ? 'ไม่พบสื่อที่ตรงกับการค้นหา' : 'ไม่มีสื่อในสถานะนี้'} />
          ) : (
            <section className="rounded-2xl border border-border bg-card p-3 shadow-soft" aria-label="รายการสื่อ">
              {filter === 'all' && !narrowed && <p className="mb-2 px-1 text-xs text-muted-foreground">ลากหรือกดลูกศรเพื่อจัดลำดับการแสดงผล (สื่อที่ติดดาว "แนะนำ" แสดงก่อนเสมอ)</p>}
              {(() => {
                const row = (m: MediaWithCover) => (
                  <MediaRow m={m} stat={stats.get(m.id)} open={statsFor === m.id}
                    onStats={() => setStatsFor(statsFor === m.id ? null : m.id)}
                    onPublish={() => void changeStatus(m, 'published', 'เผยแพร่แล้ว')}
                    onHide={() => void changeStatus(m, 'hidden', 'ซ่อนแล้ว — นักเรียนจะไม่เห็นสื่อนี้')}
                    onArchive={() => setArchiving(m)}
                    onRestore={() => void changeStatus(m, 'draft', 'กู้คืนเป็นฉบับร่างแล้ว')} />
                )
                // reordering only on the full list: a filtered subset would renumber the hidden rest
                return filter === 'all' && !narrowed ? (
                  <ReorderList items={shown} label={(m) => m.title} testId="media-order"
                    onMove={(next, updates) => { setOrder([...next, ...archived]); void saveMediaOrder(updates).catch((e) => fail(e, 'จัดลำดับไม่สำเร็จ')) }}
                    render={(m) => row(m)} />
                ) : <ul className="space-y-1">{shown.map((m) => <li key={m.id}>{row(m)}</li>)}</ul>
              })()}
            </section>
          )}
        </>
      )}

      <ConfirmDialog open={archiving !== null} onOpenChange={(o) => { if (!o) setArchiving(null) }} title="เก็บสื่อนี้ถาวร?" confirmLabel="เก็บถาวร"
        description={`"${archiving?.title ?? ''}" จะไม่แสดงให้นักเรียนเห็นอีก และย้ายไปอยู่ในสถานะเก็บถาวร กู้คืนได้ภายหลัง ข้อมูลสถิติการเปิดยังอยู่ครบ`}
        onConfirm={async () => { if (archiving) await changeStatus(archiving, 'archived', 'เก็บถาวรแล้ว'); setArchiving(null) }} />
    </div>
  )
}

function MediaRow({ m, stat, open, onStats, onPublish, onHide, onArchive, onRestore }: {
  m: MediaWithCover; stat: TeacherMediaStats | undefined; open: boolean; onStats: () => void; onPublish: () => void; onHide: () => void; onArchive: () => void; onRestore: () => void
}) {
  return (
    <div className={cn('rounded-xl border border-transparent p-2 hover:border-border', open && 'border-border bg-muted/30')} data-testid="teacher-media-row">
      <div className="flex flex-wrap items-start gap-3">
        <MediaCover item={m} url={m.coverUrl} className="w-28 shrink-0 rounded-lg sm:w-32" />
        <div className="min-w-[min(100%,14rem)] flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill tone={MEDIA_STATUS_TONE[m.status]}>{MEDIA_STATUS_LABEL[m.status]}</Pill>
            {m.featured && <Pill tone="warning" className="gap-1"><Star className="size-3" aria-hidden="true" />แนะนำ</Pill>}
            <span className="text-xs text-muted-foreground">{CATEGORY_LABEL[m.category]} · {AUDIENCE_LABEL[m.audience]}</span>
          </div>
          <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{m.title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            เปิด {stat?.openCount ?? 0} ครั้ง · นักเรียน {stat?.students ?? 0} คน{stat?.lastOpenedAt ? ` · ล่าสุด ${thaiDate(stat.lastOpenedAt)}` : ''}
            {m.subjects.length > 0 && ` · ${m.subjects.map((s) => s.name ?? 'รายวิชา').join(', ')}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button asChild size="sm" variant="outline"><Link to={`/teacher/media/${m.id}`}><Pencil />แก้ไข</Link></Button>
          <Button asChild size="sm" variant="ghost"><Link to={`/teacher/media/${m.id}/preview`}><Eye />ตัวอย่าง</Link></Button>
          <Button type="button" size="sm" variant="ghost" onClick={onStats} aria-expanded={open} data-testid="media-stats-toggle"><BarChart3 />สถิติ</Button>
          {/* a draft is published from the editor, where its classrooms and link are checked first */}
          {m.status === 'draft' && <Button asChild size="sm" variant="ghost"><Link to={`/teacher/media/${m.id}`}><Send />ตรวจและเผยแพร่</Link></Button>}
          {m.status === 'published' && <Button type="button" size="sm" variant="ghost" onClick={onHide}><EyeOff />ซ่อน</Button>}
          {(m.status === 'hidden') && <Button type="button" size="sm" variant="ghost" onClick={onPublish}><Send />เผยแพร่อีกครั้ง</Button>}
          {m.status !== 'archived' && <Button type="button" size="sm" variant="ghost" onClick={onArchive} data-testid="media-archive"><Archive />เก็บถาวร</Button>}
          {m.status === 'archived' && <Button type="button" size="sm" variant="ghost" onClick={onRestore}><ArchiveRestore />กู้คืน</Button>}
        </div>
      </div>
      {open && <ClassroomStats mediaId={m.id} />}
    </div>
  )
}

function ClassroomStats({ mediaId }: { mediaId: string }) {
  const rows = useLoad(() => getMediaClassroomStats(mediaId), [mediaId])
  return (
    <div className="mt-3 space-y-2" data-testid="media-classroom-stats">
      {rows.loading ? <SkeletonRows rows={2} /> : rows.error ? <ErrorState message={rows.error} onRetry={rows.reload} /> : !rows.data?.length ? (
        <p className="text-sm text-muted-foreground">ยังไม่มีห้องเรียนที่ได้รับสื่อนี้</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <caption className="sr-only">สถิติการเปิดสื่อแยกตามห้องเรียน</caption>
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr><th className="px-3 py-2 font-medium">ห้องเรียน</th><th className="px-3 py-2 text-right font-medium"><Users className="mr-1 inline size-3.5" aria-hidden="true" />เคยเปิด / มีสิทธิ์</th><th className="px-3 py-2 text-right font-medium">ครั้ง</th><th className="hidden px-3 py-2 font-medium sm:table-cell">เปิดล่าสุด</th></tr>
            </thead>
            <tbody>
              {rows.data.map((r) => (
                <tr key={r.classroomId} className="border-t border-border">
                  <td className="px-3 py-2">{r.classroomName}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.openedStudents} / {r.eligibleStudents}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.openCount}</td>
                  <td className="hidden px-3 py-2 sm:table-cell">{r.lastOpenedAt ? thaiDate(r.lastOpenedAt) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">นับเฉพาะการเปิดสื่อ ไม่ได้หมายถึงนักเรียนเล่นจบหรือผ่านแบบทดสอบ และไม่มีผลต่อคะแนนหรือการเข้าเรียน</p>
    </div>
  )
}
