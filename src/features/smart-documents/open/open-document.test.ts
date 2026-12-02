import { describe, expect, it } from 'vitest'

import type { JsonObject } from '../core/index.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { readOpenDocument, type SkParagraph, type SkTable } from './docx-read.ts'
import { writeOpenDocument } from './docx-write.ts'
import { distribute, isTable, type OpenContent, type OpenParagraph, type OpenTable } from './model.ts'
import { EXAM_QUESTIONS, ORDER_PEOPLE, WORD_DOCUMENTS, type WordDocumentKind } from './testing/word-documents.ts'

const data = (c: OpenContent) => c as unknown as JsonObject
const allText = (c: OpenContent) => JSON.stringify(c)
const paragraphXml = async (bytes: Uint8Array) => (readPart(await openPackage(bytes), 'word/document.xml').match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? [])
const find = (c: OpenContent, text: string) => c.body.findIndex((b) => !isTable(b) && String((b as OpenParagraph).text).includes(text))

describe('distribute: only the changed stretch moves between runs', () => {
  it('keeps the text around a change in its own run', () => {
    expect(distribute(['ที่ ', '๑๒๓/๒๕๖๙'], 'ที่ ๑๒๔/๒๕๖๙')).toEqual(['ที่ ', '๑๒๔/๒๕๖๙'])
    expect(distribute(['เรื่อง ', 'แต่งตั้ง'], 'เรื่อง แต่งตั้งใหม่')).toEqual(['เรื่อง ', 'แต่งตั้งใหม่'])
    expect(distribute(['ก', 'ข', 'ค'], 'กค')).toEqual(['ก', '', 'ค'])
    expect(distribute([], 'ใหม่')).toEqual(['ใหม่'])
    expect(distribute(['เดิม'], '')).toEqual([''])
    // whatever happens, the runs hold exactly the new text
    for (const [parts, next] of [[['ab', 'cd', 'ef'], 'aXf'], [['ab', 'cd'], 'abcdZ'], [['', 'x'], 'yx']] as const) expect(distribute(parts, next).join('')).toBe(next)
  })
})

describe('reading a Word file shows ALL of it', () => {
  for (const kind of Object.keys(WORD_DOCUMENTS) as WordDocumentKind[]) {
    it(`${kind}: every paragraph, table cell, header and footer is in the content`, async () => {
      const bytes = await WORD_DOCUMENTS[kind]()
      const { content, skeleton } = await readOpenDocument(bytes)
      expect(content.body.length).toBeGreaterThan(3)
      // every piece of text of the file (w:t) is somewhere in the content, apart from field results (page numbers)
      const xmlText = (readPart(await openPackage(bytes), 'word/document.xml').match(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, ''))
      const joined = allText(content)
      for (const t of xmlText) if (t.trim()) expect(joined).toContain(t.trim().slice(0, 12))
      // and every block has its formatting
      for (const b of content.body) expect(skeleton.blocks.has(String(b.id))).toBe(true)
    })
  }

  it('reads formatting: fonts, sizes, bold, alignment, indents, tab stops, numbering, sections, pictures', async () => {
    const order = await readOpenDocument(await WORD_DOCUMENTS.order())
    expect(order.skeleton.fonts).toContain('TH SarabunPSK')
    const title = order.skeleton.blocks.get(String(order.content.body[1].id)) as SkParagraph
    expect(title.format.align).toBe('center')
    expect(title.runs[0].format).toMatchObject({ bold: true, sizePt: 18 })
    const picture = order.skeleton.blocks.get('p0') as SkParagraph
    expect(picture.segments.some((s) => s.kind === 'image' && s.src?.startsWith('data:image/png'))).toBe(true)
    const person = order.skeleton.blocks.get(String(order.content.body[find(order.content, ORDER_PEOPLE[0][0])].id)) as SkParagraph
    expect(person.format.tabsCm.length).toBe(3)
    const proposal = await readOpenDocument(await WORD_DOCUMENTS.proposal())
    const heading = proposal.content.body.find((b) => (b as OpenParagraph).text === 'วัตถุประสงค์')!
    expect((proposal.skeleton.blocks.get(String(heading.id)) as SkParagraph).format).toMatchObject({ num: { numId: '1', ilvl: 0 }, styleName: 'heading 1' })
    // the budget table: a merged header over two rows and three columns
    const budget = proposal.skeleton.blocks.get(String(proposal.content.body.find(isTable)!.id)) as SkTable
    expect(budget.rows[0].cells[2].span).toBe(3)
    expect(budget.rows[1].cells[0].vMerge).toBe('continue')
    // a landscape section, and the header / footer with a page number field
    expect([...proposal.skeleton.blocks.values()].some((b) => b.kind === 'p' && b.section?.landscape)).toBe(true)
    expect(proposal.content.header.map((b) => (b as OpenParagraph).text)).toEqual(['โครงการปีงบประมาณ ๒๕๗๐'])
    expect(proposal.content.footer.map((b) => (b as OpenParagraph).text)).toEqual(['หน้า '])
    const exam = await readOpenDocument(await WORD_DOCUMENTS.exam())
    expect([...exam.skeleton.blocks.values()].some((b) => b.kind === 'p' && b.section?.columns === 2)).toBe(true)
  })
})

