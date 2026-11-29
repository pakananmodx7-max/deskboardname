/**
 * AI Secretary tools (9) over the teacher's own workspace data
 * (0033_teacher_workspace.sql): tasks, calendar (= tasks by due date),
 * notes and the Kanban board (= tasks by status). No new tables: every
 * tool reads or proposes changes to workspace_tasks / workspace_notes.
 *
 * Pure TypeScript (no Deno.* / npm:), so the same validation runs in
 * the Edge Function and in Vitest.
 */
import type { ToolInputSchema } from '../tool-schema.ts'

export const BANGKOK = 'Asia/Bangkok'

export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskPriority = 'high' | 'medium' | 'low'

const STATUS_TH: Record<TaskStatus, string> = { todo: 'ยังไม่เริ่ม', in_progress: 'กำลังดำเนินการ', done: 'เสร็จแล้ว' }
const PRIORITY_TH: Record<TaskPriority, string> = { high: 'สูง', medium: 'ปานกลาง', low: 'ต่ำ' }

export const EVENT_CATEGORY = 'นัดหมาย'
export const MAX_CALENDAR_RANGE_DAYS = 62

// ==================================================
// Dates (Asia/Bangkok, date-only keys)
// ==================================================

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function isRealDate(key: string): boolean {
  const m = DATE_RE.exec(key)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

export function bangkokToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BANGKOK, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

/** Wall-clock date+time in `tz` → the same instant's date and time in Bangkok. */
export function toBangkok(date: string, time: string, tz: string): { date: string; time: string } {
  if (tz === BANGKOK) return { date, time }
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  // Find the UTC instant whose wall-clock in `tz` is date+time (two passes handle DST).
  let guess = Date.UTC(y, mo - 1, d, h, mi)
  for (let i = 0; i < 2; i++) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(guess))
        .map((p) => [p.type, p.value]),
    )
    const asIf = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute)
    guess += Date.UTC(y, mo - 1, d, h, mi) - asIf
  }
  const out = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: BANGKOK, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess))
      .map((p) => [p.type, p.value]),
  )
  return { date: `${out.year}-${out.month}-${out.day}`, time: `${out.hour}:${out.minute}` }
}

const thaiDate = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
export function formatThaiDate(key: string): string {
  return thaiDate.format(new Date(`${key}T12:00:00Z`))
}

// ==================================================
// Tool schemas
// ==================================================

const idempotencyKey = { type: 'string', description: 'ไม่บังคับ: คีย์ป้องกันการสร้างคำขอซ้ำ (8-100 ตัวอักษร)' } as const

export const SECRETARY_SCHEMAS: Record<SecretaryToolName, ToolInputSchema> = {
  list_my_tasks: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['open', 'todo', 'in_progress', 'done', 'all'], description: 'ค่าเริ่มต้น open (ยังไม่เสร็จ)' },
      dueFrom: { type: 'string', format: 'date' },
      dueTo: { type: 'string', format: 'date' },
      limit: { type: 'integer', minimum: 1, description: 'สูงสุด 100' },
    },
  },
  create_personal_task: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      dueDate: { type: 'string', format: 'date' },
      startDate: { type: 'string', format: 'date' },
      priority: { type: 'string', enum: ['high', 'medium', 'low'] },
      category: { type: 'string' },
      important: { type: 'boolean' },
      urgent: { type: 'boolean' },
      idempotencyKey,
    },
    required: ['title'],
  },
  update_task_status: {
    type: 'object',
    properties: {
      taskId: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: ['todo', 'in_progress', 'done'] },
      idempotencyKey,
    },
    required: ['taskId', 'status'],
  },
  list_calendar_events: {
    type: 'object',
    properties: {
      from: { type: 'string', format: 'date' },
      to: { type: 'string', format: 'date' },
    },
    required: ['from', 'to'],
  },
  create_calendar_event: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      date: { type: 'string', format: 'date' },
      startTime: { type: 'string', description: 'HH:MM (24 ชม.)' },
      endTime: { type: 'string', description: 'HH:MM (24 ชม.)' },
      timezone: { type: 'string', description: 'IANA time zone; ค่าเริ่มต้น Asia/Bangkok' },
      description: { type: 'string' },
      idempotencyKey,
    },
    required: ['title', 'date'],
  },
  search_notes: {
    type: 'object',
    properties: {
      query: { type: 'string' },
      includeArchived: { type: 'boolean' },
      limit: { type: 'integer', minimum: 1, description: 'สูงสุด 20' },
    },
    required: ['query'],
  },
  create_note: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      body: { type: 'string' },
      category: { type: 'string' },
      tags: { type: 'array', items: { type: 'string' } },
      idempotencyKey,
    },
    required: ['body'],
  },
  list_kanban_cards: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['todo', 'in_progress', 'done'] },
    },
  },
  move_kanban_card: {
    type: 'object',
    properties: {
      taskId: { type: 'string', format: 'uuid' },
      toStatus: { type: 'string', enum: ['todo', 'in_progress', 'done'] },
      position: { type: 'string', enum: ['top', 'bottom'] },
      idempotencyKey,
    },
    required: ['taskId', 'toStatus'],
  },
}

