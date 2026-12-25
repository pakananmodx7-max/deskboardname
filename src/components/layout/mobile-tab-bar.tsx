import { LayoutGrid } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'

import { flattenNavLinks, isLinkActive, type NavLink, type NavTone } from '@/components/layout/nav-items'
import { cn } from '@/lib/utils'

/** The four destinations a teacher opens most from a phone; the rest stay one tap away in เมนู. */
export const MOBILE_TAB_PATHS = ['/teacher/dashboard', '/teacher/subjects', '/teacher/assignments', '/teacher/exams'] as const

/** Short labels that fit five tabs across a 360 px screen. */
const SHORT_LABEL: Record<string, string> = {
  '/teacher/dashboard': 'ภาพรวม',
  '/teacher/subjects': 'รายวิชา',
  '/teacher/assignments': 'งาน',
  '/teacher/exams': 'ข้อสอบ',
}

function TabIcon({ item, active }: { item: NavLink; active: boolean }) {
  const tone: NavTone = item.tone ?? 'lavender'
  return (
    <span
      className={cn(
        `kc-tone-${tone} flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-200`,
        active ? 'kc-tone-chip' : 'text-muted-foreground',
      )}
    >
      <item.icon className="size-5" />
    </span>
  )
}

/**
 * Phone-only bottom navigation (below md): four main destinations plus เมนู,
 * which opens the existing drawer with every other page. Navigation only —
 * the same routes and active rules as the sidebar (nav-items.ts).
 */
export function MobileTabBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { pathname } = useLocation()
  const links = flattenNavLinks()
  const tabs = MOBILE_TAB_PATHS.map((path) => links.find((l) => l.to === path)).filter((l): l is NavLink => Boolean(l))

  return (
    <nav
      aria-label="เมนูลัด"
      className="kc-tab-bar fixed inset-x-0 bottom-0 z-30 border-t border-sidebar-border bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5 px-1 pt-1.5 pb-1">
        {tabs.map((item) => {
          const active = isLinkActive(item, pathname)
          return (
            <li key={item.to}>
              <Link
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex flex-col items-center gap-0.5 rounded-2xl py-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                  active ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                <TabIcon item={item} active={active} />
                <span className="truncate">{SHORT_LABEL[item.to] ?? item.label}</span>
              </Link>
            </li>
          )
        })}
        <li>
          <button
            type="button"
            onClick={onOpenMenu}
            className="flex w-full flex-col items-center gap-0.5 rounded-2xl py-1 text-[11px] font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          >
            <span className="flex h-8 w-12 items-center justify-center rounded-full">
              <LayoutGrid className="size-5" />
            </span>
            <span>เมนู</span>
          </button>
        </li>
      </ul>
    </nav>
  )
}
