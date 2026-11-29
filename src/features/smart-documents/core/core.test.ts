import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  applyAndValidate,
  applyCommand,
  COMMAND_CATALOG,
  CLIENT_COMMAND_TYPES,
  createDataSourceRegistry,
  diffData,
  DocumentCoreError,
  emptyDataFor,
  formatValue,
  shiftIsoDate,
  toArabicDigits,
  toThaiDigits,
  validateData,
  validateForSave,
  validateSchemaDefinition,
  type DocumentCommand,
  type FieldSchema,
  type JsonObject,
} from './index.ts'
import { DEMO_EXAM_DRAFT, DEMO_ORDER_2568, DEMO_TEMPLATES } from '../demo/demo-templates.ts'

const schemaOf = (id: string) => DEMO_TEMPLATES.find((t) => t.template.id === id)!.version.fieldSchema
const ORDER = schemaOf('tpl-order')
const EXAM = schemaOf('tpl-exam')

describe('core is portable (browser + Deno)', () => {
  it('core files import only relative .ts modules — no @/ alias, React or Supabase', () => {
    const dir = path.dirname(new URL(import.meta.url).pathname)
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))) {
      const src = readFileSync(path.join(dir, file), 'utf8')
      for (const [, spec] of src.matchAll(/from '([^']+)'/g)) {
        expect(spec, `${file} imports ${spec}`).toMatch(/^\.\/[a-z-]+\.ts$/)
      }
    }
  })
})

describe('every demo template schema is valid and type-agnostic', () => {
  it.each(DEMO_TEMPLATES.map((t) => [t.template.categoryKey, t.version.fieldSchema] as const))('%s', (_key, schema) => {
    expect(validateSchemaDefinition(schema)).toEqual([])
  })

  it('rejects broken schemas', () => {
    expect(validateSchemaDefinition({ type: 'string' })).not.toEqual([])
    expect(validateSchemaDefinition({ type: 'object', properties: { 'bad key': { type: 'string' } } })).not.toEqual([])
    expect(validateSchemaDefinition({ type: 'object', required: ['missing'], properties: {} })).not.toEqual([])
    expect(validateSchemaDefinition({ type: 'object', properties: { list: { type: 'array' } } })).not.toEqual([])
  })
})

