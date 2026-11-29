import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import type { JsonValue } from '../core/index.ts'

/**
 * Controls shared by the component builders (exam, lesson plan): a field
 * that saves when it loses focus — one revision per edit, not per key — and
 * a small icon button. Each builder turns a commit into a Document Command.
 */

const text = (v: JsonValue | undefined) => (v === undefined || v === null ? '' : String(v))

/** a text field that saves when it loses focus (one revision per edit, not per key) */
export function Field({ label, value, onCommit, disabled, multiline, placeholder, className, type = 'text' }: {
  label: string; value: JsonValue | undefined; onCommit: (value: string) => void; disabled: boolean; multiline?: boolean; placeholder?: string; className?: string; type?: string
}) {
  const current = text(value)
  const common = {
    'aria-label': label, placeholder, disabled, defaultValue: current,
    onBlur: (e: { target: { value: string } }) => e.target.value !== current && onCommit(e.target.value),
  }
  // keyed by the stored value: a change made elsewhere (undo, another tab) replaces what is shown
  return multiline
    ? <textarea key={current} {...common} rows={2} className={cn('min-h-[2.25rem] w-full resize-y rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-primary disabled:opacity-60', className)} />
    : <Input key={current} {...common} type={type} className={cn('h-8 text-sm', className)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

export function Icon({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return <Button type="button" variant="ghost" size="icon" className={cn('size-7 [&_svg]:size-3.5', danger && 'text-destructive')} aria-label={label} title={label} disabled={disabled} onClick={onClick}>{children}</Button>
}

