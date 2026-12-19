// Thai LINE replies built from rows the database returned for ONE student. Pure: no I/O.
// Work states follow the web Student Portal (src/features/student-portal-v2/derive.ts):
//   a score (0 included) = ตรวจแล้ว · turned in without a score = รอตรวจ · excused · otherwise ยังไม่ส่ง
//   (and เกินกำหนด when its due date has passed). "No score yet" is never shown as 0.

export interface LineTextMessage {
  type: 'text'
  text: string
  quickReply?: { items: { type: 'action'; action: { type: 'message'; label: string; text: string } }[] }
}

export interface AssignmentRow {
  assignment_id: string
  title: string
  subject_name: string
  classroom_name: string
  due_date: string | null
  max_score: number | string
  status: string
  score: number | string | null
  reviewed_at: string | null
}

export interface ExamResultRow {
  exam_id: string
  title: string
  exam_type: string
  exam_date: string | null
  subject_name: string
  score: number | string
  max_score: number | string
  version: number
  published_at: string
}

export interface AnnouncementRow {
  title: string
  body: string | null
  subject_name: string
  published_at: string | null
  pinned: boolean
}

export const NO_DATA = 'ขออภัยครับ ยังไม่พบข้อมูลในระบบ ClassN'
const MAX_ITEMS = 15

const MENU_ITEMS: [string, string][] = [
  ['งานค้าง', 'งานค้างของฉัน'],
  ['คะแนน', 'คะแนนของฉัน'],
  ['กำหนดส่งงาน', 'กำหนดส่งงาน'],
  ['ประกาศ', 'ประกาศล่าสุด'],
  ['ถาม AI', 'ถาม AI'],
]

export function withMenu(text: string): LineTextMessage {
  return {
    type: 'text',
    text: clip(text),
    quickReply: { items: MENU_ITEMS.map(([label, t]) => ({ type: 'action', action: { type: 'message', label, text: t } })) },
  }
}

export function plain(text: string): LineTextMessage {
  return { type: 'text', text: clip(text) }
}

function clip(text: string): string {
  return text.length <= 4900 ? text : `${text.slice(0, 4890)}…`
}

// ---------- fixed texts ----------

