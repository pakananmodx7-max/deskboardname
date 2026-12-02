import type { DocumentCommand, FieldSchema, JsonObject } from '../core/index.ts'
import { isTable, type OpenBlock, type OpenContent, type OpenParagraph, type OpenRow, type OpenTable } from '../open/model.ts'

/**
 * A school template made from the school's own committee-order Word file (template 001 and the
 * ones like it). The original file is kept exactly; the template only says WHERE its editable
 * parts are:
 *
 *   - each order's number   — the text after "ที่" of its "ที่ …/…" line
 *   - each order's date     — the text after "สั่ง ณ วันที่"
 *   - each committee table  — a table whose rows are "number | name | position | role"
 *
 * The document's data holds only those parts. Everything else of the page — the wording, the
 * duties, the emblem, the signature block, fonts and spacing — is the original's, untouched. The
 * numbers of a committee table are never data: they are written again from the order of its rows
 * ("๑.", "๑.๑", "๓.๑.๑" …, in the digits the file uses), so adding, removing, reordering or moving
 * a person renumbers the list by itself.
 */

export interface CommitteeMember { name: string; position: string; role: string; staffId?: string }
export interface CommitteeGroup { table: string; members: CommitteeMember[] }
export interface CommitteeOrderData { number: string; date: string }

export interface GroupMap {
  table: string
  /** the heading of the group ("๓.๑ กลุ่มสาระการเรียนรู้ภาษาไทย"), or the order's subject when the table has none */
  label: string
  /** which order (index) the group belongs to */
  order: number
  /** "๓.๑." + n — the part of the number before the person's own number */
  base: string
  /** "๑." ends with a dot; "๑.๑" does not */
  dot: boolean
  thai: boolean
  /** the original row each member index takes its formatting from */
  rows: string[]
}

export interface OrderMap {
  /** the order's subject line, for headings in the form */
  subject: string
  number: string | null
  date: string | null
}

export interface CommitteeDocxMap {
  orders: OrderMap[]
  groups: GroupMap[]
}

const THAI = '๐๑๒๓๔๕๖๗๘๙'
const NUMBER = /^[0-9๐-๙]+(?:\.[0-9๐-๙]+)*\.?$/
const ORDER_START = /^คำสั่ง\S/
const NUMBER_LINE = /^(ที่\s+)/
const DATE_LINE = /^(สั่ง\s*ณ\s*วันที่\s*)/
const SUBJECT_LINE = /^เรื่อง\s+/
const HEADING = /^[0-9๐-๙]+(?:\.[0-9๐-๙]+)*\.?\s+\S/

const textOf = (b: unknown) => (isTable(b) ? '' : String((b as OpenParagraph).text ?? ''))
const cellText = (cell: string[] | undefined) => (cell ?? []).join(' ').trim()

export const toThai = (s: string) => s.replace(/[0-9]/g, (d) => THAI[Number(d)])

/** the number a member at `index` gets in its group */
export function memberNumber(group: Pick<GroupMap, 'base' | 'dot' | 'thai'>, index: number): string {
  const n = String(index + 1)
  return `${group.base}${group.thai ? toThai(n) : n}${group.dot ? '.' : ''}`
}

function numberingOf(first: string): Pick<GroupMap, 'base' | 'dot' | 'thai'> {
  const dot = first.endsWith('.')
  const body = dot ? first.slice(0, -1) : first
  const cut = body.lastIndexOf('.')
  return { base: cut >= 0 ? body.slice(0, cut + 1) : '', dot, thai: /[๐-๙]/.test(first) }
}

/** a committee table: at least one row, every row "number | name | …" with three or more cells */
function isCommitteeTable(table: OpenTable): boolean {
  const rows = table.rows as OpenRow[]
  return rows.length > 0 && rows.every((r) => r.cells.length >= 3 && NUMBER.test(cellText(r.cells[0])) && cellText(r.cells[1]) !== '')
}

