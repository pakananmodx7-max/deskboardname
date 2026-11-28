import { emptyDataFor, type DataSourceRecord, type FieldSchema, type JsonObject } from '../core/index.ts'

/** Key of the person-name field of a list item ("x-kind": "person"), if any. */
export function personField(item: FieldSchema | undefined): string | null {
  if (!item || item.type !== 'object') return null
  return Object.entries(item.properties ?? {}).find(([, p]) => p['x-kind'] === 'person')?.[0] ?? null
}

/** New list items from picked people: name → person field, position line → "position" if the item has one. */
export function itemsFromPeople(item: FieldSchema, people: DataSourceRecord[]): JsonObject[] {
  const nameKey = personField(item)
  if (!nameKey) return []
  return people.map((p) => {
    const out: JsonObject = { ...emptyDataFor(item), [nameKey]: String(p.value.name ?? p.label) }
    if (item.properties?.position) out.position = String(p.value.positionLine ?? p.value.position ?? '')
    return out
  })
}
