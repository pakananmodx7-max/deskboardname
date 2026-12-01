/**
 * Structured UI Actions: the ONLY way the assistant moves the interface. An action is data — a type
 * and a target from a fixed list — never code. The front end decides what a target means (a route of
 * this app), checks that the teacher may open it (the document is read with the teacher's own session,
 * under Row Level Security) and then navigates with the app's router. Nothing the assistant writes is
 * ever executed, and no address outside this list can be opened.
 *
 * Two sources produce the same actions:
 *   · the fast path (navigation.ts) — "เปิดคำสั่งวันพ่อ", "พาไปหน้าทะเบียนบุคลากร": no model call at all;
 *   · the assistant's reply — a line  <<CLASSN_ACTION {"type":"open","target":"document","documentId":"…"}>>
 *     which is taken out of the text shown and validated here like any other input.
 */

export const UI_TARGETS = ['dashboard', 'documents', 'document', 'staff_directory', 'subjects', 'students', 'reports', 'calendar', 'tasks', 'workspace', 'assistant_settings', 'settings'] as const
export type UiTarget = (typeof UI_TARGETS)[number]

export interface UiAction {
  type: 'open'
  target: UiTarget
  /** required for target "document" */
  documentId?: string
  /** shown on the button when the teacher has to choose */
  label?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Route allowlist. Adding a page of Class N to what the assistant can open = one line here. */
const ROUTES: Record<UiTarget, (action: UiAction) => string | null> = {
  dashboard: () => '/teacher/dashboard',
  documents: () => '/teacher/documents/studio',
  document: (a) => (a.documentId && UUID.test(a.documentId) ? `/teacher/documents/studio?doc=${a.documentId.toLowerCase()}` : null),
  staff_directory: () => '/teacher/documents/directory',
  subjects: () => '/teacher/subjects',
  students: () => '/teacher/students',
  reports: () => '/teacher/reports',
  calendar: () => '/teacher/workspace?tab=calendar',
  tasks: () => '/teacher/workspace?tab=tasks',
  workspace: () => '/teacher/workspace',
  assistant_settings: () => '/teacher/hermes',
  settings: () => '/teacher/settings',
}

export const TARGET_LABELS: Record<UiTarget, string> = {
  dashboard: 'หน้าหลัก', documents: 'ระบบเอกสาร', document: 'เอกสาร', staff_directory: 'ทะเบียนบุคลากร', subjects: 'รายวิชา', students: 'นักเรียน',
  reports: 'รายงาน', calendar: 'ปฏิทิน', tasks: 'งานของฉัน', workspace: 'พื้นที่ทำงาน', assistant_settings: 'ตั้งค่าผู้ช่วย', settings: 'ตั้งค่า',
}

/** The route an action opens, or null when it is not a valid action (unknown target, bad id, anything else). */
export function routeFor(action: UiAction): string | null {
  return action.type === 'open' && Object.prototype.hasOwnProperty.call(ROUTES, action.target) ? ROUTES[action.target](action) : null
}

/** Any value → a valid action, or null. Unknown keys are dropped; nothing is trusted because it came from the assistant. */
export function toAction(value: unknown): UiAction | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  if (v.type !== 'open' || typeof v.target !== 'string' || !(UI_TARGETS as readonly string[]).includes(v.target)) return null
  const action: UiAction = { type: 'open', target: v.target as UiTarget }
  if (typeof v.documentId === 'string') action.documentId = v.documentId
  if (typeof v.label === 'string' && v.label.trim()) action.label = v.label.replace(/\s+/g, ' ').trim().slice(0, 80)
  return routeFor(action) ? action : null
}

const MARKER = /<<CLASSN_ACTION\s*(\{[^<>]{0,400}\})\s*>>/g
export const MAX_ACTIONS = 6

/** The assistant's reply without its action lines, and the valid actions it carried (at most six; invalid ones are dropped). */
export function parseActions(reply: string): { text: string; actions: UiAction[] } {
  const actions: UiAction[] = []
  const text = reply
    .replace(MARKER, (_, json: string) => {
      try {
        const action = toAction(JSON.parse(json))
        if (action && actions.length < MAX_ACTIONS && !actions.some((a) => routeFor(a) === routeFor(action))) actions.push(action)
      } catch {
        // not JSON: dropped
      }
      return ''
    })
    // a malformed action line is never shown and never acted on
    .replace(/<<CLASSN_ACTION[^>]{0,400}>>/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { text, actions }
}
