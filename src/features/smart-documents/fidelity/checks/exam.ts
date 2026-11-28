import type { JsonObject, JsonValue } from '../../core/index.ts'
import { checkSequence, parseLabel } from './sequence.ts'
import type { Finding } from './types.ts'

/**
 * Exam checks on data shaped
 *   { instructions?, fullScore?, choiceCount?, questions: [{ label?, text, choices?: string[], answer?, score? }] }
 */
export function checkExamDocument(data: JsonObject, options: { choiceCount?: number } = {}): Finding[] {
  const out: Finding[] = []
  const questions = (Array.isArray(data.questions) ? data.questions : []).filter((q): q is JsonObject => !!q && typeof q === 'object' && !Array.isArray(q))
  const text = (v: JsonValue | undefined) => (typeof v === 'string' ? v.trim() : '')
  if (!text(data.instructions)) out.push({ rule: 'exam_instructions', severity: 'warning', category: 'content_correction', path: ['instructions'], message: 'ไม่มีคำชี้แจง', needs: 'user' })
  if (questions.length === 0) out.push({ rule: 'exam_questions', severity: 'error', category: 'structural_change', path: ['questions'], message: 'ไม่มีข้อสอบ', needs: 'user' })

  // every number 1..N is there exactly once but not in file order: the paper is laid out in columns or
  // table cells — that is a layout, not a numbering mistake, so nothing is "fixed"
  const numbers = questions.map((q) => (typeof q.label === 'string' ? (parseLabel(q.label)?.[0] ?? null) : null))
  const complete = numbers.every((n) => n !== null) && new Set(numbers).size === numbers.length && Math.max(0, ...(numbers as number[])) === numbers.length
  const inOrder = numbers.every((n, i) => n === i + 1)
  if (complete && !inOrder) {
    out.push({ rule: 'reading_order', severity: 'info', category: 'layout_fidelity', path: ['questions'], message: `ข้อ 1–${numbers.length} ครบและไม่ซ้ำ แต่ลำดับในไฟล์ไม่เรียงตามเลขข้อ (เอกสารจัดเป็นคอลัมน์/ตาราง) — ไม่ถือเป็นข้อผิดพลาด` })
  } else if (questions.some((q) => 'label' in q)) {
    for (const issue of checkSequence(questions.map((q) => (typeof q.label === 'string' ? q.label : null)))) {
      out.push({
        rule: 'numbering', severity: 'warning', category: 'content_correction', path: ['questions', issue.index],
        message: `เลขข้อ "${issue.label || '(ไม่มี)'}" ควรเป็น ${issue.expected}`,
        fix: { type: 'update_block_item', path: ['questions'], index: issue.index, patch: { label: issue.expected } },
      })
    }
  }
  const expected = options.choiceCount ?? (typeof data.choiceCount === 'number' ? data.choiceCount : 4)
  let total = 0
  let scored = 0
  questions.forEach((q, i) => {
    const path = ['questions', i]
    if (!text(q.text)) out.push({ rule: 'exam_questions', severity: 'error', category: 'content_correction', path: [...path, 'text'], message: `ข้อ ${i + 1} ไม่มีโจทย์`, needs: 'user' })
    if (Array.isArray(q.choices)) {
      const choices = q.choices.map((c) => text(c))
      const filled = choices.filter(Boolean)
      if (filled.length !== expected) out.push({ rule: 'exam_choices', severity: 'error', category: 'content_correction', path: [...path, 'choices'], message: `ข้อ ${i + 1} มีตัวเลือก ${filled.length} ตัว (ต้องมี ${expected})`, needs: 'user' })
      if (new Set(filled).size !== filled.length) out.push({ rule: 'exam_choices', severity: 'warning', category: 'content_correction', path: [...path, 'choices'], message: `ข้อ ${i + 1} มีตัวเลือกซ้ำกัน`, needs: 'user' })
      if ('answer' in q && (typeof q.answer !== 'number' || q.answer < 1 || q.answer > choices.length)) {
        out.push({ rule: 'exam_answer', severity: 'warning', category: 'content_correction', path: [...path, 'answer'], message: `ข้อ ${i + 1} ไม่มีเฉลยหรือเฉลยไม่อยู่ในตัวเลือก`, needs: 'user' })
      }
    }
    if (typeof q.score === 'number') {
      total += q.score
      scored++
    }
  })
  const full = typeof data.fullScore === 'number' ? data.fullScore : null
  if (full !== null && questions.length > 0) {
    const sum = scored === questions.length ? total : scored === 0 ? questions.length : null
    if (sum === null) out.push({ rule: 'exam_score', severity: 'warning', category: 'content_correction', path: ['questions'], message: 'บางข้อไม่ได้ระบุคะแนน', needs: 'user' })
    else if (sum !== full) {
      out.push({ rule: 'exam_score', severity: 'error', category: 'content_correction', path: ['fullScore'], message: `คะแนนเต็ม ${full} ไม่ตรงกับคะแนนรวมของข้อสอบ ${sum}`, fix: { type: 'set_field', path: ['fullScore'], value: sum } })
    }
  }
  return out
}
