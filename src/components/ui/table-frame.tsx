import { useEffect, useRef, useState, type ReactNode } from 'react'

import { cn } from '@/lib/utils'

/**
 * The frame every data table sits in: a bordered card that scrolls sideways inside itself (never
 * the page), with a soft shade at the right edge while more columns are hidden. Pair it with
 * `stickyCell` on the first column so the student's name stays in place while scrolling.
 */
export function TableFrame({ children, className, scrollClassName, label, testId }: { children: ReactNode; className?: string; scrollClassName?: string; label?: string; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 2)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    ro?.observe(el)
    return () => { el.removeEventListener('scroll', update); ro?.disconnect() }
  }, [])
  return (
    <div className={cn('relative rounded-xl border border-border bg-card shadow-soft', className)}>
      <div ref={ref} className={cn('overflow-x-auto rounded-xl', scrollClassName)} role={label ? 'region' : undefined} aria-label={label} tabIndex={label ? 0 : undefined} data-testid={testId}>
        {children}
      </div>
      {more && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-8 rounded-r-xl bg-gradient-to-l from-foreground/10 to-transparent" />}
    </div>
  )
}

/** the table head row style shared by every data table */
export const tableHeadClass = 'border-b border-border bg-muted/60 text-left text-xs font-semibold text-muted-foreground'
/** a first column that stays in place while the table scrolls sideways */
export const stickyCell = 'sticky left-0 z-[1] bg-card'
