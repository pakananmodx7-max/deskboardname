import { describe, expect, it } from 'vitest'

import { createDocumentApi } from '../api/document-api.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { builtInTemplate } from '../templates/built-in.ts'
import { loadProposals, proposalView, titledPath } from './proposal-view.ts'

/** What the chat shows for a pending proposal: the form's own titles, before and after — built by the Studio's review. */

const order = builtInTemplate('order')!.schema

describe('proposal cards in the chat', () => {
  it('names fields by the titles of the form, not by keys', () => {
    expect(titledPath(order, ['subject'])).toBe('เรื่อง')
    expect(titledPath(order, ['activity', 'purpose'])).toBe('กิจกรรม › วัตถุประสงค์')
    expect(titledPath(order, ['groups', 1, 'members', 0, 'role'])).toBe('คณะกรรมการ / ฝ่ายงาน 2 › ผู้ได้รับแต่งตั้ง 1 › บทบาทในคณะกรรมการ')
    expect(titledPath(order, ['unknown', 2])).toBe('unknown 3')
  })

  it('summarises by field, lists before/after, and leaves out the hidden bookkeeping of a person', () => {
    const view = proposalView(
      {
        changeSet: { id: 'cs1', documentId: 'd1', summary: '', actorType: 'agent', status: 'pending', baseSeq: 2, commands: [] } as never,
        after: {}, stale: true, error: null,
        changes: [
          { path: ['subject'], kind: 'changed', before: '', after: 'แต่งตั้งคณะกรรมการ' },
          { path: ['groups', 0, 'members', 0, 'name'], kind: 'added', before: undefined, after: 'นายสมมติ ตัวอย่าง' },
          { path: ['groups', 0, 'members', 0, 'staffId'], kind: 'added', before: undefined, after: 'x' },
          { path: ['groups', 0, 'duties'], kind: 'changed', before: [], after: [{ text: 'ก' }, { text: 'ข' }] },
        ],
      },
      order,
    )
    expect(view).toMatchObject({ id: 'cs1', summary: 'ข้อเสนอการแก้ไข', byAssistant: true, stale: true, total: 4 })
    expect(view.fields).toEqual([{ title: 'เรื่อง', count: 1 }, { title: 'คณะกรรมการ / ฝ่ายงาน', count: 3 }])
    expect(view.changes.map((c) => c.label)).toEqual(['เรื่อง', 'คณะกรรมการ / ฝ่ายงาน 1 › ผู้ได้รับแต่งตั้ง 1 › ชื่อ-นามสกุล', 'คณะกรรมการ / ฝ่ายงาน 1 › หน้าที่ของฝ่าย'])
    expect(view.changes[0]).toMatchObject({ before: '(ว่าง)', after: 'แต่งตั้งคณะกรรมการ' })
    expect(view.changes[2]).toMatchObject({ before: '0 รายการ', after: '2 รายการ' })
  })

  it('reads the pending proposals of a document through the Studio API; accepting through it leaves none', async () => {
    const api = createDocumentApi(createDemoStore())
    const first = await loadProposals(api, 'demo-doc-exam')
    expect(first.editable).toBe(true)
    expect(first.proposals.length).toBeGreaterThan(0)
    expect(first.proposals[0].fields.length).toBeGreaterThan(0)
    const before = (await api.load('demo-doc-exam')).document.headSeq
    for (const p of first.proposals.filter((x) => !x.error).slice(0, 1)) await api.acceptChangeSet(p.changeSet)
    const after = await api.load('demo-doc-exam')
    expect(after.document.headSeq).toBeGreaterThan(before)
    expect((await loadProposals(api, 'demo-doc-exam')).proposals.find((p) => p.id === first.proposals[0].id)).toBeUndefined()
  })
})
