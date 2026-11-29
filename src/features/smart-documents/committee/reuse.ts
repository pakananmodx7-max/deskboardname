import { applyCommands, isObject, type DocumentCommand, type FieldSchema, type JsonObject, type JsonValue, type SmartDocument } from '../core/index.ts'
import { committeeUnits, refreshPositions, unitTitle, type DirectoryIndex, type PositionChange } from './model.ts'

/**
 * Reusing earlier orders (Phase 5A). Everything here is a lookup in the
 * school's own documents — no model, no invented wording: a duty offered
 * for a division is a duty that division really had in an earlier order.
 */

const text = (v: JsonValue | undefined): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** "คณะกรรมการฝ่ายสถานที่และโสตทัศนูปกรณ์" and "ฝ่ายสถานที่ และโสตฯ" → comparable keys */
export function unitNameKey(name: string): string {
  return name
    .replace(/^\s*[\d๐-๙.]+\s*/, '')
    .replace(/^(คณะกรรมการ|คณะทำงาน|กรรมการ)\s*/, '')
    .replace(/^(ฝ่าย|งาน)\s*/, '')
    .replace(/[\s.ฯ]/g, '')
}

export type OrderDocument = Pick<SmartDocument, 'id' | 'title' | 'data' | 'updatedAt' | 'status' | 'categoryKey'>

/** earlier documents that hold a committee, newest first */
export function previousOrders(documents: OrderDocument[], currentId: string): OrderDocument[] {
  return documents
    .filter((d) => d.id !== currentId && d.status !== 'cancelled' && committeeUnits(d.data).length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export interface DutySuggestion {
  documentId: string
  documentTitle: string
  unitName: string
  duties: string[]
}

/**
 * Duties the same division had in earlier orders. A division matches when
 * its name, without "คณะกรรมการ" / "ฝ่าย" and spaces, is the same, or one
 * contains the other. Identical sets of duties are offered once.
 */
export function dutySuggestions(documents: OrderDocument[], currentId: string, unitName: string, limit = 6): DutySuggestion[] {
  const key = unitNameKey(unitName)
  if (key.length < 2) return []
  const seen = new Set<string>()
  const out: DutySuggestion[] = []
  for (const doc of previousOrders(documents, currentId)) {
    for (const unit of committeeUnits(doc.data)) {
      const other = unitNameKey(unit.name)
      if (other.length < 2 || !(other === key || other.includes(key) || key.includes(other))) continue
      const duties = unit.duties.map((d) => text(d.text)).filter(Boolean)
      const signature = duties.join('\n')
      if (!duties.length || seen.has(signature)) continue
      seen.add(signature)
      out.push({ documentId: doc.id, documentTitle: doc.title, unitName: unit.name, duties })
      if (out.length >= limit) return out
    }
  }
  return out
}

/** division names used in earlier orders that the current one does not have yet, most used first */
export function unitNameSuggestions(documents: OrderDocument[], currentId: string, current: JsonObject, extra: string[] = []): string[] {
  const have = new Set(committeeUnits(current).map((u) => unitNameKey(u.name)))
  const count = new Map<string, { name: string; n: number }>()
  for (const name of [...previousOrders(documents, currentId).flatMap((d) => committeeUnits(d.data).map((u) => u.name)), ...extra]) {
    const key = unitNameKey(name)
    if (!key || have.has(key)) continue
    const entry = count.get(key) ?? { name, n: 0 }
    entry.n += 1
    count.set(key, entry)
  }
  return [...count.values()].sort((a, b) => b.n - a.n).map((e) => e.name)
}

/** a command as a flat list (a batch is never nested in another) */
export const flatten = (command: DocumentCommand): DocumentCommand[] => (command.type === 'batch' ? command.commands : [command])

export type ReuseMode = 'structure' | 'with-people'

/** the committee of an earlier order: divisions and duties, with or without the people */
export function committeeFrom(source: JsonObject, mode: ReuseMode): JsonObject[] {
  const unit = (u: JsonObject, sub: boolean): JsonObject => ({
    name: text(u.name),
    members: mode === 'with-people' ? list(u.members).map((m) => ({ ...m })) : [],
    duties: list(u.duties).map((d) => ({ text: text(d.text) })).filter((d) => d.text),
    ...(sub ? {} : { subs: list(u.subs).map((s) => unit(s, true)) }),
  })
  return list(source.groups).map((g) => unit(g, false))
}

export interface ReusePlan {
  command: DocumentCommand
  units: number
  people: number
  changes: PositionChange[]
  missing: { unit: string; name: string; reason: string }[]
}

/**
 * One command (one undo) that puts the committee of an earlier order into
 * this one and, when people come along, re-binds them to the directory as
 * of THIS order's date. The report says what changed and who could not be
 * found — those people stay in the list for the user to decide.
 */
export function reusePlan(current: JsonObject, schema: FieldSchema, source: JsonObject, mode: ReuseMode, item: FieldSchema, directory: DirectoryIndex, asOf: string): ReusePlan {
  const groups = committeeFrom(source, mode)
  const replace: DocumentCommand = { type: 'set_field', path: ['groups'], value: groups }
  const after = applyCommands(current, [replace], schema)
  const refreshed = mode === 'with-people' ? refreshPositions(after, item, directory, asOf) : { command: null, changes: [], missing: [] }
  const units = committeeUnits(after)
  return {
    // the reducer does not nest batches: the refresh is spread into this one
    command: refreshed.command ? { type: 'batch', commands: [replace, ...flatten(refreshed.command)] } : replace,
    units: units.length,
    people: units.reduce((n, u) => n + u.members.length, 0),
    changes: refreshed.changes,
    missing: refreshed.missing,
  }
}

/** short description of an earlier order for the reuse list */
export function orderSummary(doc: OrderDocument): string {
  const units = committeeUnits(doc.data)
  const people = units.reduce((n, u) => n + u.members.length, 0)
  return `${units.length} ฝ่าย · ${people} รายชื่อ · ${units.slice(0, 3).map(unitTitle).join(', ')}${units.length > 3 ? ' …' : ''}`
}
