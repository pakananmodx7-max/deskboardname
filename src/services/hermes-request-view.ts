/**
 * One request Hermes proposed → what a teacher reads before deciding.
 *
 * The preview was written by the server (hermes-agent or the gateway) but is
 * still treated as DATA: every value is turned into plain text here, field
 * names become Thai labels, and bookkeeping keys (starting with "_", such
 * as the revision guard) are never shown.
 */

export type RequestStatus = 'pending' | 'executing' | 'succeeded' | 'rejected' | 'cancelled' | 'expired' | 'stale' | 'failed'
export type RequestTone = 'waiting' | 'ok' | 'muted' | 'error'

export interface RequestItem {
  title: string
  before: string | null
  after: string
  note?: string
}

export interface RequestView {
  id: string
  toolName: string
  /** the kind of action, in Thai */
  kind: string
  summary: string
  status: RequestStatus
  statusLabel: string
  tone: RequestTone
  fields: { label: string; value: string }[]
  items: RequestItem[]
  itemCount: number
  moreItems: number
  channel: string
  argsHash: string
  createdAt: string
  expiresAt: string
  errorMessage: string | null
}

type Loose = Record<string, unknown>
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export const TOOL_KINDS: Record<string, string> = {
  create_document_from_template: 'สร้างเอกสารฉบับร่างจากแม่แบบ',
  reuse_document: 'สร้างฉบับร่างจากเอกสารเดิม',
  create_calendar_event: 'เพิ่มนัดหมายในปฏิทิน',
  create_personal_task: 'สร้างงานใหม่',
  create_note: 'สร้างโน้ต',
  update_task_status: 'เปลี่ยนสถานะงาน',
  move_kanban_card: 'ย้ายการ์ดบนกระดานงาน',
  mark_submission_status: 'บันทึกสถานะการส่งงาน',
  mark_submission_status_bulk: 'บันทึกสถานะการส่งงานหลายรายการ',
  set_assignment_scores_bulk: 'บันทึกคะแนน',
  mark_attendance_bulk: 'เช็กชื่อ',
  create_assignment: 'สร้างงานให้นักเรียน',
  copy_assignment_to_classrooms: 'คัดลอกงานไปห้องอื่น',
}

const FIELD_LABELS: Record<string, string> = {
  title: 'ชื่อ',
  template: 'แม่แบบ',
  source: 'เอกสารต้นฉบับ',
  sourceStatus: 'สถานะของต้นฉบับ',
  sourceYear: 'ปีการศึกษาของต้นฉบับ',
  academicYear: 'ปีการศึกษา',
  date: 'วันที่',
  dueDate: 'วันครบกำหนด',
  due_date: 'วันครบกำหนด',
  startDate: 'วันเริ่ม',
  start_date: 'วันเริ่ม',
  startTime: 'เวลาเริ่ม',
  start_time: 'เวลาเริ่ม',
  endTime: 'เวลาสิ้นสุด',
  end_time: 'เวลาสิ้นสุด',
  timezone: 'เขตเวลา',
  description: 'รายละเอียด',
  priority: 'ความสำคัญ',
  category: 'หมวดหมู่',
  important: 'สำคัญ',
  urgent: 'เร่งด่วน',
  body: 'เนื้อหา',
  tags: 'แท็ก',
  classroom: 'ห้องเรียน',
  classrooms: 'ห้องเรียน',
  assignment: 'งาน',
  maxScore: 'คะแนนเต็ม',
  task: 'งาน',
  from: 'สถานะเดิม',
  to: 'สถานะใหม่',
}
/** per tool: another label for a field, or null to leave it out (it says nothing for that kind of request) */
const TOOL_FIELDS: Record<string, Record<string, string | null>> = {
  // hermes-agent stores an event as a dated entry with a time label
  create_calendar_event: { dueDate: 'วันที่', timeLabel: 'เวลา', priority: null, category: null, startDate: null },
}
const VALUE_LABELS: Record<string, string> = {
  high: 'สูง',
  medium: 'ปานกลาง',
  low: 'ต่ำ',
  not_submitted: 'ยังไม่ส่ง',
  submitted: 'ส่งแล้ว',
  late: 'ส่งช้า',
  missing: 'ขาดส่ง',
  excused: 'ยกเว้น',
  present: 'มา',
  leave: 'ลา',
  absent: 'ขาด',
  todo: 'ยังไม่เริ่ม',
  in_progress: 'กำลังดำเนินการ',
  done: 'เสร็จแล้ว',
}
const TIME_KEYS = new Set(['startTime', 'start_time', 'endTime', 'end_time'])

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']
const THAI_DAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.']

/** 2026-12-01 → "อ. 1 ธ.ค. 2569" (a real calendar date only; anything else is returned as it is) */
export function thaiDate(key: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!m) return key
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (date.getUTCMonth() !== Number(m[2]) - 1) return key
  return `${THAI_DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${THAI_MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear() + 543}`
}

/** any stored value → short plain text for a person */
export function plainValue(value: unknown, key = ''): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'ใช่' : 'ไม่ใช่'
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return thaiDate(value)
    if (TIME_KEYS.has(key) && /^\d{2}:\d{2}/.test(value)) return `${value.slice(0, 5)} น.`
    return (VALUE_LABELS[value] ?? value).slice(0, 400)
  }
  if (Array.isArray(value)) return value.length === 0 ? '—' : value.slice(0, 8).map((v) => plainValue(v)).join(', ') + (value.length > 8 ? ` … อีก ${value.length - 8}` : '')
  return '—'
}

const MAX_ITEMS = 8

