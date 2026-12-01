import { Document, Header, Packer, PageBreak, Paragraph, Tab, Table, TableCell, TableRow, TextRun } from 'docx'

/**
 * Word files of committee orders for the import tests, built in memory. Every school, person and
 * number here is invented: no real document is stored in the repository.
 */

export type Line = string | { table: string[][] } | { pageBreak: true }

const run = (text: string) => {
  const parts = text.split('\t')
  return new TextRun({ font: 'TH SarabunPSK', size: 32, children: parts.flatMap((p, i) => (i === 0 ? [p] : [new Tab(), p])) })
}

export async function orderDocx(lines: Line[], header?: string): Promise<Uint8Array> {
  const children = lines.map((line) =>
    typeof line === 'string'
      ? new Paragraph({ children: [run(line)] })
      : 'table' in line
        ? new Table({ rows: line.table.map((cells) => new TableRow({ children: cells.map((c) => new TableCell({ children: [new Paragraph({ children: [run(c)] })] })) })) })
        : new Paragraph({ children: [new PageBreak()] }),
  )
  const doc = new Document({ sections: [{ headers: header ? { default: new Header({ children: [new Paragraph({ children: [run(header)] })] }) } : undefined, children }] })
  return new Uint8Array(await Packer.toBuffer(doc))
}

export const HEAD = ['คำสั่งโรงเรียนสมมติวิทยา', 'ที่ ๔๕/๒๕๖๙', 'เรื่อง แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ', '..............................']
export const INTRO = ['ด้วยโรงเรียนสมมติวิทยากำหนดจัดกิจกรรมวันสำคัญ เพื่อให้นักเรียนได้ร่วมกิจกรรมอันเป็นประโยชน์', 'เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังนี้']
export const TAIL = ['ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ', 'สั่ง ณ วันที่ ๑ ธันวาคม พ.ศ. ๒๕๖๙', '(นายสมมติ ผู้นำ)', 'ผู้อำนวยการโรงเรียนสมมติวิทยา']

/** names set out with TAB stops, Thai numerals, two departments with duties */
export const TAB_ORDER: Line[] = [
  ...HEAD, ...INTRO,
  '๑. คณะกรรมการอำนวยการ ประกอบด้วย',
  '๑.๑ นายสมมติ ผู้นำ\tผู้อำนวยการโรงเรียน\tประธานกรรมการ',
  '๑.๒ นางสมมติ รองหนึ่ง\tรองผู้อำนวยการโรงเรียน\tกรรมการ',
  '๑.๓ นางตัวอย่าง ภาษาหนึ่ง\tครู\tกรรมการและเลขานุการ',
  'มีหน้าที่ อำนวยการ กำกับ ดูแล และให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ',
  '๒. คณะกรรมการฝ่ายสถานที่ ประกอบด้วย',
  '๒.๑ นายตัวอย่าง คำนวณหนึ่ง\tครู\tประธานกรรมการ',
  '๒.๒ นายไม่มี ในทะเบียน\tครู\tกรรมการ',
  'มีหน้าที่ดังนี้',
  '๑) จัดเตรียมสถานที่และเครื่องเสียง',
  '๒) ดูแลความเรียบร้อยหลังเสร็จกิจกรรม',
  ...TAIL,
]

/** names in a TABLE (no., name, position, role) */
export const TABLE_ORDER: Line[] = [
  ...HEAD, ...INTRO,
  '1. คณะกรรมการอำนวยการ',
  { table: [['1.1', 'นายสมมติ ผู้นำ', 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'], ['1.2', 'นางสมมติ รองหนึ่ง', 'รองผู้อำนวยการโรงเรียน', 'กรรมการ'], ['1.3', 'นางตัวอย่าง ภาษาหนึ่ง', 'ครู', 'กรรมการและเลขานุการ']] },
  'มีหน้าที่ อำนวยการและให้คำปรึกษา',
  '2. คณะกรรมการฝ่ายพิธีการ',
  { table: [['2.1', 'นางสาวตัวอย่าง ภาษาสอง', 'ครู', 'ประธานกรรมการ'], ['2.2', 'นายตัวอย่าง คำนวณหนึ่ง', 'ครู', 'กรรมการ']] },
  'มีหน้าที่ จัดลำดับพิธีการและดำเนินรายการ',
  ...TAIL,
]

/** names as plain paragraphs (spaces only), several departments, a page break, an annex after the signature */
export const PARAGRAPH_ORDER: Line[] = [
  ...HEAD, ...INTRO,
  '๑. คณะกรรมการอำนวยการ ประกอบด้วย',
  '๑.๑ นายสมมติ ผู้นำ ประธานกรรมการ',
  '๑.๒ นางสมมติ รองหนึ่ง กรรมการ',
  'มีหน้าที่ อำนวยการ กำกับ ดูแล',
  '๒. คณะกรรมการฝ่ายพิธีการ ประกอบด้วย',
  '๒.๑ นางตัวอย่าง ภาษาหนึ่ง ประธานกรรมการ',
  '๒.๒ นางสาวตัวอย่าง ภาษาสอง กรรมการและเลขานุการ',
  'มีหน้าที่ จัดลำดับพิธีการ',
  { pageBreak: true },
  '๓. คณะกรรมการฝ่ายสถานที่ ประกอบด้วย',
  '๓.๑ นายตัวอย่าง คำนวณหนึ่ง ประธานกรรมการ',
  '๓.๒ นายจำลอง ทั่วไปสอง กรรมการ',
  'มีหน้าที่ จัดเตรียมสถานที่',
  '๔. คณะกรรมการฝ่ายประเมินผล ประกอบด้วย',
  '๔.๑ นางจำลอง ทั่วไปหนึ่ง ประธานกรรมการ',
  'มีหน้าที่ จัดทำแบบประเมินและสรุปผล',
  ...TAIL,
  'เอกสารแนบท้ายคำสั่ง',
  'กำหนดการกิจกรรมวันสำคัญ',
]

export const DIRECTORY = [
  ['นาย', 'สมมติ', 'ผู้นำ', 'ผู้อำนวยการโรงเรียน'], ['นาง', 'สมมติ', 'รองหนึ่ง', 'รองผู้อำนวยการโรงเรียน'], ['นาง', 'ตัวอย่าง', 'ภาษาหนึ่ง', 'ครู'], ['นางสาว', 'ตัวอย่าง', 'ภาษาสอง', 'ครู'],
  ['นาย', 'ตัวอย่าง', 'คำนวณหนึ่ง', 'ครู'], ['นาย', 'จำลอง', 'ทั่วไปสอง', 'ครู'], ['นาง', 'จำลอง', 'ทั่วไปหนึ่ง', 'ครู'],
].map(([prefix, firstName, lastName, position], i) => ({ staffId: `0000000${i}-0000-4000-8000-000000000000`, name: `${prefix}${firstName} ${lastName}`, prefix, firstName, lastName, position }))
