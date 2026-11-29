import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { createAppDataSources } from '../api/app-data-sources.ts'
import { createDocumentApi } from '../api/document-api.ts'
import { applyCommand, emptyDataFor, type DataSourceRecord, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { getDemoDirectoryStore } from '../directory/demo-directory.ts'
import { builtInTemplate } from '../templates/built-in.ts'
import { DynamicForm } from '../ui/dynamic-form'
import { applyPerson, boundKeys, missingPersonFields, personFromRecord, personSummary } from '../ui/people-items.ts'
import { prefillFromRegistry, schoolInfo } from './prefill.ts'

/**
 * Automatic Staff Data Binding (ADR-0020 §4). Deterministic lookups in the
 * Data Source Registry — no model is called anywhere on this path.
 */

const order = builtInTemplate('order')!
const member = order.schema.properties!.groups.items!.properties!.members.items!
const signer = order.schema.properties!.signer
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const teacher: DataSourceRecord = {
  id: 'staff-1', label: 'นางสาวตัวอย่าง ใจงาม',
  value: { name: 'นางสาวตัวอย่าง ใจงาม', prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ใจงาม', position: 'ครู', academicStanding: 'ชำนาญการพิเศษ', civilGrade: 3, learningArea: 'คณิตศาสตร์', primaryUnit: 'ฝ่ายบริหารวิชาการ', units: ['ฝ่ายบริหารวิชาการ'] },
}
const assistant: DataSourceRecord = { id: 'staff-2', label: 'นายทดลอง วิทยา', value: { name: 'นายทดลอง วิทยา', prefix: 'นาย', firstName: 'ทดลอง', lastName: 'วิทยา', position: 'ครูผู้ช่วย' } }

describe('picking a person fills in what the directory knows', () => {
  it('prefix, name, position, คศ., วิทยฐานะ, unit and learning area — and records where it came from', () => {
    expect(personFromRecord(teacher, '2026-11-29')).toEqual({
      name: 'นางสาวตัวอย่าง ใจงาม', prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ใจงาม', position: 'ครู', grade: 'คศ.3', standing: 'ชำนาญการพิเศษ',
      unit: 'ฝ่ายบริหารวิชาการ', learningArea: 'คณิตศาสตร์', staffId: 'staff-1', personSource: 'directory', asOf: '2026-11-29',
    })
    expect(personSummary(applyPerson(member, undefined, teacher, '2026-11-29'))).toBe('ครู วิทยฐานะชำนาญการพิเศษ · ฝ่ายบริหารวิชาการ · คณิตศาสตร์')
  })

  it('changing the person replaces position and คศ. at once, clears what the new person lacks, and keeps the role', () => {
    const first = { ...applyPerson(member, undefined, teacher, '2026-11-29'), role: 'ประธานกรรมการ' }
    const second = applyPerson(member, first, assistant, '2026-11-30')
    expect(second).toMatchObject({ name: 'นายทดลอง วิทยา', position: 'ครูผู้ช่วย', staffId: 'staff-2', role: 'ประธานกรรมการ', asOf: '2026-11-30' })
    // nothing is inherited from the previous person
    for (const key of ['standing', 'grade', 'learningArea', 'unit']) expect(second).not.toHaveProperty(key)
  })

  it('a value the directory does not have stays empty and is reported — never invented', () => {
    const nobody: DataSourceRecord = { id: 'staff-3', label: 'นางจำลอง สอนดี', value: { name: 'นางจำลอง สอนดี' } }
    const item = applyPerson(member, undefined, nobody, '2026-11-29')
    expect(item).not.toHaveProperty('position')
    expect(missingPersonFields(member, item)).toEqual([{ key: 'position', label: 'ตำแหน่ง' }])
    expect(missingPersonFields(member, applyPerson(member, undefined, teacher, '2026-11-29'))).toEqual([])
  })

  it('a signer brings the title that goes under the signature', () => {
    const director: DataSourceRecord = { id: 'signer-1', label: 'นายสมมติ ใจดี (ผู้อำนวยการ)', value: { name: 'นายสมมติ ใจดี', title: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา', staffId: 'staff-9', role: 'director' } }
    expect(applyPerson(signer, { name: '', position: '' }, director, '2026-11-29')).toMatchObject({ name: 'นายสมมติ ใจดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา', staffId: 'staff-9', personSource: 'directory' })
  })

  it('the binding is an ordinary command with its source recorded — the path Hermes will use too', () => {
    const command: DocumentCommand = { type: 'apply_source', path: ['groups', 0, 'members', 0], value: applyPerson(member, { role: 'กรรมการ' }, teacher, '2026-11-29'), source: { key: 'staff', id: 'staff-1' } }
    const next = applyCommand({ groups: [{ name: 'ฝ่าย', members: [{ name: 'เดิม', role: 'กรรมการ' }], duties: [], subs: [] }] }, command, order.schema)
    expect((next.groups as JsonObject[])[0].members).toEqual([expect.objectContaining({ name: 'นางสาวตัวอย่าง ใจงาม', role: 'กรรมการ', grade: 'คศ.3' })])
  })

  it('editing the copy in a document cannot touch the directory record', () => {
    const before = structuredClone(teacher)
    const item = applyPerson(member, undefined, teacher, '2026-11-29')
    item.position = 'ครู (รักษาการหัวหน้ากลุ่มสาระ)'
    expect(teacher).toEqual(before)
  })
})

describe('the form asks only for what the user has to decide', () => {
  const data = { groups: [{ name: 'คณะกรรมการอำนวยการ', members: [{ ...applyPerson(member, undefined, teacher, '2026-11-29'), role: 'ประธานกรรมการ' }], duties: [], subs: [] }] }

  it('a bound person is a summary card with the role; the directory fields are not input boxes', () => {
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema: order.schema, data, onCommand: () => {}, onPickSource: () => {}, sections: ['คณะกรรมการ'] }))
    const plain = text(html)
    expect(plain).toContain('นางสาวตัวอย่าง ใจงาม')
    expect(plain).toContain('ครู วิทยฐานะชำนาญการพิเศษ · ฝ่ายบริหารวิชาการ · คณิตศาสตร์')
    expect(plain).toContain('จากทะเบียนบุคลากร')
    expect(plain).toContain('เปลี่ยนบุคคล')
    expect(plain).toContain('แก้เฉพาะเอกสารนี้')
    expect(plain).toContain('บทบาทในคณะกรรมการ')
    // name / position / คศ. are shown, not asked for again
    expect(html).not.toMatch(/<input[^>]*value="ครู"/)
    expect(html).not.toContain('value="staff-1"')
  })

  it('opens the missing field and says the system will not fill it in', () => {
    const gap = { groups: [{ name: 'ฝ่าย', members: [applyPerson(member, undefined, { id: 'x', label: 'นางจำลอง สอนดี', value: { name: 'นางจำลอง สอนดี' } }, '2026-11-29')], duties: [], subs: [] }] }
    const plain = text(renderToStaticMarkup(createElement(DynamicForm, { schema: order.schema, data: gap, onCommand: () => {}, onPickSource: () => {}, sections: ['คณะกรรมการ'] })))
    expect(plain).toContain('ทะเบียนบุคลากรยังไม่มีตำแหน่งของบุคคลนี้')
    expect(plain).toContain('ระบบไม่เติมให้เอง')
  })

  it('without a registry a person can still be typed in (external person)', () => {
    const empty = { groups: [{ name: 'ฝ่าย', members: [emptyDataFor(member)], duties: [], subs: [] }] }
    const html = renderToStaticMarkup(createElement(DynamicForm, { schema: order.schema, data: empty, onCommand: () => {}, sections: ['คณะกรรมการ'] }))
    expect(text(html)).toContain('ยังไม่ได้เลือกบุคคล')
    expect(text(html)).toContain('ชื่อ-นามสกุล')
    expect(text(html)).not.toContain('เลือกจากทะเบียน')
  })

  it('ids and provenance are stored but never shown as fields', () => {
    expect(boundKeys(member)).toEqual(expect.arrayContaining(['name', 'position', 'grade', 'standing', 'unit', 'learningArea', 'staffId', 'personSource', 'asOf']))
    const plain = text(renderToStaticMarkup(createElement(DynamicForm, { schema: order.schema, data, onCommand: () => {}, onPickSource: () => {}, sections: ['คณะกรรมการ'] })))
    expect(plain).not.toContain('รหัสในทะเบียนบุคลากร')
    expect(plain).not.toContain('ที่มาของข้อมูล')
  })
})

describe('a new document starts with what the registry already knows', () => {
  const registry = createAppDataSources('demo', { directory: getDemoDirectoryStore() })

  it('school name, default signer and academic year — read through the registry, nothing typed', async () => {
    const school = await schoolInfo(registry)
    expect(school.name).toBeTruthy()
    const data = await prefillFromRegistry(order.schema, emptyDataFor(order.schema), registry, '2026-11-29')
    const [first] = await registry.get('signers')!.search({})
    expect(data.signer).toMatchObject({ name: first.value.name, position: first.value.title, personSource: 'directory', asOf: '2026-11-29' })
    if (school.academicYear) expect(data.academicYear).toBe(Number(school.academicYear))
    const memo = builtInTemplate('memo')!
    expect(String((await prefillFromRegistry(memo.schema, emptyDataFor(memo.schema), registry)).department)).toContain(school.name as string)
  })

  it('never overwrites what is already there, and does nothing without a registry', async () => {
    const data = await prefillFromRegistry(order.schema, { ...emptyDataFor(order.schema), academicYear: 2570, signer: { name: 'นายอื่น ท่านหนึ่ง', position: 'รองผู้อำนวยการ' } }, registry)
    expect(data).toMatchObject({ academicYear: 2570, signer: { name: 'นายอื่น ท่านหนึ่ง' } })
    const untouched = emptyDataFor(order.schema)
    expect(await prefillFromRegistry(order.schema, untouched, undefined)).toBe(untouched)
  })

  it('a final document keeps the people it was issued with (the snapshot)', async () => {
    const api = createDocumentApi(createDemoStore())
    const final = (await api.load('demo-doc-order-2568')).document
    expect(final.status).toBe('final')
    const before = structuredClone(final.data)
    // whatever happens in the directory afterwards, a final document cannot be edited
    await expect(api.executeCommands(final.id, [{ type: 'set_field', path: ['signer', 'position'], value: 'x' }])).rejects.toMatchObject({ code: 'not_draft' })
    expect((await api.load(final.id)).document.data).toEqual(before)
  })
})
