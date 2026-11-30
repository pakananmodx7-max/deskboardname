/**
 * What the floating assistant tells Hermes about the page the teacher is on.
 *
 * Data minimisation: ids and the kind of page only — never names, scores or
 * page text. Everything here comes from the browser and is therefore
 * UNTRUSTED on the server: Hermes' tools re-check every id under the
 * teacher's own Row Level Security, so a made-up id reads nothing.
 */

export type AssistantPageType =
  | 'dashboard'
  | 'classroom'
  | 'assignment'
  | 'student'
  | 'subject'
  | 'students'
  | 'reports'
  | 'documents'
  | 'calendar'
  | 'tasks'
  | 'notes'
  | 'kanban'
  | 'workspace'
  | 'hermes'
  | 'settings'
  | 'other'

export interface AssistantPageContext {
  route: string
  pageType: AssistantPageType
  classroomId?: string
  subjectId?: string
  assignmentId?: string
  studentId?: string
  documentId?: string
  selectedDate?: string
  selectedNoteId?: string
  selectedTaskId?: string
  selectedKanbanCardId?: string
  semesterId?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const ID_KEYS = ['classroomId', 'subjectId', 'assignmentId', 'studentId', 'documentId', 'selectedNoteId', 'selectedTaskId', 'selectedKanbanCardId', 'semesterId'] as const

export const PAGE_LABELS: Record<AssistantPageType, string> = {
  dashboard: 'หน้าหลัก',
  classroom: 'ห้องเรียน',
  assignment: 'งานของนักเรียน',
  student: 'นักเรียนรายคน',
  subject: 'รายวิชา',
  students: 'นักเรียน',
  reports: 'รายงาน',
  documents: 'เอกสาร',
  calendar: 'ปฏิทิน',
  tasks: 'งานของฉัน',
  notes: 'โน้ต',
  kanban: 'กระดานงาน',
  workspace: 'พื้นที่ทำงาน',
  hermes: 'Hermes',
  settings: 'ตั้งค่า',
  other: 'Class N',
}

const WORKSPACE_TABS: Record<string, AssistantPageType> = { calendar: 'calendar', tasks: 'tasks', notes: 'notes', kanban: 'kanban' }

/** The page context that follows from the URL alone. */
export function derivePageContext(pathname: string, search = ''): AssistantPageContext {
  const parts = pathname.split('/').filter(Boolean)
  const params = new URLSearchParams(search)
  const context: AssistantPageContext = { route: pathname.slice(0, 200), pageType: 'other' }
  if (parts[0] !== 'teacher') return context
  const id = (value: string | undefined | null) => (value && UUID.test(value) ? value : undefined)

  switch (parts[1]) {
    case 'dashboard':
      context.pageType = 'dashboard'
      break
    case 'classrooms':
      context.pageType = id(parts[2]) ? 'classroom' : 'dashboard'
      context.classroomId = id(parts[2])
      break
    case 'subjects':
      context.pageType = 'subject'
      context.subjectId = id(parts[2])
      if (parts[3] === 'classrooms' && id(parts[4])) {
        context.pageType = 'classroom'
        context.classroomId = id(parts[4])
        if (parts[5] === 'assignments' && id(parts[6])) {
          context.pageType = 'assignment'
          context.assignmentId = id(parts[6])
        } else if (parts[5] === 'students' && id(parts[6])) {
          context.pageType = 'student'
          context.studentId = id(parts[6])
        }
      }
      break
    case 'students':
      context.pageType = 'students'
      break
    case 'reports':
      context.pageType = 'reports'
      break
    case 'documents':
      context.pageType = 'documents'
      context.documentId = id(params.get('doc')) ?? id(params.get('id'))
      break
    case 'workspace': {
      context.pageType = WORKSPACE_TABS[params.get('tab') ?? ''] ?? 'workspace'
      const date = params.get('date')
      if (date && DATE.test(date)) context.selectedDate = date
      context.selectedNoteId = id(params.get('note'))
      context.selectedTaskId = id(params.get('task'))
      break
    }
    case 'hermes':
      context.pageType = 'hermes'
      break
    case 'settings':
      context.pageType = 'settings'
      break
  }
  // an id that was not well-formed is simply absent — never sent as an empty field
  for (const key of Object.keys(context) as (keyof AssistantPageContext)[]) if (context[key] === undefined) delete context[key]
  return context
}

/** Adds what a page published about its own selection; anything that is not a known, well-formed field is dropped. */
export function mergePageContext(base: AssistantPageContext, extra: Record<string, unknown> | null | undefined): AssistantPageContext {
  const merged: AssistantPageContext = { ...base }
  if (!extra) return merged
  for (const key of ID_KEYS) {
    const value = extra[key]
    if (typeof value === 'string' && UUID.test(value)) merged[key] = value
  }
  if (typeof extra.selectedDate === 'string' && DATE.test(extra.selectedDate)) merged.selectedDate = extra.selectedDate
  return merged
}

export interface Suggestion {
  label: string
  /** the text put in the box */
  text: string
  /** false = the teacher still has to add details before sending */
  send: boolean
}

const ask = (label: string): Suggestion => ({ label, text: label, send: true })
const start = (label: string, text: string): Suggestion => ({ label, text, send: false })

const GENERAL: Suggestion[] = [ask('วันนี้มีงานอะไร'), ask('ฉันมีห้องเรียนกี่ห้อง'), ask('งานไหนที่ฉันยังทำไม่เสร็จ')]
const WORKSPACE: Suggestion[] = [start('สร้างงานใหม่', 'เพิ่มงาน '), start('เพิ่มโน้ต', 'จดโน้ตว่า '), ask('สรุป Kanban')]

/** Only things the tools behind Hermes can really do today. */
export function suggestionsFor(pageType: AssistantPageType): Suggestion[] {
  switch (pageType) {
    case 'calendar':
      return [ask('วันนี้มีงานอะไร'), start('เพิ่มนัดหมาย', 'เพิ่มนัดหมาย '), ask('สรุปตารางงานสัปดาห์นี้')]
    case 'classroom':
    case 'assignment':
      return [ask('สรุปห้องเรียนนี้'), ask('ห้องนี้ใครยังไม่ส่งงาน'), ask('ตรวจสอบการเข้าเรียนของห้องนี้')]
    case 'documents':
      // work on the document that is open; a plain change of year or date is done by code, not by the model
      return [ask('สรุปเอกสารนี้'), ask('ตรวจความครบถ้วนของเอกสารนี้'), start('ใช้เอกสารนี้ทำฉบับใหม่', 'ใช้เอกสารนี้ทำฉบับปี '), start('ปรับภาษาราชการ', 'ปรับภาษาของส่วน ')]
    case 'tasks':
    case 'notes':
    case 'kanban':
    case 'workspace':
      return WORKSPACE
    default:
      return GENERAL
  }
}
