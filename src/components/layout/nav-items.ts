import {
  BarChart3,
  BookOpen,
  ClipboardList,
  FileText,
  Gamepad2, ScanLine,
  LayoutDashboard,
  NotebookPen,
  School,
  Settings,
  type LucideIcon,
} from 'lucide-react'

/** Pastel tone of an entry's icon chip (decoration only; see .kc-tone-* in index.css). */
export type NavTone = 'lavender' | 'mint' | 'peach' | 'butter' | 'sky' | 'pink'

/** A single, directly-navigable sidebar destination. */
export interface NavLink {
  type: 'link'
  label: string
  to: string
  icon: LucideIcon
  tone?: NavTone
  /** Shown as a small muted tag next to the label (e.g. "เร็ว ๆ นี้" for a
   * module that isn't built yet) — never affects navigation, purely a
   * visual hint set expectations before the teacher clicks through. */
  badge?: string
  /** Extra path prefixes that also mark this link active — e.g. a
   * classroom's own page (/teacher/classrooms/:id) belongs to ภาพรวม,
   * where the classroom list now lives. */
  activePrefixes?: string[]
}

/**
 * A collapsible group of links. The group row itself is a toggle (not a
 * link): its destinations are its children, so nothing is listed twice.
 * `id` names the children list for aria-controls and remembers the
 * teacher's expand/collapse choice. Children are plain NavLinks — the
 * sidebar stays at most two levels deep.
 */
export interface NavGroup {
  type: 'group'
  id: string
  label: string
  icon: LucideIcon
  tone?: NavTone
  children: NavLink[]
}

/** A plain, non-navigable section divider (e.g. "ระบบของฉัน") — groups
 * a set of modules/entries visually without being a link itself. */
export interface NavSection {
  type: 'section'
  label: string
  entries: (NavLink | NavGroup)[]
}

export type NavEntry = NavLink | NavGroup | NavSection

/**
 * The global teacher sidebar:
 *
 *   ระบบจัดการชั้นเรียน (collapsible group)
 *     ภาพรวม → the unified dashboard (/teacher/dashboard; the old
 *       /teacher/classroom-management and /teacher/classrooms URLs
 *       redirect there — see router.tsx). A classroom's own page
 *       (/teacher/classrooms/:id) also highlights ภาพรวม.
 *     รายวิชา, งานและสื่อการสอน, รายงาน
 *   จัดการสื่อการเรียนรู้ (Learning Media Center, 0045) — its own top-level entry so a teacher
 *     finds "add a game / website" without opening the classroom group
 *   ตรวจข้อสอบ (Smart Exam Studio, 0047) — top-level; its twelve tools are inside the Studio
 *   ระบบเอกสาร, พื้นที่ทำงาน (notes/links/tasks), ตั้งค่า
 *   (Hermes Agent — approvals, connections, usage — lives under ตั้งค่า: /teacher/hermes keeps its
 *   route and is opened from ตั้งค่า, the home page card and เมนเนม; the sidebar shows ตั้งค่า active there)
 *
 * งานและสื่อการสอน opens the existing "เลือกรายวิชาก่อน" entry page.
 * Attendance has no sidebar entry of its own: it is taken in each subject's
 * เช็คชื่อ tab (รายวิชา → subject → classroom), and the old /teacher/attendance
 * URL only redirects there (see attendance-redirect-page.tsx).
 * /teacher/add-module keeps its route but is not linked here; /teacher/tasks
 * now redirects into พื้นที่ทำงาน.
 */
export const CLASSROOM_GROUP_ID = 'classroom-management'

export const navItems: NavEntry[] = [
  {
    type: 'group',
    id: CLASSROOM_GROUP_ID,
    label: 'ระบบจัดการชั้นเรียน',
    icon: School,
    tone: 'lavender',
    children: [
      { type: 'link', label: 'ภาพรวม', to: '/teacher/dashboard', icon: LayoutDashboard, tone: 'lavender', activePrefixes: ['/teacher/classrooms'] },
      { type: 'link', label: 'รายวิชา', to: '/teacher/subjects', icon: BookOpen, tone: 'peach' },
      { type: 'link', label: 'งานและสื่อการสอน', to: '/teacher/assignments', icon: ClipboardList, tone: 'mint' },
      { type: 'link', label: 'รายงาน', to: '/teacher/reports', icon: BarChart3, tone: 'sky' },
    ],
  },
  { type: 'link', label: 'จัดการสื่อการเรียนรู้', to: '/teacher/media', icon: Gamepad2, tone: 'pink' },
  { type: 'link', label: 'ตรวจข้อสอบ', to: '/teacher/exams', icon: ScanLine, tone: 'butter' },
  { type: 'link', label: 'ระบบเอกสาร', to: '/teacher/documents', icon: FileText, tone: 'sky' },
  { type: 'link', label: 'พื้นที่ทำงาน', to: '/teacher/workspace', icon: NotebookPen, tone: 'mint' },
  { type: 'link', label: 'ตั้งค่า', to: '/teacher/settings', icon: Settings, tone: 'lavender', activePrefixes: ['/teacher/hermes'] },
]

/** Every real, navigable `to` target across the whole tree, in a flat
 * list — used by the icon-only compact rail (which has no room to
 * render groups/sections, only individual link icons) and by tests
 * that need to check "is this path present anywhere". */
export function flattenNavLinks(entries: NavEntry[] = navItems): NavLink[] {
  const result: NavLink[] = []
  for (const entry of entries) {
    if (entry.type === 'link') result.push(entry)
    else if (entry.type === 'group') result.push(...entry.children)
    else result.push(...flattenNavLinks(entry.entries))
  }
  return result
}

/** True when any child of `group` is active for `pathname` (including a
 * child's activePrefixes, e.g. /teacher/classrooms/:id → ภาพรวม). */
export function isGroupActive(group: NavGroup, pathname: string): boolean {
  return group.children.some((child) => isLinkActive(child, pathname))
}

/**
 * Whether a group is shown expanded:
 *   - open when the teacher left it open (`userExpanded`), or
 *   - open whenever one of its children is the current page, unless the
 *     teacher collapsed it on this very page (`collapsedOnPath`). Moving
 *     to another child page opens it again.
 */
export function resolveGroupExpanded(input: { active: boolean; userExpanded: boolean; collapsedOnPath: string | null; pathname: string }): boolean {
  return input.userExpanded || (input.active && input.collapsedOnPath !== input.pathname)
}

/** NavLink's own exact/sub-path match, plus the link's activePrefixes. */
export function isLinkActive(link: NavLink, pathname: string): boolean {
  const matches = (to: string) => pathname === to || pathname.startsWith(`${to}/`)
  return matches(link.to) || (link.activePrefixes ?? []).some(matches)
}
