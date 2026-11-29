import { readFileSync } from 'node:fs'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

import { applyCommand, type DocumentCommand } from '../../core/index.ts'
import { DEMO_TEMPLATES } from '../../demo/demo-templates.ts'
import { DynamicForm } from '../../ui/dynamic-form'
import { itemsFromPeople, personField } from '../../ui/people-items'
import { createDemoDirectoryStore, ID } from '../demo-directory'
import { OrgStructurePanel } from './org-structure-panel'
import { DEFAULT_FILTERS, filterStaff } from './staff-filters'
import { StaffImportPanel } from './staff-import-panel'
import { StaffPanel } from './staff-panel'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
const order = DEMO_TEMPLATES.find((t) => t.template.id === 'tpl-order')!.version.fieldSchema

async function demoData() {
  const store = createDemoDirectoryStore()
  const [{ school }] = await store.listMySchools()
  const [staff, units, areas, assignments] = await Promise.all([store.listStaff(school.id), store.listOrgUnits(school.id), store.listLearningAreas(school.id), store.listAssignments(school.id)])
  return { store, school, staff, units, areas, assignments }
}

describe('people from the directory into a document list', () => {
  it('binds picked people onto the order template: everything the directory knows, nothing it does not', () => {
    const member = order.properties!.groups.items!.properties!.members.items!
    expect(personField(member)).toBe('name')
    const items = itemsFromPeople(member, [
      { id: 's1', label: 'นายสมมติ ใจดี', value: { name: 'นายสมมติ ใจดี', prefix: 'นาย', firstName: 'สมมติ', lastName: 'ใจดี', position: 'ผู้อำนวยการโรงเรียน', primaryUnit: 'ฝ่ายบริหารทั่วไป' } },
      { id: 's2', label: 'x', value: { name: 'นางสาวตัวอย่าง ใจงาม', prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ใจงาม', position: 'ครู', academicStanding: 'ชำนาญการ', civilGrade: 2, learningArea: 'คณิตศาสตร์', units: ['ฝ่ายบริหารวิชาการ'] } },
    ], '2026-11-29')
    expect(items[0]).toEqual({
      name: 'นายสมมติ ใจดี', prefix: 'นาย', firstName: 'สมมติ', lastName: 'ใจดี', position: 'ผู้อำนวยการโรงเรียน', unit: 'ฝ่ายบริหารทั่วไป',
      staffId: 's1', personSource: 'directory', asOf: '2026-11-29',
    })
    expect(items[1]).toMatchObject({ position: 'ครู', standing: 'ชำนาญการ', grade: 'คศ.2', learningArea: 'คณิตศาสตร์', unit: 'ฝ่ายบริหารวิชาการ' })
    // the role is the user's decision: binding never fills it
    expect(items[0]).not.toHaveProperty('role')
    // they become ordinary Document Commands (same path as Hermes)
    const cmd: DocumentCommand = { type: 'batch', commands: items.map((item) => ({ type: 'add_block_item', path: ['groups', 0, 'members'], item })) }
    const next = applyCommand({ groups: [{ name: 'ฝ่ายอำนวยการ', members: [] }] }, cmd, order)
    expect(((next.groups as { members: unknown[] }[])[0].members).length).toBe(2)
  })

  it('lists of people show "เพิ่มจากทะเบียนบุคลากร" only when a picker is available', () => {
    const data = { groups: [{ name: 'ฝ่าย', members: [] }] }
    const without = text(renderToStaticMarkup(createElement(DynamicForm, { schema: order, data, onCommand: () => {} })))
    const withPicker = text(renderToStaticMarkup(createElement(DynamicForm, { schema: order, data, onCommand: () => {}, onPickPeople: () => {} })))
    expect(without).not.toContain('เพิ่มจากทะเบียนบุคลากร')
    expect(withPicker).toContain('เพิ่มจากทะเบียนบุคลากร')
  })
})

describe('staff list filtering', () => {
  it('filters by department (including sub-units), learning area, position, status and text', async () => {
    const { staff, units, assignments } = await demoData()
    const f = (patch: Partial<typeof DEFAULT_FILTERS>) => filterStaff(staff, { ...DEFAULT_FILTERS, ...patch }, assignments, units).map((s) => s.firstName)
    expect(f({ orgUnitId: ID['unit-acad'] }).sort()).toEqual(['จำลอง', 'ตัวอย่าง', 'สมมติ'].sort())
    expect(f({ learningAreaId: ID['area-2'] })).toEqual(['สมมติ'])
    expect(f({ learningAreaId: ID['area-2'], status: 'all' }).sort()).toEqual(['ย้ายแล้ว', 'สมมติ'].sort())
    expect(f({ position: 'ครูอัตราจ้าง' })).toEqual(['Sample'])
    expect(f({ text: 'ปราณี' })).toEqual(['สุริยา'])
  })
})

describe('directory panels render (Design System, mobile-friendly)', () => {
  it('staff panel: search, 4 filters, list with departments and status', async () => {
    const d = await demoData()
    const html = renderToStaticMarkup(createElement(StaffPanel, { staff: d.staff, areas: d.areas, units: d.units, assignments: d.assignments, canEdit: true, onOpen: () => {}, onAdd: () => {}, onUseInDocument: () => {} }))
    const t = text(html)
    expect(t).toContain('เพิ่มบุคลากร')
    expect(html.match(/<select/g)?.length).toBe(4)
    expect(t).toContain('นายสุริยา ปราณี')
    expect(t).toContain('ว่าที่ร้อยตรี สมมติ ทดสอบงาน')
    expect(t).toContain('งานทะเบียนและวัดผล · หัวหน้างาน')
    expect(t).not.toContain('ย้ายแล้ว') // active only by default
  })

  it('viewer: no add button', async () => {
    const d = await demoData()
    const t = text(renderToStaticMarkup(createElement(StaffPanel, { staff: d.staff, areas: d.areas, units: d.units, assignments: d.assignments, canEdit: false, onOpen: () => {}, onAdd: () => {}, onUseInDocument: () => {} })))
    expect(t).not.toContain('เพิ่มบุคลากร')
  })

  it('org structure: divisions and sub-units in order, member counts', async () => {
    const d = await demoData()
    const html = renderToStaticMarkup(createElement(OrgStructurePanel, { store: d.store, schoolId: d.school.id, canEdit: true, units: d.units, areas: d.areas, assignments: d.assignments, onChanged: () => {}, onError: () => {} }))
    const t = text(html)
    const pos = (s: string) => t.indexOf(s)
    expect(pos('ฝ่ายบริหารวิชาการ')).toBeLessThan(pos('งานทะเบียนและวัดผล'))
    expect(pos('งานทะเบียนและวัดผล')).toBeLessThan(pos('ฝ่ายบริหารงานบุคคล'))
    expect(t).toContain('ฝ่ายงานหลัก')
    expect(t).toContain('ภาษาไทย')
  })

  it('import panel: template download and file picker', async () => {
    const d = await demoData()
    const t = text(renderToStaticMarkup(createElement(MemoryRouter, null, createElement(StaffImportPanel, { store: d.store, schoolId: d.school.id, canEdit: true, areas: d.areas, units: d.units, onImported: () => {} }))))
    expect(t).toContain('ดาวน์โหลดแบบฟอร์ม Excel เปล่า')
    expect(t).toContain('เลือกไฟล์ Excel')
    expect(t).toContain('ประวัติการนำเข้า')
  })
})

describe('feature flag gating (source checks)', () => {
  const router = readFileSync(new URL('../../../../app/router.tsx', import.meta.url), 'utf8')
  it('the directory route is lazy and inside the Smart Documents flag', () => {
    const block = router.slice(router.indexOf('const smartDocumentRoutes = ENABLE_SMART_DOCUMENTS'), router.indexOf('const router = createBrowserRouter'))
    expect(block).toContain("path: 'documents/directory'")
    expect(router).toContain("lazy(() => import('@/pages/teacher/documents/document-directory-page'))")
    expect(router).not.toMatch(/^import .*document-directory-page/m)
  })
})
