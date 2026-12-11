import { ScanLine } from 'lucide-react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { activeStudioKey, studioNav } from '@/features/exam-studio/studio-nav'
import { cn } from '@/lib/utils'

/**
 * Smart Exam Studio shell: the title and the twelve-entry tool bar; each tool renders below.
 * The bar wraps on wide screens and scrolls sideways on phones, so every entry stays reachable.
 */
export function ExamStudioLayout() {
  const active = activeStudioKey(useLocation().pathname)
  return (
    <div className="space-y-5" data-testid="exam-studio">
      <header className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary-light text-primary" aria-hidden="true"><ScanLine className="size-5" /></span>
        <div className="min-w-0">
          <p className="text-xl font-semibold leading-snug text-foreground sm:text-2xl">Smart Exam Studio</p>
          <p className="text-sm leading-relaxed text-muted-foreground">ออกแบบกระดาษคำตอบ ตรวจข้อสอบ และจัดการคะแนนสอบ</p>
        </div>
      </header>
      <nav aria-label="เมนู Smart Exam Studio" className="-mx-1 overflow-x-auto px-1 pb-1" data-testid="exam-studio-nav">
        <ul className="flex gap-1.5 lg:flex-wrap">
          {studioNav.map((item) => {
            const Icon = item.icon
            const on = item.key === active
            return (
              <li key={item.key} className="shrink-0">
                <Link to={item.to} aria-current={on ? 'page' : undefined}
                  className={cn('inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-accent',
                    !item.ready && !on && 'text-muted-foreground')}>
                  <Icon className="size-4 shrink-0" aria-hidden="true" />
                  {item.label}
                  {!item.ready && <span className={cn('rounded-full px-1.5 text-[11px] leading-4', on ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground')}>เร็ว ๆ นี้</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      <Outlet />
    </div>
  )
}
