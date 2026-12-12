import { Check } from 'lucide-react'

import { useScrollEdges } from '@/hooks/use-scroll-edges'
import { cn } from '@/lib/utils'

export interface StepperStep { key: string; label: string; hint?: string }

/**
 * A workflow stepper for flows that really go in order. Completed steps show a check, the current
 * step is filled and marked `aria-current="step"`, upcoming steps are outlined. Steps are labels,
 * not buttons. Steps share the available width; on very narrow screens the row scrolls sideways
 * inside itself, the current step is scrolled into view and the hidden edge fades.
 */
export function Stepper({ steps, current, label, testId, className }: { steps: StepperStep[]; current: number; label: string; testId?: string; className?: string }) {
  const ref = useScrollEdges<HTMLDivElement>('[aria-current="step"]', current)
  return (
    <div ref={ref} role="group" aria-label={label} className={cn('kc-scroll-x relative', className)} data-testid={testId}>
      {/* steps share the width; below ~5.5rem per step the row scrolls inside itself (edge fades) */}
      <ol className="flex w-full items-start" style={{ minWidth: `${steps.length * 5.5}rem` }}>
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'upcoming'
          return (
            <li key={s.key} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 px-1 text-center" data-step-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              {i < steps.length - 1 && (
                <span aria-hidden="true" className={cn('absolute top-4 left-[calc(50%+1.5rem)] right-[calc(-50%+1.5rem)] h-[length:var(--border-width-strong)]', i < current ? 'bg-primary' : 'bg-border')} />
              )}
              <span className={cn('relative flex size-8 items-center justify-center rounded-full border-[length:var(--border-width-strong)] text-sm font-semibold tabular-nums',
                state === 'done' && 'border-primary bg-primary text-primary-foreground',
                state === 'current' && 'border-primary bg-primary text-primary-foreground ring-4 ring-primary/15',
                state === 'upcoming' && 'border-border bg-card text-muted-foreground')}>
                {state === 'done' ? <Check className="size-4" aria-hidden="true" /> : i + 1}
              </span>
              <span className={cn('kc-label text-xs leading-snug sm:text-sm', state === 'current' ? 'font-semibold text-foreground' : state === 'done' ? 'text-foreground' : 'text-muted-foreground')}>
                {s.label}
                <span className="sr-only">{state === 'done' ? ' (เสร็จแล้ว)' : state === 'current' ? ' (ขั้นตอนปัจจุบัน)' : ' (ยังไม่ถึง)'}</span>
              </span>
              {s.hint && <span className="text-[11px] leading-snug text-muted-foreground">{s.hint}</span>}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
