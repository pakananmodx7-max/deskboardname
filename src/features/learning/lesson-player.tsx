import { useEffect, useState, type ReactNode } from 'react'
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleDot, ClipboardList, FileText, ListTree } from 'lucide-react'
import { Link } from 'react-router-dom'

import { cn } from '@/lib/utils'
import { getLearningFileUrl, type LessonView, type UnitWithLessons } from '@/services/learning-content-service'

import { LessonContent, type AssignmentRef } from './lesson-content'
import { BLOCK_LABEL, progressSummary, type LessonProgress } from './model'

/**
 * The lesson page layout, shared by the student's lesson page and the teacher's preview.
 * Desktop: content on the left, the course outline on the right. Phone: content first, the outline
 * folds under a button. Previous / next follow the teacher's order across units.
 */
type Go = { href: (lessonId: string) => string } | { onSelect: (lessonId: string) => void }

function GoLink({ go, id, className, children, label }: { go: Go; id: string; className?: string; children: ReactNode; label?: string }) {
  return 'href' in go
    ? <Link to={go.href(id)} className={className} aria-label={label}>{children}</Link>
    : <button type="button" onClick={() => go.onSelect(id)} className={cn('text-left', className)} aria-label={label}>{children}</button>
}

export interface PlayerCourse {
  /** subject name and code, e.g. "คณิตศาสตร์พื้นฐาน" + "ค22102" */
  title: string
  code?: string | null
  /** link back to the course (student) — omitted in the teacher preview */
  href?: string
  /** breadcrumb root ("ห้องเรียนของฉัน") */
  rootHref?: string
}

/** Signed URL of the unit's cover (ภาพปก), or null while loading, when there is none, or when it cannot be read. */
function useUnitCover(coverPath: string | null): string | null {
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null)
  useEffect(() => {
    if (!coverPath) return
    let live = true
    getLearningFileUrl(coverPath).then((url) => live && setLoaded({ path: coverPath, url }), () => live && setLoaded({ path: coverPath, url: null }))
    return () => { live = false }
  }, [coverPath])
  return coverPath && loaded?.path === coverPath ? loaded.url : null
}