export type SecretaryToolName =
  | 'list_my_tasks'
  | 'create_personal_task'
  | 'update_task_status'
  | 'list_calendar_events'
  | 'create_calendar_event'
  | 'search_notes'
  | 'create_note'
  | 'list_kanban_cards'
  | 'move_kanban_card'

export const SECRETARY_READ_TOOLS: SecretaryToolName[] = ['list_my_tasks', 'list_calendar_events', 'search_notes', 'list_kanban_cards']
export const SECRETARY_WRITE_TOOLS: SecretaryToolName[] = ['create_personal_task', 'update_task_status', 'create_calendar_event', 'create_note', 'move_kanban_card']

export const SECRETARY_DESCRIPTIONS: Record<SecretaryToolName, string> = {
  list_my_tasks: 'อ่านงานส่วนตัวในพื้นที่ทำงานของครู (กรองตามสถานะและช่วงวันครบกำหนด) พร้อมสรุปงานค้าง/เลยกำหนด/วันนี้ ตามเวลาไทย',
  create_personal_task: 'เสนอสร้างงานส่วนตัวใหม่ (ชื่อ รายละเอียด วันครบกำหนด ความสำคัญ) — ต้องให้ครูอนุมัติใน Class N ก่อนจึงจะสร้างจริง',
  update_task_status: 'เสนอเปลี่ยนสถานะงานส่วนตัว (ยังไม่เริ่ม/กำลังดำเนินการ/เสร็จแล้ว) — ต้องให้ครูอนุมัติก่อน',
  list_calendar_events: 'อ่านปฏิทินของครูในช่วงวันที่ (สูงสุด 62 วัน) จากวันครบกำหนดของงานและนัดหมาย ตามเวลาไทย',
  create_calendar_event: 'เสนอสร้างนัดหมายในปฏิทิน (วันที่ เวลาเริ่ม-สิ้นสุด และ time zone ซึ่งจะแปลงเป็นเวลาไทย) — ต้องให้ครูอนุมัติก่อน',
  search_notes: 'ค้นหาบันทึกส่วนตัวของครู (ชื่อ เนื้อหา หมวดหมู่ แท็ก) คืนเฉพาะข้อความย่อ',
  create_note: 'เสนอสร้างบันทึกส่วนตัวใหม่ — ต้องให้ครูอนุมัติก่อน',
  list_kanban_cards: 'อ่านการ์ดบนกระดานงาน (Kanban) แยกตามคอลัมน์ ยังไม่เริ่ม/กำลังดำเนินการ/เสร็จแล้ว',
  move_kanban_card: 'เสนอย้ายการ์ดไปคอลัมน์อื่นบนกระดานงาน (ไว้บนสุดหรือล่างสุด) — ต้องให้ครูอนุมัติก่อน',
}

// ==================================================
// Semantic validation (beyond the JSON shape)
// ==================================================

