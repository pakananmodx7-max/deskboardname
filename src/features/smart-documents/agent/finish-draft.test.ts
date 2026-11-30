import { describe, expect, it } from 'vitest'

import { createStudioServices } from '../studio-services.ts'
import { finishDraft, followUpText } from './finish-draft.ts'

describe('a draft made by เมนเนม is finished like one made by hand', () => {
  const make = async (templateId: string) => {
    const services = createStudioServices(null)
    const version = await services.api.latestVerifiedVersion(templateId)
    if (!version) throw new Error(`no version for ${templateId}`)
    // what hermes-agent creates: the template, a title, NO data
    const doc = await services.api.createDocument({ templateVersionId: version.id, title: 'ร่างจากเมนเนม', data: {} })
    return { ...services, doc, schema: version.fieldSchema }
  }

  it('fills only what the school registry knows, as one revision by the teacher, and lists what is still missing', async () => {
    const { api, registry, doc, schema } = await make('tpl-order')
    const result = await finishDraft(api, registry, doc.id, '2026-06-24')
    expect(result.error).toBeNull()
    expect(result.filled.length).toBeGreaterThan(0)
    const after = (await api.load(doc.id)).document
    expect(after.headSeq).toBe(doc.headSeq + 1)
    // every filled title is a field of the template; nothing outside the schema was written
    const titles = Object.values(schema.properties ?? {}).map((p) => p.title)
    for (const t of result.filled) expect(titles).toContain(t)
    expect(Object.keys(after.data).every((k) => k in (schema.properties ?? {}))).toBe(true)
    // the subject is not something the registry knows: it stays empty and is reported
    expect(after.data.subject ?? '').toBe('')
    expect(result.missing).toContain(schema.properties?.subject?.title)
  })

  it('running it again changes nothing (only empty fields are filled)', async () => {
    const { api, registry, doc } = await make('tpl-order')
    await finishDraft(api, registry, doc.id, '2026-06-24')
    const seq = (await api.load(doc.id)).document.headSeq
    const again = await finishDraft(api, registry, doc.id, '2026-06-24')
    expect(again.filled).toEqual([])
    expect((await api.load(doc.id)).document.headSeq).toBe(seq)
  })

  it('a value the teacher already typed is never overwritten', async () => {
    const { api, registry, doc, schema } = await make('tpl-order')
    const yearKey = Object.entries(schema.properties ?? {}).find(([, p]) => p['x-kind'] === 'year')?.[0]
    expect(yearKey).toBeTruthy()
    await api.executeCommands(doc.id, [{ type: 'set_field', path: [yearKey as string], value: 2570 }])
    await finishDraft(api, registry, doc.id, '2026-06-24')
    expect((await api.load(doc.id)).document.data[yearKey as string]).toBe(2570)
  })

  it('the chat line names fields, never contents, and does not ask for everything first', () => {
    const text = followUpText({ documentId: 'd', title: 'คำสั่ง', filled: ['ปีการศึกษา', 'ผู้ลงนาม'], missing: ['เรื่อง', 'สั่ง ณ วันที่'], error: null })
    expect(text).toContain('เติมจากข้อมูลโรงเรียน: ปีการศึกษา, ผู้ลงนาม')
    expect(text).toContain('ยังขาด: เรื่อง, สั่ง ณ วันที่')
    expect(text).toContain('เว้นไว้ให้กรอกภายหลังได้')
    expect(followUpText({ documentId: 'd', title: 'x', filled: [], missing: [], error: null })).toContain('ช่องที่จำเป็นครบแล้ว')
  })
})
