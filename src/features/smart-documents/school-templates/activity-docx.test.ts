import { describe, expect, it } from 'vitest'

import { applyCommand, validateForSave, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { createDocumentApi } from '../api/document-api.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { buildDocumentDocx } from '../export/build-document.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { readOpenDocument } from '../open/docx-read.ts'
import { writeOpenDocument } from '../open/docx-write.ts'
import { buildRenderModel } from '../open/layout.ts'
import { isTable, type OpenContent, type OpenParagraph, type OpenRow, type OpenTable } from '../open/model.ts'
import { activityCommandForEdit, activityInitialData, activityMarks, activitySchema, buildActivityContent, mapActivityDocx, readActivity } from './activity-docx.ts'
import { installSchoolTemplate, SCHOOL_TEMPLATES, schoolTemplateStart } from './catalog.ts'
import { staffCandidates } from './staff-from-file.ts'
import { ACTIVITY_PEOPLE as P, activityTemplateFile } from './testing/activity-fixture.ts'

async function setup() {
  const original = await activityTemplateFile()
  const { content, skeleton } = await readOpenDocument(original)
  const map = mapActivityDocx(content)!
  return { original, content, skeleton, map, schema: activitySchema('002', map), data: activityInitialData(content, map) }
}
const texts = (c: OpenContent) => c.body.filter((b) => !isTable(b)).map((b) => (b as OpenParagraph).text)
const tables = (c: OpenContent) => c.body.filter(isTable).map((t) => ((t as OpenTable).rows as OpenRow[]).map((r) => r.cells.map((x) => x.join(''))))
const exported = async (original: Uint8Array, built: OpenContent) => {
  const { bytes } = await writeOpenDocument(original, built as unknown as JsonObject, { removeYellowHighlight: true })
  return { bytes, again: (await readOpenDocument(bytes)).content }
}

describe('template 002: an activity order from the school’s own Word file', () => {
  it('finds the fields, every committee with its heading and duties, the schedule and the notes', async () => {
    const { map } = await setup()
    expect(map.fields).toEqual({ orderNumber: '๙๙/๒๕๖๙', signDate: '๒ เดือน ธันวาคม พ.ศ. ๒๕๖๙', eventDate: '๕ ธันวาคม', activityDate: 'วันศุกร์ที่ ๔ ธันวาคม พ.ศ. ๒๕๖๙', venue: 'หอประชุมโรงเรียนสมมติวิทยา' })
    expect(map.groups.map((g) => [g.label, g.duties.length])).toEqual([
      ['๑. คณะกรรมการอำนวยการ', 1],
      ['๒. คณะกรรมการฝ่ายอาคารสถานที่ · ๒.๑ ฝ่ายเตรียมสถานที่', 2],
      ['๒.๒ ฝ่ายตกแต่งเวที', 1],
    ])
    expect(map.schedule).toHaveLength(2)
    expect(map.notes).toHaveLength(2)
    // date and venue are slots in the opening paragraph AND in the schedule heading
    expect(Object.values(map.slots).filter((s) => s.some((x) => typeof x !== 'string' && x.field === 'venue'))).toHaveLength(2)
  })

  it('a new document starts with the file’s content; unchanged it rebuilds the original exactly', async () => {
    const { content, map, schema, data } = await setup()
    expect(validateForSave(schema, data, false)).toEqual([])
    const d = readActivity(data, map)
    expect(d.groups.map((g) => g.name)).toEqual(['คณะกรรมการอำนวยการ', 'ฝ่ายเตรียมสถานที่', 'ฝ่ายตกแต่งเวที'])
    expect(d.groups[1].duties).toEqual(['จัดเตรียมสถานที่', 'ทำความสะอาดหลังเสร็จกิจกรรม'])
    expect(buildActivityContent(content, map, data)).toEqual(content)
  })

  it('edits every kind of part; the rest of the file is untouched; the export has no yellow', async () => {
    const { original, content, map, schema } = await setup()
    let data = (await setup()).data
    const run = (c: DocumentCommand) => { data = applyCommand(data, c, schema) }
    run({ type: 'set_field', path: ['fields', 'orderNumber'], value: '๑๐๐/๒๕๗๐' })
    run({ type: 'set_field', path: ['fields', 'activityDate'], value: 'วันศุกร์ที่ ๓ ธันวาคม พ.ศ. ๒๕๗๐' })
    run({ type: 'set_field', path: ['fields', 'venue'], value: 'ลานอเนกประสงค์' })
    run({ type: 'set_field', path: ['fields', 'signDate'], value: '๑ เดือน ธันวาคม พ.ศ. ๒๕๗๐' })
    run({ type: 'set_field', path: ['groups', 2, 'name'], value: 'ฝ่ายตกแต่งเวทีและสถานที่' })
    run({ type: 'add_block_item', path: ['groups', 0, 'members'], item: { name: 'นางสาวใหม่ ทดสอบ', position: 'ครูผู้ช่วย', role: 'กรรมการและผู้ช่วยเลขานุการ' } })
    run({ type: 'transfer_block_item', from: { path: ['groups', 1, 'members'], index: 1 }, to: { path: ['groups', 2, 'members'], index: 0 } })
    run({ type: 'move_block_item', path: ['groups', 0, 'members'], from: 1, to: 0 })
    run({ type: 'remove_block_item', path: ['groups', 2, 'members'], index: 2 })
    run({ type: 'add_block_item', path: ['groups', 0, 'duties'], item: 'ติดตามและรายงานผล' })
    run({ type: 'remove_block_item', path: ['groups', 1, 'duties'], index: 0 })
    run({ type: 'add_block_item', path: ['schedule'], item: 'เวลา ๐๙.๐๐ น.  เสร็จพิธี' })
    run({ type: 'set_field', path: ['notes', 1], value: 'การแต่งกาย: ชุดกากี' })
    expect(validateForSave(schema, data, false)).toEqual([])

    const { bytes, again } = await exported(original, buildActivityContent(content, map, data))
    const t = texts(again)
    expect(t).toContain('ที่ ๑๐๐/๒๕๗๐')
    // the field changes everywhere the original showed it
    expect(t.find((x) => x.startsWith('ด้วยวันที่'))).toContain('ในวันศุกร์ที่ ๓ ธันวาคม พ.ศ. ๒๕๗๐ ณ ลานอเนกประสงค์ เพื่อให้')
    expect(t.find((x) => x.startsWith('กิจกรรมวันสำคัญ'))).toBe('กิจกรรมวันสำคัญ\nวันศุกร์ที่ ๓ ธันวาคม พ.ศ. ๒๕๗๐\nณ ลานอเนกประสงค์')
    expect(t).toContain('สั่ง ณ วันที่ ๑ เดือน ธันวาคม พ.ศ. ๒๕๗๐')
    expect(t).toContain('๒.๒ ฝ่ายตกแต่งเวทีและสถานที่')
    // duties renumbered; the schedule grew by one paragraph
    expect(t.filter((x) => /^[๑-๙]\. /.test(x) && !/คณะกรรมการ/.test(x))).toEqual(['๑. อำนวยการ ให้คำปรึกษา', '๒. ติดตามและรายงานผล', '๑. ทำความสะอาดหลังเสร็จกิจกรรม', '๑. ตกแต่งเวที'])
    expect(t.filter((x) => x.startsWith('เวลา'))).toEqual(['เวลา ๐๗.๔๐ น.  กิจกรรมหน้าเสาธง', 'เวลา ๐๘.๓๐ น.  เริ่มพิธี\n          - กล่าวรายงาน', 'เวลา ๐๙.๐๐ น.  เสร็จพิธี'])
    expect(t).toContain('การแต่งกาย: ชุดกากี')
    expect(tables(again)).toEqual([
      [[P.b, 'ครู คศ.๓', 'กรรมการ'], [P.a, 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'], ['นางสาวใหม่ ทดสอบ', 'ครูผู้ช่วย', 'กรรมการและผู้ช่วยเลขานุการ']],
      [[P.c, 'ครู คศ.๒', 'ประธานกรรมการ']],
      [[P.d, 'ครูอัตราจ้าง', 'กรรมการ'], [P.e, 'ครู คศ.๑', 'ประธานกรรมการ']],
    ])
    // what was not edited is as it was
    for (const keep of ['คำสั่งโรงเรียนสมมติวิทยา', 'เรื่อง แต่งตั้งคณะกรรมการดำเนินกิจกรรมวันสำคัญ', 'ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ', '๒. คณะกรรมการฝ่ายอาคารสถานที่']) expect(t).toContain(keep)
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    expect(xml).not.toMatch(/w:highlight/)
    expect(xml).toContain('<w:drawing>')
  })

  it('the page shows the whole file; yellow marks the editable parts, partly inside a paragraph; an edit on the page is the form’s command', async () => {
    const { content, skeleton, map, data } = await setup()
    const built = buildActivityContent(content, map, data)
    const model = buildRenderModel(skeleton, built)
    expect(model.empty).toBe(false)
    expect(model.sheets.length).toBe(2)
    const marks = activityMarks(built, map, data)
    const opening = built.body.findIndex((b) => (b as OpenParagraph).text?.startsWith('ด้วยวันที่'))
    const ranges = marks.ranges.get(`body.${opening}.text`)!
    const text = (built.body[opening] as OpenParagraph).text
    expect(ranges.map(([a, b]) => text.slice(a, b))).toEqual(['๕ ธันวาคม', 'วันศุกร์ที่ ๔ ธันวาคม พ.ศ. ๒๕๖๙', 'หอประชุมโรงเรียนสมมติวิทยา'])
    const schedule = built.body.findIndex((b) => (b as OpenParagraph).text?.startsWith('เวลา ๐๗'))
    expect(marks.whole.has(`body.${schedule}.text`)).toBe(true)
    expect(activityCommandForEdit(built, map, data, `body.${schedule}.text`, 'เวลา ๐๗.๓๐ น.  กิจกรรมหน้าเสาธง')).toEqual({ type: 'set_field', path: ['schedule', 0], value: 'เวลา ๐๗.๓๐ น.  กิจกรรมหน้าเสาธง' })
    const table = built.body.findIndex(isTable)
    expect(activityCommandForEdit(built, map, data, `body.${table}.rows.1.cells.1.0`, 'ครู คศ.๔')).toEqual({ type: 'set_field', path: ['groups', 0, 'members', 1, 'position'], value: 'ครู คศ.๔' })
  })

  it('installs from the file and exports through the app; people check: grades, not-a-person entries, look-alike names', async () => {
    const api = createDocumentApi(createDemoStore())
    const item = SCHOOL_TEMPLATES.find((t) => t.id === '002')!
    const file = new File([(await activityTemplateFile()).slice().buffer], 'template_002.docx')
    const result = await installSchoolTemplate(api, item, file)
    expect(result.groups).toBe(3)
    const version = (await api.listTemplateVersions(result.templateId))[0]
    const doc = await api.createDocument({ templateVersionId: version.id, title: '002', data: await schoolTemplateStart(api, version) })
    await api.executeCommands(doc.id, [{ type: 'set_field', path: ['fields', 'orderNumber'], value: '๑/๒๕๗๐' }], doc.headSeq)
    const out = await buildDocumentDocx((await api.load(doc.id)).document, version, { name: '', logo: null } as never, api.readSourceFile)
    const xml = readPart(await openPackage(out.bytes), 'word/document.xml')
    expect(xml).toContain('๑/๒๕๗๐')
    expect(xml).not.toMatch(/w:highlight/)

    const list = staffCandidates(result.members, [{ id: 's1', prefix: 'นางสาว', firstName: 'ตัวอย่าง', lastName: 'ภาษาสองง' }])
    const by = (name: string) => list.find((c) => c.name === name)!
    expect(by(P.b).input).toMatchObject({ position: 'ครู', civilGrade: 3 })
    expect(by('นักเรียนชุมนุมศิลปะ').status).toBe('external')
    expect(by(P.e)).toMatchObject({ status: 'similar', similarTo: 'นางสาวตัวอย่าง ภาษาสองง' })
    expect(by(P.c).status).toBe('new')
  })
})

describe('the page: yellow on exactly the editable parts, none in the printed copy', () => {
  it('marks whole editable paragraphs and the field ranges inside a paragraph', async () => {
    const [{ createElement }, { renderToStaticMarkup }, { OpenPage }] = await Promise.all([import('react'), import('react-dom/server'), import('../ui/open-page.tsx')])
    const { content, skeleton, map, data } = await setup()
    const built = buildActivityContent(content, map, data)
    const marks = activityMarks(built, map, data)
    const model = buildRenderModel(skeleton, built)
    const html = renderToStaticMarkup(createElement(OpenPage, { model, highlight: marks.whole, ranges: marks.ranges }))
    const yellow = (h: string) => (h.match(/255, 242, 166|rgb\(255 242 166\)/g) ?? []).length
    // a committee heading (a whole paragraph) is marked
    const heading = built.body.findIndex((b) => (b as OpenParagraph).text === '๒.๑ ฝ่ายเตรียมสถานที่')
    expect(html).toMatch(new RegExp(`data-path="body\\.${heading}\\.text"[^>]*`))
    expect(html.slice(html.indexOf(`data-path="body.${heading}.text"`) - 600, html.indexOf(`data-path="body.${heading}.text"`))).toMatch(/255 242 166|255, 242, 166/)
    // only the date and venue inside the opening paragraph
    expect(html).toMatch(/background-color:rgb\(255 242 166\)">๕ ธันวาคม<\/span>/)
    expect(html).not.toMatch(/background-color:rgb\(255 242 166\)">ของทุกปี/)
    expect(yellow(html)).toBeGreaterThan(10)
    expect(yellow(renderToStaticMarkup(createElement(OpenPage, { model, highlight: marks.whole, ranges: marks.ranges, marks: false })))).toBe(0)
  })
})