export const TEXT = {
  welcome: 'สวัสดีครับ ยินดีต้อนรับสู่ผู้ช่วยนักเรียน ClassN\nกรุณากรอกรหัสนักเรียนเพื่อเริ่มต้นใช้งาน',
  askCode: 'กรุณากรอกรหัสนักเรียนเพื่อเริ่มต้นใช้งานครับ (พิมพ์เฉพาะตัวเลขรหัสนักเรียน)',
  linked: 'เชื่อมต่อบัญชีสำเร็จแล้วครับ 🎉\nต่อไปสามารถถามงานค้าง คะแนน และข่าวสารจากโรงเรียนได้เลย',
  // the same answer for: unknown code, a code shared by several students, a student already linked elsewhere
  invalid: 'ไม่สามารถเชื่อมต่อบัญชีด้วยรหัสนี้ได้ครับ\nกรุณาตรวจสอบรหัสนักเรียนอีกครั้ง หากยังไม่ได้ กรุณาติดต่อครูประจำวิชา',
  locked: 'กรอกรหัสไม่ถูกต้องหลายครั้งเกินไป กรุณารอประมาณ 15 นาทีแล้วลองใหม่ครับ',
  busy: 'ขณะนี้ระบบมีการเชื่อมต่อจำนวนมาก กรุณาลองใหม่อีกครั้งในอีกสักครู่ครับ',
  menu: 'เลือกสิ่งที่ต้องการได้เลยครับ 👇',
  help:
    'ผู้ช่วยนักเรียน ClassN ทำอะไรได้บ้าง\n' +
    '• งานค้างของฉัน — งานที่ยังไม่ได้ส่ง\n' +
    '• กำหนดส่งงาน — งานที่ใกล้ถึงกำหนด\n' +
    '• สถานะงาน — งานทั้งหมดและสถานะการตรวจ\n' +
    '• คะแนนของฉัน — คะแนนงานที่ครูตรวจแล้ว แยกตามวิชา\n' +
    '• คะแนนสอบ — ผลสอบที่ครูเผยแพร่แล้ว\n' +
    '• ประกาศล่าสุด — ประกาศจากครู\n' +
    '• ถาม AI — ถามคำถามทั่วไป (AI ไม่เห็นข้อมูลคะแนนหรืองานของคุณ)\n' +
    '• ยกเลิกการเชื่อมต่อ — เลิกผูกบัญชี LINE นี้',
  classnOther: 'ยังไม่เข้าใจคำถามนี้ครับ ลองเลือกจากเมนูด้านล่าง หรือพิมพ์ "ช่วยเหลือ"',
  askAi: 'พิมพ์คำถามที่ต้องการได้เลยครับ 🤖\n(AI ตอบคำถามทั่วไป ไม่เห็นข้อมูลคะแนนหรืองานของคุณ — ถ้าถามเรื่องงานหรือคะแนน ระบบจะตอบจากข้อมูล ClassN ให้)',
  aiOff: 'ฟีเจอร์ถาม AI ยังไม่เปิดใช้งานครับ เลือกเมนูด้านล่างได้เลย',
  aiUnavailable: 'ขออภัยครับ ผู้ช่วย AI ยังตอบไม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง',
  unlinked: 'ยกเลิกการเชื่อมต่อบัญชีแล้วครับ\nหากต้องการใช้งานอีกครั้ง พิมพ์รหัสนักเรียนได้เลย',
  notLinkedNothingToUnlink: 'บัญชี LINE นี้ยังไม่ได้เชื่อมต่อกับนักเรียนคนใดครับ',
  error: 'ขออภัยครับ ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง',
  nonText: 'ขณะนี้รองรับเฉพาะข้อความครับ เลือกจากเมนูได้เลย',
  alreadyLinked: 'บัญชี LINE นี้เชื่อมต่อกับนักเรียนแล้วครับ ไม่ต้องกรอกรหัสอีก\nถ้าต้องการเปลี่ยนบัญชี พิมพ์ "ยกเลิกการเชื่อมต่อ" ก่อน',
}

export function welcomeBack(firstName: string): LineTextMessage {
  return withMenu(`ยินดีต้อนรับกลับครับ คุณ${firstName} 👋\n${TEXT.menu}`)
}

// ---------- dates (Thailand, UTC+7, no DST) ----------

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

export function bangkokToday(now: Date): string {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10)
}