/** Finds the orders and committee tables of a Word file's content. Returns null when it is not a committee order. */
export function mapCommitteeDocx(content: OpenContent): CommitteeDocxMap | null {
  const orders: OrderMap[] = []
  const groups: GroupMap[] = []
  let current = -1
  content.body.forEach((block, i) => {
    const text = textOf(block).trim()
    if (!isTable(block)) {
      if (ORDER_START.test(text)) {
        orders.push({ subject: '', number: null, date: null })
        current = orders.length - 1
        return
      }
      if (current < 0) return
      const order = orders[current]
      if (!order.number && NUMBER_LINE.test(text)) order.number = String(block.id)
      else if (!order.subject && SUBJECT_LINE.test(text)) order.subject = text.replace(SUBJECT_LINE, '').trim()
      else if (!order.date && DATE_LINE.test(text)) order.date = String(block.id)
      return
    }
    if (current < 0 || !isCommitteeTable(block)) return
    const rows = block.rows as OpenRow[]
    // the heading just above the table (one or two blocks up), else the order's subject
    let label = ''
    for (let k = i - 1; k >= Math.max(0, i - 2) && !label; k--) {
      const above = textOf(content.body[k]).trim()
      if (isTable(content.body[k])) break
      if (HEADING.test(above)) label = above
    }
    groups.push({
      table: String(block.id),
      label: label || orders[current].subject || `คณะกรรมการ ${groups.length + 1}`,
      order: current,
      ...numberingOf(cellText(rows[0].cells[0])),
      rows: rows.map((r) => String(r.id)),
    })
  })
  if (!orders.length || !groups.length || orders.some((o) => !o.number && !o.date)) return null
  return { orders, groups }
}

/** the data a new document starts with: what the original says */
export function initialData(content: OpenContent, map: CommitteeDocxMap): JsonObject {
  const byId = new Map(content.body.map((b) => [String(b.id), b]))
  const after = (id: string | null, re: RegExp) => (id ? textOf(byId.get(id)).replace(re, '') : '')
  return {
    orders: map.orders.map((o) => ({ number: after(o.number, NUMBER_LINE), date: after(o.date, DATE_LINE) })),
    groups: map.groups.map((g) => {
      const table = byId.get(g.table) as OpenTable
      return {
        table: g.table,
        members: (table.rows as OpenRow[]).map((r) => ({ name: cellText(r.cells[1]), position: cellText(r.cells[2]), role: cellText(r.cells[3]) })),
      }
    }),
  } as unknown as JsonObject
}

const MEMBER: FieldSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', title: 'ชื่อ - สกุล', maxLength: 200 },
    position: { type: 'string', title: 'ตำแหน่ง', maxLength: 300 },
    role: { type: 'string', title: 'หน้าที่ในคณะกรรมการ', maxLength: 200 },
    staffId: { type: 'string', title: 'รหัสบุคลากร', maxLength: 64, 'x-hidden': true },
  },
}

export function committeeSchema(templateId: string, map: CommitteeDocxMap): FieldSchema {
  return {
    type: 'object',
    'x-template-id': templateId,
    'x-committee-docx': map as unknown as JsonObject,
    properties: {
      orders: {
        type: 'array', title: 'คำสั่ง', maxItems: map.orders.length, 'x-hidden': true,
        items: { type: 'object', properties: { number: { type: 'string', title: 'เลขที่คำสั่ง', maxLength: 100 }, date: { type: 'string', title: 'วันที่สั่ง', maxLength: 100 } } },
      },
      groups: {
        type: 'array', title: 'คณะกรรมการ', maxItems: map.groups.length, 'x-hidden': true,
        items: { type: 'object', properties: { table: { type: 'string', maxLength: 64 }, members: { type: 'array', maxItems: 300, items: MEMBER } } },
      },
    },
  }
}

export const committeeMapOf = (schema: FieldSchema | null | undefined): CommitteeDocxMap | null =>
  (schema?.['x-committee-docx'] as unknown as CommitteeDocxMap | undefined) ?? null

export function readData(data: JsonObject, map: CommitteeDocxMap): { orders: CommitteeOrderData[]; groups: CommitteeGroup[] } {
  const orders = Array.isArray(data.orders) ? (data.orders as unknown as CommitteeOrderData[]) : []
  const groups = Array.isArray(data.groups) ? (data.groups as unknown as CommitteeGroup[]) : []
  return {
    orders: map.orders.map((_, i) => ({ number: String(orders[i]?.number ?? ''), date: String(orders[i]?.date ?? '') })),
    groups: map.groups.map((g) => {
      const found = groups.find((x) => x?.table === g.table)
      return { table: g.table, members: Array.isArray(found?.members) ? found.members.map((m) => ({ name: String(m?.name ?? ''), position: String(m?.position ?? ''), role: String(m?.role ?? ''), ...(m?.staffId ? { staffId: String(m.staffId) } : {}) })) : [] }
    }),
  }
}