export function LessonPlayer({ view, units, progress, go, resolveAssignment, actions, banner, course, mobileBar }: {
  view: LessonView
  units: UnitWithLessons[]
  progress: Map<string, LessonProgress>
  /** where a lesson link goes: a URL (Link) or a callback (preview) */
  go: Go
  resolveAssignment: (id: string) => AssignmentRef | null
  actions?: ReactNode
  banner?: ReactNode
  course?: PlayerCourse
  /** a compact action shown in the phone's sticky lesson bar (e.g. the completion button) */
  mobileBar?: ReactNode
}) {
  const order = units.flatMap((u) => u.lessons)
  const cover = useUnitCover(view.unit.coverPath)
  const [coverFailed, setCoverFailed] = useState<string | null>(null)
  const showCover = cover !== null && coverFailed !== cover
  const at = order.findIndex((l) => l.id === view.lesson.id)
  const prev = at > 0 ? order[at - 1] : null
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null
  const unitNo = units.findIndex((u) => u.id === view.unit.id) + 1
  const sum = progressSummary(order.map((l) => l.id), progress)
  const files = view.blocks.filter((b) => b.kind === 'pdf' || b.kind === 'document' || b.kind === 'presentation' || b.kind === 'image' || b.kind === 'link')
  const work = view.blocks.filter((b) => b.kind === 'assignment')
  const jump = (id: string) => document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const extras = (files.length > 0 || work.length > 0) && (
    <div className="space-y-4 text-sm" data-testid="lesson-extras">
      {files.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-2 px-2 font-semibold"><FileText className="size-4 text-primary" aria-hidden />เอกสารประกอบ</p>
          <ul>{files.map((b) => <li key={b.id}><button type="button" onClick={() => jump(b.id)} className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"><span className="block break-words leading-snug">{b.title || b.fileName || BLOCK_LABEL[b.kind]}</span><span className="text-xs text-muted-foreground">{BLOCK_LABEL[b.kind]}</span></button></li>)}</ul>
        </div>
      )}
      {work.length > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-2 px-2 font-semibold"><ClipboardList className="size-4 text-primary" aria-hidden />งานที่เกี่ยวข้อง</p>
          <ul>{work.map((b) => {
            const ref = b.assignmentId ? resolveAssignment(b.assignmentId) : null
            return <li key={b.id}>{ref?.href
              ? <Link to={ref.href} className="block rounded-lg px-2 py-1.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"><span className="block break-words leading-snug">{ref.title}</span>{ref.sub && <span className="text-xs text-muted-foreground">{ref.sub}</span>}</Link>
              : <span className="block px-2 py-1.5 text-muted-foreground">{b.title || 'งานที่ไม่ได้มอบหมายให้ห้องนี้'}</span>}</li>
          })}</ul>
        </div>
      )}
    </div>
  )

    const outline = (
    <ol className="space-y-3 text-sm">
      {units.map((u, i) => (
        <li key={u.id}>
          <p className="mb-1 px-2 text-xs font-semibold text-muted-foreground">หน่วยที่ {i + 1} {u.title}</p>
          <ol>
            {u.lessons.map((l) => {
              const p = progress.get(l.id)
              const Icon = p?.status === 'completed' ? CheckCircle2 : p ? CircleDot : Circle
              const current = l.id === view.lesson.id
              return (
                <li key={l.id}>
                  <GoLink go={go} id={l.id} className={cn('flex w-full items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50', current && 'bg-primary-light font-medium text-primary')}>
                    <Icon className={cn('mt-0.5 size-4 shrink-0', p?.status === 'completed' ? 'text-[var(--sp-secondary-ink)]' : 'text-muted-foreground/70')} aria-hidden />
                    <span className="min-w-0 break-words leading-snug">{l.title}</span>
                  </GoLink>
                </li>
              )
            })}
          </ol>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]" data-testid="lesson-player">
      <article className="min-w-0 space-y-5 pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0">
        {banner}
        {course && (
          <nav aria-label="ตำแหน่งของหน้า" className="text-xs text-muted-foreground" data-testid="lesson-breadcrumb">
            <ol className="flex flex-wrap items-center gap-1">
              {course.rootHref && <li className="flex items-center gap-1"><Link to={course.rootHref} className="hover:text-foreground hover:underline">ห้องเรียนของฉัน</Link><ChevronRight className="size-3" aria-hidden /></li>}
              <li className="flex min-w-0 items-center gap-1">{course.href ? <Link to={course.href} className="break-words hover:text-foreground hover:underline">{course.title}</Link> : <span className="break-words">{course.title}</span>}<ChevronRight className="size-3 shrink-0" aria-hidden /></li>
              <li className="break-words">หน่วยที่ {unitNo || '-'}</li>
            </ol>
          </nav>
        )}
        {course && order.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-card px-4 py-3" data-testid="lesson-course-progress">
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold leading-snug">{course.title}{course.code && <span className="ml-2 text-xs font-normal text-muted-foreground">{course.code}</span>}</p>
              <p className="text-xs text-muted-foreground">เรียนจบ {sum.done} จาก {sum.total} บทเรียน (นักเรียนทำเครื่องหมายเอง)</p>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted sm:w-40" role="progressbar" aria-label="ความก้าวหน้ารายวิชา" aria-valuemin={0} aria-valuemax={100} aria-valuenow={sum.percent ?? 0}>
              <div className="h-full rounded-full bg-[var(--sp-secondary,var(--primary))] [.student-portal_&]:bg-primary" style={{ width: `${sum.percent ?? 0}%` }} />
            </div>
          </div>
        )}
        <header className="flex items-start gap-3 sm:gap-4">
          {showCover && (
            <img
              src={cover}
              alt={`ภาพปกหน่วยที่ ${unitNo || '-'}`}
              onError={() => setCoverFailed(cover)}
              className="aspect-[2/1] w-28 shrink-0 rounded-xl border border-border bg-muted object-cover sm:w-44"
              data-testid="lesson-unit-cover"
            />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">หน่วยที่ {unitNo || '-'} · {view.unit.title}</p>
            <h1 className="break-words text-xl font-semibold leading-snug sm:text-2xl" data-testid="lesson-title">{view.lesson.title}</h1>
            {view.lesson.summary && <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{view.lesson.summary}</p>}
          </div>
        </header>

        <details className="rounded-2xl border border-border bg-card lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ListTree className="size-4 text-primary" aria-hidden />สารบัญรายวิชา<ChevronDown className="ml-auto size-4 text-muted-foreground" aria-hidden />
          </summary>
          <div className="border-t border-border p-2">{outline}</div>
        </details>

        <LessonContent blocks={view.blocks} resolveAssignment={resolveAssignment} />

        {actions && <div className="rounded-2xl border border-border bg-card p-4">{actions}</div>}
        {extras && <div className="rounded-2xl border border-border bg-card p-2 lg:hidden">{extras}</div>}

        <nav className="flex flex-wrap items-stretch gap-3" aria-label="บทเรียนก่อนหน้าและถัดไป">
          {prev ? (
            <GoLink go={go} id={prev.id} label={`บทเรียนก่อนหน้า: ${prev.title}`} className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border bg-card p-3 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <ChevronLeft className="size-5 shrink-0" aria-hidden /><span className="min-w-0"><span className="block text-xs text-muted-foreground">ก่อนหน้า</span><span className="block break-words text-sm font-medium">{prev.title}</span></span>
            </GoLink>
          ) : <span className="flex-1" />}
          {next ? (
            <GoLink go={go} id={next.id} label={`บทเรียนถัดไป: ${next.title}`} className="flex min-w-0 flex-1 items-center justify-end gap-2 rounded-2xl border border-border bg-card p-3 text-right hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
              <span className="min-w-0"><span className="block text-xs text-muted-foreground">ถัดไป</span><span className="block break-words text-sm font-medium">{next.title}</span></span><ChevronRight className="size-5 shrink-0" aria-hidden />
            </GoLink>
          ) : <span className="flex-1" />}
        </nav>
        {(prev || next || mobileBar) && (
          <div className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 rounded-2xl border border-border bg-card/95 p-2 shadow-lg backdrop-blur lg:hidden" data-testid="lesson-mobile-bar">
            {prev ? <GoLink go={go} id={prev.id} label={`บทเรียนก่อนหน้า: ${prev.title}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"><ChevronLeft className="size-5" aria-hidden /></GoLink> : <span className="size-11 shrink-0" />}
            <div className="flex min-w-0 flex-1 justify-center">{mobileBar}</div>
            {next ? <GoLink go={go} id={next.id} label={`บทเรียนถัดไป: ${next.title}`} className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"><ChevronRight className="size-5" aria-hidden /></GoLink> : <span className="size-11 shrink-0" />}
          </div>
        )}
      </article>

      <aside className="hidden lg:block" aria-label="สารบัญรายวิชา">
        <div className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-border bg-card p-3">
          <p className="mb-2 flex items-center gap-2 px-2 text-sm font-semibold"><ListTree className="size-4 text-primary" aria-hidden />สารบัญรายวิชา</p>
          {outline}
          {extras && <div className="mt-4 border-t border-border pt-3">{extras}</div>}
        </div>
      </aside>
    </div>
  )
}
