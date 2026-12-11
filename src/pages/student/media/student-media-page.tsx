import { useMemo, useState } from 'react'
import { Clock3, Gamepad2, Info, Play, Search, Sparkles, Star } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { MediaCard, MediaCover } from '@/features/media/media-ui'
import {
  byNewest, byTeacherOrder, CATEGORY_LABEL, filterMedia, MEDIA_CATEGORIES, recentlyOpened, subjectOptions, type MediaCategory, type MediaView,
} from '@/features/media/model'
import { Chips, EmptyState, ErrorState, Skeleton } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getStudentMediaCenter, type MediaWithCover } from '@/services/learning-media-service'

/**
 * สื่อการเรียนรู้ (Learning Media Center, 0045) — games, simulations, virtual museums and other
 * interactive media teachers collected for this student. Only what RLS returns is shown: published
 * items whose audience reaches the student (their room, a subject of their room, or the school).
 * One query for the items + one for the student's own opening history + one batch of signed cover
 * URLs; filtering happens on the page.
 */

const GRID = 'grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4'

export function StudentMediaPage() {
  const center = useLoad(getStudentMediaCenter)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'all' | MediaCategory>('all')
  const [subjectId, setSubjectId] = useState('all')

  const items = useMemo(() => (center.data?.items ?? []).slice().sort(byTeacherOrder), [center.data])
  const views = useMemo(() => center.data?.views ?? new Map<string, MediaView>(), [center.data])
  const filtering = query.trim() !== '' || category !== 'all' || subjectId !== 'all'
  const results = useMemo(() => filterMedia(items, { query, category, subjectId }), [items, query, category, subjectId])
  const featured = items.filter((m) => m.featured)
  const hero: MediaWithCover | null = featured[0] ?? null
  const recommended = featured.slice(1, 9)
  const newest = useMemo(() => items.slice().sort(byNewest).slice(0, 8), [items])
  const recent = useMemo(() => recentlyOpened(items, views, 4), [items, views])
  const subjects = useMemo(() => subjectOptions(items), [items])
  const counts = useMemo(() => {
    const c = new Map<MediaCategory, number>()
    for (const m of items) c.set(m.category, (c.get(m.category) ?? 0) + 1)
    return c
  }, [items])

  const card = (m: MediaWithCover, testId?: string) => <MediaCard key={m.id} item={m} coverUrl={m.coverUrl} to={`/student/media/${m.id}`} testId={testId} />

  return (
    <div className="space-y-6" data-testid="student-media-page">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl bg-[#1d4ed8] bg-gradient-to-br from-[#1e40af] via-[#1d4ed8] to-[#2563eb] p-5 text-white shadow-soft sm:p-7" aria-label="สื่อการเรียนรู้">
        <span className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-white/[0.06]" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-white/10" aria-hidden="true" />
        <div className="relative grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="min-w-0 space-y-3">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium"><Sparkles className="size-3.5" aria-hidden="true" />Learning Media Center</p>
            <h1 className="text-2xl font-semibold leading-snug text-white sm:text-3xl">สื่อการเรียนรู้</h1>
            <p className="max-w-xl text-sm leading-relaxed text-white/90">เกมการศึกษา สถานการณ์จำลอง พิพิธภัณฑ์เสมือน และสื่ออินเทอร์แอกทีฟที่คุณครูคัดเลือกไว้ให้</p>
            <label className="relative block max-w-xl">
              <span className="sr-only">ค้นหาสื่อ</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาชื่อสื่อ รายวิชา หรือครูผู้เผยแพร่" className="h-11 rounded-xl border-0 bg-white pl-9 text-foreground shadow-sm" data-testid="media-search" />
            </label>
          </div>
          {hero && !filtering && (
            <Link to={`/student/media/${hero.id}`} className="group block overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/20 outline-none backdrop-blur-sm transition hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white" data-testid="media-hero">
              <div className="relative">
                <MediaCover item={hero} url={hero.coverUrl} eager />
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#fbbf24] px-2 py-0.5 text-xs font-semibold text-[#422006]"><Star className="size-3.5" aria-hidden="true" />แนะนำ</span>
              </div>
              <div className="flex items-center gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold" title={hero.title}>{hero.title}</p>
                  <p className="truncate text-xs text-white/90">{CATEGORY_LABEL[hero.category]}{hero.publisherName ? ` · ${hero.publisherName}` : ''}</p>
                </div>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-primary transition-transform group-hover:scale-105"><Play className="ml-0.5 size-5" aria-hidden="true" /></span>
              </div>
            </Link>
          )}
        </div>
      </section>

      {center.loading ? (
        <div className={GRID} aria-busy="true" aria-label="กำลังโหลด">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-[4/5]" />)}</div>
      ) : center.error ? (
        <ErrorState message={center.error} onRetry={center.reload} />
      ) : !center.data?.installed ? (
        <EmptyState icon={Gamepad2} title="ยังไม่ได้เปิดใช้คลังสื่อการเรียนรู้">ผู้ดูแลระบบยังไม่ได้ติดตั้งระบบสื่อการเรียนรู้ เมื่อติดตั้งแล้ว สื่อที่ครูเผยแพร่จะแสดงที่นี่</EmptyState>
      ) : items.length === 0 ? (
        <EmptyState icon={Gamepad2} title="ยังไม่มีสื่อการเรียนรู้" testId="media-empty">เมื่อคุณครูเผยแพร่เกมหรือสื่อการเรียนรู้ให้ห้องเรียนของคุณ จะแสดงที่นี่</EmptyState>
      ) : (
        <>
          {/* Filters */}
          <div className="space-y-3">
            <Chips
              label="ประเภทสื่อ"
              value={category}
              onChange={setCategory}
              options={[{ key: 'all', label: 'ทั้งหมด', count: items.length }, ...MEDIA_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({ key: c, label: CATEGORY_LABEL[c], count: counts.get(c) }))]}
            />
            {subjects.length > 0 && (
              <label className="flex max-w-sm items-center gap-2 text-sm">
                <span className="shrink-0 text-muted-foreground">รายวิชา</span>
                <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)} aria-label="กรองตามรายวิชา" data-testid="media-subject-filter">
                  <option value="all">ทุกรายวิชา</option>
                  {subjects.map((s) => <option key={s.id} value={s.id}>{s.name ?? 'รายวิชา'}</option>)}
                </NativeSelect>
              </label>
            )}
          </div>

          {filtering ? (
            <section aria-label="ผลการค้นหา" className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold">ผลการค้นหา</h2>
                <span className="text-sm text-muted-foreground" data-testid="media-result-count">{results.length} รายการ</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => { setQuery(''); setCategory('all'); setSubjectId('all') }}>ล้างตัวกรอง</Button>
              </div>
              {results.length ? <div className={GRID}>{results.map((m) => card(m, 'media-result'))}</div> : <EmptyState icon={Search} title="ไม่พบสื่อที่ตรงกับการค้นหา">ลองใช้คำอื่น หรือเลือกประเภทสื่อ "ทั้งหมด"</EmptyState>}
            </section>
          ) : (
            <>
              {recent.length > 0 && (
                <section aria-label="เปิดล่าสุด" className="space-y-3">
                  <h2 className="flex items-center gap-2 text-base font-semibold"><Clock3 className="size-4 text-primary" aria-hidden="true" />เปิดล่าสุด</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {recent.map((m) => (
                      <Link key={m.id} to={`/student/media/${m.id}`} className="flex items-center gap-3 rounded-2xl border border-border bg-card p-2.5 shadow-soft outline-none transition-colors hover:border-primary/40 focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="media-recent">
                        <MediaCover item={m} url={m.coverUrl} className="w-24 shrink-0 rounded-xl" />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-sm font-medium leading-snug" title={m.title}>{m.title}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">เปิดแล้ว {views.get(m.id)?.openCount ?? 0} ครั้ง</p>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              )}
              {recommended.length > 0 && (
                <section aria-label="สื่อแนะนำจากครู" className="space-y-3">
                  <h2 className="flex items-center gap-2 text-base font-semibold"><Star className="size-4 text-[var(--sp-warning)]" aria-hidden="true" />สื่อแนะนำจากครู</h2>
                  <div className={GRID}>{recommended.map((m) => card(m, 'media-featured'))}</div>
                </section>
              )}
              <section aria-label="เพิ่มล่าสุด" className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold"><Sparkles className="size-4 text-primary" aria-hidden="true" />เพิ่มล่าสุด</h2>
                <div className={GRID}>{newest.map((m) => card(m, 'media-newest'))}</div>
              </section>
              {items.length > newest.length && (
                <section aria-label="สื่อทั้งหมด" className="space-y-3">
                  <h2 className="text-base font-semibold">สื่อทั้งหมด <span className="text-sm font-normal text-muted-foreground">({items.length})</span></h2>
                  <div className={GRID}>{items.map((m) => card(m, 'media-all'))}</div>
                </section>
              )}
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                การเปิดสื่อไม่ใช่การส่งงาน และไม่มีผลต่อคะแนนหรือการเข้าเรียน
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}
