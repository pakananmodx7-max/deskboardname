import { BarChart3, ClipboardCheck, ClipboardList, ScanLine, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'

import { SquiggleUnderline } from '@/components/brand/doodles'

interface QuickAction {
  label: string
  hint: string
  to: string
  icon: LucideIcon
  tone: 'mint' | 'peach' | 'butter' | 'sky'
}

/** Shortcuts to existing pages only (no new behaviour). /teacher/attendance
 * already forwards to the subject's เช็คชื่อ tab (attendance-redirect-page). */
export const QUICK_ACTIONS: QuickAction[] = [
  { label: 'เช็คชื่อ', hint: 'บันทึกการมาเรียนวันนี้', to: '/teacher/attendance', icon: ClipboardCheck, tone: 'mint' },
  { label: 'สั่งงาน', hint: 'งานและสื่อการสอน', to: '/teacher/assignments', icon: ClipboardList, tone: 'peach' },
  { label: 'ตรวจข้อสอบ', hint: 'สแกนและให้คะแนน', to: '/teacher/exams', icon: ScanLine, tone: 'butter' },
  { label: 'รายงาน', hint: 'สรุปและพิมพ์รายงาน', to: '/teacher/reports', icon: BarChart3, tone: 'sky' },
]

/** "เริ่มงานด่วน": four pastel tiles under the greeting. */
export function QuickStart() {
  return (
    <section aria-labelledby="quick-start-title">
      <div className="mb-2.5 px-1">
        <h2 id="quick-start-title" className="text-lg font-bold text-foreground">
          เริ่มงานด่วน
        </h2>
        <SquiggleUnderline tone="peach" className="-mt-0.5 w-20" />
      </div>
      <ul className="grid grid-cols-4 gap-2.5 sm:gap-4">
        {QUICK_ACTIONS.map((action) => (
          <li key={action.to}>
            <Link
              to={action.to}
              className={`kc-tone-${action.tone} kc-tone-card kc-lift flex h-full flex-col items-center gap-2 rounded-[1.5rem] border bg-card px-1.5 py-3 text-center shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 sm:flex-row sm:gap-3.5 sm:px-4 sm:py-4 sm:text-left`}
            >
              <span className="kc-tone-chip kc-blob flex size-12 shrink-0 items-center justify-center sm:size-14">
                <action.icon className="size-6 sm:size-7" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground sm:text-base">{action.label}</span>
                <span className="hidden truncate text-xs text-muted-foreground sm:block">{action.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