export class SecretaryInputError extends Error {}

const text = (v: unknown, max: number, field: string, required = false): string | null => {
  if (v === undefined || v === null) {
    if (required) throw new SecretaryInputError(`${field}: จำเป็นต้องระบุ`)
    return null
  }
  const s = String(v).trim()
  if (required && !s) throw new SecretaryInputError(`${field}: ต้องไม่ว่าง`)
  if (s.length > max) throw new SecretaryInputError(`${field}: ยาวเกิน ${max} ตัวอักษร`)
  return s || null
}

const date = (v: unknown, field: string): string | null => {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || !isRealDate(v)) throw new SecretaryInputError(`${field}: วันที่ไม่ถูกต้อง`)
  return v
}

export function checkIdempotencyKey(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || !/^[A-Za-z0-9._:-]{8,100}$/.test(v)) throw new SecretaryInputError('idempotencyKey: ต้องเป็น A-Z a-z 0-9 . _ : - ยาว 8-100 ตัว')
  return v
}

export interface NewTaskArgs {
  title: string
  description: string
  dueDate: string | null
  startDate: string | null
  priority: TaskPriority
  category: string | null
  important: boolean
  urgent: boolean
}

export function normalizeCreateTask(a: Record<string, unknown>): NewTaskArgs {
  const out: NewTaskArgs = {
    title: text(a.title, 300, 'title', true)!,
    description: text(a.description, 10000, 'description') ?? '',
    dueDate: date(a.dueDate, 'dueDate'),
    startDate: date(a.startDate, 'startDate'),
    priority: (a.priority as TaskPriority) ?? 'medium',
    category: text(a.category, 60, 'category'),
    important: a.important === true,
    urgent: a.urgent === true,
  }
  if (out.startDate && out.dueDate && out.startDate > out.dueDate) throw new SecretaryInputError('startDate ต้องไม่อยู่หลัง dueDate')
  return out
}

export interface NewEventArgs extends NewTaskArgs {
  /** "09:00–10:30" in Bangkok time, or null for an all-day event. */
  timeLabel: string | null
}

export function normalizeCreateEvent(a: Record<string, unknown>): NewEventArgs {
  const title = text(a.title, 280, 'title', true)!
  const d = date(a.date, 'date')
  if (!d) throw new SecretaryInputError('date: จำเป็นต้องระบุ')
  const tz = text(a.timezone, 64, 'timezone') ?? BANGKOK
  if (!isValidTimeZone(tz)) throw new SecretaryInputError(`timezone: ไม่รู้จัก time zone "${tz}"`)
  const start = text(a.startTime, 5, 'startTime')
  const end = text(a.endTime, 5, 'endTime')
  if (start && !TIME_RE.test(start)) throw new SecretaryInputError('startTime: ต้องเป็น HH:MM (00:00-23:59)')
  if (end && !TIME_RE.test(end)) throw new SecretaryInputError('endTime: ต้องเป็น HH:MM (00:00-23:59)')
  if (end && !start) throw new SecretaryInputError('endTime: ต้องระบุ startTime ด้วย')
  if (start && end && end <= start) throw new SecretaryInputError('endTime: ต้องหลัง startTime (วันเดียวกัน)')

  let bkkDate = d
  let timeLabel: string | null = null
  if (start) {
    const s = toBangkok(d, start, tz)
    bkkDate = s.date
    const e = end ? toBangkok(d, end, tz) : null
    timeLabel = e ? `${s.time}–${e.time}` : s.time
  }
  const extra = text(a.description, 9000, 'description')
  const tzNote = start && tz !== BANGKOK ? ` (แปลงจาก ${start}${end ? `–${end}` : ''} ${tz})` : ''
  const description = [timeLabel ? `เวลา ${timeLabel} น. (เวลาไทย)${tzNote}` : null, extra].filter(Boolean).join('\n')
  return { title, description, dueDate: bkkDate, startDate: null, priority: 'medium', category: EVENT_CATEGORY, important: false, urgent: false, timeLabel }
}

