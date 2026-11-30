import { describe, expect, it } from 'vitest'

import { AGENT_CATALOG } from '../../../../supabase/functions/_shared/hermes/catalog.ts'
import {
  AGENT_DOCUMENT_COMMANDS,
  checkCommands,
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
