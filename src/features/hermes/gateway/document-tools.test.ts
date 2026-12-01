import { describe, expect, it } from 'vitest'

import { AGENT_CATALOG } from '../../../../supabase/functions/_shared/hermes/catalog.ts'
import { toJsonSchema, validateArgs } from '../../../../supabase/functions/_shared/tool-schema.ts'
import {
  AGENT_DOCUMENT_COMMANDS,
  checkCommands,
  checkIntent,
  completenessOf,
  DOCUMENT_INTENTS,
  staffIdsOf,
  DOCUMENT_DESCRIPTIONS,
  DOCUMENT_LIMITS,
  DOCUMENT_SCHEMAS,
  DOCUMENT_TOOLS,
  DocumentInputError,
  fieldsWithinBudget,
  outlineOf,
  parseDocumentTools,
  readPath,
} from '../../../../supabase/functions/_shared/hermes/documents.ts'
import { usageLabel } from '../../hermes-assistant/assistant-backend'
import { suggestionsFor } from '../../hermes-assistant/page-context'
import { AGENT_FORBIDDEN_API } from '../../smart-documents/agent/tool-map.ts'
import { COMMAND_CATALOG } from '../../smart-documents/core/command-catalog.ts'
import { expandCommands, EXPANDABLE_INTENTS, IntentError } from '../../smart-documents/agent/expand-intents.ts'
import type { DataSource, DataSourceRecord } from '../../smart-documents/core/data-sources.ts'
import type { FieldSchema, JsonObject } from '../../smart-documents/core/types.ts'
import { viewRequest } from '@/services/hermes-request-view'

describe('document tools of the assistant (Phase 6D)', () => {
  it('are off until the owner names them: deploying the function enables none', () => {
    expect(parseDocumentTools(undefined).size).toBe(0)
    expect(parseDocumentTools('').size).toBe(0)
    expect(parseDocumentTools('read').has('search_documents')).toBe(true)
    expect(parseDocumentTools('read').has('propose_document_changes')).toBe(false)
    expect(parseDocumentTools('read').has('reuse_document')).toBe(false)
    expect(parseDocumentTools('all').size).toBe(DOCUMENT_TOOLS.length)
    expect(parseDocumentTools('search_staff, not_a_tool, set_assignment_scores_bulk')).toEqual(new Set(['search_staff']))
  })
  it('every tool has a schema, a Thai description and a catalog entry; the earlier 22 tools are untouched', () => {
    for (const name of DOCUMENT_TOOLS) {
      expect(DOCUMENT_SCHEMAS[name].type).toBe('object')
      expect(DOCUMENT_DESCRIPTIONS[name].length).toBeGreaterThan(20)
      expect(AGENT_CATALOG.find((t) => t.name === name)?.group).toBe('document')
    }
    expect(AGENT_CATALOG.filter((t) => t.group !== 'document').length).toBe(22)
    expect(AGENT_CATALOG.find((t) => t.name === 'propose_document_changes')?.kind).toBe('propose')
  })
  it('the commands an agent may propose are exactly the ones the Document core marks agentAllowed', () => {
    expect([...AGENT_DOCUMENT_COMMANDS].sort()).toEqual(COMMAND_CATALOG.filter((c) => c.agentAllowed).map((c) => c.type).sort())
    expect((AGENT_DOCUMENT_COMMANDS as readonly string[]).includes('restore_revision')).toBe(false)
  })
  it('no tool wraps what stays the teacher\'s own act (accept, finalise, cancel, delete, restore, verify, import)', () => {
    const names = DOCUMENT_TOOLS.join(' ')
    for (const forbidden of AGENT_FORBIDDEN_API) expect(names.toLowerCase()).not.toContain(forbidden.toLowerCase())
    expect(names).not.toMatch(/accept|finali[sz]e|cancel|delete|restore|verify|import/)
  })
  it('a Change Set is checked before it is stored: known commands only, also inside a batch, bounded', () => {
    expect(checkCommands([{ type: 'set_field', path: ['a'], value: 1 }, { type: 'update_block_item', path: ['members'], index: 0, patch: {} }, { type: 'batch', commands: [{ type: 'shift_year', delta: 1 }] }])).toHaveLength(3)
    // the Document core takes array paths: text, a prototype key or a negative index never reaches the database
    for (const path of ['a', ['__proto__'], ['a', -1], [], ['a b']]) expect(() => checkCommands([{ type: 'set_field', path, value: 1 }])).toThrow(DocumentInputError)
    for (const bad of [[], 'x', [{ type: 'restore_revision' }], [{ type: 'batch', commands: [{ type: 'finalize' }] }], [{ no: 'type' }], [[]], Array.from({ length: DOCUMENT_LIMITS.commands + 1 }, () => ({ type: 'clear_field', path: ['a'] }))]) {
      expect(() => checkCommands(bad)).toThrow(DocumentInputError)
    }
    expect(() => checkCommands([{ type: 'set_field', path: ['a'], value: 'x'.repeat(DOCUMENT_LIMITS.commandChars) }])).toThrow(DocumentInputError)
  })
  it('reads a field by path without ever following a prototype, and cuts to the budget', () => {
    const data = { subject: 'เรื่อง', members: [{ name: 'ก' }, { name: 'ข' }], nested: { a: { b: 1 } } }
    expect(readPath(data, 'members[1].name')).toBe('ข')
    expect(readPath(data, 'nested.a.b')).toBe(1)
    for (const path of ['__proto__', 'constructor', 'members.length', 'members[9].name', 'a b', '']) expect(readPath(data, path)).toBeUndefined()
    const big = { text: 'ก'.repeat(DOCUMENT_LIMITS.fieldChars * 2), small: 'x' }
    const cut = fieldsWithinBudget(big, ['text', 'small'])
    expect(cut.truncated).toBe(true)
    expect(JSON.stringify(cut.fields).length).toBeLessThan(DOCUMENT_LIMITS.fieldChars + 400)
    expect(fieldsWithinBudget(data, ['nope']).fields[0]).toEqual({ path: 'nope', value: null, missing: true })
  })
  it('an outline carries structure and sizes, never content', () => {
    const outline = outlineOf({ subject: 'ข้อความลับ', members: [{ name: 'ชื่อจริง' }], signer: { name: 'ผอ.' }, year: 2569, empty: null })
    expect(outline).toEqual([
      { path: 'subject', kind: 'text', size: 10 },
      { path: 'members', kind: 'list', size: 1 },
      { path: 'signer', kind: 'group', size: 1 },
      { path: 'year', kind: 'number', size: 1 },
      { path: 'empty', kind: 'empty', size: 0 },
    ])
    expect(JSON.stringify(outline)).not.toMatch(/ข้อความลับ|ชื่อจริง|ผอ\./)
  })
})

