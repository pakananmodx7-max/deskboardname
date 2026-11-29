import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { applyCommands, type JsonObject } from '../../core/index.ts'
import { importCommand } from '../../exam/import.ts'
import { parseExamText } from '../../exam/parse.ts'
import { buildDocumentDocx, layoutOf, type OutputOptions } from '../../export/build-document.ts'
import { EXAM_TEMPLATE } from '../../templates/exam-template.ts'
import { SAMPLE_SCHOOL } from '../testing/samples.ts'

/**
 * School exam layout lab — run by hand:  LAYOUT_LAB_OUT=/some/dir npm run layout:lab
 * Pastes 20, 40 and 100 invented questions (of very different lengths) into
 * an exam, prints it in the school's two-column table and converts it with
 * the local LibreOffice. A page of the PDF per table means no table ran past
 * its page. Evidence to look at — LibreOffice is not Microsoft Word.
 */
const OUT = process.env.LAYOUT_LAB_OUT
const version = { fieldSchema: EXAM_TEMPLATE.schema, formatters: EXAM_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: EXAM_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }

const STEMS = [
  'ปัจจัยทางภูมิศาสตร์ใดมีความสำคัญต่อการกำเนิดอารยธรรมโบราณในลุ่มแม่น้ำมากที่สุด',
  'การทำมัมมี่ของชาวอียิปต์สะท้อนความเชื่อเรื่องใด',
  'ข้อใดไม่ใช่หลักฐานสำคัญที่ใช้ศึกษาอารยธรรมโบราณ',
  'ผลสำคัญของสงครามระหว่างนครรัฐกรีกกับจักรวรรดิเปอร์เซียคือข้อใด เมื่อพิจารณาทั้งด้านการเมือง การปกครอง และวัฒนธรรมที่ส่งต่อมาถึงยุคหลัง',
  'เสาที่มีหัวเสาประดับด้วยลวดลายใบอะแคนทัสอย่างวิจิตรคือเสาประเภทใด',
  'จุดสังเกตสำคัญของเสาแบบไอโอนิกคือข้อใด',
]
const CHOICES = [
  ['แม่น้ำไนล์', 'แม่น้ำไทกริส', 'ทะเลดำ', 'แม่น้ำสินธุ'],
  ['การบูชากษัตริย์', 'ชีวิตหลังความตาย', 'การกลับชาติมาเกิดเป็นสัตว์', 'การบูชาธรรมชาติเพียงอย่างเดียว'],
  ['จารึกบนแผ่นดินเหนียว', 'ซากสิ่งก่อสร้าง', 'ภาพยนตร์ประวัติศาสตร์ที่สร้างขึ้นใหม่', 'เครื่องมือเครื่องใช้'],
  ['เอเธนส์สามารถรวมกรีกเป็นจักรวรรดิเดียว', 'สปาร์ตาได้รับชัยชนะและนครรัฐกรีกโดยรวมอ่อนแอลงในระยะยาว', 'เปอร์เซียเข้ายึดครองกรีกทั้งหมดทันที', 'โรมเข้าปกครองกรีกทันทีหลังสงคราม'],
  ['ดอริก', 'ไอโอนิก', 'โครินเธียน', 'ทัสกัน'],
  ['หัวเสาม้วนเป็นก้นหอย', 'ไม่มีฐานเสา', 'หัวเสาเรียบไม่มีลวดลาย', 'ลำเสาสั้นและหนา'],
]

function pasted(count: number): string {
  const out = ['ตอนที่ 1 ปรนัย']
  for (let q = 1; q <= count; q++) {
    const k = (q - 1) % STEMS.length
    if (q === 7) out.push('อ่านข้อความต่อไปนี้ แล้วตอบคำถามข้อ 7–8', 'อารยธรรมกรีกเป็นรากฐานสำคัญของศิลปะ สถาปัตยกรรม และระบอบการปกครองแบบประชาธิปไตยของโลกตะวันตก โดยเฉพาะนครรัฐเอเธนส์ที่ให้พลเมืองมีส่วนร่วมในการปกครอง')
    out.push(`${q}. ${STEMS[k]}`, ...CHOICES[k].map((c, i) => `${['ก', 'ข', 'ค', 'ง'][i]}. ${c}`), `เฉลย: ${['ก', 'ข', 'ค', 'ข', 'ค', 'ก'][k]}`)
  }
  return out.join('\n')
}

const exam = (count: number): JsonObject => {
  const base: JsonObject = { examTitle: 'แบบทดสอบปลายภาค ประวัติศาสตร์สากล', subject: 'ประวัติศาสตร์', subjectCode: 'ส31102', classroom: 'ม.4', academicYear: 2569, semester: '2', minutes: 60, choiceCount: 4, examLayout: 'school-table', tableBorders: true, leftColumnPercent: 50, instructions: '- ข้อสอบมีทั้งหมด {จำนวนข้อ} ข้อ คะแนนเต็ม {คะแนนเต็ม} คะแนน\n- ให้เลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว', parts: [], variants: [{ label: 'B', seed: 7, shuffleQuestions: true, shuffleChoices: true }] }
  return applyCommands(base, [importCommand(base, parseExamText(pasted(count), { choiceCount: 4 }), { mode: 'new-parts', part: 0 })!], EXAM_TEMPLATE.schema)
}

describe.skipIf(!OUT)('school exam table lab (manual)', () => {
  for (const [count, options] of [[20, {}], [40, {}], [100, {}], [40, { set: 'B' }], [40, { set: 'B', output: 'key' }]] as [number, OutputOptions][]) {
    const name = `school-${count}${options.set ? `-${options.set}` : ''}${options.output === 'key' ? '-key' : ''}`
    it(name, async () => {
      const dir = OUT as string
      mkdirSync(dir, { recursive: true })
      const data = exam(count)
      const doc = { data, numeralStyle: 'thai' as const, status: 'final' as const, title: name }
      const layout = layoutOf(doc, version, SAMPLE_SCHOOL, options)!
      const tables = layout.blocks.filter((b) => b.kind === 'table').length - (options.output === 'key' ? 0 : 1) // minus the header facts table
      const { bytes } = await buildDocumentDocx(doc, version, SAMPLE_SCHOOL, undefined, options)
      writeFileSync(join(dir, `${name}.docx`), bytes)
      execFileSync('soffice', ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, `${name}.docx`)], { stdio: 'ignore' })
      execFileSync('pdftoppm', ['-png', '-r', '70', join(dir, `${name}.pdf`), join(dir, name)])
      const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [join(dir, `${name}.pdf`)]).toString())![1])
      writeFileSync(join(dir, `${name}.txt`), `tables=${tables} pages=${pages}\n`)
      if (options.output !== 'key') expect(pages, `${name}: one page per question table`).toBe(tables)
    }, 180_000)
  }
})