describe('reducer: commands are pure and deterministic', () => {
  const data: JsonObject = structuredClone(DEMO_ORDER_2568)

  it('set_field / clear_field without mutating the input', () => {
    const before = JSON.stringify(data)
    const next = applyCommand(data, { type: 'set_field', path: ['activity', 'name'], value: 'ใหม่' }, ORDER)
    expect((next.activity as JsonObject).name).toBe('ใหม่')
    expect(JSON.stringify(data)).toBe(before)
    expect('signer' in applyCommand(data, { type: 'clear_field', path: ['signer'] }, ORDER)).toBe(false)
  })

  it('add / update / move / remove block items', () => {
    const p = ['groups', 0, 'members']
    let next = applyCommand(data, { type: 'add_block_item', path: p, item: { name: 'ก', role: 'กรรมการ' } }, ORDER)
    expect(((next.groups as JsonObject[])[0].members as JsonObject[]).length).toBe(3)
    next = applyCommand(next, { type: 'update_block_item', path: p, index: 2, patch: { position: 'ครู' } }, ORDER)
    expect(((next.groups as JsonObject[])[0].members as JsonObject[])[2]).toEqual({ name: 'ก', role: 'กรรมการ', position: 'ครู' })
    next = applyCommand(next, { type: 'move_block_item', path: p, from: 2, to: 0 }, ORDER)
    expect(((next.groups as JsonObject[])[0].members as JsonObject[])[0].name).toBe('ก')
    next = applyCommand(next, { type: 'remove_block_item', path: p, index: 0 }, ORDER)
    expect(((next.groups as JsonObject[])[0].members as JsonObject[]).length).toBe(2)
  })

  it('transfer_block_item moves a person between groups (committee drag & drop)', () => {
    const next = applyCommand(data, { type: 'transfer_block_item', from: { path: ['groups', 1, 'members'], index: 0 }, to: { path: ['groups', 0, 'members'] } }, ORDER)
    const groups = next.groups as JsonObject[]
    expect((groups[0].members as JsonObject[]).map((m) => m.name)).toContain('นายทดลอง วิทยา')
    expect((groups[1].members as JsonObject[]).length).toBe(1)
  })

  it('batch applies in order as one revision', () => {
    const next = applyCommand(
      data,
      { type: 'batch', commands: [{ type: 'set_field', path: ['subject'], value: 'A' }, { type: 'set_field', path: ['subject'], value: 'B' }] },
      ORDER,
    )
    expect(next.subject).toBe('B')
  })

  it('rejects bad input', () => {
    const bad: [DocumentCommand, string][] = [
      [{ type: 'set_field', path: [], value: 1 }, 'invalid_path'],
      [{ type: 'set_field', path: ['__proto__'], value: 1 }, 'invalid_path'],
      [{ type: 'remove_block_item', path: ['groups'], index: 9 }, 'invalid_path'],
      [{ type: 'move_block_item', path: ['subject'], from: 0, to: 1 }, 'invalid_path'],
      [{ type: 'add_block_item', path: ['groups', 5, 'members'], item: {} }, 'invalid_path'],
      [{ type: 'shift_year', delta: 1.5 }, 'invalid_command'],
      [{ type: 'batch', commands: [] }, 'invalid_command'],
      [{ type: 'batch', commands: [{ type: 'batch', commands: [{ type: 'shift_year', delta: 1 }] }] }, 'invalid_command'],
      [{ type: 'create_from_template', templateVersionId: 'x' }, 'invalid_command'],
      [{ type: 'apply_change_set', changeSetId: 'x', commands: [] }, 'invalid_command'],
      [{ type: 'unknown' } as unknown as DocumentCommand, 'invalid_command'],
    ]
    for (const [cmd, code] of bad) {
      try {
        applyCommand(data, cmd, ORDER)
        throw new Error(`expected ${code} for ${JSON.stringify(cmd)}`)
      } catch (err) {
        expect((err as DocumentCoreError).code, JSON.stringify(cmd)).toBe(code)
      }
    }
  })
})

describe('shift_year changes only year/date fields', () => {
  it('moves every date of last year\'s order by one year and leaves text alone', () => {
    const next = applyCommand(DEMO_ORDER_2568, { type: 'shift_year', delta: 1 }, ORDER)
    expect(next.issueDate).toBe('2026-08-01')
    expect((next.activity as JsonObject).startDate).toBe('2026-08-18')
    expect((next.activity as JsonObject).endDate).toBe('2026-08-22')
    // free text that contains a year is NOT rewritten (ADR-0004/0010)
    expect((next.activity as JsonObject).name).toBe('กิจกรรมสัปดาห์วิทยาศาสตร์ ประจำปีการศึกษา 2568')
    expect(next.orderNumber).toBe('45/2568')
    const changed = diffData(DEMO_ORDER_2568, next).map((c) => c.path.join('.'))
    expect(changed).toEqual(['academicYear', 'activity.endDate', 'activity.startDate', 'issueDate'])
  })

  it('moves Buddhist-era year fields (x-kind year)', () => {
    const next = applyCommand(DEMO_EXAM_DRAFT, { type: 'shift_year', delta: 1 }, EXAM)
    expect(next.academicYear).toBe(2570)
    expect(next.examDate).toBe('2028-02-15')
    expect(next.subject).toBe('วิทยาศาสตร์ 5')
  })

  it('clamps 29 February', () => {
    expect(shiftIsoDate('2024-02-29', 1)).toBe('2025-02-28')
    expect(shiftIsoDate('2023-02-28', 1)).toBe('2024-02-28')
  })
})

