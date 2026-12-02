import type { DocumentCommand, FieldSchema, JsonObject } from '../core/index.ts'
import { isTable, type OpenBlock, type OpenContent, type OpenParagraph, type OpenRow, type OpenTable } from '../open/model.ts'

/**
 * A school template made from an activity order (template 002 and the ones like it): an order that
 * appoints committees for one event, each committee a table "name | position | role" followed by
 * its numbered duties, then a schedule and notes. The original file is kept exactly; the template
 * says where its editable parts are:
 *
 *   fields     the order number, the signing date, and — inside the opening paragraph — the date
 *              of the day, the date of the activity and the venue. A field's text is replaced
 *              wherever the original shows it (the schedule heading repeats date and venue).
 *   groups     each committee table (its people) and its duties ("๑. …", renumbered)
 *   schedule   the paragraphs of the schedule ("เวลา …"), each edited as a whole
 *   notes      the paragraphs from "หมายเหตุ" on
 *
 * Every other character of the file stays the original's.
 */

export interface ActivityMember { name: string; position: string; role: string; staffId?: string }
export interface ActivityGroup { table: string; name: string; members: ActivityMember[]; duties: string[] }

export type FieldKey = 'orderNumber' | 'signDate' | 'eventDate' | 'activityDate' | 'venue'
export const FIELD_LABELS: Record<FieldKey, string> = {
  orderNumber: 'เลขที่คำสั่ง',
  signDate: 'วันที่สั่ง (สั่ง ณ วันที่)',
  eventDate: 'วันสำคัญ (ด้วยวันที่ … ของทุกปี)',
  activityDate: 'วันจัดกิจกรรม',
  venue: 'สถานที่',
}

/** a paragraph as fixed text and field slots, in order */
export type Segment = string | { field: FieldKey }

export interface ActivityGroupMap {
  table: string
  /** the heading(s) above the table, for the form */
  label: string
  /** the heading right above the table ("๒.๑ ฝ่าย…"): its name (after the number) can be edited */
  heading: string | null
  /** "มีหน้าที่" and the duty paragraphs under it */
  dutiesHead: string | null
  duties: string[]
  /** "๑. " — what separates a duty's number from its text, and the digits */
  dutySep: string
  thai: boolean
  rows: string[]
}

export interface ActivityDocxMap {
  fields: Partial<Record<FieldKey, string>>
  /** paragraph id → its segments (only paragraphs that hold a field) */
  slots: Record<string, Segment[]>
  groups: ActivityGroupMap[]
  schedule: string[]
  notes: string[]
}

const THAI = '๐๑๒๓๔๕๖๗๘๙'
const toThai = (s: string) => s.replace(/[0-9]/g, (d) => THAI[Number(d)])
const textOf = (b: unknown) => (isTable(b) ? '' : String((b as OpenParagraph).text ?? ''))
const cellText = (cell: string[] | undefined) => (cell ?? []).join(' ').trim()
const DUTY = /^([0-9๐-๙]+)(\.\s*)/
const HEAD = /^([0-9๐-๙]+(?:\.[0-9๐-๙]+)*\.?\s+)/
const ROLE = /กรรมการ|เลขานุการ|ประธาน/

function isCommitteeTable(t: OpenTable): boolean {
  const rows = t.rows as OpenRow[]
  return rows.length > 0 && rows.every((r) => r.cells.length === 3 && cellText(r.cells[0]) !== '') && rows.filter((r) => ROLE.test(cellText(r.cells[2]))).length >= Math.ceil(rows.length / 2)
}

/** the text of a field in the original, and where it sits in the paragraph that defines it */
const FIELD_PATTERNS: { key: FieldKey; line: RegExp; value: (m: RegExpExecArray) => { at: number; text: string } }[] = [
  { key: 'orderNumber', line: /^(ที่\s+)(.+)$/s, value: (m) => ({ at: m[1].length, text: m[2] }) },
  { key: 'signDate', line: /^(สั่ง\s*ณ\s*วันที่\s*)(.+)$/s, value: (m) => ({ at: m[1].length, text: m[2] }) },
  { key: 'eventDate', line: /^(ด้วยวันที่\s*)(.+?)(ของทุกปี)/s, value: (m) => ({ at: m[1].length, text: m[2] }) },
  { key: 'activityDate', line: /(วัน(?:จันทร์|อังคาร|พุธ|พฤหัสบดี|ศุกร์|เสาร์|อาทิตย์)ที่\s*[0-9๐-๙]+\s+\S+\s+พ\.ศ\.\s*[0-9๐-๙]{4})/, value: (m) => ({ at: m.index, text: m[1] }) },
  { key: 'venue', line: /(\sณ\s)(.+?)(\sเพื่อ)/s, value: (m) => ({ at: m.index + m[1].length, text: m[2] }) },
]

