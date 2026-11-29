import { emptyDataFor, isObject, type DataSourceRecord, type FieldSchema, type JsonObject, type JsonValue } from '../core/index.ts'

/**
 * Automatic Staff Data Binding (ADR-0020 §4). Picking a person copies what
 * the Staff Directory knows into the document — a snapshot, so the
 * document does not change when the directory does, and editing it never
 * touches the directory. Only fields the template declares are written,
 * and a value the directory does not have stays EMPTY (the form then asks
 * for it); nothing is guessed, and no model is involved.
 */

/** Key of the person-name field of a group ("x-kind": "person"), if any. */
export function personField(item: FieldSchema | undefined): string | null {
  if (!item || item.type !== 'object') return null
  return Object.entries(item.properties ?? {}).find(([, p]) => p['x-kind'] === 'person')?.[0] ?? null
}

export type PersonSource = 'directory' | 'external'

const text = (v: unknown): string => (v === undefined || v === null ? '' : String(v).trim())

/**
 * What a registry record says about a person, in the keys templates use.
 * Works for the `staff` source and for `signers` (whose title is the line
 * under the signature).
 */
export function personFromRecord(record: DataSourceRecord, asOf: string): Record<string, string> {
  const v = record.value
  const civil = text(v.civilGrade)
  const units = Array.isArray(v.units) ? v.units.map(text).filter(Boolean) : []
  return {
    name: text(v.name) || record.label,
    prefix: text(v.prefix),
    firstName: text(v.firstName),
    lastName: text(v.lastName),
    // a signer's title ("ผู้อำนวยการโรงเรียน…") is what goes under the signature
    position: text(v.title) || text(v.position),
    grade: civil ? `คศ.${civil.replace(/^คศ\.?/, '').replace(/\.0$/, '')}` : '',
    standing: text(v.academicStanding),
    unit: text(v.primaryUnit) || units[0] || '',
    learningArea: text(v.learningArea),
    staffId: text(v.staffId) || record.id,
    personSource: 'directory',
    asOf,
  }
}

/** keys of a person group that the directory owns (everything it fills) */
export function boundKeys(group: FieldSchema): string[] {
  const nameKey = personField(group)
  return Object.entries(group.properties ?? {})
    .filter(([key, p]) => key === nameKey || p['x-bound'] || p['x-hidden'])
    .map(([key]) => key)
}

/**
 * The group's new value after picking `record`: every directory-owned key
 * is replaced (so position and คศ. follow the new person at once, and a
 * value the new person lacks is cleared, not inherited from the previous
 * one); the keys the user decides — the committee role, a note — are kept.
 */
export function applyPerson(group: FieldSchema, current: JsonValue | undefined, record: DataSourceRecord, asOf: string): JsonObject {
  const nameKey = personField(group)
  const snapshot = personFromRecord(record, asOf)
  const next: JsonObject = { ...emptyDataFor(group), ...(isObject(current) ? current : {}) }
  for (const key of boundKeys(group)) {
    const value = key === nameKey ? snapshot.name : snapshot[key]
    if (value) next[key] = value
    else delete next[key]
  }
  return next
}

/** New list items from picked people — the same binding, one item each. */
export function itemsFromPeople(item: FieldSchema, people: DataSourceRecord[], asOf: string = new Date().toISOString().slice(0, 10)): JsonObject[] {
  if (!personField(item)) return []
  return people.map((person) => applyPerson(item, undefined, person, asOf))
}

/** visible directory-owned fields that are still empty after binding — the form asks for these */
export function missingPersonFields(group: FieldSchema, value: JsonValue | undefined, wanted: string[] = ['position']): { key: string; label: string }[] {
  const data = isObject(value) ? value : {}
  const nameKey = personField(group)
  if (!nameKey || !text(data[nameKey])) return []
  return wanted
    .filter((key) => group.properties?.[key] && !text(data[key]))
    .map((key) => ({ key, label: group.properties?.[key]?.title ?? key }))
}

/** "ครู วิทยฐานะชำนาญการพิเศษ · ฝ่ายบริหารวิชาการ · วิทยาศาสตร์และเทคโนโลยี" */
export function personSummary(value: JsonValue | undefined): string {
  const d = isObject(value) ? value : {}
  const standing = text(d.standing)
  const position = [text(d.position), standing ? `วิทยฐานะ${standing.replace(/^วิทยฐานะ/, '')}` : text(d.grade)].filter(Boolean).join(' ')
  return [position, text(d.unit), text(d.learningArea)].filter(Boolean).join(' · ')
}
