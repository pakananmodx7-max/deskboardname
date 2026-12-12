import { cn } from '@/lib/utils'

/**
 * A toggle chip that filters a list, with the number of matching items. Pressed state is announced
 * (aria-pressed). Used by every Studio list that filters by status, so they look and behave alike.
 */
export function FilterChip({ active, onClick, label, count, testId, disabled }: { active: boolean; onClick: () => void; label: string; count?: number; testId?: string; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} data-testid={testId} disabled={disabled}
      className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-[var(--radius-chip)] border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50',
        active ? 'border-primary bg-primary-light text-primary' : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-accent')}>
      {label}
      {count !== undefined && <span className={cn('min-w-6 rounded-[var(--radius-chip)] px-1.5 text-center text-xs font-semibold tabular-nums leading-5', active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>{count}</span>}
    </button>
  )
}