/** Finds the parts of an activity order. Returns null when the file is not one. */
export function mapActivityDocx(content: OpenContent): ActivityDocxMap | null {
  const body = content.body
  const fields: Partial<Record<FieldKey, string>> = {}
  const groups: ActivityGroupMap[] = []
  const owned = new Set<string>()
  const firstTable = body.findIndex((b) => isTable(b))

  // a heading ("๒. คณะกรรมการ…", "๒.๑ ฝ่าย…") is followed by a committee table or by its sub-heading; a duty is not
  const SUB = /^[0-9๐-๙]+\.[0-9๐-๙]/
  const arabic = (s: string) => Number(s.replace(/[๐-๙]/g, (d) => String(THAI.indexOf(d))))
  const isHeading = (k: number) => {
    const next = body[k + 1]
    const own = textOf(body[k]).trim()
    const num = /^([0-9๐-๙]+)\./.exec(own)?.[1]
    // "๒. …" followed by "๒.๑ …" (its FIRST sub-committee) is a heading; "๒. …" or "๓. …" followed by "๒.๒ …" is the last duty before it
    const sub = /^([0-9๐-๙]+)\.([0-9๐-๙]+)/.exec(textOf(next).trim())
    return !!next && ((isTable(next) && isCommitteeTable(next)) || SUB.test(own) || (!!num && !!sub && arabic(sub[1]) === arabic(num) && arabic(sub[2]) === 1))
  }
  // the duties: numbered 1, 2, 3 … right under a "มีหน้าที่"
  const dutyIds = new Set<string>()
  const dutyRun = (from: number): string[] => {
    const ids: string[] = []
    for (let k = from; k < body.length && !isTable(body[k]); k++) {
      const m = /^([0-9๐-๙]+)\.\s/.exec(textOf(body[k]).trim())
      if (!m || arabic(m[1]) !== ids.length + 1 || isHeading(k)) break
      ids.push(String(body[k].id))
    }
    return ids
  }
  body.forEach((block, i) => {
    if (/^มีหน้าที่\s*$/.test(textOf(block).trim())) dutyRun(i + 1).forEach((id) => dutyIds.add(id))
  })
  // the committees: table, then "มีหน้าที่", then numbered duties
  body.forEach((block, i) => {
    if (!isTable(block) || !isCommitteeTable(block)) return
    // the headings just above the table: "๒.๑ …" and the "๒. …" it belongs to
    const labels: string[] = []
    for (let k = i - 1; k >= 0 && labels.length < 2; k--) {
      const above = textOf(body[k]).trim()
      if (isTable(body[k]) || dutyIds.has(String(body[k].id)) || /^มีหน้าที่/.test(above)) break
      if (!/^[0-9๐-๙]+(\.[0-9๐-๙]+)*\.?\s+\S/.test(above)) break
      labels.unshift(above)
      if (/^[0-9๐-๙]+\.\s/.test(above)) break
    }
    let dutiesHead: string | null = null
    let duties: string[] = []
    let sep = '. '
    let thai = true
    if (i + 1 < body.length && /^มีหน้าที่\s*$/.test(textOf(body[i + 1]).trim())) {
      dutiesHead = String(body[i + 1].id)
      duties = dutyRun(i + 2)
      const m = duties.length ? DUTY.exec(textOf(body[i + 2])) : null
      if (m) { sep = m[2]; thai = /[๐-๙]/.test(m[1]) }
    }
    const headingAt = labels.length ? i - 1 : -1
    groups.push({ table: String(block.id), label: labels.join(' · ') || `คณะกรรมการ ${groups.length + 1}`, heading: headingAt >= 0 ? String(body[headingAt].id) : null, dutiesHead, duties, dutySep: sep, thai, rows: (block.rows as OpenRow[]).map((r) => String(r.id)) })
    if (headingAt >= 0) owned.add(String(body[headingAt].id))
    if (dutiesHead) owned.add(dutiesHead)
    duties.forEach((d) => owned.add(d))
  })
  if (!groups.length) return null

  // the schedule: "เวลา …" paragraphs and what continues them, up to an empty paragraph
  const schedule: string[] = []
  const start = body.findIndex((b) => /^เวลา\s/.test(textOf(b).trim()) && !owned.has(String(b.id)))
  if (start >= 0) for (let k = start; k < body.length && !isTable(body[k]) && textOf(body[k]).trim(); k++) schedule.push(String(body[k].id))
  // the notes: from "หมายเหตุ" to the end
  const notes: string[] = []
  const noteAt = body.findIndex((b) => /^หมายเหตุ/.test(textOf(b).trim()))
  if (noteAt >= 0) for (let k = noteAt; k < body.length && !isTable(body[k]); k++) if (textOf(body[k]).trim()) notes.push(String(body[k].id))
  ;[...schedule, ...notes].forEach((id) => owned.add(id))

  // the fields: their own lines before the committees (number) and after them (signing date); the opening paragraph
  const paragraphs = body.filter((b) => !isTable(b) && !owned.has(String(b.id))) as OpenParagraph[]
  const firstTableAt = (id: string) => body.findIndex((b) => String(b.id) === id) < firstTable
  for (const p of FIELD_PATTERNS) {
    const source = paragraphs.find((b) => {
      if (p.key === 'orderNumber' && !firstTableAt(String(b.id))) return false
      if (p.key === 'signDate' && firstTableAt(String(b.id))) return false
      if ((p.key === 'eventDate' || p.key === 'activityDate' || p.key === 'venue') && !/^ด้วย/.test(b.text.trim())) return false
      return p.line.test(b.text)
    })
    if (!source) continue
    const m = p.line.exec(source.text)!
    const value = p.value(m).text.trim()
    if (value) fields[p.key] = value
  }
  if (!fields.orderNumber && !fields.signDate) return null

  // every place the original shows a field's value becomes a slot (number and signing date: their own line only)
  const slots: Record<string, Segment[]> = {}
  for (const b of paragraphs) {
    let segments: Segment[] = [b.text]
    for (const key of ['orderNumber', 'signDate', 'eventDate', 'activityDate', 'venue'] as FieldKey[]) {
      const value = fields[key]
      if (!value) continue
      if (key === 'orderNumber' && !/^ที่\s/.test(b.text)) continue
      if (key === 'signDate' && !/^สั่ง\s*ณ\s*วันที่/.test(b.text)) continue
      if (key === 'eventDate' && !/^ด้วย/.test(b.text.trim())) continue
      segments = segments.flatMap((s) => {
        if (typeof s !== 'string' || !s.includes(value)) return [s]
        const parts = s.split(value)
        return parts.flatMap((part, i) => (i === 0 ? [part] : [{ field: key }, part]))
      })
    }
    if (segments.some((s) => typeof s !== 'string')) slots[String(b.id)] = segments.filter((s) => s !== '')
  }
  return { fields, slots, groups, schedule, notes }
}

