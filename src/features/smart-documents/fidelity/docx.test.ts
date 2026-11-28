import { describe, expect, it } from 'vitest'

import { compareDocx } from './docx/compare.ts'
import { fillDocx } from './docx/fill.ts'
import { inspectDocx } from './docx/inspect.ts'
import { instrumentDocx } from './docx/instrument.ts'
import { openPackage, readPart, sameBytes } from './package.ts'
import { buildDocx, buildExamDocx, buildOrderDocx, MOCK_GROUPS, MOCK_QUESTIONS, para, run, table } from './testing/docx-fixtures.ts'
import { EXAM_ANCHORS, EXAM_MANIFEST, examData, ORDER_ANCHORS, ORDER_MANIFEST, orderData } from './testing/fixture-templates.ts'
import { parseXml, serializeXml } from './xml/lossless.ts'

/**
 * Fidelity Test Suite — structural part (runs in CI, no renderer needed).
 * Synthetic fixtures only: these tests prove the engine's guarantees, they
 * are NOT evidence of fidelity on the school's real files (see
 * docs/smart-documents/phase3/FIDELITY_TEST_SUITE.md).
 */

const order = async () => {
  const original = await buildOrderDocx()
  const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
  return { original, instrumented }
}
const texts = async (bytes: Uint8Array) => (await inspectDocx(bytes)).paragraphs.map((p) => p.text)

describe('lossless XML', () => {
  it('parse → serialize is byte-identical for every XML part', async () => {
    const pkg = await openPackage(await buildOrderDocx())
    for (const path of pkg.order.filter((p) => p.endsWith('.xml') || p.endsWith('.rels'))) {
      const xml = readPart(pkg, path)
      expect(serializeXml(parseXml(xml))).toBe(xml)
    }
  })
  it('keeps comments, CDATA, entities and attribute quoting', () => {
    const xml = `<?xml version="1.0"?>\n<a x='1' y="a&amp;b"><!-- c --><b><![CDATA[<raw>]]></b>t &lt; &#3585;<c/></a>\n`
    expect(serializeXml(parseXml(xml))).toBe(xml)
  })
})

describe('instrumenting (anchors) does not change what is visible', () => {
  it('the original bytes are never modified and only text parts change', async () => {
    const original = await buildOrderDocx()
    const copy = original.slice()
    const { bytes, anchors } = await instrumentDocx(original, ORDER_ANCHORS)
    expect(sameBytes(original, copy)).toBe(true)
    expect(anchors).toHaveLength(ORDER_ANCHORS.length)
    expect(anchors.find((a) => a.name === 'sd_m_name')?.text).toBe('นายสมมติ ตัวอย่างดี') // spans 3 runs + a spell-check mark
    const cmp = await compareDocx(original, bytes)
    expect(cmp.partsChanged.sort()).toEqual(['word/document.xml', 'word/footer1.xml', 'word/header1.xml'])
    expect(cmp.layoutPartsUntouched).toBe(true)
    // the only difference: the other filled-in items of each block are data, not template
    expect(cmp.added).toEqual([])
    expect(cmp.textChanged).toEqual([])
    expect(cmp.formatChanged).toEqual([])
    expect(cmp.removed.length).toBe(2 + 1 + 5)
  })
  it('rejects anchors that do not match the file (stale mapping)', async () => {
    const original = await buildOrderDocx()
    await expect(instrumentDocx(original, [{ kind: 'field', name: 'sd_x', paragraph: { index: 2 }, text: '๙๙๙' }])).rejects.toThrow(/ไม่พบข้อความ/)
    await expect(instrumentDocx(original, [{ kind: 'field', name: 'bad name', paragraph: { index: 2 }, text: '๔๕' }])).rejects.toThrow(/ชื่อจุดยึด/)
  })
})

