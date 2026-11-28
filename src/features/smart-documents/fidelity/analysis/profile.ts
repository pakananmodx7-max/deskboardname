import type { JsonObject } from '../../core/index.ts'

/**
 * Which kind of document is this? Decides which CHECK SET applies — the
 * engine itself (anchors, fill, compare) never needs to know. Adding a new
 * kind of form means adding a profile and, if wanted, a check set; the core
 * is not touched.
 */
export type DocumentProfile = 'appointment_order' | 'memo' | 'exam' | 'lesson_plan' | 'official_letter' | 'unknown'

export function detectDocumentProfile(lines: string[]): { profile: DocumentProfile; reason: string } {
  const head = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 25)
  const text = head.join('\n')
  if (/แผนการจัดการเรียนรู้/.test(text) && /(รหัสวิชา|ชั้น|เวลา|ผู้สอน|หน่วยการเรียนรู้)/.test(text)) return { profile: 'lesson_plan', reason: 'มีหัว "แผนการจัดการเรียนรู้" และข้อมูลรายวิชา/ชั้น/เวลา' }
  if (/^บันทึกข้อความ/m.test(text) || (/^ส่วนราชการ/m.test(text) && /^เรื่อง/m.test(text))) return { profile: 'memo', reason: 'มีหัว "บันทึกข้อความ"/"ส่วนราชการ"' }
  if (/(แบบทดสอบ|ข้อสอบ|แบบวัดผล)/.test(text) && /(คะแนน|เวลา|รายวิชา|ชั้น)/.test(text)) return { profile: 'exam', reason: 'มีหัวแบบทดสอบและช่องรายวิชา/คะแนน/เวลา' }
  if (/^(คำสั่ง|ประกาศ)/m.test(text) && /(แต่งตั้ง|มอบหมาย)/.test(text)) return { profile: 'appointment_order', reason: 'ขึ้นต้นด้วยคำสั่ง/ประกาศ และมีคำว่าแต่งตั้ง/มอบหมาย' }
  if (/^ที่\s*\S+/m.test(text) && /^เรียน/m.test(text)) return { profile: 'official_letter', reason: 'มี "ที่" และ "เรียน"' }
  return { profile: 'unknown', reason: 'ไม่ตรงกับรูปแบบที่รู้จัก — ใช้ได้ทุกความสามารถของ engine แต่ไม่มีชุดตรวจเฉพาะ' }
}

const CHOICE = /^\s*([ก-ง])\s*[.)]\s*(.*)$/
const QUESTION = /^\s*([0-9๐-๙]+)\s*[.)]\s+(.+)$/

/**
 * Exam outline from paragraph texts (a paragraph may hold several lines):
 * numbered questions followed by lettered choices, in reading order.
 * Parts that are not multiple choice (essay, matching) are counted, not parsed.
 */
export function analyzeExamParagraphs(paragraphs: string[]): { data: JsonObject; stats: { questions: number; sections: number; instructions: number } } {
  const lines = paragraphs.flatMap((p) => p.split('\n')).map((l) => l.replace(/\s+/g, ' ').trim())
  const questions: JsonObject[] = []
  const instructions: string[] = []
  let sections = 0
  let current: JsonObject | null = null
  let multipleChoice = true
  for (const line of lines) {
    if (!line) continue
    if (/^(คำชี้แจง|คำสั่ง)/.test(line)) instructions.push(line)
    if (/^(ตอนที่|ส่วนที่|ข้อเขียน)/.test(line)) {
      sections++
      // multiple-choice checks apply to the first part only; later parts have their own shapes
      multipleChoice = sections === 0 || (sections === 1 && questions.length === 0)
      current = null
      continue
    }
    const c = CHOICE.exec(line)
    if (c && current && multipleChoice) {
      ;(current.choices as string[]).push(c[2])
      continue
    }
    const q = QUESTION.exec(line)
    if (q && multipleChoice) {
      current = { label: `${q[1]}.`, text: q[2], choices: [] }
      questions.push(current)
    }
  }
  return { data: { instructions: instructions[0] ?? '', questions }, stats: { questions: questions.length, sections, instructions: instructions.length } }
}
