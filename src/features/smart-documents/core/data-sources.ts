import type { FieldSchema, JsonObject } from './types.ts'

/**
 * Data Source Registry contract (ADR-0007). Templates and Hermes read
 * system data only through registered sources; each source runs under the
 * caller's own permissions (RLS) and is read-only. Values copied into a
 * document are snapshots (apply_source records key, id and date).
 */

export interface DataSourceRecord {
  id: string
  label: string
  /** Record shaped by the source's recordSchema. */
  value: JsonObject
}

export interface DataSourceQuery {
  text?: string
  filters?: Record<string, string>
  limit?: number
}

export interface DataSource {
  key: string
  label: string
  description: string
  recordSchema: FieldSchema
  search(query: DataSourceQuery): Promise<DataSourceRecord[]>
  resolve(ids: string[], options?: { asOf?: string }): Promise<DataSourceRecord[]>
}

export interface DataSourceRegistry {
  list(): DataSource[]
  get(key: string): DataSource | undefined
}

export function createDataSourceRegistry(sources: DataSource[]): DataSourceRegistry {
  const byKey = new Map<string, DataSource>()
  for (const source of sources) {
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(source.key)) throw new Error(`invalid data source key: ${source.key}`)
    if (byKey.has(source.key)) throw new Error(`duplicate data source key: ${source.key}`)
    byKey.set(source.key, source)
  }
  return {
    list: () => [...byKey.values()],
    get: (key) => byKey.get(key),
  }
}

/** Case/diacritic-insensitive Thai/English match used by in-memory sources. */
export function matchesText(haystack: string, needle: string | undefined): boolean {
  if (!needle) return true
  return haystack.toLocaleLowerCase('th').includes(needle.trim().toLocaleLowerCase('th'))
}
