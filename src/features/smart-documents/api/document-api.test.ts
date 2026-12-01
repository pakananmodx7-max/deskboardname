import { describe, expect, it, vi } from 'vitest'

import { DocumentCoreError, type JsonObject } from '../core/index.ts'
import { DEMO_CATEGORIES, DEMO_TEMPLATES, DEMO_USER_ID } from '../demo/demo-templates.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { createAppDataSources } from './app-data-sources.ts'
import { createDocumentApi, sha256Hex, sourceFormatOf } from './document-api.ts'
import { createMemoryStore } from './memory-store.ts'
import { createSupabaseStore, toCoreError } from './supabase-store.ts'

const fresh = () => createDocumentApi(createDemoStore())
const code = async (p: Promise<unknown>) => {
  try {
    await p
    return 'ok'
  } catch (err) {
    return (err as DocumentCoreError).code
  }
}

describe('draft lifecycle (demo store mirrors migration 0034 rules)', () => {
  it('create → edit → conflict → finalize → locked → cancel', async () => {
    const api = fresh()
    const version = await api.latestVerifiedVersion('tpl-memo')
    const doc = await api.createDocument({ templateVersionId: version!.id, title: 'บันทึกขออนุญาต' })
    expect(doc).toMatchObject({ status: 'draft', headSeq: 1, ownerId: DEMO_USER_ID })

    const edited = await api.executeCommands(doc.id, [{ type: 'set_field', path: ['subject'], value: 'ขออนุญาตพานักเรียนไปทัศนศึกษา' }])
    expect(edited.headSeq).toBe(2)
    expect(await code(api.executeCommands(doc.id, [{ type: 'set_field', path: ['to'], value: 'x' }], 1))).toBe('conflict')

    // incomplete draft cannot be finalized
    expect(await code(api.finalize(doc.id))).toBe('validation_failed')
    await api.executeCommands(doc.id, [
      { type: 'set_field', path: ['department'], value: 'กลุ่มสาระวิทยาศาสตร์' },
      { type: 'set_field', path: ['date'], value: '2026-12-01' },
      { type: 'set_field', path: ['to'], value: 'ผู้อำนวยการโรงเรียน' },
      { type: 'set_field', path: ['body'], value: 'ด้วยกลุ่มสาระ…' },
    ])
    const final = await api.finalize(doc.id)
    expect(final.status).toBe('final')
    expect(await code(api.executeCommands(doc.id, [{ type: 'set_field', path: ['to'], value: 'x' }]))).toBe('not_draft')
    expect(await code(api.deleteDraft(doc.id))).toBe('not_draft')
    expect((await api.cancel(doc.id, 'ออกใหม่')).status).toBe('cancelled')

    const history = await api.listRevisions(doc.id)
    expect(history.map((r) => r.seq)).toEqual([3, 2, 1])
    expect(history[0].command.type).toBe('batch')
  })

  it('restores an earlier revision as a new revision (history is append-only)', async () => {
    const api = fresh()
    const doc = (await api.listDocuments()).find((d) => d.id === 'demo-doc-exam')!
    await api.executeCommands(doc.id, [{ type: 'set_field', path: ['subject'], value: 'เปลี่ยนชื่อ' }])
    const restored = await api.restoreRevision(doc.id, 1)
    expect(restored.data.subject).toBe('วิทยาศาสตร์ 5')
    expect(restored.headSeq).toBe(3)
  })

  it('a draft can be deleted by its owner', async () => {
    const api = fresh()
    const doc = await api.createDocument({ templateVersionId: 'tpl-worksheet-v1', title: 'ใบงาน' })
    await api.deleteDraft(doc.id)
    expect((await api.listDocuments()).some((d) => d.id === doc.id)).toBe(false)
  })
})

