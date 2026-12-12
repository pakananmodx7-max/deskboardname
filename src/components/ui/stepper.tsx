import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'

export interface StepperStep { key: string; label: string; hint?: string }

/**
 * A workflow stepper for flows that really go in order. Completed steps show a check, the current
 * step is filled and marked `aria-current="step"`, upcoming steps are outlined. Steps are labels,
 * not buttons. On narrow screens the row scrolls sideways inside itself.
 */
export function Stepper({ steps, current, label, testId, className }: { steps: StepperStep[]; current: number; label: string; testId?: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('overflow-x-auto', className)} data-testid={testId}>
      <ol className="flex min-w-max items-start">
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'upcoming'
          return (
            <li key={s.key} className="flex items-start" data-step-state={state} aria-current={state === 'current' ? 'step' : undefined}>
              <div className="flex w-28 flex-col items-center gap-1.5 px-1 text-center sm:w-36">
                <span className={cn('flex size-8 items-center justify-center rounded-full border-[length:var(--border-width-strong)] text-sm font-semibold tabular-nums',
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
              </div>
              {i < steps.length - 1 && <span aria-hidden="true" className={cn('mt-4 h-[length:var(--border-width-strong)] w-6 shrink-0 sm:w-10', i < current ? 'bg-primary' : 'bg-border')} />}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
