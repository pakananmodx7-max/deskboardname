import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileText, History, ImageIcon, LayoutGrid, Library, Link2, List, Presentation, ScrollText, Search, Video } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { LIBRARY_TYPE_LABEL, safeHttpsUrl, type LibraryType } from '@/features/learning/model'
import { libraryItems, paginate, sortLibrary, type CourseRef } from '@/features/learning/overview'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, PageHeader, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getLearningFileUrl, getMyLearningOverview } from '@/services/learning-content-service'
import { getLessonResourceSignedUrl } from '@/services/lesson-service'
import { getMyCourses, getMyMaterials, type MyMaterial } from '@/services/student-learning-service'

/**
 * Student Portal V2 — คลังการเรียนรู้. Every material of every lesson the student may open, from the
 * Content Studio (units, 0043) and from the older lesson pages (0015), in one searchable list.
 *
 * Only what RLS returns is listed: draft, hidden, archived and other-classroom content never reaches
 * this page. Files open through 5-minute signed URLs the storage policy checks again; links are
 * https only. One round of queries for everything (no per-course requests), then client-side
 * filtering and pagination (24 per page).
 */

const PAGE_SIZE = 24
const ICON: Record<LibraryType, typeof Video> = { video: Video, document: FileText, summary: ScrollText, slides: Presentation, image: ImageIcon, link: Link2 }
const LEGACY_TYPE: Record<MyMaterial['type'], LibraryType> = { video: 'video', document: 'document', slide: 'slides', link: 'link' }

interface Row {
  key: string
  title: string
  type: LibraryType
  course: CourseRef
  unitId: string
  unitTitle: string
  lessonTitle: string
  updatedAt: string
  order: [string, number, number, number]
  /** open inside the lesson page (new content) */
  href: string | null
  /** file to fetch through a signed URL, or external https link */
  file: { path: string; legacy: boolean; name: string | null } | null
  link: string | null
}