describe('T1 identity — fill with the original values', () => {
  it('gives the same text and formatting in every paragraph, and no anchors remain', async () => {
    const { original, instrumented } = await order()
    const { bytes, report } = await fillDocx(instrumented, ORDER_MANIFEST, orderData())
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged).toEqual([])
    expect(cmp.added).toEqual([])
    expect(cmp.removed).toEqual([])
    expect(cmp.formatChanged).toEqual([])
    expect(cmp.formatPreserved).toBe(true)
    expect(cmp.paragraphs.unchanged).toBe(cmp.paragraphs.before)
    expect(report.missing).toEqual([])
    expect((await inspectDocx(bytes)).bookmarks).toEqual([])
    // styles, relations, image: byte-identical
    expect(cmp.partsIdentical).toEqual(expect.arrayContaining(['word/styles.xml', 'word/media/image1.png', 'word/_rels/document.xml.rels', '[Content_Types].xml']))
  })
  it('is deterministic: same input → same bytes', async () => {
    const { instrumented } = await order()
    const a = await fillDocx(instrumented, ORDER_MANIFEST, orderData())
    const b = await fillDocx(instrumented, ORDER_MANIFEST, orderData())
    expect(sameBytes(a.bytes, b.bytes)).toBe(true)
  })
})

describe('T2/T3 change only the year / only a date', () => {
  it('year: exactly the paragraphs that show the year change, formatting kept', async () => {
    const { original, instrumented } = await order()
    const { bytes, report } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ year: '๒๕๖๙' }))
    const cmp = await compareDocx(original, bytes)
    expect(report.changes.map((c) => c.key)).toEqual(['year', 'year', 'year', 'year'])
    expect(cmp.textChanged.map((c) => `${c.part}#${c.indexBefore}`)).toEqual(['word/document.xml#2', 'word/document.xml#3', 'word/document.xml#5', 'word/footer1.xml#0'])
    expect(cmp.textChanged.every((c) => c.formatSame && c.after === c.before.replace('๒๕๖๘', '๒๕๖๙'))).toBe(true)
    expect(cmp.added.length + cmp.removed.length + cmp.formatChanged.length).toBe(0)
    expect(cmp.formatPreserved).toBe(true)
    // "๒๕๖๘" inside the dates is free text of other fields and is NOT touched
    expect((await texts(bytes))[19]).toBe('สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๘')
  })
  it('date: one paragraph changes', async () => {
    const { original, instrumented } = await order()
    const { bytes } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ issueDate: '๑๕ กรกฎาคม พ.ศ. ๒๕๖๙' }))
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged).toHaveLength(1)
    expect(cmp.textChanged[0]).toMatchObject({ indexBefore: 19, after: 'สั่ง ณ วันที่ ๑๕ กรกฎาคม พ.ศ. ๒๕๖๙', formatSame: true })
    expect(cmp.formatPreserved).toBe(true)
  })
})

describe('T4 change a person and a position', () => {
  it('a longer name replaces text across split runs and keeps the tab layout', async () => {
    const { original, instrumented } = await order()
    const groups = structuredClone(MOCK_GROUPS)
    groups[0].members[1] = { name: 'นางสาวสมมุติยาวมาก', surname: 'นามสกุลจำลองยาวเป็นพิเศษ', position: 'ครู ชำนาญการ', role: 'กรรมการ' }
    const { bytes } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups }))
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged).toHaveLength(1)
    expect(cmp.textChanged[0].after).toBe('1.2 นางสาวสมมุติยาวมาก นามสกุลจำลองยาวเป็นพิเศษ\tครู ชำนาญการ\tกรรมการ')
    expect(cmp.textChanged[0].formatSame).toBe(true)
    expect(cmp.formatPreserved).toBe(true)
  })
  it('signer and school name (header, body, signature block) change together', async () => {
    const { original, instrumented } = await order()
    const { bytes, report } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ school: 'โรงเรียนจำลองพิทยาคม', signer: 'นางจำลอง ทดสอบระบบ' }))
    const cmp = await compareDocx(original, bytes)
    expect(report.changes.filter((c) => c.key === 'school').map((c) => c.part).sort()).toEqual(['word/document.xml', 'word/document.xml', 'word/header1.xml'])
    expect(cmp.textChanged.map((c) => c.indexBefore)).toEqual([1, 5, 20, 21, 0])
    expect(cmp.formatPreserved).toBe(true)
    expect((await texts(bytes)).join('\n')).not.toContain('โรงเรียนตัวอย่างวิทยา')
  })
})