describe('what the teacher sees', () => {
  it('a request for a new draft is labelled in Thai', () => {
    const v = viewRequest({ id: 'r', tool_name: 'reuse_document', summary: 's', status: 'pending', expires_at: '2999-01-01T00:00:00Z', created_at: 'x', args_hash: 'a'.repeat(64), preview: { title: 'คำสั่งปี 2569', source: 'คำสั่งปี 2568', sourceStatus: 'ฉบับจริง', sourceYear: '2568' } })!
    expect(v.kind).toBe('สร้างฉบับร่างจากเอกสารเดิม')
    expect(v.fields.map((f) => f.label)).toEqual(['ชื่อ', 'เอกสารต้นฉบับ', 'สถานะของต้นฉบับ', 'ปีการศึกษาของต้นฉบับ'])
  })
  it('usage is what the runtime reported — and says so when it reported no tokens', () => {
    expect(usageLabel({ model: 'm', inputTokens: 1240, outputTokens: 96, durationMs: 3623 })).toBe('1,240 + 96 โทเคน (เข้า + ออก) · 3.6 วินาที · m')
    expect(usageLabel({ model: null, inputTokens: null, outputTokens: null, durationMs: 900 })).toBe('ไม่ทราบจำนวนโทเคน (ระบบ AI ไม่ได้รายงาน) · 0.9 วินาที')
    expect(usageLabel(undefined)).toBe('')
  })
  it('the documents page offers document help', () => {
    expect(suggestionsFor('documents').map((s) => s.label)).toContain('สรุปเอกสารนี้')
  })
})