/**
 * The content of the page for this data: the original content with the editable parts replaced.
 * The page, the Word export and the PDF all come from this — one source.
 */
export function buildContent(original: OpenContent, map: CommitteeDocxMap, data: JsonObject): OpenContent {
  const { orders, groups } = readData(data, map)
  const fields = new Map<string, string>()
  map.orders.forEach((o, i) => {
    if (o.number) fields.set(o.number, orders[i].number)
    if (o.date) fields.set(o.date, orders[i].date)
  })
  const groupOf = new Map(map.groups.map((g, i) => [g.table, { map: g, data: groups[i] }]))
  const body = original.body.flatMap((block): OpenBlock[] => {
    const id = String(block.id)
    if (isTable(block)) {
      const g = groupOf.get(id)
      if (!g) return [block]
      // an empty committee has no table (Word does not allow a table without rows); its heading stays
      if (!g.data.members.length) return []
      const original = block.rows as OpenRow[]
      const width = original[0]?.cells.length ?? 4
      const rows: OpenRow[] = g.data.members.map((m, i) => {
        const cells = [[memberNumber(g.map, i)], [m.name], [m.position], [m.role]]
        while (cells.length < width) cells.push([''])
        return { ...(g.map.rows[i] ? { id: g.map.rows[i] } : { like: g.map.rows[g.map.rows.length - 1] }), cells: cells.slice(0, width) }
      })
      return [{ id, rows }]
    }
    const value = fields.get(id)
    if (value === undefined) return [block]
    const text = textOf(block)
    const re = text.match(NUMBER_LINE) ? NUMBER_LINE : DATE_LINE
    const lead = text.match(re)?.[1] ?? ''
    return [{ ...(block as OpenParagraph), text: `${lead}${value}` }]
  })
  return { ...original, body }
}

/** data paths of the parts the page marks as editable (the yellow marks of the editor only) */
export function editablePaths(content: OpenContent, map: CommitteeDocxMap): Set<string> {
  const ids = new Set<string>([...map.orders.flatMap((o) => [o.number, o.date].filter((x): x is string => !!x)), ...map.groups.map((g) => g.table)])
  const out = new Set<string>()
  content.body.forEach((b, i) => {
    if (ids.has(String(b.id))) out.add(isTable(b) ? `body.${i}` : `body.${i}.text`)
  })
  return out
}

/**
 * An edit made on the page, as the command the form would send: the text after "ที่" / "สั่ง ณ
 * วันที่" of an order line, or the name / position / role of one member. The number column is
 * never edited (it is written from the order of the rows); anything else is not editable.
 */
export function commandForEdit(built: OpenContent, map: CommitteeDocxMap, data: JsonObject, path: string, text: string): DocumentCommand | null {
  const parts = path.split('.')
  const index = Number(parts[1])
  const block = built.body[index]
  if (parts[0] !== 'body' || !block) return null
  const id = String(block.id)
  if (parts[2] === 'text') {
    const order = map.orders.findIndex((o) => o.number === id || o.date === id)
    if (order < 0) return null
    const key = map.orders[order].number === id ? 'number' : 'date'
    const re = key === 'number' ? NUMBER_LINE : DATE_LINE
    return { type: 'set_field', path: ['orders', order, key], value: text.replace(re, '').trimEnd() }
  }
  // body.<i>.rows.<r>.cells.<c>.<p>
  if (parts[2] !== 'rows' || parts[4] !== 'cells') return null
  const row = Number(parts[3])
  const column = Number(parts[5])
  const key = (['', 'name', 'position', 'role'] as const)[column]
  if (!key) return null
  const groups = Array.isArray(data.groups) ? (data.groups as unknown as CommitteeGroup[]) : []
  const g = groups.findIndex((x) => x?.table === id)
  if (g < 0 || !groups[g].members?.[row]) return null
  return { type: 'set_field', path: ['groups', g, 'members', row, key], value: text.replace(/\s+/g, ' ').trim() }
}

/** where a group is in the document's data (its index in `groups`), by its table */
export function groupIndex(data: JsonObject, table: string): number {
  const groups = Array.isArray(data.groups) ? (data.groups as unknown as CommitteeGroup[]) : []
  return groups.findIndex((x) => x?.table === table)
}