describe('T5 add, remove and move committee members; add a whole committee', () => {
  it('added members are clones of the prototype (known formatting) and numbering is recomputed', async () => {
    const { original, instrumented } = await order()
    const groups = structuredClone(MOCK_GROUPS)
    groups[0].members.splice(1, 0, { name: 'นายเพิ่มใหม่', surname: 'ทดสอบเพิ่ม', position: 'ครู', role: 'กรรมการ' })
    groups[1].members.pop()
    groups.push({ title: 'คณะกรรมการฝ่ายประเมินผล', members: [{ name: 'นางสาวประเมิน', surname: 'จำลองผล', position: 'ครู', role: 'ประธานกรรมการ' }], duties: ['จัดทำแบบประเมินและสรุปผล', 'รายงานผลต่อผู้บริหาร'] })
    const { bytes, report } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups }))
    const cmp = await compareDocx(original, bytes)
    const t = await texts(bytes)
    expect(t.filter((x) => /^1\.\d /.test(x)).map((x) => x.slice(0, 3))).toEqual(['1.1', '1.2', '1.3', '1.4'])
    expect(t).toContain('3. คณะกรรมการฝ่ายประเมินผล')
    expect(t).toContain('3.1 นางสาวประเมิน จำลองผล\tครู\tประธานกรรมการ')
    expect(cmp.added.every((p) => p.formatKnown)).toBe(true)
    expect(cmp.formatChanged).toEqual([])
    expect(cmp.formatPreserved).toBe(true)
    expect(cmp.layoutPartsUntouched).toBe(true)
    expect(report.blocks.find((b) => b.key === 'groups')).toMatchObject({ items: 3, prototypeUnits: 4 })
  })
  it('moving a person to another committee = remove there, add here', async () => {
    const { instrumented } = await order()
    const groups = structuredClone(MOCK_GROUPS)
    groups[1].members.unshift(...groups[0].members.splice(1, 1))
    const t = await texts((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups }))).bytes)
    expect(t).toContain('2.1 นางสาวจำลอง ทดสอบกิจ\tครู ชำนาญการพิเศษ\tกรรมการ')
    expect(t).toContain('1.2 ว่าที่ร้อยตรีทดลอง สมมุติฐาน\tครู ชำนาญการ\tกรรมการและเลขานุการ')
  })
  it('a block with no items disappears; an empty committee list keeps the rest of the document', async () => {
    const { instrumented } = await order()
    const t = await texts((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups: [] }))).bytes)
    expect(t.some((x) => x.includes('คณะกรรมการอำนวยการ'))).toBe(false)
    expect(t[t.length - 1]).toBe('ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')
  })
})

describe('T6 exam: add and remove questions · T7 edit text in a table', () => {
  const exam = async () => {
    const original = await buildExamDocx()
    return { original, instrumented: (await instrumentDocx(original, EXAM_ANCHORS)).bytes }
  }
  it('identity', async () => {
    const { original, instrumented } = await exam()
    const cmp = await compareDocx(original, (await fillDocx(instrumented, EXAM_MANIFEST, examData())).bytes)
    expect(cmp.textChanged.length + cmp.added.length + cmp.removed.length + cmp.formatChanged.length).toBe(0)
  })
  it('five questions: numbers 1–5, each with the prototype formatting and four choices on tab stops', async () => {
    const { original, instrumented } = await exam()
    const questions = [...MOCK_QUESTIONS, { text: 'ข้อใดเป็นเลขคู่', choices: ['1', '3', '5', '8'] }, { text: 'หนึ่งโหลมีกี่ชิ้น', choices: ['10', '12', '20', '24'] }]
    const { bytes } = await fillDocx(instrumented, EXAM_MANIFEST, examData({ questions }))
    const t = await texts(bytes)
    expect(t.filter((x) => /^\d+\. /.test(x)).map((x) => x.split('.')[0])).toEqual(['1', '2', '3', '4', '5'])
    expect(t).toContain('ก. 10\tข. 12\tค. 20\tง. 24')
    expect(t).toContain('5') // full score cell follows the number of questions
    const cmp = await compareDocx(original, bytes)
    expect(cmp.added).toHaveLength(4)
    expect(cmp.formatPreserved).toBe(true)
  })
  it('one question left; table cells edited without touching the table structure', async () => {
    const { original, instrumented } = await exam()
    const { bytes } = await fillDocx(instrumented, EXAM_MANIFEST, examData({ subject: 'วิทยาศาสตร์และเทคโนโลยี', year: '2569', questions: MOCK_QUESTIONS.slice(0, 1) }))
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged.map((c) => c.after)).toEqual(['วิทยาศาสตร์และเทคโนโลยี', '2569', '1'])
    expect(cmp.removed).toHaveLength(4)
    expect(cmp.formatPreserved).toBe(true)
    const a = await inspectDocx(original)
    const b = await inspectDocx(bytes)
    expect(b.tables).toBe(a.tables)
    expect(b.page).toEqual(a.page)
    expect(b.fonts).toEqual(a.fonts)
  })
})

