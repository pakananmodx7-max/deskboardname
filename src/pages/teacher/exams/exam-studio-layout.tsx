import { ScanLine } from 'lucide-react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { ThemeScope } from '@/components/ui/theme-scope'
import { activeStudioKey, studioNavGroups } from '@/features/exam-studio/studio-nav'
import { useScrollEdges } from '@/hooks/use-scroll-edges'
import { cn } from '@/lib/utils'

const STUDIO_THEME = 'theme-academic'

/**
 * Smart Exam Studio shell: a compact title and the thirteen tools in four workflow groups
 * (เตรียมข้อสอบ / ตรวจ / คะแนน / วิเคราะห์และคลัง); each tool renders below. On wide screens the
 * groups wrap; on phones and tablets they form one row that scrolls sideways with a fade at the
 * edge, and the current tool is scrolled into view. The Studio wears the "RawBlock Academic" theme
 * scope (`.theme-academic`), which dialogs opened from it pick up through ThemeScope.
 */
export function ExamStudioLayout() {
  const active = activeStudioKey(useLocation().pathname)
  const navRef = useScrollEdges<HTMLElement>('a[aria-current="page"]', active)
  return (
    <ThemeScope className={STUDIO_THEME}>
      <div className={cn(STUDIO_THEME, 'space-y-4 sm:space-y-5')} data-testid="exam-studio">
        <header className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-light text-primary sm:size-11" aria-hidden="true"><ScanLine className="size-5" /></span>
          <div className="min-w-0">
            <p className="text-lg font-semibold leading-snug text-foreground sm:text-2xl">Smart Exam Studio</p>
            <p className="hidden text-sm leading-relaxed text-muted-foreground sm:block">ออกแบบกระดาษคำตอบ ตรวจข้อสอบ และจัดการคะแนนสอบ</p>
          </div>
        </header>
        <nav ref={navRef} aria-label="เมนู Smart Exam Studio" className="kc-scroll-x -mx-1 px-1 pb-1 lg:overflow-visible" data-testid="exam-studio-nav">
          <ul className="flex items-end gap-3 lg:flex-wrap lg:gap-x-4 lg:gap-y-3">
            {studioNavGroups.map((group) => (
              <li key={group.key} className="flex shrink-0 flex-col gap-1">
                <span id={`studio-group-${group.key}`} className="px-1 text-xs font-semibold leading-4 text-muted-foreground">{group.label}</span>
                <ul aria-labelledby={`studio-group-${group.key}`} className="flex gap-0.5 rounded-lg border border-border bg-card p-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon
                    const on = item.key === active
                    return (
                      <li key={item.key} className="shrink-0">
                        <Link to={item.to} aria-current={on ? 'page' : undefined}
                          className={cn('inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 lg:min-h-9',
                            on ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent',
                            !item.ready && !on && 'text-muted-foreground')}>
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          {item.label}
                          {!item.ready && <span className={cn('rounded-[var(--radius-chip)] px-1.5 text-[11px] leading-4', on ? 'bg-primary-foreground/20' : 'bg-muted text-muted-foreground')}>เร็ว ๆ นี้</span>}
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </nav>
        <Outlet />
      </div>
    </ThemeScope>
  )
}
