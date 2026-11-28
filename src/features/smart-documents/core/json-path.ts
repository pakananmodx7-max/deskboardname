import { DocumentCoreError, type DataPath, type JsonObject, type JsonValue } from './types.ts'

/** Immutable get/set helpers over JSON data. Never mutate the input. */

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function cloneJson<T extends JsonValue>(value: T): T {
  return structuredClone(value)
}

export function assertPath(path: unknown): asserts path is DataPath {
  if (!Array.isArray(path) || path.length === 0) {
    throw new DocumentCoreError('invalid_path', 'ตำแหน่งข้อมูลไม่ถูกต้อง')
  }
  for (const part of path) {
    const okKey = typeof part === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(part)
    const okIndex = typeof part === 'number' && Number.isInteger(part) && part >= 0
    if (!okKey && !okIndex) {
      throw new DocumentCoreError('invalid_path', `ตำแหน่งข้อมูลไม่ถูกต้อง: ${String(part)}`)
    }
    // Guard against prototype pollution through crafted keys.
    if (part === '__proto__' || part === 'constructor' || part === 'prototype') {
      throw new DocumentCoreError('invalid_path', 'ตำแหน่งข้อมูลไม่ถูกต้อง')
    }
  }
}

export function getAt(data: JsonValue | undefined, path: DataPath): JsonValue | undefined {
  let current: JsonValue | undefined = data
  for (const part of path) {
    if (typeof part === 'number') {
      if (!Array.isArray(current)) return undefined
      current = current[part]
    } else {
      if (!isObject(current)) return undefined
      current = Object.prototype.hasOwnProperty.call(current, part) ? current[part] : undefined
    }
  }
  return current
}

/** Returns a copy of `data` with `value` at `path`, creating objects/arrays on the way. */
export function setAt(data: JsonObject, path: DataPath, value: JsonValue | undefined): JsonObject {
  assertPath(path)
  return setRec(data, path, 0, value) as JsonObject
}

function setRec(node: JsonValue | undefined, path: DataPath, i: number, value: JsonValue | undefined): JsonValue {
  const part = path[i]
  const last = i === path.length - 1
  if (typeof part === 'number') {
    const arr = Array.isArray(node) ? [...node] : []
    // Only the last step may append; a list item in the middle of a path must exist.
    if (part > arr.length || (!last && part >= arr.length)) throw new DocumentCoreError('invalid_path', 'ตำแหน่งรายการไม่มีอยู่')
    if (last) {
      if (value === undefined) arr.splice(part, 1)
      else arr[part] = value
    } else {
      arr[part] = setRec(arr[part], path, i + 1, value)
    }
    return arr
  }
  const obj: JsonObject = isObject(node) ? { ...node } : {}
  if (last) {
    if (value === undefined) delete obj[part]
    else obj[part] = value
  } else {
    obj[part] = setRec(obj[part], path, i + 1, value)
  }
  return obj
}

export function getArrayAt(data: JsonObject, path: DataPath): JsonValue[] {
  const value = getAt(data, path)
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new DocumentCoreError('invalid_path', 'ตำแหน่งนี้ไม่ใช่รายการ')
  return value
}

/** "committee.groups" / "items[].q" → ["committee", "groups"] (array markers dropped). */
export function dotPath(path: string): string[] {
  return path
    .replace(/\[\]/g, '')
    .split('.')
    .filter((p) => p.length > 0)
}

export function pathLabel(path: DataPath): string {
  return path.map((p) => (typeof p === 'number' ? `[${p + 1}]` : p)).join('.')
}