describe('reuse last year\'s document (no LLM)', () => {
  it('clones a final order into a new draft and moves only year/date fields', async () => {
    const api = fresh()
    const draft = await api.reuseDocument('demo-doc-order-2568', { title: 'คำสั่งแต่งตั้ง สัปดาห์วิทยาศาสตร์ 2569', shiftYears: 1 })
    expect(draft).toMatchObject({ status: 'draft', sourceDocumentId: 'demo-doc-order-2568', academicYear: '2569' })
    expect(draft.data.issueDate).toBe('2026-08-01')
    expect((draft.data.groups as JsonObject[]).length).toBe(2)
    const original = (await api.load('demo-doc-order-2568')).document
    expect(original.status).toBe('final')
    expect(original.data.issueDate).toBe('2025-08-01')
  })
})

describe('change sets: Hermes proposes, a person decides', () => {
  it('reviews and accepts the seeded agent proposal; the revision is the person\'s, linked to the proposal', async () => {
    const api = fresh()
    const [cs] = await api.listChangeSets('demo-doc-exam')
    const review = await api.reviewChangeSet(cs)
    expect(review.error).toBeNull()
    expect(review.changes).toEqual([expect.objectContaining({ kind: 'added', path: ['parts', 0, 'items', 4] })])
    const doc = await api.acceptChangeSet(cs)
    expect(doc.headSeq).toBe(2)
    const [rev] = await api.listRevisions('demo-doc-exam')
    expect(rev).toMatchObject({ actorType: 'user', changeSetId: cs.id })
    expect(cs.actorType).toBe('agent')
    expect((await api.listChangeSets('demo-doc-exam'))[0].status).toBe('accepted')
  })

  it('a stale proposal is flagged; one that cannot apply reports why; invalid proposals are refused up front', async () => {
    const api = fresh()
    const [cs] = await api.listChangeSets('demo-doc-exam')
    // any later edit makes the pending proposal stale (it was written against an older revision)
    await api.executeCommands('demo-doc-exam', [{ type: 'set_field', path: ['minutes'], value: 50 }])
    expect((await api.reviewChangeSet(cs)).stale).toBe(true)
    // a proposal whose target no longer exists reports why instead of being applied
    const onItem = await api.proposeChangeSet('demo-doc-exam', [{ type: 'update_block_item', path: ['parts', 0, 'items'], index: 3, patch: { score: 2 } }], 'แก้ข้อ 4')
    await api.executeCommands('demo-doc-exam', [{ type: 'remove_block_item', path: ['parts', 0, 'items'], index: 3 }])
    const review = await api.reviewChangeSet(onItem)
    expect(review.stale).toBe(true)
    expect(review.error).not.toBeNull()
    expect(await code(api.proposeChangeSet('demo-doc-exam', [{ type: 'set_field', path: ['academicYear'], value: 'x' }], 'bad'))).toBe('validation_failed')
    const ok = await api.proposeChangeSet('demo-doc-exam', [{ type: 'shift_year', delta: 1 }], 'ปีหน้า')
    expect((await api.rejectChangeSet(ok.id)).status).toBe('rejected')
  })

  it('finalizing supersedes pending proposals', async () => {
    const store = createDemoStore()
    const api = createDocumentApi(store)
    await api.finalize('demo-doc-exam')
    expect((await api.listChangeSets('demo-doc-exam'))[0].status).toBe('superseded')
  })
})

describe('template versioning in the demo store', () => {
  it('only verified versions create documents', async () => {
    const draftVersion = { ...DEMO_TEMPLATES[1].version, id: 'tpl-memo-v2', version: 2, status: 'draft' as const, verifiedAt: null }
    const store = createMemoryStore({ userId: 'u', categories: DEMO_CATEGORIES, templates: [DEMO_TEMPLATES[1], { template: DEMO_TEMPLATES[1].template, version: draftVersion }] })
    const api = createDocumentApi(store)
    expect(await code(api.createDocument({ templateVersionId: 'tpl-memo-v2', title: 'x' }))).toBe('version_not_verified')
    expect((await api.latestVerifiedVersion(DEMO_TEMPLATES[1].template.id))?.version).toBe(1)
  })
})

