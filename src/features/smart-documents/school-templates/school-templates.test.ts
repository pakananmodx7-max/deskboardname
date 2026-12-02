import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { createDocumentApi } from '../api/document-api.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { buildDocumentDocx } from '../export/build-document.ts'
import { createDemoDirectoryStore } from '../directory/demo-directory.ts'
import { createMemoryDirectoryStore } from '../directory/memory-directory-store.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { DEMO_CATEGORIES } from '../demo/demo-templates.ts'
import { DocumentCenter } from '../ui/document-center.tsx'
import { wordFile, p } from '../open/testing/word-documents.ts'
import { installSchoolTemplate, offeredInMenu, SCHOOL_TEMPLATES, schoolTemplateStart } from './catalog.ts'
import { committeeMapOf, readData } from './committee-docx.ts'
import { addCandidates, nameKey, splitName, staffCandidates } from './staff-from-file.ts'
import { FIXTURE_PEOPLE as P, committeeTemplateFile } from './testing/committee-fixture.ts'

const file = async (bytes: Promise<Uint8Array>, name = 'template.docx') => new File([(await bytes).slice().buffer], name)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('people from the file → the existing staff directory', () => {
  it('reads prefixes as schools write them', () => {
    expect(splitName('ว่าที่ ร.ต.หญิงจำลอง ทั่วไปหนึ่ง')).toEqual({ prefix: 'ว่าที่ร้อยตรีหญิง', firstName: 'จำลอง', lastName: 'ทั่วไปหนึ่ง' })
    expect(splitName('ว่าที่ร้อยตรีหญิงจำลอง ทั่วไปหนึ่ง').prefix).toBe('ว่าที่ร้อยตรีหญิง')
    expect(splitName('นางสาวตัวอย่าง  ภาษาสอง')).toEqual({ prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ภาษาสอง' })
  })

  it('same first name, different last name: two people — only the one already in the directory is a duplicate', () => {
    const existing = [{ id: 's1', firstName: 'ตัวอย่าง', lastName: 'ภาษาหนึ่ง' }]
    const list = staffCandidates([
      { name: 'นางตัวอย่าง ภาษาหนึ่ง', position: 'ครูชำนาญการ', role: 'กรรมการ' },
      { name: 'นางสาวตัวอย่าง ภาษาสอง', position: 'ครู', role: 'กรรมการ' },
      { name: 'นายภายนอก ผู้ทรงคุณวุฒิ', position: 'ผู้ทรงคุณวุฒิ', role: 'ประธาน' },
      // named twice in the file: one person, both positions remembered
      { name: 'นางสาวตัวอย่าง ภาษาสอง', position: 'หัวหน้างาน', role: 'กรรมการ' },
    ], existing)
    expect(list.map((c) => [c.name, c.status])).toEqual([
      ['นางตัวอย่าง ภาษาหนึ่ง', 'exists'],
      ['นางสาวตัวอย่าง ภาษาสอง', 'new'],
      ['นายภายนอก ผู้ทรงคุณวุฒิ', 'external'],
    ])
    expect(list[1].positions).toEqual(['ครู', 'หัวหน้างาน'])
    expect(list[0].input).toMatchObject({ position: 'ครู', academicStanding: 'ชำนาญการ', staffType: 'civil_servant' })
    expect(nameKey('ตัวอย่าง', 'ภาษาสอง')).not.toBe(nameKey('ตัวอย่าง', 'ภาษาหนึ่ง'))
  })

  it('adds only who is not there yet; a second run adds no one', async () => {
    const base = createDemoDirectoryStore()
    const [{ school }] = await base.listMySchools()
    const store = createMemoryDirectoryStore({ school, role: 'school_admin', learningAreas: [], orgUnits: [], staff: [], assignments: [], signers: [] })
    const list = staffCandidates([
      { name: P.a, position: 'ครูชำนาญการพิเศษ', role: 'กรรมการ' },
      { name: P.d, position: 'ครู', role: 'กรรมการ' },
      { name: P.c, position: 'ครูอัตราจ้าง', role: 'กรรมการ' },
    ], await store.listStaff(school.id))
    expect(await addCandidates(store, school.id, list, 'template.docx')).toEqual({ added: 3, skipped: [] })
    const staff = await store.listStaff(school.id)
    expect(staff.map((s) => `${s.prefix}${s.firstName} ${s.lastName}`).sort()).toEqual([P.c, 'ว่าที่ร้อยตรีหญิงจำลอง ทั่วไปหนึ่ง', P.a].sort())
    expect(staff.find((s) => s.lastName === 'ภาษาสอง')).toMatchObject({ staffType: 'contract_teacher' })
    const again = await addCandidates(store, school.id, list, 'template.docx')
    expect(again.added).toBe(0)
    expect(await store.listStaff(school.id)).toHaveLength(3)
  })
})

describe('installing and using a school template', () => {
  it('installs from its original file, starts documents with the file’s own data, exports without yellow', async () => {
    const api = createDocumentApi(createDemoStore())
    const result = await installSchoolTemplate(api, SCHOOL_TEMPLATES[0], await file(committeeTemplateFile()))
    expect(result.map.groups).toHaveLength(4)
    const templates = await api.listTemplates()
    const installed = templates.find((t) => t.id === result.templateId)!
    expect(installed.name).toBe('001 คำสั่งแต่งตั้งคณะกรรมการหลักสูตร')
    const version = (await api.listTemplateVersions(installed.id))[0]
    expect(offeredInMenu(installed)).toBe(true)
    // the ready-made templates of the system are not offered any more (they still exist)
    const builtIn = templates.find((t) => t.visibility === 'system')!
    expect(offeredInMenu(builtIn)).toBe(false)

    const data = await schoolTemplateStart(api, version)
    expect(readData(data, committeeMapOf(version.fieldSchema)!).groups[0].members[0].name).toBe(P.director)
    const doc = await api.createDocument({ templateVersionId: version.id, title: 'ทดสอบ', data })
    await api.executeCommands(doc.id, [{ type: 'set_field', path: ['orders', 0, 'number'], value: '๙๙   /๒๕๗๐' }], doc.headSeq)
    const latest = (await api.load(doc.id)).document
    const out = await buildDocumentDocx(latest, version, { name: '', logo: null } as never, api.readSourceFile)
    expect(out.kind).toBe('original-file')
    const xml = readPart(await openPackage(out.bytes), 'word/document.xml')
    expect(xml).toContain('๙๙   /๒๕๗๐')
    expect(xml).not.toMatch(/w:highlight/)
  })

  it('refuses a file that is not a committee order — nothing half-installed', async () => {
    const api = createDocumentApi(createDemoStore())
    const before = (await api.listTemplates()).length
    await expect(installSchoolTemplate(api, SCHOOL_TEMPLATES[0], await file(wordFile(p('บันทึกการประชุม'))))).rejects.toThrow('ไม่ตรงกับรูปแบบ')
    await expect(installSchoolTemplate(api, SCHOOL_TEMPLATES[0], new File(['x'], 'a.pdf'))).rejects.toThrow('.docx')
    expect((await api.listTemplates()).length).toBe(before)
  })

  it('the menus: "สร้างเอกสารใหม่" offers the school templates (install or use), "ใช้แม่แบบ" hides the ready-made ones', () => {
    const entry = { template: { id: 't1', ownerId: 'u', categoryKey: 'official_order', name: '001 คำสั่งแต่งตั้งคณะกรรมการหลักสูตร', description: '', visibility: 'private' as const, isArchived: false, createdAt: '', updatedAt: '' }, version: null, verification: 'unverified' as const }
    const system = { ...entry, template: { ...entry.template, id: 't2', name: 'บันทึกข้อความ', visibility: 'system' as const } }
    const props = { categories: DEMO_CATEGORIES, documents: [], starters: [system], onOpen: () => {}, onCreate: () => {}, importHref: '/x' }
    const notInstalled = renderToStaticMarkup(createElement(DocumentCenter, { ...props, templates: [system], schoolTemplates: [{ ...SCHOOL_TEMPLATES[0], entry: null }], onInstall: () => {} }))
    expect(notInstalled).toContain('data-testid="school-template-install"')
    expect(text(notInstalled)).toContain('แม่แบบ 001')
    // the ready-made type cards are not shown any more
    const starters = notInstalled.slice(notInstalled.indexOf('data-testid="starter-list"'))
    expect(text(starters.slice(0, starters.indexOf('</section>')))).not.toContain('บันทึกข้อความ')
    const installed = renderToStaticMarkup(createElement(DocumentCenter, { ...props, templates: [system, entry], schoolTemplates: [{ ...SCHOOL_TEMPLATES[0], entry }], initialView: 'templates' as const, inMenu: (e) => e.template.visibility !== 'system' }))
    const list = installed.slice(installed.indexOf('data-testid="template-list"'))
    expect(text(list)).toContain('001 คำสั่งแต่งตั้งคณะกรรมการหลักสูตร')
    expect(list.match(/ใช้แม่แบบนี้/g)).toHaveLength(1)
  })
})