export interface NewNoteArgs {
  title: string
  body: string
  category: string | null
  tags: string[]
}

export function normalizeCreateNote(a: Record<string, unknown>): NewNoteArgs {
  const tags = Array.isArray(a.tags) ? a.tags : []
  if (tags.length > 20) throw new SecretaryInputError('tags: สูงสุด 20 แท็ก')
  const clean = [...new Set(tags.map((t) => String(t).trim().replace(/^#+/, '').slice(0, 30)).filter(Boolean))]
  return {
    title: text(a.title, 200, 'title') ?? '',
    body: text(a.body, 20000, 'body', true)!,
    category: text(a.category, 60, 'category'),
    tags: clean,
  }
}

export function normalizeRange(a: Record<string, unknown>): { from: string; to: string } {
  const from = date(a.from, 'from')!
  const to = date(a.to, 'to')!
  if (to < from) throw new SecretaryInputError('to: ต้องไม่ก่อน from')
  if (daysBetween(from, to) > MAX_CALENDAR_RANGE_DAYS) throw new SecretaryInputError(`ช่วงวันที่ยาวเกิน ${MAX_CALENDAR_RANGE_DAYS} วัน`)
  return { from, to }
}

export function normalizeSearch(a: Record<string, unknown>): { query: string; includeArchived: boolean; limit: number } {
  const query = text(a.query, 100, 'query', true)!
  const limit = typeof a.limit === 'number' ? a.limit : 10
  if (limit > 20) throw new SecretaryInputError('limit: สูงสุด 20')
  return { query, includeArchived: a.includeArchived === true, limit }
}

// ==================================================
// Shaping rows for the agent (minimum needed, no internal fields)
// ==================================================

export interface TaskRow {
  id: string
  title: string
  description: string | null
  status: TaskStatus
  priority: TaskPriority
  due_date: string | null
  start_date: string | null
  category: string | null
  important: boolean
  urgent: boolean
  sort_order: number
  completed_at: string | null
  updated_at: string
}

export interface NoteRow {
  id: string
  title: string
  body: string
  category: string | null
  tags: string[] | null
  pinned: boolean
  archived_at: string | null
  updated_at: string
}

export function dueLabel(t: Pick<TaskRow, 'status' | 'due_date'>, today: string): 'done' | 'overdue' | 'today' | 'upcoming' | 'none' {
  if (t.status === 'done') return 'done'
  if (!t.due_date) return 'none'
  if (t.due_date < today) return 'overdue'
  return t.due_date === today ? 'today' : 'upcoming'
}

export function shapeTask(t: TaskRow, today: string) {
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    statusLabel: STATUS_TH[t.status],
    priority: t.priority,
    priorityLabel: PRIORITY_TH[t.priority],
    dueDate: t.due_date,
    startDate: t.start_date,
    category: t.category,
    important: t.important,
    urgent: t.urgent,
    due: dueLabel(t, today),
  }
}

export function listTasksResult(rows: TaskRow[], args: Record<string, unknown>, today: string) {
  const status = (args.status as string) ?? 'open'
  const limit = Math.min(typeof args.limit === 'number' ? args.limit : 50, 100)
  if (typeof args.limit === 'number' && args.limit > 100) throw new SecretaryInputError('limit: สูงสุด 100')
  const from = date(args.dueFrom, 'dueFrom')
  const to = date(args.dueTo, 'dueTo')
  const filtered = rows
    .filter((t) => (status === 'all' ? true : status === 'open' ? t.status !== 'done' : t.status === status))
    .filter((t) => (!from || (t.due_date !== null && t.due_date >= from)) && (!to || (t.due_date !== null && t.due_date <= to)))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.title.localeCompare(b.title, 'th'))
  const open = rows.filter((t) => t.status !== 'done')
  return {
    today,
    timezone: BANGKOK,
    counts: {
      open: open.length,
      overdue: open.filter((t) => t.due_date !== null && t.due_date < today).length,
      dueToday: open.filter((t) => t.due_date === today).length,
      done: rows.length - open.length,
    },
    total: filtered.length,
    tasks: filtered.slice(0, limit).map((t) => shapeTask(t, today)),
  }
}

const TIME_IN_DESC = /^เวลา (\d{2}:\d{2}(?:–\d{2}:\d{2})?) น\./

export function calendarResult(rows: TaskRow[], range: { from: string; to: string }, today: string) {
  const events = rows
    .filter((t) => t.due_date !== null && t.due_date >= range.from && t.due_date <= range.to)
    .map((t) => ({
      date: t.due_date as string,
      dateLabel: formatThaiDate(t.due_date as string),
      time: TIME_IN_DESC.exec(t.description ?? '')?.[1] ?? null,
      title: t.title,
      kind: t.category === EVENT_CATEGORY ? 'event' : 'task',
      status: t.status,
      taskId: t.id,
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99'))
  return { today, timezone: BANGKOK, from: range.from, to: range.to, total: events.length, events }
}

export function searchNotesResult(rows: NoteRow[], q: { query: string; includeArchived: boolean; limit: number }) {
  const needle = q.query.toLocaleLowerCase('th')
  const hits = rows
    .filter((n) => q.includeArchived || !n.archived_at)
    .filter((n) => [n.title, n.body, n.category ?? '', ...(n.tags ?? [])].some((v) => v.toLocaleLowerCase('th').includes(needle)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
  return {
    query: q.query,
    total: hits.length,
    notes: hits.slice(0, q.limit).map((n) => ({
      id: n.id,
      title: n.title || n.body.split('\n')[0].slice(0, 80) || 'บันทึกไม่มีชื่อ',
      excerpt: n.body.replace(/\s+/g, ' ').slice(0, 300),
      category: n.category,
      tags: n.tags ?? [],
      pinned: n.pinned,
      archived: Boolean(n.archived_at),
      updatedAt: n.updated_at,
    })),
  }
}

export function kanbanResult(rows: TaskRow[], status: TaskStatus | undefined, today: string) {
  const col = (s: TaskStatus) => {
    const cards = rows.filter((t) => t.status === s).sort((a, b) => a.sort_order - b.sort_order)
    const shown = s === 'done' ? cards.slice(0, 30) : cards.slice(0, 100)
    return { status: s, label: STATUS_TH[s], total: cards.length, cards: shown.map((t) => shapeTask(t, today)) }
  }
  const statuses: TaskStatus[] = status ? [status] : ['todo', 'in_progress', 'done']
  return { columns: statuses.map(col) }
}

// ==================================================
// Proposal summaries (Thai, shown to the teacher before approval)
// ==================================================

export function summarizeNewTask(t: NewTaskArgs): string {
  const bits = [`สร้างงานส่วนตัว “${t.title}”`]
  if (t.dueDate) bits.push(`ครบกำหนด ${formatThaiDate(t.dueDate)}`)
  bits.push(`ความสำคัญ${PRIORITY_TH[t.priority]}`)
  return bits.join(' · ')
}

export function summarizeNewEvent(e: NewEventArgs): string {
  return `สร้างนัดหมาย “${e.title}” ${formatThaiDate(e.dueDate as string)}${e.timeLabel ? ` เวลา ${e.timeLabel} น.` : ' (ทั้งวัน)'}`
}

export function summarizeNewNote(n: NewNoteArgs): string {
  return `สร้างบันทึก “${n.title || n.body.split('\n')[0].slice(0, 60)}” (${n.body.length} ตัวอักษร)`
}

export function summarizeStatusChange(title: string, from: TaskStatus, to: TaskStatus, board = false): string {
  return board ? `ย้ายการ์ด “${title}” จาก ${STATUS_TH[from]} ไป ${STATUS_TH[to]}` : `เปลี่ยนสถานะงาน “${title}” จาก ${STATUS_TH[from]} เป็น ${STATUS_TH[to]}`
}

export const STATUS_LABELS = STATUS_TH
export const PRIORITY_LABELS = PRIORITY_TH