describe('source files', () => {
  it('accepts docx/xlsx/pdf up to 20 MB and records SHA-256', async () => {
    const api = fresh()
    expect(sourceFormatOf('คำสั่ง.DOCX')).toBe('docx')
    expect(sourceFormatOf('a.doc')).toBeNull()
    const file = new File(['hello'], 'แบบฟอร์ม.pdf', { type: 'application/pdf' })
    const saved = await api.importSourceFile(file)
    expect(saved).toMatchObject({ format: 'pdf', mimeType: 'application/pdf', sizeBytes: 5, sha256: await sha256Hex(file) })
    expect(saved.sha256).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824')
    expect(await code(api.importSourceFile(new File(['x'], 'a.exe')))).toBe('validation_failed')
    expect(await code(api.importSourceFile(new File([], 'empty.docx')))).toBe('validation_failed')
  })
})

describe('supabase store: RPC wiring and error mapping (fake client, no network)', () => {
  it('sends commits through smart_doc_commit_revision with base_seq and maps the row', async () => {
    const row = { id: 'd1', owner_id: 'u', template_version_id: 'v', category_key: 'memo', title: 't', status: 'draft', data: {}, numeral_style: 'thai', academic_year: null, semester: null, source_document_id: null, head_seq: '3', finalized_at: null, cancelled_at: null, created_at: 'x', updated_at: 'x' }
    const rpc = vi.fn().mockResolvedValue({ data: row, error: null })
    const store = createSupabaseStore({ rpc } as never)
    const doc = await store.commitRevision('d1', 2, { type: 'set_field', path: ['a'], value: 1 }, { a: 1 })
    expect(rpc).toHaveBeenCalledWith('smart_doc_commit_revision', { p_document_id: 'd1', p_base_seq: 2, p_command: { type: 'set_field', path: ['a'], value: 1 }, p_data_after: { a: 1 }, p_change_set_id: null })
    expect(doc.headSeq).toBe(3)
  })

  it('maps server hints to core error codes', async () => {
    expect(toCoreError({ code: '22023', message: 'x', hint: 'smart_doc_validation_failed' }).code).toBe('validation_failed')
    expect(toCoreError({ code: '40001', message: 'x', hint: 'smart_doc_conflict' }).code).toBe('conflict')
    expect(toCoreError({ code: 'P0001', message: 'x', hint: 'smart_doc_disabled' }).code).toBe('disabled')
    expect(toCoreError({ code: '22023', message: 'x', hint: 'smart_doc_not_draft' }).code).toBe('not_draft')
    expect(toCoreError({ code: '42501', message: 'x' }).code).toBe('forbidden')
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: '40001', message: 'เอกสารถูกแก้ไข', hint: 'smart_doc_conflict' } })
    expect(await code(createSupabaseStore({ rpc } as never).finalizeDocument('d', 1))).toBe('conflict')
  })
})