export interface ActivityData { fields: Record<FieldKey, string>; groups: ActivityGroup[]; schedule: string[]; notes: string[] }

/** the data a new document starts with: what the original says */
export function activityInitialData(content: OpenContent, map: ActivityDocxMap): JsonObject {
  const byId = new Map(content.body.map((b) => [String(b.id), b]))
  const dutyText = (id: string) => textOf(byId.get(id)).replace(DUTY, '')
  return {
    fields: Object.fromEntries((Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => [k, map.fields[k] ?? ''])),
    groups: map.groups.map((g) => ({
      table: g.table,
      name: g.heading ? textOf(byId.get(g.heading)).replace(HEAD, '') : '',
      members: ((byId.get(g.table) as OpenTable).rows as OpenRow[]).map((r) => ({ name: cellText(r.cells[0]), position: cellText(r.cells[1]), role: cellText(r.cells[2]) })),
      duties: g.duties.map(dutyText),
    })),
    schedule: map.schedule.map((id) => textOf(byId.get(id))),
    notes: map.notes.map((id) => textOf(byId.get(id))),
  } as unknown as JsonObject
}

export function readActivity(data: JsonObject, map: ActivityDocxMap): ActivityData {
  const raw = (data.fields ?? {}) as Record<string, unknown>
  const groups = Array.isArray(data.groups) ? (data.groups as unknown as ActivityGroup[]) : []
  const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x ?? '')) : [])
  return {
    fields: Object.fromEntries((Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => [k, String(raw[k] ?? map.fields[k] ?? '')])) as Record<FieldKey, string>,
    groups: map.groups.map((g) => {
      const found = groups.find((x) => x?.table === g.table)
      return {
        table: g.table,
        name: String(found?.name ?? ''),
        members: Array.isArray(found?.members) ? found.members.map((m) => ({ name: String(m?.name ?? ''), position: String(m?.position ?? ''), role: String(m?.role ?? ''), ...(m?.staffId ? { staffId: String(m.staffId) } : {}) })) : [],
        duties: list(found?.duties),
      }
    }),
    schedule: Array.isArray(data.schedule) ? list(data.schedule) : [],
    notes: Array.isArray(data.notes) ? list(data.notes) : [],
  }
}

