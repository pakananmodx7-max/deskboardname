import { Bell, BookOpen, CalendarCheck, ClipboardList, Gamepad2, GraduationCap, LayoutDashboard, Library, UserRound, type LucideIcon } from 'lucide-react'

export interface StudentNavItem {
  label: string
  to: string
  icon: LucideIcon
  /** on a phone: in the bottom bar, or under "เพิ่มเติม" */
  mobile: 'bar' | 'more'
}

/**
 * The student portal's own navigation (Student Portal V2) — completely separate from navItems.ts
 * (the teacher sidebar). A student account must never see any /teacher/* destination; this list
 * is the only navigation the student sidebar and bottom bar ever render.
 *
 * Desktop: all nine in the sidebar. Phone: the four most used in the bottom bar, the other five
 * (and sign-out) under "เพิ่มเติม". สื่อการเรียนรู้ (Learning Media Center, 0045) sits next to the library.
 */
export const studentNavItems: StudentNavItem[] = [
  { label: 'หน้าหลัก', to: '/student/dashboard', icon: LayoutDashboard, mobile: 'bar' },
  { label: 'ห้องเรียนของฉัน', to: '/student/subjects', icon: BookOpen, mobile: 'bar' },
  { label: 'คลังการเรียนรู้', to: '/student/library', icon: Library, mobile: 'more' },
  { label: 'สื่อการเรียนรู้', to: '/student/media', icon: Gamepad2, mobile: 'more' },
  { label: 'งานของฉัน', to: '/student/assignments', icon: ClipboardList, mobile: 'bar' },
  { label: 'ผลการเรียน', to: '/student/grades', icon: GraduationCap, mobile: 'bar' },
  { label: 'การเข้าเรียน', to: '/student/attendance', icon: CalendarCheck, mobile: 'more' },
  { label: 'การแจ้งเตือน', to: '/student/notifications', icon: Bell, mobile: 'more' },
  { label: 'โปรไฟล์', to: '/student/profile', icon: UserRound, mobile: 'more' },
]
