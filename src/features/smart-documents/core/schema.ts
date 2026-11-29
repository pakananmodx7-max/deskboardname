import { isObject } from './json-path.ts'
import type { DataPath, FieldKind, FieldSchema, JsonObject, JsonValue } from './types.ts'

/**
 * Validator for the documented JSON Schema subset in types.ts (no external
 * dependency, so it runs unchanged in the browser and in Deno).
 * Messages are Thai and point at the field the user can see.
 */

export interface ValidationIssue {
  path: DataPath
  /** required = an empty required field (allowed in drafts); invalid = wrong type/value (never allowed) */
  kind: 'required' | 'invalid'
  message: string
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export function isIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 1000) return false
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

function label(schema: FieldSchema, path: DataPath): string {
  return schema.title ?? String(path[path.length - 1] ?? 'เอกสาร')
}

/**
 * Same rules as the server (smart_doc_validate_data in migration 0034);
 * parity is tested with supabase/tests/fixtures/smart_doc_validation_cases.json.
 * Fields the schema does not declare are invalid.
 */
export function validateData(schema: FieldSchema, data: JsonValue | undefined): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!isObject(data as JsonValue)) return [{ path: [], kind: 'invalid', message: 'ข้อมูลเอกสารต้องเป็นกลุ่มข้อมูล' }]
  walk(schema, data, [], issues, 0)
  return issues
}

const MAX_DEPTH = 32

