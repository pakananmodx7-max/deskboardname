import { BookOpen, FileText, School, Users } from 'lucide-react'
import type * as React from 'react'

import type { SummaryCardValue } from '../resource'

/** Pastel tone of the card's icon chip and wash (decoration only). */
type SummaryTone = 'lavender' | 'mint' | 'peach' | 'sky'

interface SummaryCardProps {
  label: string
  tone: SummaryTone
  icon: React.ComponentType<{ className?: string }>
  /** null = still loading (shows a placeholder, never 0). */
  data: SummaryCardValue | null
  error?: boolean
}

const toneClass: Record<SummaryTone, string> = {
  lavender: 'kc-tone-lavender',
  mint: 'kc-tone-mint',
  peach: 'kc-tone-peach',
  sky: 'kc-tone-sky',
}

function SummaryCard({ label, tone, icon: Icon, data, error }: SummaryCardProps) {
  return (
    <div className={`${toneClass[tone]} kc-tone-card kc-lift relative isolate overflow-hidden rounded-[1.5rem] border bg-card p-4 shadow-soft max-sm:p-3.5 sm:p-5`}>
      {/* The card's own icon, large and faint, in the corner. */}
      <Icon aria-hidden="true" className="pointer-events-none absolute -bottom-3 -right-3 size-16 text-[var(--tone)] opacity-[0.1] max-sm:size-12" />
      <div className="relative flex items-start gap-3.5 max-sm:flex-col max-sm:gap-2.5">
        <span className="kc-tone-chip flex size-12 shrink-0 items-center justify-center rounded-2xl max-sm:size-10 sm:size-14">
          <Icon className="size-6 max-sm:size-5 sm:size-7" />
        </span>
        <div className="min-w-0 pt-0.5 max-sm:w-full max-sm:pt-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          {error ? (
            <p className="mt-1.5 text-sm text-destructive">โหลดไม่สำเร็จ</p>
          ) : data === null ? (
            <div className="mt-2 h-8 w-24 animate-pulse rounded-lg bg-muted" role="status" aria-label="กำลังโหลด" />
          ) : (
            <p className="mt-0.5 font-display text-[1.75rem] font-bold leading-tight tabular-nums text-foreground max-sm:text-2xl">{data.value ?? '-'}</p>
          )}
          {data?.hint && !error && <p className="mt-1 truncate text-xs text-muted-foreground">{data.hint}</p>}
        </div>
      </div>
    </div>
  )
}

export interface SummaryCardsProps {
  students: SummaryCardValue | null
  studentsError?: boolean
  classrooms: SummaryCardValue | null
  subjects: SummaryCardValue | null
  assignments: SummaryCardValue | null
  assignmentsError?: boolean
}

export function SummaryCards({ students, studentsError, classrooms, subjects, assignments, assignmentsError }: SummaryCardsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 max-sm:grid-cols-2 max-sm:gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <SummaryCard label="นักเรียนทั้งหมด" tone="lavender" icon={Users} data={students} error={studentsError} />
      <SummaryCard label="ห้องเรียนทั้งหมด" tone="mint" icon={School} data={classrooms} />
      <SummaryCard label="รายวิชาที่สอน" tone="peach" icon={BookOpen} data={subjects} />
      <SummaryCard label="งาน/แบบทดสอบ" tone="sky" icon={FileText} data={assignments} error={assignmentsError} />
    </div>
  )
}