describe('template verification evidence (migration 0036 rules)', () => {
  const schema = { type: 'object' as const, properties: { year: { type: 'string' as const, title: 'ปี' } } }
  const draft = (api: ReturnType<typeof fresh>) =>
    api.createTemplateDraft({
      name: 'คำสั่ง (นำเข้า)', description: 'ทดสอบ', categoryKey: 'official_order', renderStrategy: 'docx-patch',
      sourceFileId: null, instrumentedFileId: null, fieldSchema: schema, repeatableBlocks: [], formatters: {}, notes: '',
      mappings: [{ fieldKey: 'year', targetKind: 'docx_bookmark', locator: { name: 'sd_year' }, formatter: null, blockKey: null, sortOrder: 0 }],
    })

  it('an imported template starts as an unverified draft; its owner can already make documents from it (as the database allows)', async () => {
    const api = fresh()
    const { template, version } = await api.createTemplateDraft({
      name: 'คำสั่ง (นำเข้า)', description: '', categoryKey: 'official_order', renderStrategy: 'docx-patch',
      sourceFileId: null, instrumentedFileId: null, fieldSchema: schema, repeatableBlocks: [], formatters: {}, notes: '', mappings: [],
    })
    expect(version.status).toBe('draft')
    expect(await api.latestVerifiedVersion(template.id)).toBeNull()
    // not verified, and said so — but usable by the teacher who imported it (0034: "template editors trying out their own draft")
    expect((await api.latestUsableVersion(template))?.id).toBe(version.id)
    expect(await code(api.createDocument({ templateVersionId: version.id, title: 'x' }))).toBe('ok')
  })

  it('a synthetic test never raises a status; a real-file test alone is only partially verified', async () => {
    const api = fresh()
    const { version } = await api.createTemplateDraft({
      name: 'คำสั่ง', description: '', categoryKey: 'official_order', renderStrategy: 'docx-patch',
      sourceFileId: null, instrumentedFileId: null, fieldSchema: schema, repeatableBlocks: [], formatters: {}, notes: '',
      mappings: [{ fieldKey: 'year', targetKind: 'docx_bookmark', locator: { name: 'sd_year' }, formatter: null, blockKey: null, sortOrder: 0 }],
    })
    const record = (kind: 'synthetic_test' | 'real_file_test' | 'human_review', result: 'pass' | 'fail' = 'pass') =>
      api.recordVerification({ versionId: version.id, capability: 'edit_text', kind, result, renderer: 'user-word', fonts: [], evidence: {}, sourceFileId: null, note: '' })
    const statusOf = async () => (await api.capabilityReport(version.id, { sourceFormat: 'docx' })).entries.find((e) => e.key === 'edit_text')!.status

    await record('synthetic_test')
    expect(await statusOf()).toBe('unverified')
    await record('real_file_test')
    expect(await statusOf()).toBe('partially_verified')
    await record('human_review')
    expect(await statusOf()).toBe('verified')
    // a later failure on a real test takes it back down
    await record('real_file_test', 'fail')
    expect(await statusOf()).toBe('unverified')
    expect((await api.listVerifications(version.id)).length).toBe(4)
  })

  it('a template built in the system reports its fields as its slots (native export included)', async () => {
    const api = fresh()
    const version = (await api.latestVerifiedVersion('tpl-order'))!
    expect(version.renderStrategy).toBe('native')
    const report = await api.capabilityReport(version.id, { sourceFormat: 'native', profile: 'appointment_order' })
    const support = (key: string) => report.entries.find((e) => e.key === key)!.support
    expect(support('edit_text')).toBe('yes')
    expect(support('change_year')).toBe('yes')
    expect(support('add_remove_items')).toBe('yes')
    expect(support('export_docx')).toBe('yes')
    // nothing was tested yet, so nothing is verified
    expect(report.fidelity).toBe('unverified')
  })

  it('the overall status is never "verified" while a capability is still untested', async () => {
    const api = fresh()
    const { version } = await draft(api)
    await api.recordVerification({ versionId: version.id, capability: 'edit_text', kind: 'real_file_test', result: 'pass', renderer: 'user-word', fonts: [], evidence: {}, sourceFileId: null, note: '' })
    const report = await api.capabilityReport(version.id, { sourceFormat: 'docx' })
    expect(report.fidelity).toBe('partially_verified')
    expect(report.pending.join(' ')).toContain('รอทดสอบกับไฟล์จริง')
  })
})

describe('app data sources (demo mode)', () => {
  it('reads existing demo classrooms, subjects, semesters and students — read-only', async () => {
    const registry = createAppDataSources('demo')
    expect(registry.list().map((s) => s.key)).toEqual(['semester', 'classrooms', 'subjects', 'students'])
    const rooms = await registry.get('classrooms')!.search({})
    expect(rooms.length).toBeGreaterThan(0)
    const students = await registry.get('students')!.search({ filters: { classroomId: rooms[0].id }, limit: 5 })
    expect(students.length).toBe(5)
    expect(await registry.get('students')!.search({})).toEqual([])
    expect((await registry.get('semester')!.search({}))[0].value).toHaveProperty('academicYear')
  })
})
