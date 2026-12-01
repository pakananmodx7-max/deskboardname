import { describe, expect, it } from 'vitest'

import { progressText } from '../../hermes-assistant/progress.ts'
import { createDocumentApi } from '../api/document-api.ts'
import type { DocumentCommand } from '../core/index.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { layoutTexts } from '../ui/layout-preview.tsx'
import { acceptCombined, acceptMessage, loadCombined } from './proposal-view.ts'

/** Several proposals on one document shown as ONE preview — and accepted exactly as previewed. */

const pause = () => new Promise((r) => setTimeout(r, 4))
const set = (path: (string | number)[], value: unknown): DocumentCommand => ({ type: 'set_field', path, value } as DocumentCommand)

async function orderDraft() {
  const api = createDocumentApi(createDemoStore())
  const template = (await api.listTemplates()).find((t) => t.categoryKey === 'official_order')!
  const version = (await api.latestVerifiedVersion(template.id))!
  const doc = await api.createDocument({ templateVersionId: version.id, title: 'คำสั่งทดสอบ', data: { subject: 'เรื่องเดิม', closing: 'ปิดท้ายเดิม' } } as never)
  const propose = async (commands: DocumentCommand[], summary: string) => {
    await pause()
    return api.proposeChangeSet(doc.id, commands, summary)
  }
  return { api, id: doc.id, propose }
}

