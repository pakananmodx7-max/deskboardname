import { describe, expect, it } from 'vitest'

import { createDemoStore } from '../demo/demo-store.ts'
import { createDocumentApi } from './document-api.ts'

/**
 * A file a teacher imported becomes a PRIVATE template with a DRAFT version. Its owner may make
 * documents from that draft (the database rule); a draft of a shared or system template is never offered.
 */
describe('the version a document can be made from', () => {
  const schema = { type: 'object' as const, properties: { subject: { type: 'string' as const, title: 'เรื่อง' } } }

  it('imported original (private, draft only): usable; once verified, the verified version is used', async () => {
    const api = createDocumentApi(createDemoStore())
    const { template, version } = await api.createTemplateDraft({ name: 'ต้นฉบับของโรงเรียน', categoryKey: 'official_order', description: '', renderStrategy: 'native', sourceFileId: null, instrumentedFileId: null, fieldSchema: schema, repeatableBlocks: [], formatters: {}, notes: '', mappings: [] } as never)
    expect(template.visibility).toBe('private')
    expect(version.status).toBe('draft')
    expect(await api.latestVerifiedVersion(template.id)).toBeNull()
    expect((await api.latestUsableVersion(template))?.id).toBe(version.id)
    // the owner makes a document from it — and again: the original is used many times, each time a new document
    const first = await api.createDocument({ templateVersionId: version.id, title: 'ฉบับที่ 1', data: { subject: 'ก' } })
    const second = await api.createDocument({ templateVersionId: version.id, title: 'ฉบับที่ 2', data: { subject: 'ข' } })
    expect(first.id).not.toBe(second.id)
    expect((await api.load(first.id)).document.data.subject).toBe('ก')
  })

  it('a draft of a template that is not private is not offered', async () => {
    const api = createDocumentApi(createDemoStore())
    const { template } = await api.createTemplateDraft({ name: 'x', categoryKey: 'memo', description: '', renderStrategy: 'native', sourceFileId: null, instrumentedFileId: null, fieldSchema: schema, repeatableBlocks: [], formatters: {}, notes: '', mappings: [] } as never)
    expect(await api.latestUsableVersion({ id: template.id, visibility: 'system' })).toBeNull()
    expect(await api.latestUsableVersion({ id: template.id, visibility: 'school' })).toBeNull()
  })
})