describe('prebuilt intents: the server accepts a name, the Studio\'s builders do the work', () => {
  const STAFF = '44444444-4444-4444-8444-444444444444'
  const record = (id: string, name: string): DataSourceRecord => ({ id, label: name, value: { staffId: id, fullName: name, positionLine: 'ครู' } })
  const staff = (records: DataSourceRecord[]): DataSource => ({ key: 'staff', label: 'บุคลากร', description: '', recordSchema: { type: 'object', properties: {} } as FieldSchema, search: () => Promise.resolve(records), resolve: (ids) => Promise.resolve(records.filter((r) => ids.includes(r.id))) })
  const orderSchema = { type: 'object', properties: { groups: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, members: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, role: { type: 'string' } } } } } } } } } as unknown as FieldSchema
  const order: JsonObject = { groups: [{ name: 'ฝ่ายอำนวยการ', members: [], duties: [], subs: [] }] }

  it('the two lists are the same: every intent the server accepts can be compiled, and nothing else', () => {
    expect([...DOCUMENT_INTENTS].sort()).toEqual([...EXPANDABLE_INTENTS].sort())
  })
  it('the server checks the name, the size and the staff ids — never the meaning', () => {
    expect(checkIntent('change_year', { delta: 1 })).toEqual({ name: 'change_year', params: { delta: 1 } })
    expect(checkIntent('renumber', undefined).params).toEqual({})
    for (const bad of ['accept', 'finalize', 'restore_revision', '', 5]) expect(() => checkIntent(bad, {})).toThrow(DocumentInputError)
    expect(() => checkIntent('change_year', [])).toThrow(DocumentInputError)
    expect(() => checkIntent('exam.import_text', { text: 'x'.repeat(70_000) })).toThrow(DocumentInputError)
    expect(staffIdsOf({ staffIds: [STAFF, STAFF] })).toEqual([STAFF])
    for (const bad of [['not-an-id'], [], 'x', Array.from({ length: 61 }, () => STAFF)]) expect(() => staffIdsOf({ staffIds: bad })).toThrow(DocumentInputError)
  })
  it('year change is one deterministic command', async () => {
    expect(await expandCommands([{ type: 'intent', name: 'change_year', params: { delta: 1 } }], {}, orderSchema, { asOf: '2026-06-24' })).toEqual([{ type: 'shift_year', delta: 1 }])
    await expect(expandCommands([{ type: 'intent', name: 'change_year', params: { delta: 0 } }], {}, orderSchema, { asOf: '2026-06-24' })).rejects.toThrow(IntentError)
  })
  it('committee members come from the directory by id: the name and position are the directory\'s, an unknown id adds nobody', async () => {
    const deps = { staff: staff([record(STAFF, 'นางตัวอย่าง ครูภาษาไทย')]), asOf: '2026-06-24' }
    const commands = await expandCommands([{ type: 'intent', name: 'committee.add_members', params: { unit: '1', staffIds: [STAFF] } }], order, orderSchema, deps)
    expect(commands).toHaveLength(1)
    expect(commands[0]).toMatchObject({ type: 'add_block_item', path: ['groups', 0, 'members'] })
    expect(JSON.stringify(commands[0])).toContain('กรรมการ')
    await expect(expandCommands([{ type: 'intent', name: 'committee.add_members', params: { unit: '1', staffIds: ['55555555-5555-4555-8555-555555555555'] } }], order, orderSchema, deps)).rejects.toThrow(/ทะเบียนบุคลากร/)
    await expect(expandCommands([{ type: 'intent', name: 'committee.add_members', params: { unit: '9', staffIds: [STAFF] } }], order, orderSchema, deps)).rejects.toThrow(/ไม่พบฝ่าย/)
    await expect(expandCommands([{ type: 'intent', name: 'committee.add_members', params: { unit: '1', staffIds: [STAFF] } }], order, orderSchema, { asOf: '2026-06-24' })).rejects.toThrow(IntentError)
  })
  it('a whole exam is built from text by the existing parser, not by model-written commands', async () => {
    const text = '1. เมืองหลวงของไทยคือข้อใด\nก. เชียงใหม่\nข. กรุงเทพมหานคร\nค. ขอนแก่น\nง. ภูเก็ต\n2. 1 + 1 เท่ากับเท่าใด\nก. 1\nข. 2\nค. 3\nง. 4'
    const commands = await expandCommands([{ type: 'intent', name: 'exam.import_text', params: { text, mode: 'new-parts' } }], { parts: [], choiceCount: 4 }, { type: 'object', properties: {} } as FieldSchema, { asOf: '2026-06-24' })
    expect(JSON.stringify(commands)).toContain('กรุงเทพมหานคร')
    expect(commands.length).toBeGreaterThanOrEqual(1)
    await expect(expandCommands([{ type: 'intent', name: 'exam.import_text', params: { text: 'ไม่มีข้อสอบในนี้' } }], { parts: [] }, { type: 'object', properties: {} } as FieldSchema, { asOf: 'x' })).rejects.toThrow(IntentError)
  })
  it('ordinary commands pass through; an unknown intent is an error the teacher sees', async () => {
    const plain = { type: 'set_field', path: ['a'], value: 1 }
    expect(await expandCommands([plain], {}, orderSchema, { asOf: 'x' })).toEqual([plain])
    await expect(expandCommands([{ type: 'intent', name: 'finalize', params: {} }], {}, orderSchema, { asOf: 'x' })).rejects.toThrow(IntentError)
  })
})

