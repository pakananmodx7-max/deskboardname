import { useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Lock, OctagonAlert, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

export type NoticeTone = 'info' | 'private' | 'warning' | 'danger' | 'success'

const TONE: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: 'border-info/30 border-l-info bg-info/5', icon: 'text-info', Icon: Info },
  private: { box: 'border-primary/25 border-l-primary bg-primary/5', icon: 'text-primary', Icon: Lock },
  warning: { box: 'border-warning/40 border-l-warning bg-warning/10', icon: 'text-[color-mix(in_oklab,var(--warning)_65%,black)] dark:text-warning', Icon: AlertTriangle },
  danger: { box: 'border-destructive/35 border-l-destructive bg-destructive/5', icon: 'text-destructive', Icon: OctagonAlert },
  success: { box: 'border-success/35 border-l-success bg-success/5', icon: 'text-success', Icon: CheckCircle2 },
}

/**
 * One notice block: a tinted panel with a strong left edge in the status colour, an icon and the
 * text. `compact` keeps long explanatory text to two lines below 1024 px with an "อ่านเพิ่ม" toggle;
 * the full text is always in the page (screen readers and screens from 1024 px get all of it). Notices that
 * block an action should not be compact.
 */
export function Notice({ tone = 'info', icon, title, children, compact = false, testId, alert = false, className }: {
  tone?: NoticeTone; icon?: LucideIcon; title?: ReactNode; children?: ReactNode; compact?: boolean; testId?: string; alert?: boolean; className?: string
}) {
  const [open, setOpen] = useState(false)
  const t = TONE[tone]
  const Icon = icon ?? t.Icon
  return (
    <div role={alert ? 'alert' : undefined} data-testid={testId}
      className={cn('flex items-start gap-2.5 rounded-lg border border-l-[length:var(--border-width-strong)] p-3 text-sm leading-relaxed', t.box, className)}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', t.icon)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium text-foreground">{title}</p>}
        {children && <div className={cn(compact && !open && 'line-clamp-2 lg:line-clamp-none')}>{children}</div>}
        {compact && (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
            className="mt-1 rounded-sm text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 lg:hidden">
            {open ? 'ย่อ' : 'อ่านเพิ่ม'}
          </button>
        )}
      </div>
    </div>
  )
}