describe('table rows and content controls', () => {
  it('a repeatable table row is cloned with its cell formatting', async () => {
    const body = table([['ที่', 'ชื่อ', 'คะแนน'], ['1', 'เด็กชายสมมติ จำลอง', '10'], ['2', 'เด็กหญิงตัวอย่าง ทดสอบ', '9']], [1000, 5000, 2000])
    const original = await buildDocx(body)
    const { bytes: instrumented } = await instrumentDocx(original, [
      { kind: 'block', name: 'sd_b_rows', from: { index: 3 }, to: { index: 5 }, removeThrough: { index: 8 } },
      { kind: 'field', name: 'sd_r_no', paragraph: { index: 3 }, text: '1' },
      { kind: 'field', name: 'sd_r_name', paragraph: { index: 4 }, text: 'เด็กชายสมมติ จำลอง' },
      { kind: 'field', name: 'sd_r_score', paragraph: { index: 5 }, text: '10' },
    ])
    const manifest = {
      fields: [{ key: 'no', bookmark: 'sd_r_no', block: 'rows' }, { key: 'name', bookmark: 'sd_r_name', block: 'rows' }, { key: 'score', bookmark: 'sd_r_score', block: 'rows' }],
      blocks: [{ key: 'rows', bookmark: 'sd_b_rows', unit: 'row' as const }],
    }
    const rows = ['ก', 'ข', 'ค', 'ง'].map((n, i) => ({ fields: { no: String(i + 1), name: `นักเรียน${n}`, score: String(10 - i) } }))
    const { bytes } = await fillDocx(instrumented, manifest, { fields: {}, blocks: { rows } })
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    expect(xml.match(/<w:tr\b/g)).toHaveLength(5)
    expect(await texts(bytes)).toEqual(['ที่', 'ชื่อ', 'คะแนน', '1', 'นักเรียนก', '10', '2', 'นักเรียนข', '9', '3', 'นักเรียนค', '8', '4', 'นักเรียนง', '7', ''].slice(0, 15))
    expect((await compareDocx(original, bytes)).formatPreserved).toBe(true)
  })
  it('content controls added in Word (w:sdt with a tag) work as anchors too', async () => {
    const sdt = (tag: string, inner: string) => `<w:sdt><w:sdtPr><w:tag w:val="${tag}"/><w:id w:val="1"/></w:sdtPr><w:sdtContent>${inner}</w:sdtContent></w:sdt>`
    const original = await buildDocx(para([run('ปีการศึกษา '), sdt('year', run('2568', { bold: true })), run(' ภาคเรียนที่ '), sdt('term', run('1'))]))
    const { bytes, report } = await fillDocx(original, { fields: [{ key: 'year', tag: 'year' }, { key: 'term', tag: 'term' }], blocks: [] }, { fields: { year: '2569', term: '2' } })
    expect(await texts(bytes)).toEqual(['ปีการศึกษา 2569 ภาคเรียนที่ 2'])
    expect(report.changes).toHaveLength(2)
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged[0].formatSame).toBe(true)
  })
  it('reports anchors of the manifest that the file does not have', async () => {
    const { instrumented } = await order()
    const { report } = await fillDocx(instrumented, { fields: [{ key: 'x', bookmark: 'sd_missing' }], blocks: [] }, { fields: { x: '1' } })
    expect(report.missing).toEqual(['sd_missing'])
  })
  it('values with special characters, tabs and line breaks are encoded safely', async () => {
    const { instrumented } = await order()
    const { bytes } = await fillDocx(instrumented, ORDER_MANIFEST, orderData({ signer: 'A & B <c>\nบรรทัดสอง' }))
    const xml = readPart(await openPackage(bytes), 'word/document.xml')
    expect(xml).toContain('A &amp; B &lt;c&gt;</w:t><w:br/>')
    expect(() => parseXml(xml)).not.toThrow()
  })
})

