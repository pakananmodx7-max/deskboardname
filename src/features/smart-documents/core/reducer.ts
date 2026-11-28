import { assertPath, getArrayAt, isObject, setAt } from './json-path.ts'
import { fieldKind, isIsoDate, validateData, type ValidationIssue } from './schema.ts'
import { CLIENT_COMMAND_TYPES, DocumentCoreError, type DocumentCommand, type FieldSchema, type JsonObject, type JsonValue } from './types.ts'

/**
 * The single reducer of the Document Command API (ADR-0004):
 *   applyCommand(data, command, schema) → new data
 * Pure and deterministic: no I/O, no clock, no LLM. The Manual Editor,
 * the demo store and (later) the Edge Function used by Hermes all run
 * exactly this function, then validate the result with the same schema.
 */

const MAX_BATCH = 200

export function applyCommand(data: JsonObject, command: DocumentCommand, schema: FieldSchema): JsonObject {
  assertClientCommand(command)
  return apply(data, command, schema, 0)
}

export function applyCommands(data: JsonObject, commands: DocumentCommand[], schema: FieldSchema): JsonObject {
  return commands.reduce((acc, c) => applyCommand(acc, c, schema), data)
}

/** Apply then validate; throws validation_failed with the issues. */
export function applyAndValidate(
  data: JsonObject,
  commands: DocumentCommand[],
  schema: FieldSchema,
  { requireComplete = false }: { requireComplete?: boolean } = {},
): JsonObject {
  const next = applyCommands(data, commands, schema)
  const issues = validateForSave(schema, next, requireComplete)
  if (issues.length > 0) {
    throw new DocumentCoreError('validation_failed', issues[0].message, issues)
  }
  return next
}

/**
 * Drafts may be incomplete (required fields can stay empty while typing);
 * type errors are never allowed. Finalizing requires completeness.
 */
export function validateForSave(schema: FieldSchema, data: JsonObject, requireComplete: boolean): ValidationIssue[] {
  const issues = validateData(schema, data)
  return requireComplete ? issues : issues.filter((i) => i.kind !== 'required')
}

function assertClientCommand(command: DocumentCommand): void {
  if (!isObject(command as unknown as JsonValue) || typeof command.type !== 'string') {
    throw new DocumentCoreError('invalid_command', 'คำสั่งไม่ถูกต้อง')
  }
  if (!(CLIENT_COMMAND_TYPES as readonly string[]).includes(command.type)) {
    throw new DocumentCoreError('invalid_command', `ไม่รองรับคำสั่ง ${command.type}`)
  }
}

function index(value: unknown, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new DocumentCoreError('invalid_path', `${label}ไม่ถูกต้อง`)
  }
  return value
}

