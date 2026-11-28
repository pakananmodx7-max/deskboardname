import type { FieldSchema, JsonObject, JsonValue } from '../core/index.ts'

/** Value helpers for the Phase 4 field kinds (kept out of the component file). */

export interface DocumentImage extends JsonObject { name: string; mime: string; data: string }

export function isDocumentImage(value: JsonValue | undefined): value is DocumentImage {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof value.data === 'string' && typeof value.mime === 'string'
}

/** columns of a table field: the item keys named by x-columns, else every property */
export function tableColumns(item: FieldSchema | undefined, hint: string[] | undefined): [string, FieldSchema][] {
  const properties = item?.properties ?? {}
  const keys = hint?.length ? hint.filter((k) => properties[k]) : Object.keys(properties)
  return keys.map((k) => [k, properties[k]])
}
