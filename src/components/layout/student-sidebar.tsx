import { useState } from 'react'
import { GraduationCap, LogOut, MoreHorizontal, X } from 'lucide-react'
import { NavLink } from 'react-router-dom'

import { studentNavItems, type StudentNavItem } from '@/components/layout/student-nav-items'
import { StudentAvatar } from '@/components/layout/student-avatar'
import { cn } from '@/lib/utils'
import type { MyClassroom, MyStudentProfile } from '@/types/student-portal'

interface StudentNavProps {
  profile: MyStudentProfile | null
  classroom: MyClassroom | null
  /** unread items in the combined student feed (same count as the header bell) */
  unread: number
  onSignOut: () => void
}

function Badge({ count }: { count: number }) {
  if (count <= 0) return null
  return <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-[var(--sp-error-ink)] px-1.5 text-[11px] font-semibold leading-5 text-white" aria-label={`ยังไม่ได้อ่าน ${count} รายการ`} data-testid="nav-unread">{count > 99 ? '99+' : count}</span>
}

function NavRow({ item, unread, onNavigate }: { item: StudentNavItem; unread: number; onNavigate?: () => void }) {
  return (
    <NavLink
      to={item.to}
      onClick={onNavigate}
      className={({ isActive }) => cn(
        'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium leading-5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        isActive ? 'bg-sidebar-active font-semibold text-sidebar-active-foreground' : 'text-sidebar-foreground hover:bg-accent',
      )}
    >
      {({ isActive }) => (<>
      <item.icon className={cn('size-[18px] shrink-0', isActive ? 'text-primary' : 'text-muted-foreground')} aria-hidden="true" />
      <span className="min-w-0 truncate">{item.label}</span>
      {item.to === '/student/notifications' && <Badge count={unread} />}
      </>)}
    </NavLink>
  )
}

/** the desktop sidebar (lg and up) */
export function StudentSidebar({ profile, classroom, unread, onSignOut }: StudentNavProps) {
  const name = profile ? `${profile.firstName} ${profile.lastName}` : '-'
  return (
    <aside className="hidden w-[17rem] shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex" aria-label="เมนูนักเรียน" data-testid="student-sidebar">
      <div className="flex h-16 items-center gap-2.5 border-b border-sidebar-border px-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground" aria-hidden="true"><GraduationCap className="size-5" /></span>
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-bold tracking-tight">Class N</p>
          <p className="truncate text-xs text-muted-foreground">ระบบจัดการห้องเรียน</p>
        </div>
      </div>
      <div className="flex items-center gap-3 border-b border-sidebar-border px-5 py-4">
        <StudentAvatar avatarPath={profile?.avatarPath ?? null} firstName={profile?.firstName ?? 'นร'} />
        <div className="min-w-0 leading-snug">
          <p className="truncate text-sm font-medium" title={name}>{name}</p>
          <p className="truncate text-xs text-muted-foreground">{profile?.studentCode ? `รหัส ${profile.studentCode}` : '-'}{classroom ? ` · ${classroom.name}` : ''}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {studentNavItems.map((item) => <NavRow key={item.to} item={item} unread={unread} />)}
      </nav>
      <div className="border-t border-sidebar-border p-3">
        <button type="button" onClick={onSignOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
          <LogOut className="size-[18px] shrink-0" aria-hidden="true" />ออกจากระบบ
        </button>
      </div>
    </aside>
  )
}

/** the phone/tablet bottom bar (below lg): the four main destinations and "เพิ่มเติม" */
export function StudentBottomNav({ unread, onSignOut }: Pick<StudentNavProps, 'unread' | 'onSignOut'>) {
  const [more, setMore] = useState(false)
  const bar = studentNavItems.filter((i) => i.mobile === 'bar')
  const rest = studentNavItems.filter((i) => i.mobile === 'more')
  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-sidebar-border bg-sidebar/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="เมนูหลัก" data-testid="student-bottom-nav">
        <ul className="mx-auto grid max-w-xl grid-cols-5">
          {bar.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className={({ isActive }) => cn('flex flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium leading-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50', isActive ? 'font-semibold text-sidebar-active-foreground' : 'text-muted-foreground')}>
                {({ isActive }) => (
                  <>
                    <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', isActive && 'bg-sidebar-active')}><item.icon className="size-5" aria-hidden="true" /></span>
                    <span className="max-w-full truncate">{item.short ?? item.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className="relative flex w-full flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium leading-4 text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50" data-testid="student-more">
              <span className="flex h-7 w-12 items-center justify-center rounded-full"><MoreHorizontal className="size-5" aria-hidden="true" /></span>
              เพิ่มเติม
              {unread > 0 && <span className="absolute right-[22%] top-1.5 size-2 rounded-full bg-[var(--sp-error)]" aria-label="มีการแจ้งเตือนใหม่" />}
            </button>
          </li>
        </ul>
      </nav>
      {more && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="เมนูเพิ่มเติม" onKeyDown={(e) => e.key === 'Escape' && setMore(false)}>
          <div className="absolute inset-0 bg-black/40" onClick={() => setMore(false)} aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-border bg-card p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-xl" data-testid="student-more-sheet">
            <div className="mb-2 flex items-center justify-between px-2">
              <p className="text-sm font-semibold">เมนูเพิ่มเติม</p>
              <button type="button" onClick={() => setMore(false)} className="rounded-full p-2 text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" aria-label="ปิดเมนู" autoFocus><X className="size-4" /></button>
            </div>
            <nav className="space-y-1">
              {rest.map((item) => <NavRow key={item.to} item={item} unread={unread} onNavigate={() => setMore(false)} />)}
              <button type="button" onClick={onSignOut} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-accent">
                <LogOut className="size-[18px]" aria-hidden="true" />ออกจากระบบ
              </button>
            </nav>
          </div>
        </div>
      )}
    </>
  )
}