const dutyNumber = (g: Pick<ActivityGroupMap, 'thai' | 'dutySep'>, i: number) => `${g.thai ? toThai(String(i + 1)) : String(i + 1)}${g.dutySep}`

/** paragraphs of a list in the data: the original ones in order, new ones copied from the last, missing ones removed */
function listBlocks(ids: string[], texts: string[]): OpenParagraph[] {
  return texts.map((text, i) => (ids[i] ? { id: ids[i], text } : { like: ids[ids.length - 1], text }))
}

/** The page's content for this data — the page, the Word file and the PDF all come from it. */
export function buildActivityContent(original: OpenContent, map: ActivityDocxMap, data: JsonObject): OpenContent {
  const d = readActivity(data, map)
  const groupOf = new Map(map.groups.map((g, i) => [g.table, { map: g, data: d.groups[i] }]))
  const headingOf = new Map(map.groups.filter((g) => g.heading).map((g) => [g.heading!, groupOf.get(g.table)!]))
  const dutyOwner = new Map<string, { map: ActivityGroupMap; data: ActivityGroup }>()
  for (const g of map.groups) for (const id of g.duties) dutyOwner.set(id, groupOf.get(g.table)!)
  const first = (ids: string[]) => ids[0]
  const out: OpenBlock[] = []
  for (const block of original.body) {
    const id = String(block.id)
    if (isTable(block)) {
      const g = groupOf.get(id)
      if (!g) { out.push(block); continue }
      if (!g.data.members.length) continue
      out.push({ id, rows: g.data.members.map((m, i) => ({ ...(g.map.rows[i] ? { id: g.map.rows[i] } : { like: g.map.rows[g.map.rows.length - 1] }), cells: [[m.name], [m.position], [m.role]] })) })
      continue
    }
    const head = headingOf.get(id)
    if (head) {
      const text = textOf(block)
      out.push({ ...(block as OpenParagraph), text: `${text.match(HEAD)?.[1] ?? ''}${head.data.name}` })
      continue
    }
    const owner = dutyOwner.get(id)
    if (owner) {
      // the whole list is written where its first original paragraph was
      if (id === first(owner.map.duties)) out.push(...listBlocks(owner.map.duties, owner.data.duties.map((t, i) => `${dutyNumber(owner.map, i)}${t}`)))
      continue
    }
    if (map.schedule.includes(id)) {
      if (id === first(map.schedule)) out.push(...listBlocks(map.schedule, d.schedule))
      continue
    }
    if (map.notes.includes(id)) {
      if (id === first(map.notes)) out.push(...listBlocks(map.notes, d.notes))
      continue
    }
    const segments = map.slots[id]
    if (segments) {
      out.push({ ...(block as OpenParagraph), text: segments.map((s) => (typeof s === 'string' ? s : d.fields[s.field])).join('') })
      continue
    }
    out.push(block)
  }
  return { ...original, body: out }
}

/** where each field's text sits in the built page (for the yellow marks), and which paragraphs are edited as a whole */
export function activityMarks(built: OpenContent, map: ActivityDocxMap, data: JsonObject): { whole: Set<string>; ranges: Map<string, [number, number][]> } {
  const d = readActivity(data, map)
  const whole = new Set<string>()
  const ranges = new Map<string, [number, number][]>()
  const groupTables = new Set(map.groups.map((g) => g.table))
  const listIds = new Set([...map.groups.flatMap((g) => g.duties), ...map.schedule, ...map.notes, ...map.groups.flatMap((g) => (g.heading ? [g.heading] : []))])
  built.body.forEach((b, i) => {
    const id = String(b.id ?? '')
    const like = String((b as { like?: string }).like ?? '')
    if (isTable(b)) {
      if (groupTables.has(id)) whole.add(`body.${i}`)
      return
    }
    if (listIds.has(id) || listIds.has(like)) { whole.add(`body.${i}.text`); return }
    const segments = map.slots[id]
    if (!segments) return
    const marks: [number, number][] = []
    let at = 0
    for (const s of segments) {
      const text = typeof s === 'string' ? s : d.fields[s.field]
      if (typeof s !== 'string') marks.push([at, at + text.length])
      at += text.length
    }
    ranges.set(`body.${i}.text`, marks)
  })
  return { whole, ranges }
}