describe('writing back into a copy of the original', () => {
  it('nothing changed → the original bytes', async () => {
    for (const kind of Object.keys(WORD_DOCUMENTS) as WordDocumentKind[]) {
      const bytes = await WORD_DOCUMENTS[kind]()
      const { content } = await readOpenDocument(bytes)
      const out = await writeOpenDocument(bytes, data(content))
      expect(out.bytes).toBe(bytes)
      expect(out.report.partsChanged).toEqual([])
    }
  })

  it('a changed paragraph keeps its runs and formatting; every other paragraph keeps its bytes', async () => {
    const bytes = await WORD_DOCUMENTS.order()
    const { content } = await readOpenDocument(bytes)
    const at = find(content, '๑๒๓/๒๕๖๙')
    ;(content.body[at] as OpenParagraph).text = 'ที่ ๑๒๔/๒๕๖๙'
    const out = await writeOpenDocument(bytes, data(content))
    const before = await paragraphXml(bytes)
    const after = await paragraphXml(out.bytes)
    expect(after.length).toBe(before.length)
    const changed = after.map((p, i) => (p === before[i] ? -1 : i)).filter((i) => i >= 0)
    expect(changed).toHaveLength(1)
    // the number is still bold: it is still in the bold run
    expect(after[changed[0]]).toMatch(/<w:b\/>[\s\S]*๑๒๔\/๒๕๖๙/)
    // read again: what was written is what the content says
    expect((await readOpenDocument(out.bytes)).content).toEqual(content)
    expect(out.report).toMatchObject({ paragraphsChanged: 1, partsChanged: ['word/document.xml'] })
  })

  it('adds and removes people in a tab list and in a table, renumbering nothing by itself', async () => {
    const bytes = await WORD_DOCUMENTS.order()
    const { content } = await readOpenDocument(bytes)
    // tab list: a new person after the last one, formatted like it
    const last = find(content, ORDER_PEOPLE[3][0])
    const like = String(content.body[last].id)
    content.body.splice(last + 1, 0, { like, text: '๑.๕\tนางสาวใหม่ ทดสอบ\tครูผู้ช่วย\tกรรมการ' } as OpenParagraph)
    // remove the second person of the list
    content.body.splice(find(content, ORDER_PEOPLE[1][0]), 1)
    // table: one row added (copy of the last row), the first data row removed
    const table = content.body.find(isTable) as OpenTable
    table.rows.push({ like: String(table.rows[3].id), cells: [['๔'], ['นายเพิ่ม ใหม่'], ['ครู'], ['กรรมการ']] })
    table.rows.splice(1, 1)
    const out = await writeOpenDocument(bytes, data(content))
    expect(out.report).toMatchObject({ paragraphsAdded: 1, blocksRemoved: 1, rowsAdded: 1, rowsRemoved: 1 })
    const again = (await readOpenDocument(out.bytes)).content
    const texts = again.body.filter((b) => !isTable(b)).map((b) => (b as OpenParagraph).text)
    expect(texts).toContain('๑.๕\tนางสาวใหม่ ทดสอบ\tครูผู้ช่วย\tกรรมการ')
    expect(texts.join('\n')).not.toContain(ORDER_PEOPLE[1][0])
    const rows = (again.body.find(isTable) as OpenTable).rows.map((r) => r.cells.map((c) => c.join('')))
    expect(rows.map((r) => r[1])).toEqual(['ชื่อ - สกุล', 'นางจำลอง ทั่วไปหนึ่ง', 'นางสาวตัวอย่าง ภาษาสอง', 'นายเพิ่ม ใหม่'])
    // the new paragraph has the tab stops and font of the line it copied
    const xml = readPart(await openPackage(out.bytes), 'word/document.xml')
    const added = xml.match(/<w:p\b(?:(?!<\/w:p>)[\s\S])*นางสาวใหม่[\s\S]*?<\/w:p>/)![0]
    expect(added).toContain('<w:tabs>')
    expect(added).not.toMatch(/w14:paraId|w:bookmarkStart/)
  })

  it('header, footer and page setup are written to their own parts; a field (page number) survives', async () => {
    const bytes = await WORD_DOCUMENTS.proposal()
    const { content } = await readOpenDocument(bytes)
    ;(content.header[0] as OpenParagraph).text = 'โครงการปีงบประมาณ ๒๕๗๑'
    ;(content.footer[0] as OpenParagraph).text = 'หน้าที่ '
    content.page = { marginsCm: { top: 2, right: 2, bottom: 2, left: 3 } }
    const out = await writeOpenDocument(bytes, data(content))
    expect(out.report.partsChanged.sort()).toEqual(['word/document.xml', 'word/footer1.xml', 'word/header1.xml'])
    const pkg = await openPackage(out.bytes)
    expect(readPart(pkg, 'word/header1.xml')).toContain('๒๕๗๑')
    expect(readPart(pkg, 'word/footer1.xml')).toMatch(/หน้าที่ [\s\S]*PAGE/)
    expect(readPart(pkg, 'word/document.xml')).toContain('w:left="1701"'.replace('1701', String(Math.round(3 * 567))))
  })

  it('a paragraph that ends a section cannot be deleted by accident', async () => {
    const bytes = await WORD_DOCUMENTS.exam()
    const { content, skeleton } = await readOpenDocument(bytes)
    const holder = content.body.findIndex((b) => (skeleton.blocks.get(String(b.id)) as SkParagraph | undefined)?.section?.columns === 2)
    content.body.splice(holder, 1)
    const out = await writeOpenDocument(bytes, data(content))
    const again = await readOpenDocument(out.bytes)
    expect([...again.skeleton.blocks.values()].some((b) => b.kind === 'p' && b.section?.columns === 2)).toBe(true)
    expect(again.content.body.length).toBe(content.body.length + 1)
  })

  it('every question of the two-column exam is editable and written back in place', async () => {
    const bytes = await WORD_DOCUMENTS.exam()
    const { content } = await readOpenDocument(bytes)
    const q = find(content, EXAM_QUESTIONS[1].q)
    ;(content.body[q] as OpenParagraph).text = '๒. พืชสร้างอาหารเองได้จากกระบวนการใด'
    const out = await writeOpenDocument(bytes, data(content))
    const again = await readOpenDocument(out.bytes)
    expect((again.content.body[q] as OpenParagraph).text).toBe('๒. พืชสร้างอาหารเองได้จากกระบวนการใด')
    expect(again.content.body.length).toBe(content.body.length)
  })
})