describe('validation', () => {
  it('drafts may be incomplete, but never mistyped; final needs everything', () => {
    const empty = emptyDataFor(EXAM)
    expect(validateForSave(EXAM, empty, false)).toEqual([])
    expect(validateForSave(EXAM, empty, true).map((i) => i.kind)).toContain('required')
    expect(() => applyAndValidate(empty, [{ type: 'set_field', path: ['academicYear'], value: 'สองพัน' }], EXAM)).toThrow(/ตัวเลข/)
    expect(() => applyAndValidate(empty, [{ type: 'set_field', path: ['examDate'], value: '2026-02-30' }], EXAM)).toThrow(/วันที่/)
    expect(() => applyAndValidate(empty, [{ type: 'set_field', path: ['semester'], value: '9' }], EXAM)).toThrow(/ตัวเลือก/)
  })

  it('validates nested repeatable blocks', () => {
    const choices = Array.from({ length: 9 }, (_, i) => ({ text: `ตัวเลือก ${i + 1}` }))
    const issues = validateData(EXAM, { ...DEMO_EXAM_DRAFT, parts: [{ title: 'ตอนที่ 1', passages: [], items: [{ kind: 'choice', text: 'q', choices }] }] })
    expect(issues.some((i) => i.path.join('.') === 'parts.0.items.0.choices')).toBe(true)
  })
})

describe('validation parity with the server (shared fixture)', () => {
  const file = new URL('../../../../supabase/tests/fixtures/smart_doc_validation_cases.json', import.meta.url)
  const cases = JSON.parse(readFileSync(file, 'utf8')) as { name: string; schema: FieldSchema; data: JsonObject; draft: boolean; final: boolean }[]
  it('has enough cases', () => expect(cases.length).toBeGreaterThanOrEqual(30))
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(validateForSave(c.schema, c.data, false).length === 0, 'draft').toBe(c.draft)
    expect(validateForSave(c.schema, c.data, true).length === 0, 'final').toBe(c.final)
  })
})

describe('numerals and Thai dates (ADR-0010)', () => {
  it('converts digits both ways', () => {
    expect(toThaiDigits('123/2569')).toBe('๑๒๓/๒๕๖๙')
    expect(toArabicDigits('๑๒๓/๒๕๖๙')).toBe('123/2569')
  })

  it('formats dates in Buddhist era with the chosen numerals', () => {
    expect(formatValue('2026-12-01', 'date-official', 'thai')).toBe('๑ ธันวาคม พ.ศ. ๒๕๖๙')
    expect(formatValue('2026-12-01', 'date-long', 'arabic')).toBe('1 ธันวาคม 2569')
    expect(formatValue('2026-12-01', 'date-short', 'thai')).toBe('๑ ธ.ค. ๖๙')
    expect(formatValue(2569, 'buddhist-year', 'thai')).toBe('๒๕๖๙')
  })

  it('never rewrites digits inside free text', () => {
    expect(formatValue('ท21101 สูตร x^2', undefined, 'thai')).toBe('ท21101 สูตร x^2')
    expect(formatValue(12, undefined, 'thai')).toBe('๑๒')
    expect(formatValue(null, 'number', 'thai')).toBe('')
  })
})

describe('command catalog for Hermes', () => {
  it('describes every client command exactly once; restore is not for agents', () => {
    expect(COMMAND_CATALOG.map((c) => c.type).sort()).toEqual([...CLIENT_COMMAND_TYPES].sort())
    expect(COMMAND_CATALOG.find((c) => c.type === 'restore_revision')?.agentAllowed).toBe(false)
    expect(COMMAND_CATALOG.every((c) => c.deterministic)).toBe(true)
  })
})

describe('data source registry contract', () => {
  const source = (key: string) => ({ key, label: key, description: '', recordSchema: { type: 'object' } as FieldSchema, search: async () => [], resolve: async () => [] })
  it('rejects invalid and duplicate keys', () => {
    expect(() => createDataSourceRegistry([source('Bad Key')])).toThrow()
    expect(() => createDataSourceRegistry([source('staff'), source('staff')])).toThrow()
    expect(createDataSourceRegistry([source('staff')]).get('staff')?.key).toBe('staff')
  })
})
