import { describe, expect, it } from 'vitest'

import { applyCommands, validateData, type DataSourceRecord, type FieldSchema, type JsonObject } from '../core/index.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { committeeUnits, directoryIndex } from './model.ts'
import { committeeFrom, dutySuggestions, orderSummary, previousOrders, reusePlan, unitNameKey, unitNameSuggestions, type OrderDocument } from './reuse.ts'

const order = BUILT_IN_TEMPLATES.find((t) => t.key === 'order')!
const ITEM = order.schema.properties!.groups.items!.properties!.members.items as FieldSchema

const member = (staffId: string, name: string, grade: string, role: string): JsonObject => ({ name, position: 'ครู', grade, staffId, personSource: 'directory', asOf: '2025-08-01', role })
const LAST_YEAR: JsonObject = {
  groups: [
    { name: 'คณะกรรมการอำนวยการ', members: [member('s1', 'นายสมมติ ผู้นำ', '', 'ประธานกรรมการ')], duties: [{ text: 'ให้คำปรึกษา แนะนำ' }], subs: [] },
    {
      name: 'คณะกรรมการฝ่ายสถานที่', members: [member('s2', 'นางสาวจำลอง ใจดี', 'คศ.1', 'ประธานกรรมการ'), member('gone', 'นายย้าย แล้ว', 'คศ.2', 'กรรมการ')],
      duties: [{ text: 'จัดเตรียมสถานที่' }, { text: 'ดูแลความเรียบร้อย' }],
      subs: [{ name: 'ฝ่ายเครื่องเสียง', members: [], duties: [{ text: 'ติดตั้งเครื่องเสียง' }] }],
    },
  ],
}
const doc = (id: string, data: JsonObject, updatedAt: string, title = id): OrderDocument => ({ id, title, data, updatedAt, status: 'final', categoryKey: 'official_order' })
const DOCS = [
  doc('a', LAST_YEAR, '2025-08-01T00:00:00Z', 'คำสั่งปี 2568'),
  doc('b', { groups: [{ name: 'ฝ่ายสถานที่', members: [], duties: [{ text: 'จัดโต๊ะเก้าอี้' }], subs: [] }] }, '2024-08-01T00:00:00Z', 'คำสั่งปี 2567'),
  doc('memo', { subject: 'ไม่มีคณะกรรมการ' }, '2026-01-01T00:00:00Z'),
  { ...doc('x', LAST_YEAR, '2026-01-01T00:00:00Z'), status: 'cancelled' as const },
]

describe('reusing earlier orders', () => {
  it('matches division names without "คณะกรรมการ" / "ฝ่าย" / numbers / spaces', () => {
    expect(unitNameKey('๒. คณะกรรมการฝ่ายสถานที่')).toBe(unitNameKey('ฝ่าย สถานที่'))
    expect(unitNameKey('งานประชาสัมพันธ์')).toBe('ประชาสัมพันธ์')
  })

  it('lists earlier orders that have a committee, newest first, without cancelled ones', () => {
    expect(previousOrders(DOCS, 'current').map((d) => d.id)).toEqual(['a', 'b'])
    expect(orderSummary(DOCS[0])).toContain('3 ฝ่าย · 3 รายชื่อ')
  })

  it('offers duties a division really had, newest first, each set once', () => {
    const offers = dutySuggestions(DOCS, 'current', 'ฝ่ายสถานที่')
    expect(offers.map((o) => o.duties)).toEqual([['จัดเตรียมสถานที่', 'ดูแลความเรียบร้อย'], ['จัดโต๊ะเก้าอี้']])
    expect(offers[0].documentTitle).toBe('คำสั่งปี 2568')
    expect(dutySuggestions(DOCS, 'current', 'ฝ่ายที่ไม่เคยมี')).toEqual([])
    expect(dutySuggestions(DOCS, 'current', '')).toEqual([])
  })

  it('suggests division names the current order does not have yet', () => {
    const current = { groups: [{ name: 'คณะกรรมการอำนวยการ', members: [], duties: [], subs: [] }] }
    expect(unitNameSuggestions(DOCS, 'current', current)).toEqual(['คณะกรรมการฝ่ายสถานที่', 'ฝ่ายเครื่องเสียง'])
  })

  it('takes the structure and duties without people', () => {
    const groups = committeeFrom(LAST_YEAR, 'structure')
    expect(groups.map((g) => g.name)).toEqual(['คณะกรรมการอำนวยการ', 'คณะกรรมการฝ่ายสถานที่'])
    expect(groups.every((g) => (g.members as unknown[]).length === 0)).toBe(true)
    expect((groups[1].subs as JsonObject[])[0]).toEqual({ name: 'ฝ่ายเครื่องเสียง', members: [], duties: [{ text: 'ติดตั้งเครื่องเสียง' }] })
  })

  it('takes the people too, re-bound to the directory as of the new date, in one command', () => {
    const record = (id: string, name: string, grade: number, standing: string | null): DataSourceRecord => ({ id, label: name, value: { name, position: 'ครู', civilGrade: grade, academicStanding: standing, workStatus: 'active' } })
    const records = directoryIndex([record('s1', 'นายสมมติ ผู้นำ', 0, null), record('s2', 'นางสาวจำลอง ใจดี', 2, 'ชำนาญการ')])
    const current = { subject: 'แต่งตั้งปีนี้', groups: [] }
    const plan = reusePlan(current, order.schema, LAST_YEAR, 'with-people', ITEM, records, '2026-08-01')
    expect([plan.units, plan.people]).toEqual([3, 3])
    expect(plan.changes.map((c) => `${c.name} ${c.field} ${c.to}`)).toContain('นางสาวจำลอง ใจดี ระดับ คศ. คศ.2')
    expect(plan.missing).toEqual([{ unit: '2. คณะกรรมการฝ่ายสถานที่', name: 'นายย้าย แล้ว', reason: 'ไม่พบในทะเบียนบุคลากร' }])
    const next = applyCommands(current, [plan.command], order.schema)
    expect(next.subject).toBe('แต่งตั้งปีนี้')
    const placed = committeeUnits(next)[1].members
    expect(placed[0]).toMatchObject({ grade: 'คศ.2', standing: 'ชำนาญการ', role: 'ประธานกรรมการ', asOf: '2026-08-01' })
    expect(placed[1].name).toBe('นายย้าย แล้ว') // kept for the user to decide
    expect(validateData(order.schema, next).filter((i) => i.kind !== 'required')).toEqual([])
  })
})