function legacyItems(preview: Loose, toolName: string): RequestItem[] {
  if (toolName === 'update_task_status' || toolName === 'move_kanban_card') {
    return [{ title: plainValue(preview.task), before: plainValue(preview.from), after: plainValue(preview.to) }]
  }
  const raw = Array.isArray(preview.items) ? preview.items.filter(isObject) : []
  return raw.map((item) => {
    // the gateway's own shape: { label, before: {...}, after: {...}, problem }
    if (isObject(item.after)) {
      const side = (v: unknown) => (isObject(v) ? ['title', 'score', 'status'].filter((k) => k in v).map((k) => plainValue(v[k], k)).join(' · ') || '—' : null)
      return { title: str(item.label).slice(0, 200) || 'รายการ', before: side(item.before), after: side(item.after) ?? '—', ...(str(item.problem) ? { note: str(item.problem).slice(0, 200) } : {}) }
    }
    const title = [item.student, item.assignment].filter((v) => typeof v === 'string' && v).join(' · ') || 'รายการ'
    const hasScore = 'score' in item
    const before = hasScore ? ('scoreBefore' in item ? plainValue(item.scoreBefore) : null) : 'statusBefore' in item ? plainValue(item.statusBefore) : null
    const after = hasScore ? plainValue(item.score) : plainValue(item.status)
    return { title: String(title).slice(0, 200), before, after, ...(str(item.note) ? { note: str(item.note).slice(0, 200) } : {}) }
  })
}

function fieldsOf(preview: Loose, toolName: string): { label: string; value: string }[] {
  if (toolName === 'update_task_status' || toolName === 'move_kanban_card') return []
  const fields: { label: string; value: string }[] = []
  for (const [key, value] of Object.entries(preview)) {
    if (key.startsWith('_') || key === 'items' || key === 'itemCount' || key === 'problemCount' || key === 'truncated') continue
    if (value === null || value === undefined || value === '' || value === false) continue
    if (Array.isArray(value) && value.length === 0) continue
    if (isObject(value)) continue
    // an event's stored description only repeats its time when the teacher gave none
    if (key === 'description' && typeof preview.timeLabel === 'string' && typeof value === 'string' && value.startsWith('เวลา ')) continue
    const override = TOOL_FIELDS[toolName]?.[key]
    if (override === null) continue
    const label = override ?? FIELD_LABELS[key]
    if (!label) continue // an unknown field is not guessed at; the summary line still describes the request
    fields.push({ label, value: plainValue(value, key) })
    if (fields.length >= 10) break
  }
  return fields
}

const STATUS: Record<RequestStatus, { label: string; tone: RequestTone }> = {
  pending: { label: 'รออนุมัติ', tone: 'waiting' },
  executing: { label: 'กำลังบันทึก', tone: 'waiting' },
  succeeded: { label: 'บันทึกแล้ว', tone: 'ok' },
  rejected: { label: 'ปฏิเสธแล้ว', tone: 'muted' },
  cancelled: { label: 'ยกเลิกแล้ว', tone: 'muted' },
  expired: { label: 'หมดอายุ', tone: 'muted' },
  stale: { label: 'ข้อมูลมีการเปลี่ยนแปลง', tone: 'error' },
  failed: { label: 'บันทึกไม่สำเร็จ', tone: 'error' },
}

export function requestStatus(row: { status?: unknown; expires_at?: unknown; error_code?: unknown }, now: number): RequestStatus {
  const status = str(row.status)
  if (status === 'pending') return Date.parse(str(row.expires_at)) > now ? 'pending' : 'expired'
  if (status === 'failed') return str(row.error_code) === 'stale_revision' ? 'stale' : 'failed'
  if (status === 'rejected') return str(row.error_code) === 'job_cancelled' ? 'cancelled' : 'rejected'
  return (['executing', 'succeeded', 'expired'] as const).find((s) => s === status) ?? 'failed'
}

export const STALE_MESSAGE = 'ข้อมูลมีการเปลี่ยนแปลง กรุณาตรวจสอบคำขอใหม่ — ยังไม่มีการบันทึกทับ'

/** One agent_action_requests row → the card. null when the row is not usable. */
export function viewRequest(row: unknown, now: number = Date.now()): RequestView | null {
  if (!isObject(row) || !str(row.id)) return null
  const preview = isObject(row.preview) ? row.preview : {}
  const toolName = str(row.tool_name)
  const status = requestStatus(row, now)
  const items = legacyItems(preview, toolName)
  return {
    id: str(row.id),
    toolName,
    kind: TOOL_KINDS[toolName] ?? 'การเปลี่ยนแปลงข้อมูล',
    summary: (str(preview.title) || str(row.summary)).slice(0, 500),
    status,
    statusLabel: STATUS[status].label,
    tone: STATUS[status].tone,
    fields: fieldsOf(preview, toolName),
    items: items.slice(0, MAX_ITEMS),
    itemCount: typeof preview.itemCount === 'number' ? preview.itemCount : Math.max(items.length, 1),
    moreItems: Math.max(0, items.length - MAX_ITEMS),
    channel: str(row.channel) || 'legacy',
    argsHash: str(row.args_hash),
    createdAt: str(row.created_at),
    expiresAt: str(row.expires_at),
    errorMessage: status === 'stale' ? STALE_MESSAGE : status === 'failed' ? str(row.error_message).slice(0, 300) || null : null,
  }
}

/** the same content as label/value rows (the Hermes page's list of Telegram requests) */
export function requestDetails(toolName: string, preview: unknown): { label: string; value: string }[] {
  const p = isObject(preview) ? preview : {}
  const rows = fieldsOf(p, toolName)
  for (const item of legacyItems(p, toolName).slice(0, MAX_ITEMS)) {
    rows.push({ label: item.title, value: item.before !== null ? `${item.before} → ${item.after}` : item.after })
  }
  return rows
}