describe('completeness check (program logic, no content returned)', () => {
  const schema = { type: 'object', required: ['subject', 'order_date'], properties: { subject: { type: 'string', title: 'เรื่อง' }, order_date: { type: 'string', title: 'วันที่' }, note: { type: 'string', title: 'หมายเหตุ' }, members: { type: 'array', title: 'รายชื่อ', items: { type: 'object', required: ['name'], properties: { name: { type: 'string', title: 'ชื่อ' } } } } } }
  it('reports required fields that are empty, blanks still to fill, and optional gaps — by field name only', () => {
    const result = completenessOf(schema, { subject: '............', order_date: '', members: [{ name: 'ชื่อจริง' }, { name: '' }] })
    expect(result.complete).toBe(false)
    expect(result.missingRequired).toEqual([{ path: 'order_date', title: 'วันที่' }, { path: 'members[1].name', title: 'ชื่อ' }])
    expect(result.placeholders).toEqual([{ path: 'subject', title: 'เรื่อง' }])
    expect(result.emptyOptional).toEqual([{ path: 'note', title: 'หมายเหตุ' }])
    expect(JSON.stringify(result)).not.toContain('ชื่อจริง')
  })
  it('a filled document is complete; a broken schema reports nothing rather than failing', () => {
    expect(completenessOf(schema, { subject: 'ก', order_date: '2026-06-24', note: 'x', members: [{ name: 'ข' }] }).complete).toBe(true)
    expect(completenessOf(null, {}).complete).toBe(true)
  })
})

describe('what the model provider is given', () => {
  const walk = (node: unknown, at: string, out: string[]) => {
    if (!node || typeof node !== 'object') return
    const n = node as Record<string, unknown>
    if ('freeForm' in n) out.push(`${at}: freeForm leaked`)
    if (n.type === 'array' && !n.items) out.push(`${at}: array without items`)
    if (n.type === 'object' && at !== '' && Object.keys((n.properties as object) ?? {}).length === 0) out.push(`${at}: nested object without properties`)
    for (const [k, v] of Object.entries((n.properties as object) ?? {})) walk(v, `${at}.${k}`, out)
    if (n.items) walk(n.items, `${at}[]`, out)
  }
  it('every document tool schema is strict-provider safe: no private flag, arrays have items, nested objects have properties', () => {
    const problems: string[] = []
    for (const [name, schema] of Object.entries(DOCUMENT_SCHEMAS)) {
      const local: string[] = []
      walk(toJsonSchema(schema as never), '', local)
      problems.push(...local.map((p) => `${name}${p}`))
    }
    expect([...new Set(problems)]).toEqual([])
  })
  it('a path sent as text digits is read as an index; other text stays a key', () => {
    const [c] = checkCommands([{ type: 'set_field', path: ['members', '0', 'name'], value: 'x' }])
    expect(c.path).toEqual(['members', 0, 'name'])
    const [d] = checkCommands([{ type: 'set_field', path: ['order_date'], value: '2026-06-24' }])
    expect(d.path).toEqual(['order_date'])
  })
  it('the generic validator still accepts real arguments for both proposal tools', () => {
    expect(validateArgs(DOCUMENT_SCHEMAS.propose_document_changes as never, { documentId: '44444444-4444-4444-8444-444444444444', baseSeq: 1, summary: 's', commands: [{ type: 'set_field', path: ['a'], value: 'b' }] }).ok).toBe(true)
    expect(validateArgs(DOCUMENT_SCHEMAS.propose_document_intent as never, { documentId: '44444444-4444-4444-8444-444444444444', baseSeq: 1, summary: 's', intent: 'exam.create', params: { parts: [{ kind: 'choice', count: 10 }], somethingElse: 1 } }).ok).toBe(true)
  })
})

describe('search text of the document tools', () => {
  it('can never extend a PostgREST filter: every character that has a meaning there becomes a one-character wildcard', async () => {
    const { searchWord } = await import('../../../../supabase/functions/_shared/hermes/documents.ts')
    expect(searchWord('zz,note.ilike.*secret*')).toBe('zz_note_ilike__secret_')
    expect(searchWord('a%b_c\\d(e)f:"g"')).not.toMatch(/[,.()*:"%\\]/)
    expect(searchWord('  ครูภาษาไทย ม.1/1  ')).toBe('ครูภาษาไทย ม_1_1')
    expect(searchWord('ผู้อำนวยการ')).toBe('ผู้อำนวยการ')
    expect(searchWord(42)).toBe('')
    expect(searchWord('x'.repeat(200))).toHaveLength(80)
  })
})
