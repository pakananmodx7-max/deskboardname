import { useState } from 'react'
import { ExternalLink, FileText, LayoutGrid, Library, Link2, List, Presentation, Search, Video } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, PageHeader, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getMyCourses, getMyMaterials, type MyMaterial } from '@/services/student-learning-service'
import { getLessonResourceSignedUrl } from '@/services/lesson-service'
import type { LessonResourceType } from '@/types/lesson'

/**
 * Student Portal V2 — คลังการเรียนรู้. Every material teachers published in lessons the student can
 * open (published lessons of their own classes — RLS), searchable and filterable. External links are
 * HTTPS-only (enforced by the database); an uploaded file opens through a short-lived signed URL
 * that the storage policy checks again. Units and summary-sheet types arrive with the content
 * studio (Phase 3); until then the filters are the four types the system stores.
 */

const TYPE: Record<LessonResourceType, { label: string; icon: typeof Video }> = {
  video: { label: 'วิดีโอ', icon: Video },
  document: { label: 'เอกสาร', icon: FileText },
  slide: { label: 'สไลด์', icon: Presentation },
  link: { label: 'แหล่งเรียนรู้เพิ่มเติม', icon: Link2 },
}

export function StudentLibraryPage() {
  const materials = useLoad(() => getMyMaterials())
  const courses = useLoad(getMyCourses)
  const { toast } = useToast()
  const [type, setType] = useState<'all' | LessonResourceType>('all')
  const [course, setCourse] = useState('all')
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const courseName = new Map((courses.data ?? []).map((c) => [`${c.subjectId}:${c.classroomId}`, c.name]))
  const all = materials.data ?? []
  const q = query.trim().toLowerCase()
  const shown = all
    .filter((m) => type === 'all' || m.type === type)
    .filter((m) => course === 'all' || `${m.subjectId}:${m.classroomId}` === course)
    .filter((m) => !q || `${m.title} ${m.lessonTitle} ${courseName.get(`${m.subjectId}:${m.classroomId}`) ?? ''}`.toLowerCase().includes(q))

  const open = async (m: MyMaterial) => {
    try {
      const url = m.filePath ? await getLessonResourceSignedUrl(m.filePath) : m.url
      if (url && /^https:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
    } catch {
      toast('เปิดไฟล์ไม่สำเร็จ ลองอีกครั้ง', 'error')
    }
  }

  return (
    <div className="space-y-5" data-testid="student-library">
      <PageHeader icon={Library} title="คลังการเรียนรู้" description="คลิป เอกสาร สไลด์ และแหล่งเรียนรู้ที่ครูเผยแพร่ในบทเรียนของฉัน" />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาชื่อสื่อหรือบทเรียน" aria-label="ค้นหาสื่อ" className="pl-9" />
        </div>
        {(courses.data?.length ?? 0) > 1 && (
          <NativeSelect aria-label="รายวิชา" value={course} onChange={(e) => setCourse(e.target.value)} className="w-auto">
            <option value="all">ทุกรายวิชา</option>
            {courses.data!.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </NativeSelect>
        )}
        <div className="flex rounded-full border border-border p-0.5" role="radiogroup" aria-label="มุมมอง">
          <button type="button" role="radio" aria-checked={view === 'grid'} aria-label="แบบการ์ด" onClick={() => setView('grid')} className={cn('rounded-full p-1.5', view === 'grid' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}><LayoutGrid className="size-4" /></button>
          <button type="button" role="radio" aria-checked={view === 'list'} aria-label="แบบรายการ" onClick={() => setView('list')} className={cn('rounded-full p-1.5', view === 'list' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}><List className="size-4" /></button>
        </div>
      </div>
      <Chips label="ประเภทสื่อ" value={type} onChange={setType} options={[
        { key: 'all', label: 'ทั้งหมด', count: all.length },
        ...(Object.keys(TYPE) as LessonResourceType[]).map((k) => ({ key: k, label: TYPE[k].label, count: all.filter((m) => m.type === k).length })),
      ]} />

      {materials.loading ? <SkeletonRows rows={4} /> : materials.error ? <ErrorState message={materials.error} onRetry={materials.reload} /> : shown.length === 0 ? (
        <EmptyState icon={Library} title={all.length === 0 ? 'ยังไม่มีสื่อที่เผยแพร่' : 'ไม่พบสื่อตามที่ค้นหา'}>{all.length === 0 ? 'เมื่อครูเผยแพร่บทเรียนที่มีคลิปหรือเอกสาร สื่อจะรวมไว้ที่นี่' : null}</EmptyState>
      ) : (
        <ul className={view === 'grid' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card'} data-testid="library-list">
          {shown.map((m) => {
            const T = TYPE[m.type]
            return (
              <li key={m.id}>
                <button type="button" onClick={() => void open(m)} className={cn('flex w-full gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', view === 'grid' ? 'h-full flex-col rounded-2xl border border-border bg-card p-4 hover:border-primary/40' : 'items-center px-4 py-3 hover:bg-accent')} data-testid="library-item">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary" aria-hidden="true"><T.icon className="size-5" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium leading-snug">{m.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{courseName.get(`${m.subjectId}:${m.classroomId}`) ?? ''} · {m.lessonTitle}</span>
                  </span>
                  <span className={cn('flex items-center gap-2', view === 'grid' && 'mt-auto')}>
                    <Pill tone="primary">{T.label}</Pill>
                    <span className="text-xs text-muted-foreground">{thaiDate(m.createdAt)}</span>
                    <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
