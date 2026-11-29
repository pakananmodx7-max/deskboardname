import { isObject, type DataPath, type JsonObject, type JsonValue } from '../core/index.ts'
import { checkSequence } from '../fidelity/checks/sequence.ts'
import type { Finding } from '../fidelity/checks/types.ts'
import { imageDataOf } from '../layouts/image-data.ts'
import { examItems, examTotals, partsOf, type ExamItem } from './model.ts'

/**
 * Automatic validation of an exam (Phase 5B). Deterministic only: every
 * finding names the question number the paper prints and the field to fix.
 *
 *   numbering   numbers come from the Global Numbering Engine; they are
 *               checked for gaps and repeats per counter scope anyway, and a
 *               paper that restarts numbering per part is pointed out
 *   choices     count (4 or 5, as the exam says), empty, repeated
 *   key         a choice/true-false without its answer, matching pairs
 *               incomplete, fill-in without an accepted answer, essay
 *               without a guide
 *   totals      "N ข้อ" / "คะแนนเต็ม N" written in the instructions
 *               against the questions themselves
 *   repeats     two questions with the same wording
 *   passages    questions of one passage not together, a passage nobody
 *               answers from, a link to a passage that is gone
 */

export type ExamFinding = Finding & { number?: number }

const text = (v: JsonValue | undefined): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])
const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'
const arabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
const normal = (s: string) => arabic(s).replace(/[\s.,;:!?()"'“”‘’\-–—_]/g, '').toLowerCase()

/** numbers a text states about itself: "30 ข้อ", "คะแนนเต็ม 40" — tokens like {จำนวนข้อ} are not statements */
export function statedTotals(value: string): { questions: number | null; score: number | null } {
  const plain = arabic(value.replace(/\{[^}]*\}/g, ''))
  const q = /(\d+)\s*ข้อ/.exec(plain)
  const s = /คะแนนเต็ม\s*(\d+(?:\.\d+)?)/.exec(plain) ?? /(\d+(?:\.\d+)?)\s*คะแนน/.exec(plain)
  return { questions: q ? Number(q[1]) : null, score: s ? Number(s[1]) : null }
}

export function validateExam(data: JsonObject): ExamFinding[] {
  const out: ExamFinding[] = []
  const parts = partsOf(data)
  const items = examItems(data)
  const totals = examTotals(data)
  const choiceCount = typeof data.choiceCount === 'number' && data.choiceCount >= 4 && data.choiceCount <= 5 ? data.choiceCount : 4
  const push = (rule: string, severity: Finding['severity'], path: DataPath, message: string, number?: number) =>
    out.push({ rule, severity, category: 'content_correction', path, message, needs: 'user', ...(number === undefined ? {} : { number }) })
  const at = (q: ExamItem) => `ข้อ ${q.number}${parts.length > 1 ? ` (${parts[q.part].title || `ตอนที่ ${q.part + 1}`})` : ''}`

  if (!text(data.examTitle)) push('exam_header', 'warning', ['examTitle'], 'ยังไม่มีชื่อแบบทดสอบ')
  if (items.length === 0) push('exam_questions', 'error', ['parts'], 'ยังไม่มีข้อสอบ')

  // ── numbering (Global Numbering Engine) ──
  const restart = items.some((q, i) => i > 0 && q.number <= items[i - 1].number)
  const scopes = restart ? parts.map((p) => items.filter((q) => q.part === p.index)) : [items]
  for (const scope of scopes) {
    for (const issue of checkSequence(scope.map((q) => String(q.number)))) {
      const q = scope[issue.index]
      push('exam_numbering', 'error', q.path, `${at(q)}: เลขข้อ ${issue.label} ควรเป็น ${issue.expected} (${issue.kind === 'duplicate' ? 'ซ้ำ' : 'ข้าม'})`, q.number)
    }
  }
  if (restart && parts.length > 1) out.push({ rule: 'exam_numbering', severity: 'info', category: 'content_correction', path: ['numbering'], message: 'เลขข้อเริ่มใหม่ทุกตอน — เมื่ออ้างถึงข้อสอบให้ระบุตอนด้วย' })

  // ── each question ──
  const seen = new Map<string, ExamItem>()
  for (const q of items) {
    const { item, kind, path } = q
    const prompt = text(item.text)
    if (!prompt && kind !== 'matching') push('exam_question_text', 'error', [...path, 'text'], `${at(q)} ยังไม่มีโจทย์`, q.number)
    if (prompt) {
      const key = normal(prompt)
      const first = seen.get(key)
      if (first && key.length >= 6) push('exam_duplicate', 'warning', [...path, 'text'], `${at(q)} มีโจทย์เหมือน${at(first)}`, q.number)
      else seen.set(key, q)
    }
    if (kind === 'choice') {
      const choices = list(item.choices).map((c) => text(c.text))
      const filled = choices.filter(Boolean)
      if (choices.length !== choiceCount) push('exam_choices', 'error', [...path, 'choices'], `${at(q)} มีตัวเลือก ${choices.length} ตัว (ข้อสอบนี้กำหนด ${choiceCount} ตัวเลือก)`, q.number)
      if (filled.length < choices.length) push('exam_choices', 'error', [...path, 'choices'], `${at(q)} มีตัวเลือกที่ยังว่าง ${choices.length - filled.length} ตัว`, q.number)
      if (new Set(filled.map(normal)).size !== filled.length) push('exam_choices', 'warning', [...path, 'choices'], `${at(q)} มีตัวเลือกซ้ำกัน`, q.number)
      if (typeof item.answer !== 'number' || item.answer < 1 || item.answer > choices.length) push('exam_answer', 'error', [...path, 'answer'], `${at(q)} ยังไม่มีเฉลย`, q.number)
    } else if (kind === 'true-false') {
      if (item.answer !== 1 && item.answer !== 2) push('exam_answer', 'error', [...path, 'answer'], `${at(q)} ยังไม่ได้ระบุว่าถูกหรือผิด`, q.number)
    } else if (kind === 'matching') {
      const pairs = list(item.pairs)
      if (pairs.length < 2) push('exam_matching', 'error', [...path, 'pairs'], `${at(q)} ข้อจับคู่ต้องมีอย่างน้อย 2 คู่`, q.number)
      if (pairs.some((p) => !text(p.left) || !text(p.right))) push('exam_answer', 'error', [...path, 'pairs'], `${at(q)} มีคู่ที่ยังกรอกไม่ครบ`, q.number)
      const rights = pairs.map((p) => normal(text(p.right))).filter(Boolean)
      if (new Set(rights).size !== rights.length) push('exam_matching', 'warning', [...path, 'pairs'], `${at(q)} มีคำตอบทางขวาซ้ำกัน — ผู้สอบจับคู่ได้มากกว่าหนึ่งแบบ`, q.number)
    } else if (kind === 'fill') {
      if (!list(item.accepted).some((a) => text(a.text))) push('exam_answer', 'error', [...path, 'accepted'], `${at(q)} ยังไม่มีคำตอบที่ยอมรับ`, q.number)
    } else if (kind === 'essay') {
      if (!text(item.guide)) push('exam_answer', 'warning', [...path, 'guide'], `${at(q)} ยังไม่มีแนวคำตอบหรือเกณฑ์การให้คะแนน`, q.number)
    }
    if (item.score !== undefined && item.score !== null && (typeof item.score !== 'number' || item.score < 0)) push('exam_score', 'error', [...path, 'score'], `${at(q)} คะแนนไม่ถูกต้อง`, q.number)
    if (kind === 'essay' && !(typeof item.score === 'number' && item.score > 0)) push('exam_score', 'warning', [...path, 'score'], `${at(q)} ยังไม่ได้กำหนดคะแนน`, q.number)
    if (item.image && !imageDataOf(item.image)) push('exam_image', 'warning', [...path, 'image'], `${at(q)} ภาพประกอบต้องเป็น PNG หรือ JPEG`, q.number)
  }

  // ── what the instructions say against the questions ──
  const checkStated = (value: string, path: DataPath, where: string, questions: number, score: number) => {
    const stated = statedTotals(value)
    if (stated.questions !== null && stated.questions !== questions) push('exam_count', 'error', path, `${where}ระบุ ${stated.questions} ข้อ แต่มีข้อสอบ ${questions} ข้อ`)
    if (stated.score !== null && Math.abs(stated.score - score) > 1e-9) push('exam_total', 'error', path, `${where}ระบุคะแนนเต็ม ${stated.score} แต่คะแนนรวมของข้อสอบเป็น ${score}`)
  }
  checkStated(text(data.instructions), ['instructions'], 'คำชี้แจง', totals.questions, totals.fullScore)
  parts.forEach((p, i) => checkStated(p.instructions, ['parts', i, 'instructions'], `คำชี้แจงของ${p.title || `ตอนที่ ${i + 1}`} `, totals.parts[i].questions, totals.parts[i].score))

  // ── passages ──
  parts.forEach((p) => {
    const ids = new Set(p.passages.map((x) => text(x.id)).filter(Boolean))
    p.passages.forEach((passage, pi) => {
      const id = text(passage.id)
      const linked = p.items.map((item, i) => (text(item.passage) === id ? i : -1)).filter((i) => i >= 0)
      const label = text(passage.title) || `บทอ่านที่ ${pi + 1}`
      if (!text(passage.text) && !passage.image && !text(passage.table)) push('exam_passage', 'error', ['parts', p.index, 'passages', pi, 'text'], `"${label}" ยังไม่มีข้อความ`)
      if (linked.length === 0) push('exam_passage', 'warning', ['parts', p.index, 'passages', pi], `"${label}" ยังไม่มีข้อสอบที่ใช้บทอ่านนี้`)
      else if (linked[linked.length - 1] - linked[0] + 1 !== linked.length) push('exam_passage', 'error', ['parts', p.index, 'items'], `ข้อสอบที่ใช้ "${label}" ไม่อยู่ติดกัน — ผู้สอบต้องพลิกกลับไปอ่าน`)
    })
    p.items.forEach((item, i) => {
      const id = text(item.passage)
      if (id && !ids.has(id)) {
        const q = items.find((x) => x.part === p.index && x.index === i)
        push('exam_passage', 'error', ['parts', p.index, 'items', i, 'passage'], `${q ? at(q) : `ข้อที่ ${i + 1}`} อ้างถึงบทอ่านที่ถูกลบไปแล้ว`, q?.number)
      }
    })
  })
  return out
}

export const examReady = (findings: ExamFinding[]) => findings.every((f) => f.severity !== 'error')