function apply(data: JsonObject, c: DocumentCommand, schema: FieldSchema, depth: number): JsonObject {
  switch (c.type) {
    case 'set_field':
      assertPath(c.path)
      if (c.value === undefined) throw new DocumentCoreError('invalid_command', 'ต้องระบุค่า')
      return setAt(data, c.path, c.value)

    case 'clear_field':
      assertPath(c.path)
      return setAt(data, c.path, undefined)

    case 'apply_source':
      assertPath(c.path)
      return setAt(data, c.path, c.value)

    case 'add_block_item': {
      assertPath(c.path)
      const list = [...getArrayAt(data, c.path)]
      const at = c.index === undefined ? list.length : index(c.index, list.length, 'ตำแหน่งที่เพิ่ม')
      list.splice(at, 0, c.item)
      return setAt(data, c.path, list)
    }

    case 'update_block_item': {
      assertPath(c.path)
      const list = [...getArrayAt(data, c.path)]
      const at = index(c.index, list.length - 1, 'ตำแหน่งรายการ')
      const current = list[at]
      if (!isObject(current) || !isObject(c.patch as JsonValue)) {
        throw new DocumentCoreError('invalid_command', 'แก้ไขได้เฉพาะรายการที่เป็นกลุ่มข้อมูล')
      }
      for (const key of Object.keys(c.patch)) assertPath([key])
      list[at] = { ...current, ...c.patch }
      return setAt(data, c.path, list)
    }

    case 'move_block_item': {
      assertPath(c.path)
      const list = [...getArrayAt(data, c.path)]
      const from = index(c.from, list.length - 1, 'ตำแหน่งต้นทาง')
      const to = index(c.to, list.length - 1, 'ตำแหน่งปลายทาง')
      const [item] = list.splice(from, 1)
      list.splice(to, 0, item)
      return setAt(data, c.path, list)
    }

    case 'transfer_block_item': {
      assertPath(c.from?.path)
      assertPath(c.to?.path)
      const source = [...getArrayAt(data, c.from.path)]
      const from = index(c.from.index, source.length - 1, 'ตำแหน่งต้นทาง')
      const [item] = source.splice(from, 1)
      const afterRemove = setAt(data, c.from.path, source)
      const target = [...getArrayAt(afterRemove, c.to.path)]
      const at = c.to.index === undefined ? target.length : index(c.to.index, target.length, 'ตำแหน่งปลายทาง')
      target.splice(at, 0, item)
      return setAt(afterRemove, c.to.path, target)
    }

    case 'remove_block_item': {
      assertPath(c.path)
      const list = [...getArrayAt(data, c.path)]
      const at = index(c.index, list.length - 1, 'ตำแหน่งรายการ')
      list.splice(at, 1)
      return setAt(data, c.path, list)
    }

    case 'shift_year':
      if (typeof c.delta !== 'number' || !Number.isInteger(c.delta) || Math.abs(c.delta) > 100) {
        throw new DocumentCoreError('invalid_command', 'จำนวนปีที่เลื่อนไม่ถูกต้อง')
      }
      return shiftYears(schema, data, c.delta) as JsonObject

    case 'restore_revision':
      if (!isObject(c.data as JsonValue)) throw new DocumentCoreError('invalid_command', 'ข้อมูลฉบับที่จะกู้คืนไม่ถูกต้อง')
      return structuredClone(c.data)

    case 'batch': {
      if (!Array.isArray(c.commands) || c.commands.length === 0 || c.commands.length > MAX_BATCH) {
        throw new DocumentCoreError('invalid_command', 'ชุดคำสั่งไม่ถูกต้อง')
      }
      if (depth > 0) throw new DocumentCoreError('invalid_command', 'ชุดคำสั่งซ้อนกันไม่ได้')
      return c.commands.reduce((acc, inner) => {
        assertClientCommand(inner)
        return apply(acc, inner, schema, depth + 1)
      }, data)
    }

    default:
      throw new DocumentCoreError('invalid_command', 'คำสั่งนี้ใช้ได้เฉพาะระบบ')
  }
}

// ── shift_year: only fields the schema types as year or date ─────────

export function shiftYears(schema: FieldSchema, value: JsonValue | undefined, delta: number): JsonValue | undefined {
  if (value === undefined || value === null || delta === 0) return value
  const kind = fieldKind(schema)
  if (schema.type === 'object' && isObject(value)) {
    const out: JsonObject = { ...value }
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      if (key in out) out[key] = shiftYears(child, out[key], delta) as JsonValue
    }
    return out
  }
  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    return value.map((item) => shiftYears(schema.items as FieldSchema, item, delta) as JsonValue)
  }
  if (kind === 'year') {
    if (typeof value === 'number') return value + delta
    if (typeof value === 'string' && /^\d{4}$/.test(value)) return String(Number(value) + delta)
    return value
  }
  if (kind === 'date' && typeof value === 'string' && isIsoDate(value)) {
    return shiftIsoDate(value, delta)
  }
  return value
}

/** 2024-02-29 + 1 year → 2025-02-28 (clamped to the month's last day). */
export function shiftIsoDate(iso: string, years: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const year = y + years
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate()
  const day = Math.min(d, lastDay)
  return `${String(year).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Lists what shift_year would change, for the review screen. */
export function previewShiftYear(schema: FieldSchema, data: JsonObject, delta: number) {
  const after = shiftYears(schema, data, delta) as JsonObject
  return { after, changed: JSON.stringify(after) !== JSON.stringify(data) }
}