/** An edit made on the page, as the command the form would send (whole-paragraph parts and table cells). */
export function activityCommandForEdit(built: OpenContent, map: ActivityDocxMap, data: JsonObject, path: string, text: string): DocumentCommand | null {
  const parts = path.split('.')
  const block = built.body[Number(parts[1])]
  if (parts[0] !== 'body' || !block) return null
  const id = String(block.id ?? '')
  const like = String((block as { like?: string }).like ?? '')
  const groups = Array.isArray(data.groups) ? (data.groups as unknown as ActivityGroup[]) : []
  if (parts[2] === 'rows' && parts[4] === 'cells') {
    const key = (['name', 'position', 'role'] as const)[Number(parts[5])]
    const g = groups.findIndex((x) => x?.table === id)
    const row = Number(parts[3])
    if (!key || g < 0 || !groups[g].members?.[row]) return null
    return { type: 'set_field', path: ['groups', g, 'members', row, key], value: text.replace(/\s+/g, ' ').trim() }
  }
  if (parts[2] !== 'text') return null
  // which list the paragraph is in, and its index in that list (counted on the page)
  const indexIn = (ids: string[]) => {
    let n = -1
    for (let k = 0; k <= Number(parts[1]); k++) {
      const b = built.body[k]
      const bid = String(b.id ?? '')
      const blike = String((b as { like?: string }).like ?? '')
      if (ids.includes(bid) || ids.includes(blike)) n++
      else if (n >= 0 && k < Number(parts[1])) n = -1
    }
    return n
  }
  for (const [gi, g] of map.groups.entries()) {
    if (g.heading && g.heading === id) {
      const at = groups.findIndex((x) => x?.table === g.table)
      return at < 0 ? null : { type: 'set_field', path: ['groups', at, 'name'], value: text.replace(HEAD, '').trim() }
    }
    if (g.duties.includes(id) || g.duties.includes(like)) {
      const at = groups.findIndex((x) => x?.table === g.table)
      const i = indexIn(g.duties)
      return at < 0 || i < 0 ? null : { type: 'set_field', path: ['groups', at, 'duties', i], value: text.replace(DUTY, '').trim() }
    }
    void gi
  }
  if (map.schedule.includes(id) || map.schedule.includes(like)) return { type: 'set_field', path: ['schedule', indexIn(map.schedule)], value: text }
  if (map.notes.includes(id) || map.notes.includes(like)) return { type: 'set_field', path: ['notes', indexIn(map.notes)], value: text }
  return null
}

const MEMBER: FieldSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', title: 'ชื่อ - สกุล', maxLength: 200 },
    position: { type: 'string', title: 'ตำแหน่ง', maxLength: 300 },
    role: { type: 'string', title: 'หน้าที่ในคณะกรรมการ', maxLength: 200 },
    staffId: { type: 'string', maxLength: 64, 'x-hidden': true },
  },
}
const TEXTS = (title: string, max: number): FieldSchema => ({ type: 'array', title, maxItems: max, 'x-hidden': true, items: { type: 'string', maxLength: 4000 } })

export function activitySchema(templateId: string, map: ActivityDocxMap): FieldSchema {
  return {
    type: 'object',
    'x-template-id': templateId,
    'x-activity-docx': map as unknown as JsonObject,
    properties: {
      fields: {
        type: 'object', title: 'ข้อมูลคำสั่ง', 'x-hidden': true,
        properties: Object.fromEntries((Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => [k, { type: 'string', title: FIELD_LABELS[k], maxLength: 300 }])),
      },
      groups: {
        type: 'array', title: 'คณะกรรมการ', maxItems: map.groups.length, 'x-hidden': true,
        items: { type: 'object', properties: { table: { type: 'string', maxLength: 64 }, name: { type: 'string', title: 'ชื่อฝ่าย', maxLength: 300 }, members: { type: 'array', maxItems: 300, items: MEMBER }, duties: TEXTS('หน้าที่', 100) } },
      },
      schedule: TEXTS('กำหนดการ', 100),
      notes: TEXTS('หมายเหตุ', 50),
    },
  }
}

export const activityMapOf = (schema: FieldSchema | null | undefined): ActivityDocxMap | null =>
  (schema?.['x-activity-docx'] as unknown as ActivityDocxMap | undefined) ?? null

export const activityGroupIndex = (data: JsonObject, table: string) => (Array.isArray(data.groups) ? (data.groups as unknown as ActivityGroup[]) : []).findIndex((x) => x?.table === table)