describe('regressions found on real Word files (reproduced with invented text)', () => {
  it('splitting a run keeps the spaces at the cut (w:t without xml:space="preserve")', async () => {
    const original = await buildDocx(para('<w:r><w:rPr><w:sz w:val="32"/></w:rPr><w:t>ก. คำตอบแรก</w:t></w:r>'))
    const { bytes: instrumented } = await instrumentDocx(original, [{ kind: 'field', name: 'sd_c', paragraph: { index: 0 }, text: 'คำตอบแรก' }])
    expect(await texts(instrumented)).toEqual(['ก. คำตอบแรก'])
    const xml = readPart(await openPackage(instrumented), 'word/document.xml')
    expect(xml).toContain('<w:t xml:space="preserve">ก. </w:t>')
    const { bytes } = await fillDocx(instrumented, { fields: [{ key: 'c', bookmark: 'sd_c' }], blocks: [] }, { fields: { c: 'คำตอบแรก' } })
    expect(readPart(await openPackage(bytes), 'word/document.xml')).toContain('<w:t xml:space="preserve">ก. </w:t>')
  })

  it('Thai text with Latin words keeps Word\'s complex-script / Latin run split', async () => {
    const cs = '<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:cs="TH SarabunPSK"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:cs/></w:rPr>'
    const latin = '<w:rPr><w:rFonts w:ascii="TH SarabunPSK" w:cs="TH SarabunPSK"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr>'
    const q = (no: string, a: string, b: string, c: string) => para(`<w:r>${latin}<w:t xml:space="preserve">${no}. </w:t></w:r><w:r>${cs}<w:t xml:space="preserve">${a} </w:t></w:r><w:r>${latin}<w:t>${b}</w:t></w:r><w:r>${cs}<w:t xml:space="preserve"> ${c}</w:t></w:r>`)
    const original = await buildDocx(q('1', 'กฎหมายตัวอย่าง', '(Sample Law)', 'สำคัญอย่างไร') + q('2', 'สงครามสมมติ', '(Mock Wars)', 'เกิดเมื่อใด'))
    const { bytes: instrumented } = await instrumentDocx(original, [
      { kind: 'block', name: 'sd_b', from: { index: 0 }, removeThrough: { index: 1 } },
      { kind: 'field', name: 'sd_no', paragraph: { index: 0 }, start: 0, end: 1 },
      { kind: 'field', name: 'sd_t', paragraph: { index: 0 }, start: 3, end: 'กฎหมายตัวอย่าง (Sample Law) สำคัญอย่างไร'.length + 3 },
    ])
    const manifest = { fields: [{ key: 'no', bookmark: 'sd_no', block: 'q' }, { key: 't', bookmark: 'sd_t', block: 'q' }], blocks: [{ key: 'q', bookmark: 'sd_b' }] }
    const items = [{ fields: { no: '1', t: 'กฎหมายตัวอย่าง (Sample Law) สำคัญอย่างไร' } }, { fields: { no: '2', t: 'สงครามสมมติ (Mock Wars) เกิดเมื่อใด' } }]
    const { bytes } = await fillDocx(instrumented, manifest, { fields: {}, blocks: { q: items } })
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged).toEqual([])
    expect(cmp.formatChanged).toEqual([])
    // a value with no Latin part uses the complex-script run only; Latin never lands in a <w:cs/> run
    const only = await fillDocx(instrumented, manifest, { fields: {}, blocks: { q: [{ fields: { no: '1', t: 'ข้อความไทยล้วน ABC ท้าย' } }] } })
    const xml = readPart(await openPackage(only.bytes), 'word/document.xml')
    expect(xml).toMatch(/<w:cs\/><\/w:rPr><w:t xml:space="preserve">ข้อความไทยล้วน <\/w:t>/)
    expect(xml).toMatch(/<w:szCs w:val="32"\/><\/w:rPr><w:t xml:space="preserve">ABC <\/w:t>/)
  })
})