export function thaiDate(iso: string, today: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const sameYear = Number(today.slice(0, 4)) === y
  return `${d} ${TH_MONTHS[m - 1]}${sameYear ? '' : ` ${y + 543}`}`
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`)) / 86400_000)
}

const num = (v: number | string | null): number | null => (v === null || v === undefined ? null : Number(v))
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

// ---------- work states ----------

export type WorkState = 'scored' | 'awaiting' | 'excused' | 'not_turned_in'

export function workState(a: Pick<AssignmentRow, 'status' | 'score'>): WorkState {
  if (num(a.score) !== null) return 'scored'
  if (a.status === 'excused') return 'excused'
  if (a.status === 'submitted' || a.status === 'late') return 'awaiting'
  return 'not_turned_in'
}

export function statusLabel(a: AssignmentRow, today: string): string {
  switch (workState(a)) {
    case 'scored':
      return `ตรวจแล้ว ได้ ${fmt(num(a.score)!)}/${fmt(num(a.max_score)!)}`
    case 'awaiting':
      return a.status === 'late' ? 'ส่งช้า รอตรวจ' : 'ส่งแล้ว รอตรวจ'
    case 'excused':
      return 'ได้รับการยกเว้น'
    default:
      return a.due_date && a.due_date.slice(0, 10) < today ? 'เกินกำหนด' : 'ยังไม่ส่ง'
  }
}

function dueNote(a: AssignmentRow, today: string): string {
  if (!a.due_date) return 'ไม่มีกำหนดส่ง'
  const diff = daysBetween(today, a.due_date)
  if (diff < 0) return `เกินกำหนด ${-diff} วัน`
  if (diff === 0) return 'ส่งวันนี้'
  if (diff === 1) return 'ส่งพรุ่งนี้'
  return `ส่ง ${thaiDate(a.due_date, today)}`
}

const byDue = (a: AssignmentRow, b: AssignmentRow) =>
  !a.due_date && !b.due_date ? a.title.localeCompare(b.title, 'th') : !a.due_date ? 1 : !b.due_date ? -1 : a.due_date.localeCompare(b.due_date)

function groupBySubject(rows: AssignmentRow[]): Map<string, AssignmentRow[]> {
  const groups = new Map<string, AssignmentRow[]>()
  for (const r of rows) {
    const key = r.subject_name
    groups.set(key, [...(groups.get(key) ?? []), r])
  }
  return groups
}

function listGrouped(rows: AssignmentRow[], line: (r: AssignmentRow) => string): string {
  const out: string[] = []
  let shown = 0
  for (const [subject, items] of groupBySubject(rows)) {
    if (shown >= MAX_ITEMS) break
    out.push(`\nวิชา${subject}`)
    items.forEach((r, i) => {
      if (shown < MAX_ITEMS) out.push(`${i + 1}. ${line(r)}`)
      shown += 1
    })
  }
  if (rows.length > MAX_ITEMS) out.push(`…และอีก ${rows.length - MAX_ITEMS} รายการ (ดูทั้งหมดได้ที่เว็บ ClassN)`)
  return out.join('\n')
}

// ---------- replies ----------

export function pendingReply(rows: AssignmentRow[], today: string): LineTextMessage {
  const pending = rows.filter((r) => workState(r) === 'not_turned_in').sort(byDue)
  const awaiting = rows.filter((r) => workState(r) === 'awaiting').length
  if (rows.length === 0) return withMenu(NO_DATA)
  if (pending.length === 0) {
    return withMenu(`ตรวจสอบให้แล้วครับ ไม่มีงานค้าง 🎉${awaiting ? `\n(ส่งแล้ว รอครูตรวจ ${awaiting} รายการ)` : ''}`)
  }
  const overdue = pending.filter((r) => r.due_date && r.due_date.slice(0, 10) < today).length
  return withMenu(
    `ตรวจสอบงานค้างให้แล้วครับ\n${listGrouped(pending, (r) => `${r.title} (${dueNote(r, today)})`)}\n\n` +
      `มีงานค้างทั้งหมด ${pending.length} รายการ${overdue ? ` (เกินกำหนด ${overdue})` : ''}` +
      (awaiting ? `\nส่งแล้ว รอครูตรวจ ${awaiting} รายการ` : ''),
  )
}

export function dueReply(rows: AssignmentRow[], today: string): LineTextMessage {
  if (rows.length === 0) return withMenu(NO_DATA)
  const open = rows.filter((r) => workState(r) === 'not_turned_in' && r.due_date)
  const upcoming = open.filter((r) => r.due_date!.slice(0, 10) >= today).sort(byDue)
  const overdue = open.filter((r) => r.due_date!.slice(0, 10) < today).length
  if (upcoming.length === 0) {
    return withMenu(`ไม่มีงานที่ใกล้ถึงกำหนดส่งครับ${overdue ? `\nแต่มีงานเกินกำหนด ${overdue} รายการ พิมพ์ "งานค้าง" เพื่อดู` : ''}`)
  }
  return withMenu(
    `กำหนดส่งงานที่ยังไม่ได้ส่งครับ\n${listGrouped(upcoming, (r) => `${r.title} — ${dueNote(r, today)}`)}` +
      (overdue ? `\n\nมีงานเกินกำหนดอีก ${overdue} รายการ พิมพ์ "งานค้าง" เพื่อดู` : ''),
  )
}

export function statusReply(rows: AssignmentRow[], today: string): LineTextMessage {
  if (rows.length === 0) return withMenu(NO_DATA)
  return withMenu(`สถานะงานทั้งหมดของคุณครับ\n${listGrouped([...rows].sort(byDue), (r) => `${r.title} — ${statusLabel(r, today)}`)}`)
}

export function scoresReply(rows: AssignmentRow[], examCount: number): LineTextMessage {
  const scored = rows.filter((r) => workState(r) === 'scored')
  if (scored.length === 0 && examCount === 0) return withMenu(NO_DATA)
  const bySubject = new Map<string, { got: number; max: number; n: number; awaiting: number }>()
  for (const r of rows) {
    const key = `${r.subject_name} (${r.classroom_name})`
    const s = bySubject.get(key) ?? { got: 0, max: 0, n: 0, awaiting: 0 }
    if (workState(r) === 'scored') {
      s.got += num(r.score)!
      s.max += num(r.max_score)!
      s.n += 1
    } else if (workState(r) === 'awaiting') s.awaiting += 1
    bySubject.set(key, s)
  }
  const lines = [...bySubject.entries()]
    .filter(([, s]) => s.n > 0 || s.awaiting > 0)
    .map(([k, s]) => `• ${k}: ${s.n > 0 ? `${fmt(s.got)}/${fmt(s.max)} คะแนน (ตรวจแล้ว ${s.n} งาน)` : 'ยังไม่มีงานที่ตรวจแล้ว'}${s.awaiting ? ` · รอตรวจ ${s.awaiting}` : ''}`)
  return withMenu(
    `คะแนนงานที่ครูตรวจแล้วครับ\n${lines.length ? lines.join('\n') : '• ยังไม่มีงานที่ตรวจแล้ว'}` +
      (examCount ? `\n\nมีผลสอบที่ครูเผยแพร่แล้ว ${examCount} รายการ พิมพ์ "คะแนนสอบ" เพื่อดู` : ''),
  )
}

const EXAM_TYPE: Record<string, string> = { midterm: 'กลางภาค', final: 'ปลายภาค', quiz: 'สอบย่อย', other: 'สอบ' }

export function examReply(rows: ExamResultRow[], today: string): LineTextMessage {
  if (rows.length === 0) return withMenu(`${NO_DATA}\n(ยังไม่มีผลสอบที่ครูเผยแพร่)`)
  const lines = rows.slice(0, MAX_ITEMS).map((r) => {
    const when = r.exam_date ? ` · ${thaiDate(r.exam_date, today)}` : ''
    return `• ${r.title} (${r.subject_name}, ${EXAM_TYPE[r.exam_type] ?? 'สอบ'}${when}): ${fmt(num(r.score)!)}/${fmt(num(r.max_score)!)}${r.version > 1 ? ' (ปรับปรุงแล้ว)' : ''}`
  })
  return withMenu(`ผลสอบที่ครูเผยแพร่แล้วครับ\n${lines.join('\n')}${rows.length > MAX_ITEMS ? `\n…และอีก ${rows.length - MAX_ITEMS} รายการ` : ''}`)
}

export function announcementsReply(rows: AnnouncementRow[], today: string): LineTextMessage {
  if (rows.length === 0) return withMenu(`${NO_DATA}\n(ยังไม่มีประกาศจากครู)`)
  const items = rows.map((r) => {
    const body = r.body ? `\n${r.body.length > 200 ? `${r.body.slice(0, 200)}…` : r.body}` : ''
    const when = r.published_at ? ` · ${thaiDate(r.published_at, today)}` : ''
    return `${r.pinned ? '📌' : '📢'} ${r.title}\n(${r.subject_name}${when})${body}`
  })
  return withMenu(`ประกาศล่าสุดครับ\n\n${items.join('\n\n')}`)
}

// ---------- score notice (push) ----------

export interface NoticeRow {
  title: string
  subject_name: string
  score: number | string
  max_score: number | string
  version: number
}

export function scoreNotice(r: NoticeRow, includeScore: boolean): LineTextMessage {
  const head = r.version > 1 ? '📣 ครูปรับปรุงผลสอบแล้ว' : '📣 ครูเผยแพร่ผลสอบแล้ว'
  const score = includeScore ? `\nคะแนนของคุณ: ${fmt(num(r.score)!)} / ${fmt(num(r.max_score)!)}` : ''
  return withMenu(`${head}\nวิชา: ${r.subject_name}\nสอบ: ${r.title}${score}\n(พิมพ์ "คะแนนสอบ" เพื่อดูผลสอบทั้งหมด)`)
}
