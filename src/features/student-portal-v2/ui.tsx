import type { ReactNode } from 'react'
import { AlertCircle, ChevronRight, Inbox, RotateCw, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * The building blocks every Student Portal V2 page uses — one look across the portal, on the app's
 * own tokens (the portal palette is applied by `.student-portal` on the shell). Text never
 * overlaps: long titles wrap (or truncate with the full text in `title`), Thai gets room for its
 * upper and lower marks.
 */

export function PageHeader({ title, description, icon: Icon, actions }: { title: string; description?: string; icon?: LucideIcon; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-start gap-3">
      {Icon && (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-light text-primary" aria-hidden="true">
          <Icon className="size-5" />
        </span>
      )}
      <div className="min-w-[min(100%,14rem)] flex-1">
        <h1 className="text-xl font-semibold leading-snug text-foreground sm:text-2xl">{title}</h1>
        {description && <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export type Tone = 'primary' | 'secondary' | 'blue' | 'warning' | 'error' | 'muted'
const TONE: Record<Tone, string> = {
  primary: 'bg-primary-light text-primary',
  secondary: 'bg-[color-mix(in_oklab,var(--sp-secondary)_14%,transparent)] text-[var(--sp-secondary-ink)]',
  blue: 'bg-[color-mix(in_oklab,var(--sp-blue)_14%,transparent)] text-[var(--sp-blue-ink)]',
  warning: 'bg-[color-mix(in_oklab,var(--sp-warning)_18%,transparent)] text-[color-mix(in_oklab,var(--sp-warning)_70%,black)] dark:text-[var(--sp-warning)]',
  error: 'bg-[color-mix(in_oklab,var(--sp-error)_14%,transparent)] text-[var(--sp-error-ink)]',
  muted: 'bg-muted text-muted-foreground',
}
export const toneClass = (tone: Tone) => TONE[tone]

/** one figure with what it means — `basis` says how it was counted, so a number never stands alone */
export function StatCard({ icon: Icon, label, value, sub, basis, tone = 'primary', to, testId }: {
  icon: LucideIcon; label: string; value: ReactNode; sub?: ReactNode; basis?: string; tone?: Tone; to?: string; testId?: string
}) {
  const body = (
    <div className="flex h-full flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-soft transition-colors" data-testid={testId}>
      <div className="flex items-center gap-2">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', TONE[tone])} aria-hidden="true"><Icon className="size-[18px]" /></span>
        <span className="kc-label min-w-0 text-sm font-medium leading-snug text-muted-foreground">{label}</span>
      </div>
      <div className="text-2xl font-semibold leading-tight tabular-nums text-foreground">{value}</div>
      {sub && <div className="text-xs leading-relaxed text-muted-foreground">{sub}</div>}
      {basis && <p className="mt-auto border-t border-border pt-2 text-[11px] leading-relaxed text-muted-foreground">{basis}</p>}
    </div>
  )
  return to ? <Link to={to} className="block rounded-2xl outline-none ring-ring/40 hover:[&>div]:border-primary/40 focus-visible:ring-2">{body}</Link> : body
}

export function Section({ title, icon: Icon, action, children, className, testId }: { title: string; icon?: LucideIcon; action?: { label: string; to: string }; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section className={cn('rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5', className)} aria-label={title} data-testid={testId}>
      <div className="mb-3 flex items-center gap-2">
        {Icon && <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />}
        <h2 className="min-w-0 flex-1 text-base font-semibold leading-snug">{title}</h2>
        {action && (
          <Link to={action.to} className="inline-flex shrink-0 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
            {action.label}<ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

export function ProgressBar({ value, tone = 'primary', label, className }: { value: number | null; tone?: Tone; label: string; className?: string }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value))
  const color = tone === 'primary' ? 'bg-primary' : tone === 'secondary' ? 'bg-[var(--sp-secondary)]' : tone === 'blue' ? 'bg-[var(--sp-blue)]' : tone === 'warning' ? 'bg-[var(--sp-warning)]' : tone === 'error' ? 'bg-[var(--sp-error)]' : 'bg-muted-foreground'
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === null ? undefined : Math.round(v)}>
      <div className={cn('h-full rounded-full transition-[width]', color)} style={{ width: `${v}%` }} />
    </div>
  )
}

export function EmptyState({ icon: Icon = Inbox, title, children, testId }: { icon?: LucideIcon; title: string; children?: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center" data-testid={testId ?? 'empty-state'}>
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Icon className="size-5" /></span>
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="max-w-md text-xs leading-relaxed text-muted-foreground">{children}</div>}
    </div>
  )
}

/**
 * A load failure. Every caller shows this when READING data failed, so it can say truthfully that
 * nothing was saved or changed. `what` names the data ("ผลสอบ", "คะแนน") so the title says which part
 * failed; `message` stays the existing Thai, already-sanitised reason (no internal detail).
 */
export function ErrorState({ message, onRetry, what }: { message: string; onRetry?: () => void; what?: string }) {
  const title = what ? `โหลด${what}ไม่สำเร็จ` : 'โหลดข้อมูลไม่สำเร็จ'
  const detail = message.trim() === title ? null : message
  return (
    <div role="alert" className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border border-destructive/30 border-l-[length:var(--border-width-strong)] border-l-destructive bg-destructive/5 px-3 py-3 text-sm sm:px-4" data-testid="error-state">
      <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-semibold text-destructive">{title}</p>
        {detail && <p className="text-foreground">{detail}</p>}
        <p className="text-xs text-muted-foreground">ยังไม่มีข้อมูลใดถูกบันทึกหรือเปลี่ยนแปลง ลองอีกครั้งได้อย่างปลอดภัย</p>
      </div>
      {onRetry && <Button type="button" size="sm" variant="outline" onClick={onRetry} className="max-sm:w-full"><RotateCw />ลองอีกครั้ง</Button>}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-muted', className)} aria-hidden="true" />
}

export function SkeletonRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="กำลังโหลด">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-14" />)}
    </div>
  )
}

export function Pill({ tone = 'muted', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex shrink-0 items-center rounded-[var(--radius-chip)] px-2 py-0.5 text-xs font-medium leading-5', TONE[tone], className)}>{children}</span>
}

/** a filter chip group — keyboard reachable, the chosen one announced */
export function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: { key: T; label: string; count?: number }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.key} type="button" role="radio" aria-checked={value === o.key} onClick={() => onChange(o.key)}
          className={cn('rounded-[var(--radius-chip)] border px-3 py-1.5 text-sm font-medium leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
            value === o.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-accent hover:text-foreground')}>
          {o.label}{o.count !== undefined && <span className="ml-1 tabular-nums opacity-80">({o.count})</span>}
        </button>
      ))}
    </div>
  )
}
