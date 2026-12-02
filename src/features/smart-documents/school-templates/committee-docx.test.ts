import { describe, expect, it } from 'vitest'

import { applyCommand, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { validateForSave } from '../core/index.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { readOpenDocument } from '../open/docx-read.ts'
import { writeOpenDocument } from '../open/docx-write.ts'
import { isTable, type OpenContent, type OpenRow, type OpenTable } from '../open/model.ts'
import { buildRenderModel } from '../open/layout.ts'
import { buildContent, committeeSchema, editablePaths, initialData, mapCommitteeDocx, memberNumber, readData } from './committee-docx.ts'
import { FIXTURE_PEOPLE as P, committeeTemplateFile } from './testing/committee-fixture.ts'

async function setup() {
  const original = await committeeTemplateFile()
  const { content, skeleton } = await readOpenDocument(original)
  const map = mapCommitteeDocx(content)!
  const schema = committeeSchema('001', map)
  return { original, content, skeleton, map, schema, data: initialData(content, map) }
}

const tables = (c: OpenContent) => c.body.filter(isTable).map((t) => ((t as OpenTable).rows as OpenRow[]).map((r) => r.cells.map((x) => x.join(''))))
const exported = async (original: Uint8Array, content: OpenContent) => {
  const { bytes } = await writeOpenDocument(original, content as unknown as JsonObject, { removeYellowHighlight: true })
  return { bytes, again: (await readOpenDocument(bytes)).content }
}

describe('template from a committee-order Word file', () => {
  it('finds both orders, their number and date lines, and every committee table with its heading and numbering', async () => {
    const { map } = await setup()
    expect(map.orders).toHaveLength(2)
    expect(map.orders.map((o) => o.subject)).toEqual(['แต่งตั้งคณะกรรมการบริหารหลักสูตร', 'แต่งตั้งคณะกรรมการปรับปรุงหลักสูตร'])
    expect(map.orders.every((o) => o.number && o.date)).toBe(true)
    expect(map.groups.map((g) => [g.label, g.order, g.base, g.dot])).toEqual([
      ['แต่งตั้งคณะกรรมการบริหารหลักสูตร', 0, '', true],
      ['๑. คณะกรรมการที่ปรึกษา', 1, '๑.', false],
      ['๓.๑ กลุ่มสาระการเรียนรู้ภาษาไทย', 1, '๓.๑.', false],
      ['๓.๒ กลุ่มสาระการเรียนรู้คณิตศาสตร์', 1, '๓.๒.', false],
    ])
    expect(memberNumber(map.groups[0], 9)).toBe('๑๐.')
    expect(memberNumber(map.groups[2], 2)).toBe('๓.๑.๓')
  })

  it('a new document starts with what the file says, and is valid against its schema', async () => {
    const { data, schema } = await setup()
    expect(validateForSave(schema, data, false)).toEqual([])
    expect(data.orders).toEqual([{ number: '๑๑๑   /๒๕๖๙', date: '๒๔ มิถุนายน พ.ศ. ๒๕๖๙' }, { number: '๑๑๒      /๒๕๖๙', date: '๒๔ มิถุนายน พ.ศ. ๒๕๖๙' }])
    const groups = data.groups as unknown as { members: { name: string }[] }[]
    expect(groups[0].members.map((m) => m.name)).toEqual([P.director, P.deputy, P.a, P.b])
  })

  it('unchanged data → the exported file is the original, byte for byte', async () => {
    const { original, content, map, data } = await setup()
    const built = buildContent(content, map, data)
    expect(built).toEqual(content)
    const { bytes } = await writeOpenDocument(original, built as unknown as JsonObject, { removeYellowHighlight: true })
    expect(bytes).toBe(original)
  })

  it('fills the number and date, adds, removes, reorders and moves people — every list renumbered, the rest untouched', async () => {
    const { original, content, map, schema } = await setup()
    let data = (await setup()).data
    const run = (c: DocumentCommand) => { data = applyCommand(data, c, schema) }
    run({ type: 'set_field', path: ['orders', 0, 'number'], value: '๑๒๐   /๒๕๗๐' })
    run({ type: 'set_field', path: ['orders', 1, 'date'], value: '๑ กรกฎาคม พ.ศ. ๒๕๗๐' })
    // add to the first committee, remove its second person, swap the first two
    run({ type: 'add_block_item', path: ['groups', 0, 'members'], item: { name: 'นางสาวใหม่ ทดสอบ', position: 'ครูผู้ช่วย', role: 'กรรมการ' } })
    run({ type: 'remove_block_item', path: ['groups', 0, 'members'], index: 1 })
    run({ type: 'move_block_item', path: ['groups', 0, 'members'], from: 0, to: 1 })
    // move the second person of ภาษาไทย to คณิตศาสตร์
    run({ type: 'transfer_block_item', from: { path: ['groups', 2, 'members'], index: 1 }, to: { path: ['groups', 3, 'members'] } })
    expect(validateForSave(schema, data, false)).toEqual([])

    const { bytes, again } = await exported(original, buildContent(content, map, data))
    const t = tables(again)
    expect(t[0]).toEqual([
      ['๑.', P.a, 'หัวหน้ากลุ่มสาระฯ ภาษาไทย', 'กรรมการ'],
      ['๒.', P.director, 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'],
      ['๓.', P.b, 'หัวหน้าฝ่ายวิชาการ', 'กรรมการและเลขานุการ'],
      ['๔.', 'นางสาวใหม่ ทดสอบ', 'ครูผู้ช่วย', 'กรรมการ'],
    ])
    expect(t[2]).toEqual([['๓.๑.๑', P.a, 'ครูชำนาญการพิเศษ', 'หัวหน้ากลุ่มสาระการเรียนรู้']])
    expect(t[3].map((r) => r[0] + ' ' + r[1])).toEqual([`๓.๒.๑ ${P.b}`, `๓.๒.๒ ${P.c}`, `๓.๒.๓ ${P.d}`])
    const texts = again.body.filter((b) => !isTable(b)).map((b) => String((b as { text: string }).text))
    expect(texts).toContain('ที่     ๑๒๐   /๒๕๗๐')
    expect(texts.filter((x) => x.startsWith('สั่ง ณ วันที่'))).toEqual(['สั่ง ณ วันที่ ๒๔ มิถุนายน พ.ศ. ๒๕๖๙', 'สั่ง ณ วันที่ ๑ กรกฎาคม พ.ศ. ๒๕๗๐'])
    // everything that is not an editable part is exactly as in the original
    const keep = (c: OpenContent) => c.body.filter((b) => !isTable(b)).map((b) => String((b as { text: string }).text)).filter((x) => !/^(ที่\s|สั่ง ณ)/.test(x))
    expect(keep(again)).toEqual(keep(content))
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    const before = readPart(await openPackage(original), 'word/document.xml')
    // the emblem, page breaks and the paragraphs around the tables are the original's own XML
    expect(xml.match(/<w:drawing>/g)).toHaveLength(before.match(/<w:drawing>/g)!.length)
    expect(xml).toContain('<w:pageBreakBefore/>')
    expect(xml).not.toMatch(/<w:highlight/)
  })

  it('a committee emptied of everyone loses its table but keeps its heading; adding a person brings the table back', async () => {
    const { original, content, map, schema } = await setup()
    let data = (await setup()).data
    data = applyCommand(data, { type: 'set_field', path: ['groups', 1, 'members'], value: [] }, schema)
    let { again } = await exported(original, buildContent(content, map, data))
    expect(tables(again)).toHaveLength(3)
    expect(again.body.some((b) => !isTable(b) && (b as { text: string }).text === '๑. คณะกรรมการที่ปรึกษา')).toBe(true)
    data = applyCommand(data, { type: 'add_block_item', path: ['groups', 1, 'members'], item: { name: P.c, position: 'ครู', role: 'ประธานกรรมการ' } }, schema)
    ;({ again } = await exported(original, buildContent(content, map, data)))
    expect(tables(again)[1]).toEqual([['๑.๑', P.c, 'ครู', 'ประธานกรรมการ']])
  })

  it('yellow is a mark of the editor only: the exported file has none, even when the original had some', async () => {
    const { original, content, map, data } = await setup()
    // an original in which someone highlighted the editable parts yellow in Word
    const pkg = await openPackage(original)
    const xml = readPart(pkg, 'word/document.xml').replace(/<w:rPr>/, '<w:rPr><w:highlight w:val="yellow"/>')
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(original)
    zip.file('word/document.xml', xml)
    const marked = await zip.generateAsync({ type: 'uint8array' })
    const { bytes } = await writeOpenDocument(marked, buildContent(content, map, data) as unknown as JsonObject, { removeYellowHighlight: true })
    expect(readPart(await openPackage(bytes), 'word/document.xml')).not.toMatch(/w:highlight/)
  })

  it('the page shows the whole document, and marks exactly the editable parts', async () => {
    const { content, skeleton, map, data } = await setup()
    const built = buildContent(content, map, data)
    const model = buildRenderModel(skeleton, built)
    expect(model.empty).toBe(false)
    // two orders: the second starts on a new page
    expect(model.sheets.length).toBeGreaterThanOrEqual(2)
    const paths = editablePaths(built, map)
    expect(paths.size).toBe(map.orders.length * 2 + map.groups.length)
    expect(readData(data, map).groups.map((g) => g.members.length)).toEqual([4, 2, 2, 2])
  })
})