describe('combined preview of pending proposals', () => {
  it('proposals on different fields add up; the stored document is untouched until accepted', async () => {
    const { api, id, propose } = await orderDraft()
    await propose([set(['subject'], 'แต่งตั้งคณะกรรมการวันพ่อ')], 'เรื่อง')
    await propose([set(['rationale'], 'ด้วยโรงเรียนกำหนดจัดกิจกรรม')], 'หลักการและเหตุผล')
    const c = await loadCombined(api, id)
    expect(c.items.map((i) => [i.summary, i.state])).toEqual([['เรื่อง', 'applies'], ['หลักการและเหตุผล', 'applies']])
    expect(c.after).toMatchObject({ subject: 'แต่งตั้งคณะกรรมการวันพ่อ', rationale: 'ด้วยโรงเรียนกำหนดจัดกิจกรรม', closing: 'ปิดท้ายเดิม' })
    expect(c.fields.map((f) => f.title).sort()).toEqual(['หลักการและเหตุผล', 'เรื่อง'])
    const stored = (await api.load(id)).document
    expect(stored.data.subject).toBe('เรื่องเดิม')
    expect(stored.data.rationale ?? '').toBe('')
  })

  it('the same field twice: the later proposal stands and the earlier one is marked superseded — a proposal on another field is NOT dropped', async () => {
    const { api, id, propose } = await orderDraft()
    await propose([set(['subject'], 'เรื่องครั้งแรก')], 'เรื่อง ครั้งแรก')
    await propose([set(['closing'], 'ปิดท้ายใหม่')], 'ข้อความปิดท้าย')
    await propose([set(['subject'], 'เรื่องล่าสุด')], 'เรื่อง ล่าสุด')
    const c = await loadCombined(api, id)
    expect(c.items.map((i) => i.state)).toEqual(['superseded', 'applies', 'applies'])
    expect(c.after).toMatchObject({ subject: 'เรื่องล่าสุด', closing: 'ปิดท้ายใหม่' })
    const before = (await api.load(id)).document.headSeq
    expect(await acceptCombined(api, c)).toEqual({ accepted: ['ข้อความปิดท้าย', 'เรื่อง ล่าสุด'], failed: null, notAttempted: [], closed: 1 })
    const after = (await api.load(id)).document
    expect(after.data).toMatchObject({ subject: 'เรื่องล่าสุด', closing: 'ปิดท้ายใหม่' })
    expect(after.headSeq).toBe(before + 2) // two revisions, none for the superseded proposal
    expect((await api.listChangeSets(id)).map((cs) => cs.status).sort()).toEqual(['accepted', 'accepted', 'rejected'])
    expect((await loadCombined(api, id)).items).toEqual([])
  })

  it('a partly overlapping older proposal keeps its other fields; where both touch, the later wins', async () => {
    const { api, id, propose } = await orderDraft()
    await propose([set(['subject'], 'เรื่อง ก'), set(['rationale'], 'เหตุผล ก')], 'เรื่องและเหตุผล')
    await propose([set(['subject'], 'เรื่อง ข')], 'แก้เรื่อง')
    const c = await loadCombined(api, id)
    expect(c.items.map((i) => i.state)).toEqual(['applies', 'applies'])
    expect(c.after).toMatchObject({ subject: 'เรื่อง ข', rationale: 'เหตุผล ก' })
    await acceptCombined(api, c)
    expect((await api.load(id)).document.data).toMatchObject({ subject: 'เรื่อง ข', rationale: 'เหตุผล ก' })
  })

  it('a committee list replaced by a later proposal: the latest list is what is previewed and saved', async () => {
    const { api, id, propose } = await orderDraft()
    const group = (name: string) => ({ name, members: [], duties: [{ text: `หน้าที่${name}` }], subs: [] })
    await propose([set(['groups'], [group('ฝ่ายอำนวยการ'), group('ฝ่ายพิธีการ')])], 'จัดฝ่าย 2 ฝ่าย')
    await propose([set(['groups'], [group('ฝ่ายอำนวยการ'), group('ฝ่ายพิธีการ'), group('ฝ่ายอาหาร')])], 'เพิ่มฝ่ายอาหาร')
    const c = await loadCombined(api, id)
    expect((c.after.groups as { name: string }[]).map((g) => g.name)).toEqual(['ฝ่ายอำนวยการ', 'ฝ่ายพิธีการ', 'ฝ่ายอาหาร'])
    // both write the whole list: the later one replaces the earlier one, which is not applied at all
    expect(c.items.map((i) => i.state)).toEqual(['superseded', 'applies'])
    // …but a later change INSIDE the list does not replace a proposal that set the whole list
    // (stored as the assistant's proposals are: not applied to the stored document when proposed)
    await pause()
    await api.store.proposeChangeSet(id, (await api.load(id)).document.headSeq, [{ type: 'update_block_item', path: ['groups'], index: 0, patch: { name: 'ฝ่ายอำนวยการกลาง' } } as DocumentCommand], 'เปลี่ยนชื่อฝ่ายแรก')
    const d = await loadCombined(api, id)
    expect(d.items.map((i) => i.state)).toEqual(['superseded', 'applies', 'applies'])
    expect((d.after.groups as { name: string }[]).map((g) => g.name)).toEqual(['ฝ่ายอำนวยการกลาง', 'ฝ่ายพิธีการ', 'ฝ่ายอาหาร'])
  })

  it('a proposal that can no longer be applied is reported and left alone; the others still preview', async () => {
    const { api, id, propose } = await orderDraft()
    const group = { name: 'ฝ่ายเดียว', members: [], duties: [], subs: [] }
    let doc = (await api.load(id)).document
    doc = await api.executeCommands(id, [set(['groups'], [group])], doc.headSeq)
    await propose([{ type: 'remove_block_item', path: ['groups'], index: 0 } as DocumentCommand], 'ลบฝ่ายเดียว')
    // the teacher removes that item by hand: the proposal has nothing left to remove
    await api.executeCommands(id, [set(['groups'], [])], doc.headSeq)
    await propose([set(['subject'], 'เรื่องใหม่')], 'เรื่อง')
    const c = await loadCombined(api, id)
    expect(c.items.map((i) => i.state)).toEqual(['error', 'applies'])
    expect(c.after.subject).toBe('เรื่องใหม่')
    expect(await acceptCombined(api, c)).toMatchObject({ accepted: ['เรื่อง'], failed: null, closed: 0 })
    expect((await api.listChangeSets(id)).filter((cs) => cs.status === 'pending')).toHaveLength(1)
  })
})

