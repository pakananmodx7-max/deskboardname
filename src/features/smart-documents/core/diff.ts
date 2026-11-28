import { isObject } from './json-path.ts'
import type { DataPath, JsonValue } from './types.ts'

/** Leaf-level differences between two data objects, for change review. */
export interface DataChange {
  path: DataPath
  kind: 'added' | 'removed' | 'changed'
  before: JsonValue | undefined
  after: JsonValue | undefined
}

export function diffData(before: JsonValue | undefined, after: JsonValue | undefined, path: DataPath = []): DataChange[] {
  if (JSON.stringify(before) === JSON.stringify(after)) return []
  if (isObject(before) && isObject(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    return [...keys].sort().flatMap((k) => diffData(before[k], after[k], [...path, k]))
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const n = Math.max(before.length, after.length)
    const out: DataChange[] = []
    for (let i = 0; i < n; i++) out.push(...diffData(before[i], after[i], [...path, i]))
    return out
  }
  if (before === undefined) return [{ path, kind: 'added', before, after }]
  if (after === undefined) return [{ path, kind: 'removed', before, after }]
  return [{ path, kind: 'changed', before, after }]
}
