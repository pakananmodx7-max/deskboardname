import type { ReactNode } from 'react'
import { CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, CircleDot, ListTree } from 'lucide-react'
import { Link } from 'react-router-dom'

import { cn } from '@/lib/utils'
import type { LessonView, UnitWithLessons } from '@/services/learning-content-service'

import { LessonContent, type AssignmentRef } from './lesson-content'
import type { LessonProgress } from './model'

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

export function LessonPlayer({ view, units, progress, go, resolveAssignment, actions, banner }: {
  view: LessonView
  units: UnitWithLessons[]
  progress: Map<string, LessonProgress>
  /** where a lesson link goes: a URL (Link) or a callback (preview) */
  go: Go
  resolveAssignment: (id: string) => AssignmentRef | null
  actions?: ReactNode
  banner?: ReactNode
}) {
  const order = units.flatMap((u) => u.lessons)
  const at = order.findIndex((l) => l.id === view.lesson.id)
  const prev = at > 0 ? order[at - 1] : null
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null
  const unitNo = units.findIndex((u) => u.id === view.unit.id) + 1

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
                    <Icon className={cn('mt-0.5 size-4 shrink-0', p?.status === 'completed' ? 'text-[var(--sp-secondary)]' : 'text-muted-foreground/70')} aria-hidden />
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
      <article className="min-w-0 space-y-5">
        {banner}
        <header className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">หน่วยที่ {unitNo || '-'} · {view.unit.title}</p>
          <h1 className="break-words text-xl font-semibold leading-snug sm:text-2xl" data-testid="lesson-title">{view.lesson.title}</h1>
          {view.lesson.summary && <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{view.lesson.summary}</p>}
        </header>

        <details className="rounded-2xl border border-border bg-card lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <ListTree className="size-4 text-primary" aria-hidden />สารบัญรายวิชา<ChevronDown className="ml-auto size-4 text-muted-foreground" aria-hidden />
          </summary>
          <div className="border-t border-border p-2">{outline}</div>
        </details>

        <LessonContent blocks={view.blocks} resolveAssignment={resolveAssignment} />

        {actions && <div className="rounded-2xl border border-border bg-card p-4">{actions}</div>}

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
      </article>

      <aside className="hidden lg:block" aria-label="สารบัญรายวิชา">
        <div className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border border-border bg-card p-3">
          <p className="mb-2 flex items-center gap-2 px-2 text-sm font-semibold"><ListTree className="size-4 text-primary" aria-hidden />สารบัญรายวิชา</p>
          {outline}
        </div>
      </aside>
    </div>
  )
}