describe('accepting several proposals when one fails', () => {
  it('stops at the failure and says exactly what was applied, what failed and what was not attempted — the replaced one is not closed', async () => {
    const { api, id, propose } = await orderDraft()
    await propose([set(['subject'], 'เรื่องเก่า')], 'เรื่อง (เก่า)')
    await propose([set(['closing'], 'ปิดท้ายใหม่')], 'ข้อความปิดท้าย')
    await propose([set(['rationale'], 'เหตุผลใหม่')], 'หลักการและเหตุผล')
    await propose([set(['subject'], 'เรื่องใหม่')], 'เรื่อง (ใหม่)')
    const c = await loadCombined(api, id)
    expect(c.items.map((i) => i.state)).toEqual(['superseded', 'applies', 'applies', 'applies'])
    // the second applicable proposal fails (as a lost connection or a refused write would)
    const real = api.acceptChangeSet.bind(api)
    let calls = 0
    const flaky = { ...api, acceptChangeSet: async (cs: Parameters<typeof real>[0]) => { if (++calls === 2) throw new Error('เชื่อมต่อไม่ได้'); return real(cs) } } as typeof api
    const outcome = await acceptCombined(flaky, c)
    expect(outcome).toEqual({ accepted: ['ข้อความปิดท้าย'], failed: { summary: 'หลักการและเหตุผล', reason: 'เชื่อมต่อไม่ได้' }, notAttempted: ['เรื่อง (ใหม่)'], closed: 0 })
    const message = acceptMessage(outcome)
    expect(message.tone).toBe('error')
    for (const part of ['บันทึกแล้ว 1 รายการ', '“ข้อความปิดท้าย”', 'ไม่สำเร็จ: “หลักการและเหตุผล” (เชื่อมต่อไม่ได้)', 'ยังไม่ได้ดำเนินการ 1 รายการ', '“เรื่อง (ใหม่)”']) expect(message.text).toContain(part)
    expect(message.text).not.toContain('ยอมรับแล้ว')
    // the data agrees with the message: one applied, three still waiting (the replaced one was NOT closed)
    const stored = (await api.load(id)).document.data
    expect(stored).toMatchObject({ closing: 'ปิดท้ายใหม่', subject: 'เรื่องเดิม' })
    expect(stored.rationale ?? '').toBe('')
    expect((await api.listChangeSets(id)).map((cs) => cs.status).sort()).toEqual(['accepted', 'pending', 'pending', 'pending'])
    // trying again finishes the rest, and only then is the replaced proposal closed
    const again = await acceptCombined(api, await loadCombined(api, id))
    expect(again).toEqual({ accepted: ['หลักการและเหตุผล', 'เรื่อง (ใหม่)'], failed: null, notAttempted: [], closed: 1 })
    expect(acceptMessage(again)).toEqual({ tone: 'ok', text: 'ยอมรับแล้ว 2 รายการ — เอกสารอัปเดตเป็นฉบับแก้ไขใหม่ (ปิดข้อเสนอเก่าที่ถูกแทนที่ 1 รายการ)' })
    expect((await api.load(id)).document.data).toMatchObject({ closing: 'ปิดท้ายใหม่', subject: 'เรื่องใหม่', rationale: 'เหตุผลใหม่' })
  })

  it('a failure on the first one: nothing is reported as saved', async () => {
    const { api, id, propose } = await orderDraft()
    await propose([set(['subject'], 'เรื่องใหม่')], 'เรื่อง')
    const failing = { ...api, acceptChangeSet: async () => { throw new Error('เอกสารถูกแก้ไขพร้อมกัน') } } as unknown as typeof api
    const message = acceptMessage(await acceptCombined(failing, await loadCombined(api, id)))
    expect(message.tone).toBe('error')
    expect(message.text).toContain('ยังไม่มีรายการใดถูกบันทึก')
    expect(message.text).toContain('เอกสารถูกแก้ไขพร้อมกัน')
    expect((await api.load(id)).document.data.subject).toBe('เรื่องเดิม')
  })
})

describe('marks and progress', () => {
  it('page texts are collected for the comparison that marks what is new', () => {
    expect([...layoutTexts({ blocks: [{ runs: [{ text: 'เรื่อง ' }, { text: 'ทดสอบ', bold: true }] }, { rows: [[{ runs: [{ text: 'นายสมมติ' }] }]] }, { text: '  ' }] })].sort()).toEqual(['ทดสอบ', 'นายสมมติ', 'เรื่อง'])
  })

  it('progress is said only from a recorded tool call', () => {
    const at = '2026-12-01T00:00:00Z'
    expect(progressText(null)).toBeNull()
    expect(progressText({ tool: null, event: 'heartbeat', ok: true, at })).toBeNull()
    expect(progressText({ tool: 'search_staff', event: 'read', ok: true, at })).toBe('กำลังค้นทะเบียนบุคลากร')
    expect(progressText({ tool: 'get_document_outline', event: 'read', ok: true, at })).toContain('แม่แบบ')
    expect(progressText({ tool: 'propose_document_changes', event: 'propose', ok: true, at })).toContain('พร้อมให้ตรวจสอบและอนุมัติ')
    expect(progressText({ tool: 'some_future_tool', event: 'read', ok: true, at })).toBe('กำลังอ่านข้อมูลจาก Class N')
    expect(progressText({ tool: 'propose_document_changes', event: 'denied', ok: false, at })).toContain('ปฏิเสธ')
  })
})
