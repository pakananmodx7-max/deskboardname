import { useState } from 'react'
import { CheckCircle2, ChevronDown, Circle, CircleDot, Layers, PlayCircle, Target } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Pill, ProgressBar, type Tone } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import type { UnitWithLessons } from '@/services/learning-content-service'

import { progressSummary, UNIT_STATE_LABEL, type LessonProgress, type UnitState } from './model'

const STATE_TONE: Record<UnitState, Tone> = { not_started: 'muted', in_progress: 'blue', completed: 'secondary' }

/**
 * รายวิชา › หน่วยการเรียนรู้ › บทเรียน — an accordion of units, each with its description, objectives,
 * lesson and material counts, progress and state. Used by the student's course page and the
 * teacher's preview (with an empty progress map and no links that record anything).
 */
export function Curriculum({ units, progress, blockCounts, lessonHref, openFirst = true }: {
  units: UnitWithLessons[]
  progress: Map<string, LessonProgress>
  blockCounts: Map<string, number>
  lessonHref: (lessonId: string) => string
  openFirst?: boolean
}) {
  const firstOpen = units.find((u) => progressSummary(u.lessons.map((l) => l.id), progress).state !== 'completed')?.id ?? units[0]?.id
  const [open, setOpen] = useState<Set<string>>(() => new Set(openFirst && firstOpen ? [firstOpen] : []))
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <ol className="space-y-3" data-testid="curriculum">
      {units.map((u, i) => {
        const sum = progressSummary(u.lessons.map((l) => l.id), progress)
        const materials = u.lessons.reduce((n, l) => n + (blockCounts.get(l.id) ?? 0), 0)
        const isOpen = open.has(u.id)
        const panelId = `unit-panel-${u.id}`
        return (
          <li key={u.id} className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="curriculum-unit">
            <button type="button" onClick={() => toggle(u.id)} aria-expanded={isOpen} aria-controls={panelId}
              className="flex w-full items-start gap-3 p-4 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-light text-sm font-semibold text-primary">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">หน่วยการเรียนรู้ที่ {i + 1}</span>
                <span className="block break-words font-semibold leading-snug">{u.title}</span>
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>{u.lessons.length} บทเรียน</span>
                  <span>{materials} สื่อ</span>
                  <span className="tabular-nums">เรียนจบ {sum.done}/{sum.total}</span>
                </span>
                <ProgressBar className="mt-2 max-w-xs [.student-portal_&]:[&>div]:bg-primary" value={sum.percent} tone="secondary" label={`ความก้าวหน้าหน่วยที่ ${i + 1}`} />
              </span>
              <Pill tone={STATE_TONE[sum.state]}>{UNIT_STATE_LABEL[sum.state]}</Pill>
              <ChevronDown className={cn('mt-1 size-5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-180')} aria-hidden />
            </button>
            {isOpen && (
              <div id={panelId} className="border-t border-border px-4 pb-4 pt-3">
                {u.description && <p className="mb-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{u.description}</p>}
                {u.objectives.length > 0 && (
                  <div className="mb-3 rounded-xl bg-muted/50 p-3">
                    <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-foreground"><Target className="size-3.5" aria-hidden />จุดประสงค์การเรียนรู้</p>
                    <ul className="list-disc space-y-0.5 pl-5 text-sm leading-relaxed text-muted-foreground">{u.objectives.map((o, j) => <li key={j}>{o}</li>)}</ul>
                  </div>
                )}
                {u.lessons.length === 0 ? (
                  <p className="text-sm text-muted-foreground">หน่วยนี้ยังไม่มีบทเรียนที่เผยแพร่</p>
                ) : (
                  <ol className="divide-y divide-border rounded-xl border border-border">
                    {u.lessons.map((l, j) => {
                      const p = progress.get(l.id)
                      const Icon = p?.status === 'completed' ? CheckCircle2 : p ? CircleDot : Circle
                      return (
                        <li key={l.id}>
                          <Link to={lessonHref(l.id)} className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50" data-testid="curriculum-lesson">
                            <Icon className={cn('size-5 shrink-0', p?.status === 'completed' ? 'text-[var(--sp-secondary-ink)]' : p ? 'text-[var(--sp-blue-ink)]' : 'text-muted-foreground/60')} aria-label={p?.status === 'completed' ? 'เรียนจบแล้ว' : p ? 'กำลังเรียน' : 'ยังไม่เริ่ม'} />
                            <span className="min-w-0 flex-1">
                              <span className="block break-words text-sm font-medium leading-snug">บทที่ {j + 1} {l.title}</span>
                              <span className="block text-xs text-muted-foreground">{blockCounts.get(l.id) ?? 0} สื่อ</span>
                            </span>
                            <PlayCircle className="size-5 shrink-0 text-primary" aria-hidden />
                          </Link>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function CurriculumEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-10 text-center" data-testid="curriculum-empty">
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden><Layers className="size-5" /></span>
      <p className="text-sm font-medium">คุณครูยังไม่ได้เผยแพร่บทเรียนในรายวิชานี้</p>
    </div>
  )
}