export function StudentLibraryPage() {
  const overview = useLoad(getMyLearningOverview)
  const legacy = useLoad(() => getMyMaterials())
  const courses = useLoad(getMyCourses)
  const { toast } = useToast()
  const [type, setType] = useState<'all' | LibraryType>('all')
  const [course, setCourse] = useState('all')
  const [unit, setUnit] = useState('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'latest' | 'course'>('latest')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [page, setPage] = useState(1)

  const rows = useMemo<Row[]>(() => {
    const cs = courses.data ?? []
    const out: Row[] = []
    if (overview.data) {
      for (const it of libraryItems(overview.data, cs)) {
        const b = it.block
        out.push({
          key: `n:${it.id}`, title: it.title, type: it.type, course: it.course, unitId: it.unitId, unitTitle: `หน่วยที่ ${it.unitNo} ${it.unitTitle}`,
          lessonTitle: it.lessonTitle, updatedAt: it.updatedAt, order: it.order, href: it.href,
          file: b.filePath ? { path: b.filePath, legacy: false, name: b.fileName } : null,
          link: b.kind === 'link' || ((b.kind === 'pdf' || b.kind === 'document' || b.kind === 'presentation') && !b.filePath) ? safeHttpsUrl(b.url) : null,
        })
      }
    }
    for (const m of legacy.data ?? []) {
      const c = cs.find((k) => k.subjectId === m.subjectId && k.classroomId === m.classroomId)
      if (!c) continue
      out.push({
        key: `o:${m.id}`, title: m.title, type: LEGACY_TYPE[m.type], course: c, unitId: 'legacy', unitTitle: 'บทเรียนจากระบบเดิม', lessonTitle: m.lessonTitle,
        updatedAt: m.createdAt, order: [c.name, 9999, 0, 0], href: null,
        file: m.filePath ? { path: m.filePath, legacy: true, name: null } : null, link: m.filePath ? null : safeHttpsUrl(m.url),
      })
    }
    return out
  }, [overview.data, legacy.data, courses.data])

  const courseKey = (c: CourseRef) => `${c.subjectId}:${c.classroomId}`
  const unitsOfCourse = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rows) if (course !== 'all' && courseKey(r.course) === course) m.set(r.unitId, r.unitTitle)
    return [...m.entries()]
  }, [rows, course])
  const q = query.trim().toLowerCase()
  const filtered = rows
    .filter((r) => course === 'all' || courseKey(r.course) === course)
    .filter((r) => unit === 'all' || r.unitId === unit)
    .filter((r) => !q || `${r.title} ${r.lessonTitle} ${r.unitTitle} ${r.course.name}`.toLowerCase().includes(q))
  const shown = filtered.filter((r) => type === 'all' || r.type === type)
  const paged = paginate(sortLibrary(shown, sort), page, PAGE_SIZE)
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1) }

  const open = async (r: Row) => {
    try {
      if (r.file) {
        const url = r.file.legacy ? await getLessonResourceSignedUrl(r.file.path) : await getLearningFileUrl(r.file.path, r.file.name ?? undefined)
        window.open(url, '_blank', 'noopener,noreferrer')
      } else if (r.link) {
        window.open(r.link, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      toast(learningErrorMessage(err, 'เปิดไฟล์ไม่สำเร็จ ลองอีกครั้ง'))
    }
  }

  const loading = overview.loading || legacy.loading || courses.loading
  const error = courses.error ?? overview.error ?? legacy.error
  const retry = () => { courses.reload(); overview.reload(); legacy.reload() }

  return (
    <div className="space-y-5" data-testid="student-library">
      <PageHeader icon={Library} title="คลังการเรียนรู้" description="คลิป เอกสาร ชีทสรุป สไลด์ และแหล่งเรียนรู้ที่ครูเผยแพร่ในรายวิชาของฉัน"
        actions={<Button asChild variant="outline" size="sm"><Link to="/student/learning-history"><History />ประวัติการเรียนรู้</Link></Button>} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={query} onChange={(e) => reset(setQuery)(e.target.value)} placeholder="ค้นหาชื่อสื่อ บทเรียน หรือหน่วย" aria-label="ค้นหาสื่อ" className="pl-9" data-testid="library-search" />
        </div>
        <NativeSelect aria-label="รายวิชา" value={course} onChange={(e) => { reset(setCourse)(e.target.value); setUnit('all') }} className="w-auto max-w-full" data-testid="library-course">
          <option value="all">ทุกรายวิชา</option>
          {(courses.data ?? []).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </NativeSelect>
        {course !== 'all' && unitsOfCourse.length > 0 && (
          <NativeSelect aria-label="หน่วยการเรียนรู้" value={unit} onChange={(e) => reset(setUnit)(e.target.value)} className="w-auto max-w-full" data-testid="library-unit">
            <option value="all">ทุกหน่วย</option>
            {unitsOfCourse.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
          </NativeSelect>
        )}
        <NativeSelect aria-label="เรียงลำดับ" value={sort} onChange={(e) => reset(setSort)(e.target.value as 'latest' | 'course')} className="w-auto" data-testid="library-sort">
          <option value="latest">ล่าสุดก่อน</option>
          <option value="course">ตามลำดับรายวิชา</option>
        </NativeSelect>
        <div className="flex rounded-full border border-border p-0.5" role="radiogroup" aria-label="มุมมอง">
          <button type="button" role="radio" aria-checked={view === 'grid'} aria-label="แบบการ์ด" onClick={() => setView('grid')} className={cn('rounded-full p-2', view === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}><LayoutGrid className="size-4" /></button>
          <button type="button" role="radio" aria-checked={view === 'list'} aria-label="แบบรายการ" onClick={() => setView('list')} className={cn('rounded-full p-2', view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')} data-testid="library-list-view"><List className="size-4" /></button>
        </div>
      </div>
      <Chips label="ประเภทสื่อ" value={type} onChange={reset(setType)} options={[
        { key: 'all', label: 'ทั้งหมด', count: filtered.length },
        ...(Object.keys(LIBRARY_TYPE_LABEL) as LibraryType[]).map((k) => ({ key: k, label: LIBRARY_TYPE_LABEL[k], count: filtered.filter((r) => r.type === k).length })),
      ]} />

      {loading ? <SkeletonRows rows={4} /> : error ? <ErrorState message={error} onRetry={retry} /> : shown.length === 0 ? (
        <EmptyState icon={Library} title={rows.length === 0 ? 'ยังไม่มีสื่อที่เผยแพร่' : 'ไม่พบสื่อตามที่ค้นหา'} testId="library-empty">{rows.length === 0 ? 'เมื่อครูเผยแพร่บทเรียนที่มีคลิปหรือเอกสาร สื่อจะรวมไว้ที่นี่' : 'ลองเปลี่ยนคำค้นหรือตัวกรอง'}</EmptyState>
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">พบ {shown.length} รายการ{paged.pages > 1 ? ` · หน้า ${paged.page}/${paged.pages}` : ''}</p>
          <ul className={view === 'grid' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card'} data-testid="library-list">
            {paged.items.map((r) => {
              const T = ICON[r.type]
              const meta = [r.course.name, r.unitTitle, r.lessonTitle].join(' · ')
              const by = r.course.teacherName ? `ครู${r.course.teacherName.replace(/^ครู/, '')}` : null
              return (
                <li key={r.key} className={cn('flex gap-3', view === 'grid' ? 'h-full flex-col rounded-2xl border border-border bg-card p-4' : 'flex-wrap items-center px-4 py-3')} data-testid="library-item">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary" aria-hidden="true"><T className="size-5" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-medium leading-snug">{r.title}</span>
                      <span className="block break-words text-xs leading-relaxed text-muted-foreground">{meta}</span>
                      <span className="block text-xs text-muted-foreground">{[by, `อัปเดต ${thaiDate(r.updatedAt)}`].filter(Boolean).join(' · ')}</span>
                    </span>
                  </div>
                  <div className={cn('flex flex-wrap items-center gap-2', view === 'grid' && 'mt-auto')}>
                    <Pill tone="primary">{LIBRARY_TYPE_LABEL[r.type]}</Pill>
                    <span className="flex-1" />
                    {r.href && <Button asChild size="sm" variant="outline"><Link to={r.href}>เปิดในบทเรียน</Link></Button>}
                    {(r.file || r.link) && (
                      <Button type="button" size="sm" variant={r.href ? 'ghost' : 'outline'} onClick={() => void open(r)} aria-label={`${r.file ? 'ดาวน์โหลด' : 'เปิดลิงก์'} ${r.title}`}>
                        {r.file ? <Download /> : <ExternalLink />}{r.file ? 'ดาวน์โหลด' : 'เปิดลิงก์'}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {paged.pages > 1 && (
            <nav className="flex items-center justify-center gap-2" aria-label="เลื่อนหน้า" data-testid="library-pages">
              <Button type="button" variant="outline" size="sm" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}><ChevronLeft />ก่อนหน้า</Button>
              <span className="text-sm text-muted-foreground">หน้า {paged.page} / {paged.pages}</span>
              <Button type="button" variant="outline" size="sm" disabled={paged.page >= paged.pages} onClick={() => setPage(paged.page + 1)} data-testid="library-next">ถัดไป<ChevronRight /></Button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
