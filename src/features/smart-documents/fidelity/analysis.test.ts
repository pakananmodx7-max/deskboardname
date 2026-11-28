import { describe, expect, it } from 'vitest'

import { analyzeOrderRows, toRows } from './analysis/order-outline.ts'
import { checkCommitteeDocument } from './checks/committee.ts'

/** Import analysis on invented rows shaped like a tab-aligned appointment order. */
const L = (y: number, ...cells: [number, string][]) => cells.map(([x, text]) => ({ page: 1, x, y, text }))

const LINES = [
  ...L(100, [220, 'คำสั่งโรงเรียนตัวอย่างวิทยา']),
  ...L(120, [260, 'ที่ ๑๒ / ๒๕๖๙']),
  ...L(140, [120, 'เรื่อง แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ']),
  ...L(160, [200, '..............................']),
  ...L(180, [100, 'ด้วยโรงเรียนกำหนดจัดกิจกรรมในวันพุธ ที่ ๑๒ สิงหาคม ๒๕๖๙ จึงแต่งตั้งคณะกรรมการ ดังนี้']),
  ...L(200, [72, '1. คณะกรรมการอำนวยการ']),
  ...L(220, [110, '1.1 นายสมมติ'], [230, 'ตัวอย่างดี'], [330, 'ผู้อำนวยการโรงเรียน'], [450, 'ประธานกรรมการ']),
  ...L(240, [110, '1.2 นางสาวจำลอง'], [230, 'ทดสอบกิจ'], [330, 'ครู ชำนาญการ'], [450, 'กรรมการ']),
  ...L(260, [110, '1.2 ว่าที่ร้อยตรีทดลอง'], [260, 'สมมุติฐาน'], [450, 'กรรมการและเลขานุการ']),
  ...L(280, [110, 'มีหน้าที่  1. อำนวยการและให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ']),
  ...L(300, [150, 'ให้การดำเนินงานเป็นไปด้วยความเรียบร้อย']),
  ...L(320, [150, '2. ติดตามการดำเนินงาน']),
  ...L(340, [72, '3. คณะกรรมการฝ่ายสถานที่']),
  ...L(360, [110, '3.1 นายตัวอย่าง ไม่มีจริง'], [330, 'ครู'], [450, 'ประธานกรรมการ']),
  ...L(380, [110, '3.2 นักเรียนชุมนุมเครื่องเสียง'], [450, 'กรรมการ']),
  ...L(400, [100, 'ทั้งนี้ ให้ผู้ได้รับแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ']),
  ...L(420, [200, 'สั่ง ณ วันที่ ๙ สิงหาคม พ.ศ. ๒๕๖๙']),
  ...L(470, [250, '(นายสมมติ ตัวอย่างดี)']),
  ...L(490, [230, 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา']),
  { page: 2, x: 200, y: 100, text: 'กำหนดการ (ภาคผนวก)' },
]

describe('import analysis: positioned text → document data', () => {
  const result = analyzeOrderRows(toRows(LINES))
  const d = result.data as { title: string; orderNumber: string; academicYear: number; subject: string; signer: { name: string; position: string }; groups: { label: string; name: string; duties: { label: string; text: string }[]; members: { label: string; name: string; position: string; role: string }[] }[] }

  it('reads header fields, signer and year', () => {
    expect(d).toMatchObject({ title: 'คำสั่งโรงเรียนตัวอย่างวิทยา', orderNumber: '๑๒ / ๒๕๖๙', academicYear: 2569, subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ', signer: { name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' } })
  })
  it('reads groups, tab-separated members (name split over two columns) and wrapped duties', () => {
    expect(result.stats).toEqual({ groups: 2, members: 5, duties: 2, people: 4, groupEntries: 1 })
    expect(d.groups[0].members[0]).toEqual({ label: '1.1', name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธานกรรมการ' })
    expect(d.groups[0].members[2]).toEqual({ label: '1.2', name: 'ว่าที่ร้อยตรีทดลอง สมมุติฐาน', position: '', role: 'กรรมการและเลขานุการ' })
    expect(d.groups[0].duties.map((x) => x.text)).toEqual(['อำนวยการและให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ ให้การดำเนินงานเป็นไปด้วยความเรียบร้อย', 'ติดตามการดำเนินงาน'])
    expect(d.groups[1]).toMatchObject({ label: '3.', name: 'คณะกรรมการฝ่ายสถานที่', duties: [] })
    expect(d.groups[1].members[1].name).toBe('นักเรียนชุมนุมเครื่องเสียง')
  })
  it('the annex after the signature is not mistaken for structure', () => {
    expect(JSON.stringify(result.data)).not.toContain('ภาคผนวก')
  })
  it('feeds the deterministic checks: the mistakes of the source are found right after import', () => {
    const messages = checkCommitteeDocument(result.data, { schoolName: 'โรงเรียนตัวอย่างวิทยา' }).map((f) => f.message).join('\n')
    expect(messages).toMatch(/เลขลำดับฝ่าย "3\." ควรเป็น 2/)
    expect(messages).toMatch(/"1\.2" ควรเป็น 1\.3 \(เลขซ้ำ\)/)
    expect(messages).toMatch(/"3\.1" ควรเป็น 2\.1/)
    expect(messages).toMatch(/"คณะกรรมการฝ่ายสถานที่" ยังไม่มีหน้าที่รับผิดชอบ/)
  })
})

describe('Thai text from PDFs', () => {
  it('repairs the broken SARA AM some PDFs produce (analysis only)', async () => {
    const { normalizeThaiPdfText } = await import('./checks/thai.ts')
    expect(normalizeThaiPdfText('ผู้อ านวยการ ครู ช านาญการ')).toBe('ผู้อำนวยการ ครู ชำนาญการ')
    expect(normalizeThaiPdfText('หน้ำที่ ๑. วำงแผนและก ำหนดกำรด ำเนินงำน')).toBe('หน้าที่ ๑. วางแผนและกำหนดการดำเนินงาน')
    expect(normalizeThaiPdfText('กำหนดการ น้ำใจ สำนักงาน')).toBe('กำหนดการ น้ำใจ สำนักงาน')
  })
})

describe('document profile and exam outline', () => {
  it('picks the check set from the head of the document, not from the engine', async () => {
    const { detectDocumentProfile } = await import('./analysis/profile.ts')
    expect(detectDocumentProfile(['คำสั่งโรงเรียนตัวอย่างวิทยา', 'ที่ ๑/๒๕๖๙', 'เรื่อง แต่งตั้งคณะกรรมการ']).profile).toBe('appointment_order')
    expect(detectDocumentProfile(['บันทึกข้อความ', 'ส่วนราชการ โรงเรียนตัวอย่างวิทยา', 'เรื่อง ส่งแบบทดสอบ']).profile).toBe('memo')
    expect(detectDocumentProfile(['โรงเรียนตัวอย่างวิทยา', 'แบบทดสอบวัดผลปลายภาคเรียนที่ ๑', 'รายวิชา ..... เวลา .... นาที คะแนนเต็ม ....']).profile).toBe('exam')
    expect(detectDocumentProfile(['รายงานผลการดำเนินงาน']).profile).toBe('unknown')
  })
  it('reads multiple-choice questions whether choices are separate paragraphs or line breaks', async () => {
    const { analyzeExamParagraphs } = await import('./analysis/profile.ts')
    const { checkExamDocument } = await import('./checks/exam.ts')
    const { data, stats } = analyzeExamParagraphs([
      'แบบทดสอบ', '1. ข้อใดเป็นจำนวนคู่\nก. 1\nข. 2\nค. 3\nง. 5', '2. ข้อใดเป็นสีหลัก', 'ก. แดง', 'ข. ชมพู', 'ค. เทา',
      '2. หนึ่งโหลมีกี่ชิ้น\nก. 10\nข. 12\nค. 12\nง. 24', 'ตอนที่ 2 ข้อเขียน', 'คำชี้แจง: ให้ตอบคำถาม', '1. จงอธิบาย',
    ])
    expect(stats).toEqual({ questions: 3, sections: 1, instructions: 1 })
    const messages = checkExamDocument(data).map((f) => f.message).join('\n')
    expect(messages).toMatch(/เลขข้อ "2\." ควรเป็น 3/)
    expect(messages).toMatch(/ข้อ 2 มีตัวเลือก 3 ตัว/)
    expect(messages).toMatch(/ข้อ 3 มีตัวเลือกซ้ำกัน/)
  })
})
