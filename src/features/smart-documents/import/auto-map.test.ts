import { describe, expect, it } from 'vitest'

import { createDocumentApi } from '../api/document-api.ts'
import { applyCommand, emptyDataFor, validateForSave, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { createDemoStore } from '../demo/demo-store.ts'
import { buildDocumentDocx } from '../export/build-document.ts'
import { analyzeImport } from '../fidelity/analyze-import.ts'
import { inspectDocx } from '../fidelity/docx/inspect.ts'
import { builtInTemplate } from '../templates/built-in.ts'
import { autoMarks, docxRows, mapOrder, normalizeRows } from './auto-map.ts'
import { saveImportedTemplate } from './save-template.ts'
import { DIRECTORY, HEAD, INTRO, orderDocx, PARAGRAPH_ORDER, TAB_ORDER, TABLE_ORDER, TAIL, type Line } from './testing/order-fixtures.ts'

/** Auto Document Mapping on Word files built in memory — invented schools and people only. */

const OPTIONS = { asOf: '2026-12-01', schoolName: 'โรงเรียนสมมติวิทยา' }
const read = async (lines: Line[], header?: string) => mapOrder(await docxRows(await orderDocx(lines, header)), DIRECTORY, OPTIONS)
const groups = (data: JsonObject) => (data.groups as { name: string; members: Record<string, string>[]; duties: { text: string }[]; subs?: unknown[] }[]) ?? []
const order = builtInTemplate('order')!

describe('smart mode: a committee order is read from Word', () => {
  it('names set out with TAB stops, Thai numerals', async () => {
    const m = await read(TAB_ORDER)
    expect(m.usable).toBe(true)
    expect(m.data).toMatchObject({ orderNumber: '๔๕/๒๕๖๙', academicYear: 2569, subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ', issueDate: '2026-12-01' })
    expect(String(m.data.rationale)).toContain('ด้วยโรงเรียนสมมติวิทยากำหนดจัดกิจกรรมวันสำคัญ')
    expect(m.data.closing).toBe('ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ')
    const g = groups(m.data)
    expect(g.map((x) => x.name)).toEqual(['คณะกรรมการอำนวยการ', 'คณะกรรมการฝ่ายสถานที่'])
    expect(g[0].members.map((x) => [x.name, x.role])).toEqual([['นายสมมติ ผู้นำ', 'ประธานกรรมการ'], ['นางสมมติ รองหนึ่ง', 'กรรมการ'], ['นางตัวอย่าง ภาษาหนึ่ง', 'กรรมการและเลขานุการ']])
    expect(g[0].duties.map((d) => d.text)).toEqual(['อำนวยการ กำกับ ดูแล และให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ'])
    // "มีหน้าที่ดังนี้" introduces the list and is not a duty; the closing sentence is not a duty either
    expect(g[1].duties.map((d) => d.text)).toEqual(['จัดเตรียมสถานที่และเครื่องเสียง', 'ดูแลความเรียบร้อยหลังเสร็จกิจกรรม'])
    expect(m.stats).toEqual({ groups: 2, members: 5, duties: 3, matched: 4, unmatched: 1 })
  })

  it('a person found once in the directory carries the directory record; anyone else is kept as written and listed — never given an id', async () => {
    const m = await read(TAB_ORDER)
    const [, place] = groups(m.data)
    expect(place.members[0]).toMatchObject({ name: 'นายตัวอย่าง คำนวณหนึ่ง', staffId: DIRECTORY[4].staffId, personSource: 'directory', position: 'ครู', asOf: '2026-12-01' })
    expect(place.members[1]).toEqual({ name: 'นายไม่มี ในทะเบียน', prefix: 'นาย', firstName: 'ไม่มี', lastName: 'ในทะเบียน', personSource: 'external', position: 'ครู', role: 'กรรมการ' })
    expect(place.members[1]).not.toHaveProperty('staffId')
    // the file's own appointing sentence is not printed twice: it is left out of the rationale and reported
    expect(m.review).toHaveLength(2)
    expect(m.review).toEqual(expect.arrayContaining([
      { kind: 'appoint_line', where: 'ก่อนรายชื่อฝ่าย', text: INTRO[1] },
      { kind: 'person_not_found', where: 'คณะกรรมการฝ่ายสถานที่', text: 'นายไม่มี ในทะเบียน' },
    ]))
    expect(m.data.rationale).toBe(INTRO[0])
    // two people of the same name in the directory: not chosen for the teacher
    const twins = mapOrder(await docxRows(await orderDocx(TAB_ORDER)), [...DIRECTORY, { ...DIRECTORY[4], staffId: '99999999-0000-4000-8000-000000000000' }], OPTIONS)
    expect(twins.review.map((r) => r.kind)).toContain('person_ambiguous')
    expect(groups(twins.data)[1].members[0]).not.toHaveProperty('staffId')
  })

  it('names in a TABLE', async () => {
    const m = await read(TABLE_ORDER)
    expect(m.stats).toMatchObject({ groups: 2, members: 5, matched: 5, unmatched: 0 })
    expect(groups(m.data)[1].members.map((x) => [x.name, x.role])).toEqual([['นางสาวตัวอย่าง ภาษาสอง', 'ประธานกรรมการ'], ['นายตัวอย่าง คำนวณหนึ่ง', 'กรรมการ']])
    expect(m.review.map((r) => r.kind)).toEqual(['appoint_line'])
  })

  it('names as plain paragraphs, four departments over two pages, a header, an annex after the signature', async () => {
    const m = await read(PARAGRAPH_ORDER, 'โรงเรียนสมมติวิทยา')
    expect(m.stats).toMatchObject({ groups: 4, members: 7, duties: 4, matched: 7 })
    expect(groups(m.data).map((g) => g.name)).toEqual(['คณะกรรมการอำนวยการ', 'คณะกรรมการฝ่ายพิธีการ', 'คณะกรรมการฝ่ายสถานที่', 'คณะกรรมการฝ่ายประเมินผล'])
    expect(m.data.signer).toMatchObject({ name: 'นายสมมติ ผู้นำ', staffId: DIRECTORY[0].staffId, position: 'ผู้อำนวยการโรงเรียนสมมติวิทยา' })
    // what follows the signature is not read into the order — and that is said, not hidden
    expect(m.review.map((r) => r.kind)).toEqual(['appoint_line', 'after_signature'])
    expect(m.review[1].text).toContain('เอกสารแนบท้ายคำสั่ง')
  })

  it('reports what it cannot place, a file of another school, a signer who is not in the directory, a role outside the list', async () => {
    const odd: Line[] = [
      'คำสั่งโรงเรียนอื่นพิทยาคม', 'ที่ ๑/๒๕๖๘', 'เรื่อง แต่งตั้งคณะกรรมการ', ...INTRO,
      '๑. คณะกรรมการอำนวยการ ประกอบด้วย', '๑.๑ นายสมมติ ผู้นำ\tผู้อำนวยการโรงเรียน\tหัวหน้าคณะทำงาน', 'ข้อความที่ไม่เข้ารูปแบบใด',
      'สั่ง ณ วันที่ ๑ ธันวาคม พ.ศ. ๒๕๖๘', '(นายคนนอก ไม่อยู่ในทะเบียน)', 'ผู้อำนวยการโรงเรียนอื่นพิทยาคม',
    ]
    const m = await read(odd)
    const kinds = m.review.map((r) => r.kind)
    expect(kinds).toEqual(expect.arrayContaining(['school', 'role_unknown', 'unread', 'signer']))
    expect(m.review.find((r) => r.kind === 'unread')!.text).toBe('ข้อความที่ไม่เข้ารูปแบบใด')
    expect(m.data).not.toHaveProperty('signer')
    expect(groups(m.data)[0].members[0]).not.toHaveProperty('role')
    expect(m.data.academicYear).toBe(2568)
  })

  it('a file that is not an order is not offered smart mode', async () => {
    const m = await read(['บันทึกข้อความ', 'เรื่อง ขออนุญาตจัดกิจกรรม', 'เรียน ผู้อำนวยการโรงเรียน', 'ด้วยข้าพเจ้ามีความประสงค์จะจัดกิจกรรม'])
    expect(m.usable).toBe(false)
  })

  it('only cell boundaries are changed when a row is prepared — no text is added or lost', async () => {
    for (const lines of [TAB_ORDER, TABLE_ORDER, PARAGRAPH_ORDER]) {
      const rows = await docxRows(await orderDocx(lines))
      const flat = (list: typeof rows) => list.map((r) => r.cells.map((c) => c.text).join(' ').replace(/\s+/g, ' ')).join('\n')
      expect(flat(normalizeRows(rows))).toBe(flat(rows))
    }
  })

  it('what is read is a valid draft of the built-in order template, and the committee tools work on it', async () => {
    const m = await read(TAB_ORDER)
    const data = { ...emptyDataFor(order.schema), ...m.data }
    expect(validateForSave(order.schema, data, false)).toEqual([])
    // the same commands the committee builder and the assistant use
    let next = applyCommand(data, { type: 'add_block_item', path: ['groups'], item: { name: 'คณะกรรมการฝ่ายอาหารและเครื่องดื่ม', members: [], duties: [{ text: 'จัดเตรียมอาหาร' }], subs: [] } } as DocumentCommand, order.schema)
    next = applyCommand(next, { type: 'set_field', path: ['academicYear'], value: 2570 } as DocumentCommand, order.schema)
    next = applyCommand(next, { type: 'add_block_item', path: ['groups', 1, 'duties'], item: { text: 'จัดโต๊ะและเก้าอี้' } } as DocumentCommand, order.schema)
    expect(groups(next).map((g) => g.name)).toEqual(['คณะกรรมการอำนวยการ', 'คณะกรรมการฝ่ายสถานที่', 'คณะกรรมการฝ่ายอาหารและเครื่องดื่ม'])
    expect(groups(next)[1].duties).toHaveLength(3)
    // move a person to another department (the unmatched one too: moved as written, still without an id) and reword a duty
    const moved = groups(next)[1].members[1]
    next = applyCommand(next, { type: 'transfer_block_item', from: { path: ['groups', 1, 'members'], index: 1 }, to: { path: ['groups', 2, 'members'] } } as DocumentCommand, order.schema)
    next = applyCommand(next, { type: 'update_block_item', path: ['groups', 1, 'duties'], index: 0, patch: { text: 'จัดเตรียมสถานที่ เวที และเครื่องเสียง' } } as DocumentCommand, order.schema)
    expect(groups(next)[2].members).toEqual([moved])
    expect((moved as { staffId?: string }).staffId).toBeUndefined()
    expect(groups(next)[1].members).toHaveLength(1)
    expect(groups(next)[1].duties[0].text).toBe('จัดเตรียมสถานที่ เวที และเครื่องเสียง')
    expect(next.academicYear).toBe(2570)
    expect(validateForSave(order.schema, next, false)).toEqual([])
    // what was not touched is as it was read
    expect(next.subject).toBe(m.data.subject)
    expect(groups(next)[0]).toEqual(groups(data)[0])
  })
})

describe('preserve mode: every paragraph and table cell is editable, the file keeps its look', () => {
  const lines: Line[] = [...HEAD, ...INTRO, '1. คณะกรรมการอำนวยการ', { table: [['1.1', 'นายสมมติ ผู้นำ', 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ']] }, 'มีหน้าที่ อำนวยการและให้คำปรึกษา', ...TAIL]

  it('fields are made by themselves: one per paragraph with text, table cells included, labelled by their own text', async () => {
    const { marks, skipped } = autoMarks((await inspectDocx(await orderDocx(lines, 'หัวกระดาษโรงเรียน'))).paragraphs)
    expect(skipped).toBe(0)
    expect(marks.map((m) => m.text)).toEqual(expect.arrayContaining(['ที่ ๔๕/๒๕๖๙', 'นายสมมติ ผู้นำ', 'ประธานกรรมการ', 'มีหน้าที่ อำนวยการและให้คำปรึกษา']))
    expect(marks.find((m) => m.text === 'ประธานกรรมการ')!.label).toBe('ตาราง · ประธานกรรมการ')
    // the line of dots under the subject is not a field
    expect(marks.some((m) => /^\.+$/.test(m.text))).toBe(false)
    expect(new Set(marks.map((m) => m.name)).size).toBe(marks.length)
  })

  it('import → a document that starts with the original text → edit two places → Word export: only those changed, fonts and table kept, the original untouched', async () => {
    const api = createDocumentApi(createDemoStore())
    const bytes = await orderDocx(lines, 'หัวกระดาษโรงเรียน')
    const file = new File([bytes.slice().buffer], 'order.docx')
    const analysis = await analyzeImport({ name: 'order.docx', bytes, mime: '' }, [])
    const { marks } = autoMarks(analysis.paragraphs)
    const saved = await saveImportedTemplate(api, { file, bytes, analysis, name: 'คำสั่ง (ต้นฉบับ)', categoryKey: 'official_order', mode: 'preserve', marks, options: {} })
    expect(saved.anchors).toBe(marks.length)
    const version = (await api.latestUsableVersion({ id: saved.templateId, visibility: 'private' }))!
    const doc = await api.createDocument({ templateVersionId: version.id, title: 'คำสั่งปี 2570' })
    const fieldOf = (text: string) => marks.find((m) => m.text === text)!.name
    // nothing is blank: every field holds the text of the original
    expect(doc.data[fieldOf('ที่ ๔๕/๒๕๖๙')]).toBe('ที่ ๔๕/๒๕๖๙')
    const edited = await api.executeCommands(doc.id, [
      { type: 'set_field', path: [fieldOf('ที่ ๔๕/๒๕๖๙')], value: 'ที่ ๑๒/๒๕๗๐' } as DocumentCommand,
      { type: 'set_field', path: [fieldOf('ประธานกรรมการ')], value: 'ที่ปรึกษา' } as DocumentCommand,
    ], doc.headSeq)
    const out = await buildDocumentDocx(edited, version, { name: 'โรงเรียนสมมติวิทยา' } as never, api.readSourceFile)
    expect(out.kind).toBe('original-file')
    const after = await inspectDocx(out.bytes)
    const texts = after.paragraphs.map((p) => p.text)
    expect(texts).toContain('ที่ ๑๒/๒๕๗๐')
    expect(texts).toContain('ที่ปรึกษา')
    expect(texts).not.toContain('ที่ ๔๕/๒๕๖๙')
    // everything else is exactly the original, in the original order; the table, the header and the font are still there
    const before = await inspectDocx(bytes)
    expect(texts.length).toBe(before.paragraphs.length)
    const changed = texts.filter((t, i) => t !== before.paragraphs[i].text)
    expect(changed).toEqual(['ที่ ๑๒/๒๕๗๐', 'ที่ปรึกษา'])
    expect(after.tables).toBe(before.tables)
    expect(after.headers).toEqual(before.headers)
    expect(after.fonts).toEqual(before.fonts)
    expect(after.page).toEqual(before.page)
    // the stored original is byte for byte what was imported
    const stored = (await api.listSourceFiles()).find((f) => f.fileName === 'order.docx')!
    expect(Buffer.from(await api.readSourceFile(stored.id)).equals(Buffer.from(bytes))).toBe(true)
  })
})