function walk(schema: FieldSchema, value: JsonValue | undefined, path: DataPath, issues: ValidationIssue[], depth: number): void {
  if (depth > MAX_DEPTH) return void issues.push({ path, kind: 'invalid', message: 'ข้อมูลซ้อนลึกเกินไป' })
  if (value === undefined || value === null) return // presence is checked by "required"
  const name = label(schema, path)
  switch (schema.type) {
    case 'object': {
      if (!isObject(value)) return void issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นกลุ่มข้อมูล` })
      for (const key of Object.keys(value)) {
        if (!schema.properties || !Object.prototype.hasOwnProperty.call(schema.properties, key)) {
          issues.push({ path: [...path, key], kind: 'invalid', message: `${key}: ไม่มีช่องนี้ในแบบฟอร์ม` })
        }
      }
      for (const key of schema.required ?? []) {
        const v = value[key]
        if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) {
          const child = schema.properties?.[key]
          issues.push({ path: [...path, key], kind: 'required', message: `กรุณากรอก ${child?.title ?? key}` })
        }
      }
      for (const [key, child] of Object.entries(schema.properties ?? {})) {
        walk(child, value[key], [...path, key], issues, depth + 1)
      }
      return
    }
    case 'array': {
      if (!Array.isArray(value)) return void issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นรายการ` })
      if (schema.minItems !== undefined && value.length < schema.minItems) {
        issues.push({ path, kind: 'invalid', message: `${name}: ต้องมีอย่างน้อย ${schema.minItems} รายการ` })
      }
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        issues.push({ path, kind: 'invalid', message: `${name}: มีได้ไม่เกิน ${schema.maxItems} รายการ` })
      }
      if (schema.items) value.forEach((item, i) => walk(schema.items as FieldSchema, item, [...path, i], issues, depth + 1))
      return
    }
    case 'string': {
      if (typeof value !== 'string') return void issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นข้อความ` })
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        issues.push({ path, kind: 'invalid', message: `${name}: ต้องยาวอย่างน้อย ${schema.minLength} ตัวอักษร` })
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        issues.push({ path, kind: 'invalid', message: `${name}: ยาวได้ไม่เกิน ${schema.maxLength} ตัวอักษร` })
      }
      if (schema.format === 'date' && value !== '' && !isIsoDate(value)) {
        issues.push({ path, kind: 'invalid', message: `${name}: วันที่ไม่ถูกต้อง` })
      }
      break
    }
    case 'number':
    case 'integer': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return void issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นตัวเลข` })
      if (schema.type === 'integer' && !Number.isInteger(value)) issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นจำนวนเต็ม` })
      if (schema.minimum !== undefined && value < schema.minimum) issues.push({ path, kind: 'invalid', message: `${name}: ต้องไม่น้อยกว่า ${schema.minimum}` })
      if (schema.maximum !== undefined && value > schema.maximum) issues.push({ path, kind: 'invalid', message: `${name}: ต้องไม่เกิน ${schema.maximum}` })
      break
    }
    case 'boolean': {
      if (typeof value !== 'boolean') issues.push({ path, kind: 'invalid', message: `${name}: ต้องเป็นใช่/ไม่ใช่` })
      break
    }
  }
  if (schema.enum && !schema.enum.includes(value as never)) {
    issues.push({ path, kind: 'invalid', message: `${name}: ค่าไม่อยู่ในตัวเลือก` })
  }
}

/** Is the schema itself usable? (Checked when a template version is saved.) */
export function validateSchemaDefinition(schema: unknown, path: DataPath = []): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!isObject(schema as JsonValue)) return [{ path, kind: 'invalid', message: 'โครงสร้างแบบฟอร์มต้องเป็น object' }]
  const s = schema as unknown as FieldSchema
  const types = ['object', 'array', 'string', 'number', 'integer', 'boolean']
  if (!types.includes(s.type)) issues.push({ path, kind: 'invalid', message: `ชนิดข้อมูลไม่รองรับ: ${String(s.type)}` })
  if (path.length === 0 && s.type !== 'object') issues.push({ path, kind: 'invalid', message: 'ระดับบนสุดต้องเป็น object' })
  if (s.type === 'object') {
    for (const [key, child] of Object.entries(s.properties ?? {})) {
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key)) issues.push({ path: [...path, key], kind: 'invalid', message: `ชื่อช่องไม่ถูกต้อง: ${key}` })
      issues.push(...validateSchemaDefinition(child, [...path, key]))
    }
    for (const key of s.required ?? []) {
      if (!s.properties?.[key]) issues.push({ path, kind: 'invalid', message: `ช่องบังคับ ${key} ไม่มีในโครงสร้าง` })
    }
  }
  if (s.type === 'array') {
    if (!s.items) issues.push({ path, kind: 'invalid', message: 'รายการต้องระบุ items' })
    else issues.push(...validateSchemaDefinition(s.items, [...path, 0]))
  }
  return issues
}

/** Empty data object shaped by the schema (defaults applied). */
export function emptyDataFor(schema: FieldSchema): JsonObject {
  const out: JsonObject = {}
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    if (child.default !== undefined) out[key] = structuredClone(child.default)
    else if (child.type === 'array') out[key] = []
    else if (child.type === 'object') out[key] = emptyDataFor(child)
  }
  return out
}

/** Field kind for UI and for shift_year, from x-kind or the schema shape. */
export function fieldKind(schema: FieldSchema): FieldKind {
  if (schema['x-kind']) return schema['x-kind']
  if (schema.type === 'object') return 'group'
  if (schema.type === 'array') return schema['x-source']?.multiple || (schema.items?.enum && schema.items.type === 'string') ? 'multi-select' : 'list'
  if (schema.type === 'boolean') return 'boolean'
  if (schema.type === 'number' || schema.type === 'integer') return 'number'
  if (schema.format === 'date') return 'date'
  if (schema.enum) return 'choice'
  return 'text'
}

/** Sections of an object schema in display order: [section title | '', fields]. */
export function sectionsOf(schema: FieldSchema): { title: string; optionalKey: string | null; fields: [string, FieldSchema][] }[] {
  const out: { title: string; optionalKey: string | null; fields: [string, FieldSchema][] }[] = []
  for (const [key, child] of orderedProperties(schema)) {
    if (child['x-hidden']) continue
    const title = child['x-section'] ?? ''
    const last = out[out.length - 1]
    if (last && last.title === title && title !== '') last.fields.push([key, child])
    else out.push({ title, optionalKey: null, fields: [[key, child]] })
  }
  for (const section of out) {
    const optional = section.fields.filter(([, f]) => f['x-optional'])
    if (section.title && optional.length === 1 && section.fields.length === 1) section.optionalKey = optional[0][0]
  }
  return out
}

/** Properties of an object schema in display order. */
export function orderedProperties(schema: FieldSchema): [string, FieldSchema][] {
  return Object.entries(schema.properties ?? {}).sort(
    ([, a], [, b]) => (a['x-order'] ?? Number.MAX_SAFE_INTEGER) - (b['x-order'] ?? Number.MAX_SAFE_INTEGER),
  )
}
