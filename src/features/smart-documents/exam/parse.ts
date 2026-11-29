import type { JsonObject } from '../core/index.ts'
import type { ItemKind } from '../templates/exam-template.ts'

/**
 * Bulk exam import (Phase 5B.1) — a DETERMINISTIC parser for exam text as
 * teachers have it: pasted from Microsoft Word, from ChatGPT / Gemini /
 * Hermes answers, or read from a .docx / .txt file. No model is called.
 *
 * It recognises, line by line:
 *   ตอนที่ 2 …                          a part (its title)
 *   อ่านข้อความต่อไปนี้ แล้วตอบคำถามข้อ 3–5   a passage, with the questions it serves
 *   12. / ๑๒. / ข้อ 12 / 12) / Q12.      a question (Thai or Arabic digits)
 *   ก. ข) (ค) A. b)                     a choice — ก–จ or A–E, one per line or
 *                                       several on one line
 *   เฉลย: ค / Answer: B / ตอบ ถูก        the answer of the question above
 *   ข. ตัวเลือก *  / ✓ / (เฉลย)           the marked choice is the answer
 *   เฉลย  then  1. ก 2. ค …             an answer key after the questions
 *   (2 คะแนน)                           the score of the question
 * A line that is none of these continues what came before it, so questions,
 * choices and passages may run over several lines.
 *
 * It never invents: a question without an answer in the text has none, and
 * every line it could not place is reported in `issues` for the preview.
 */

export interface ParsedItem extends JsonObject {
  kind: ItemKind
  text: string
}

export interface ParsedPart {
  title: string
  passages: JsonObject[]
  items: ParsedItem[]
}

export interface ParseIssue {
  severity: 'error' | 'warning' | 'info'
  message: string
  /** 1-based line of the pasted text */
  line?: number
  /** the question number as written in the text */
  number?: number
}

export interface ParsedExam {
  parts: ParsedPart[]
  issues: ParseIssue[]
  stats: { questions: number; withAnswer: number; withScore: number; passages: number; parts: number; choiceCounts: Record<number, number> }
}

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'
const THAI_CHOICES = ['ก', 'ข', 'ค', 'ง', 'จ']
const LATIN_CHOICES = ['A', 'B', 'C', 'D', 'E']
const arabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))

/** what Word, browsers and chat apps put into copied text, made plain */
export function cleanLine(raw: string): string {
  return raw
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\u200B|\u200C|\u200D|\u2060|\uFEFF/g, '')
    .replace(/\t/g, ' ')
    .replace(/\*\*|(?<!_)__(?!_)/g, '') // markdown bold, never a "____" blank
    .replace(/^\s*(#{1,6}\s+|>\s*)/, '') // markdown heading or quote
    .replace(/^\s*[-•·▪◦]\s+(?=\S)/, '') // a bullet in front of a question or a choice
    .replace(/\s{2,}/g, ' ')
    .trim()
}

const choiceIndex = (letter: string): number => {
  const t = THAI_CHOICES.indexOf(letter)
  if (t >= 0) return t
  const l = LATIN_CHOICES.indexOf(letter.toUpperCase())
  return l
}

// ── line patterns (tested on the line with Arabic digits) ──
const PART = /^(ตอนที่\s*\d+|part\s*\d+|section\s*\d+)\b/i
// "12." but not "10.30 น.": a question number is never followed by another digit
// after "ข้อ" / "Q" the number may stand alone: "ข้อ 12 ข้อใด…"
const QUESTION = /^(?:(?:ข้อ(?:ที่)?|q(?:uestion)?)\s*(\d{1,3})(?:\s*(?:\.(?!\d)|[)\]:]|-)|\s)|(\d{1,3})\s*(?:\.(?!\d)|[)\]:]|\s-))\s*(.*)$/i
const QUESTION_PAREN = /^\((\d{1,3})\)\s*(.*)$/
const CHOICE = /^\(?([ก-จ]|[A-E]|[a-e])\s*[.)]\s*(.*)$/
// "เฉลย: ค", "คำตอบ = ข", "Answer: B", "เฉลย ค" — never "ตอบสนอง…" (a separator, or เฉลย/answer and a space)
const ANSWER = /^(?:(?:เฉลย|คำตอบที่ถูก(?:ต้อง)?|คำตอบ|ตอบ|answer|ans\.?|correct answer)\s*(?:ข้อ)?\s*[:：=]|(?:เฉลย|answer|ans\.?)\s+(?:ข้อ\s*)?(?=\S{1,12}$))\s*(.+)$/i
const KEY_HEADER = /^(?:เฉลย(?:ข้อสอบ)?|answer key|answers|คำตอบ|เฉลยคำตอบ)\s*[:：]?\s*$/i
const SCORE_LINE = /^\(?\s*(?:คะแนน\s*[:：]?\s*)?(\d+(?:\.\d+)?)\s*คะแนน\s*\)?$/
const SCORE_IN_TEXT = /\s*[([]\s*(\d+(?:\.\d+)?)\s*คะแนน\s*[)\]]\s*$/
const PASSAGE = /^(?:บทอ่าน|สถานการณ์|บทความ|ข้อความ|ตาราง|แผนภาพ)\s*(?:ที่\s*\d+)?\s*[:：]|(?:ใช้|อ่าน|พิจารณา).{0,60}(?:ตอบคำถาม|ตอบข้อ|แล้วตอบ)|ตอบคำถามข้อ\s*\d+\s*(?:-|–|—|ถึง)|^read the .{0,40}(answer|question)/i
const RANGE = /ข้อ\s*(\d+)\s*(?:-|–|—|ถึง)\s*(?:ข้อ\s*)?(\d+)/
const ANSWER_MARK = /\s*(?:\*|✓|✔|☑|\((?:ถูก|เฉลย|correct)\)|\[x\])\s*$/i
const FILL_BLANK = /_{3,}|\.{4,}|…{2,}/
const ESSAY_START = /^จง(?:อธิบาย|เขียน|แสดง|วิเคราะห์|เปรียบเทียบ|บอก|ยกตัวอย่าง|อภิปราย|สรุป|ให้เหตุผล)/
const TRUE_WORDS = /^(ถูก|true|t|✓|✔|o)$/i
const FALSE_WORDS = /^(ผิด|false|f|✗|✘|x)$/i

/**
 * "คำถาม ก. หนึ่ง ข. สอง ค. สาม ง. สี่" → the text before the choices and the
 * choices, when at least two markers follow each other in order.
 */
export function splitInlineChoices(text: string): { head: string; choices: string[] } | null {
  for (const letters of [THAI_CHOICES, LATIN_CHOICES]) {
    const positions: number[] = []
    let from = 0
    for (let i = 0; i < letters.length; i++) {
      const re = new RegExp(`(^|\\s)\\(?${letters[i]}\\s*[.)]\\s`, 'g')
      re.lastIndex = from
      const m = re.exec(text)
      if (!m) break
      positions.push(m.index + m[1].length)
      from = m.index + m[0].length
    }
    if (positions.length >= 2) {
      const head = text.slice(0, positions[0]).trim()
      const choices = positions.map((p, i) => text.slice(p, positions[i + 1] ?? text.length).replace(/^\(?[ก-จA-Ea-e]\s*[.)]\s*/, '').trim())
      return { head, choices }
    }
  }
  return null
}

/** "1. ก 2. ข  3) ค" — the answers of an answer key on one line */
function keyPairs(line: string): [number, string][] {
  const out: [number, string][] = []
  const re = /(\d{1,3})\s*[.)\-:]?\s*([ก-จ]|[A-Ea-e]|ถูก|ผิด|true|false|T|F)(?=\s|$|[,;])/g
  for (let m = re.exec(line); m; m = re.exec(line)) out.push([Number(m[1]), m[2]])
  return out
}

interface Draft {
  number: number
  line: number
  text: string[]
  choices: string[]
  answer: string | null
  answerIndex: number | null
  score: number | null
  partIndex: number
}

interface PassageDraft extends JsonObject {
  id: string
  title: string
}

let idCounter = 0
const passageId = () => `pi${Date.now().toString(36)}${(idCounter++).toString(36)}`

export function parseExamText(input: string, options: { choiceCount?: number; idFactory?: () => string } = {}): ParsedExam {
  const newId = options.idFactory ?? passageId
  const issues: ParseIssue[] = []
  const parts: { title: string; passages: PassageDraft[] }[] = []
  /** where each passage starts, and the questions it names */
  const passageInfo = new Map<string, { line: number; range: [number, number] | null }>()
  const drafts: Draft[] = []
  const keys = new Map<number, string>()
  let mode: 'none' | 'question' | 'choice' | 'passage' | 'key' = 'none'
  let current: Draft | null = null
  let passage: { draft: PassageDraft; lines: string[]; table: string[] } | null = null
  const ignored: { line: number; text: string }[] = []

  const part = () => {
    if (!parts.length) parts.push({ title: '', passages: [] })
    return parts.length - 1
  }
  const closePassage = () => {
    if (!passage) return
    passage.draft.text = passage.lines.join('\n').trim()
    if (passage.table.length) passage.draft.table = passage.table.join('\n')
    passage = null
  }

  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  lines.forEach((raw, i) => {
    const lineNo = i + 1
    const text = cleanLine(raw)
    if (!text) return
    const d = arabic(text)

    if (mode === 'key') {
      const pairs = keyPairs(d)
      if (pairs.length) return void pairs.forEach(([n, a]) => keys.set(n, a))
      if (!PART.test(d)) return void ignored.push({ line: lineNo, text })
      mode = 'none'
    }
    if (KEY_HEADER.test(d)) {
      closePassage()
      mode = 'key'
      current = null
      return
    }
    if (PART.test(d) && !QUESTION.test(d)) {
      closePassage()
      parts.push({ title: text.replace(/[:：]\s*$/, ''), passages: [] })
      mode = 'none'
      current = null
      return
    }
    const answer = ANSWER.exec(d)
    if (answer && current) {
      current.answer = text.slice(text.length - answer[1].length).trim()
      return
    }
    const score = SCORE_LINE.exec(d)
    if (score && current) {
      current.score = Number(score[1])
      return
    }
    const qm = QUESTION.exec(d)
    const qp = qm ? null : QUESTION_PAREN.exec(d)
    const q = qm ? [qm[0], qm[1] ?? qm[2], qm[3]] : qp
    // "12." starts a question, unless it is a 4-digit year or a number inside a passage table
    if (q && !(passage && mode === 'passage' && /\|/.test(text))) {
      closePassage()
      const rest = text.slice(text.length - q[2].length)
      current = { number: Number(q[1]), line: lineNo, text: [], choices: [], answer: null, answerIndex: null, score: null, partIndex: part() }
      drafts.push(current)
      const inline = splitInlineChoices(rest)
      if (inline) {
        current.text.push(inline.head)
        current.choices.push(...inline.choices)
        mode = 'choice'
      } else {
        current.text.push(rest)
        mode = 'question'
      }
      return
    }
    const c = CHOICE.exec(text)
    if (c && current && (mode === 'question' || mode === 'choice')) {
      const index = choiceIndex(c[1])
      // a choice letter out of order (for example "ก." twice) starts nothing new: it is text
      if (index === current.choices.length) {
        const inline = splitInlineChoices(text)
        if (inline && inline.choices.length > 1 && !inline.head) current.choices.push(...inline.choices)
        else current.choices.push(c[2])
        mode = 'choice'
        return
      }
    }
    if (PASSAGE.test(d)) {
      closePassage()
      const range = RANGE.exec(d)
      const draft: PassageDraft = { id: newId(), title: text.replace(/[:：]\s*$/, '') }
      passageInfo.set(draft.id, { line: lineNo, range: range ? [Number(range[1]), Number(range[2])] : null })
      parts[part()].passages.push(draft)
      passage = { draft, lines: [], table: [] }
      mode = 'passage'
      current = null
      return
    }
    // a line that is none of the above continues what came before it
    if (mode === 'passage' && passage) {
      if (/\|/.test(text)) {
        const row = text.replace(/^\|/, '').replace(/\|$/, '')
        if (!/^[\s|:-]+$/.test(row)) passage.table.push(row.split('|').map((x) => x.trim()).join(' | '))
      } else passage.lines.push(text)
      return
    }
    if (current && mode === 'choice') {
      current.choices[current.choices.length - 1] = `${current.choices[current.choices.length - 1]} ${text}`.trim()
      return
    }
    if (current && mode === 'question') {
      current.text.push(text)
      return
    }
    ignored.push({ line: lineNo, text })
  })
  closePassage()

  // ── answers given in the text ──
  const useKeySequence = keys.size > 0 && drafts.length > 0 && [...keys.keys()].every((n) => n >= 1 && n <= drafts.length)
  drafts.forEach((draft, i) => {
    // a choice marked with "*", "✓" or "(ถูก)" is the answer
    draft.choices = draft.choices.map((choice, ci) => {
      if (ANSWER_MARK.test(choice)) {
        if (draft.answerIndex === null) draft.answerIndex = ci
        return choice.replace(ANSWER_MARK, '').trim()
      }
      return choice
    })
    if (!draft.answer && keys.size) draft.answer = keys.get(useKeySequence ? i + 1 : draft.number) ?? keys.get(draft.number) ?? null
  })

  // ── items ──
  const partItems: ParsedItem[][] = parts.map(() => [])
  const titleOf = (p: number) => parts[p]?.title ?? ''
  const choiceCounts: Record<number, number> = {}
  let withAnswer = 0
  let withScore = 0
  for (const draft of drafts) {
    let text = draft.text.join('\n').trim()
    let score = draft.score
    const s = SCORE_IN_TEXT.exec(arabic(text))
    if (s) {
      score = Number(s[1])
      text = text.slice(0, text.length - s[0].length).trim()
    }
    const where = { line: draft.line, number: draft.number }
    const partTitle = arabic(titleOf(draft.partIndex))
    const answer = draft.answer?.trim() ?? ''
    const answerChoice = /^\(?([ก-จ]|[A-Ea-e])\s*[.)]?(?:\s|$)/.exec(answer)
    let item: ParsedItem
    const tfChoices = draft.choices.length === 2 && TRUE_WORDS.test(draft.choices[0].trim()) && FALSE_WORDS.test(draft.choices[1].trim())

    if (draft.choices.length >= 2 && !tfChoices) {
      item = { kind: 'choice', text, choices: draft.choices.map((c) => ({ text: c })) }
      const index = draft.answerIndex ?? (answerChoice ? choiceIndex(answerChoice[1]) : -1)
      if (index >= 0 && index < draft.choices.length) item.answer = index + 1
      else if (answer) issues.push({ severity: 'warning', message: `ข้อ ${draft.number}: อ่านเฉลย "${answer}" ไม่ออก — ยังไม่ได้ใส่เฉลย`, ...where })
      choiceCounts[draft.choices.length] = (choiceCounts[draft.choices.length] ?? 0) + 1
      if (options.choiceCount && draft.choices.length !== options.choiceCount) issues.push({ severity: 'warning', message: `ข้อ ${draft.number}: มี ${draft.choices.length} ตัวเลือก (ข้อสอบนี้กำหนด ${options.choiceCount})`, ...where })
    } else if (tfChoices || TRUE_WORDS.test(answer) || FALSE_WORDS.test(answer) || /ถูก\s*(หรือ|\/|-)\s*ผิด|true or false/i.test(partTitle) || /\(\s*\)\s*ถูก\s*\(\s*\)\s*ผิด/.test(text)) {
      item = { kind: 'true-false', text: text.replace(/\(\s*\)\s*ถูก\s*\(\s*\)\s*ผิด/, '').trim() }
      const marked = draft.answerIndex !== null ? (draft.answerIndex === 0 ? 1 : 2) : TRUE_WORDS.test(answer) ? 1 : FALSE_WORDS.test(answer) ? 2 : null
      if (marked) item.answer = marked
    } else if (FILL_BLANK.test(text)) {
      item = { kind: 'fill', text: text.replace(/\.{4,}|…{2,}/g, '____'), accepted: answer ? answer.split(/\s*(?:\/|,|หรือ)\s*/).filter(Boolean).map((a) => ({ text: a })) : [] }
    } else if (/อัตนัย|เขียนตอบ|essay/i.test(partTitle) || ESSAY_START.test(text)) {
      item = { kind: 'essay', text, guide: answer, lines: 4 }
    } else {
      // no choices and nothing that says what kind: kept as a choice question to be finished, and reported
      item = { kind: 'choice', text, choices: Array.from({ length: options.choiceCount ?? 4 }, () => ({ text: '' })) }
      issues.push({ severity: 'error', message: `ข้อ ${draft.number}: ไม่พบตัวเลือก — นำเข้าเป็นข้อปรนัยที่ยังไม่มีตัวเลือก ตรวจหรือเปลี่ยนประเภทในตัวจัดข้อสอบ`, ...where })
    }
    if (!text) issues.push({ severity: 'error', message: `ข้อ ${draft.number}: ไม่มีโจทย์`, ...where })
    if (score !== null) {
      item.score = score
      withScore++
    } else if (item.kind === 'essay') item.score = 5
    else item.score = 1
    if (item.answer !== undefined || (item.kind === 'fill' && (item.accepted as unknown[]).length) || (item.kind === 'essay' && answer)) withAnswer++
    ;(item as JsonObject)._source = draft.number
    ;(item as JsonObject)._line = draft.line
    partItems[draft.partIndex].push(item)
  }

  // ── passages: by the range they name, else the question right after them ──
  parts.forEach((p, pi) => {
    for (const ps of p.passages) {
      const info = passageInfo.get(ps.id)
      const items = partItems[pi]
      let linked = 0
      if (info?.range) {
        const [from, to] = info.range
        for (const item of items) {
          const n = item._source as number
          if (n >= from && n <= to && !item.passage) {
            item.passage = ps.id
            linked++
          }
        }
      } else {
        const next = items.find((x) => (x._line as number) > (info?.line ?? 0) && !x.passage)
        if (next) {
          next.passage = ps.id
          linked++
        }
        issues.push({ severity: 'warning', message: `"${ps.title.slice(0, 40)}" ไม่ได้ระบุช่วงข้อ — เชื่อมกับข้อถัดไป 1 ข้อ ตรวจและเลือกบทอ่านให้ข้ออื่นในตัวจัดข้อสอบ`, line: info?.line })
      }
      if (!linked) issues.push({ severity: 'warning', message: `"${ps.title.slice(0, 40)}" ไม่มีข้อสอบที่ใช้บทอ่านนี้`, line: info?.line })
    }
  })

  // ── numbering as written: repeats and gaps (the paper is renumbered anyway) ──
  const numbers = drafts.map((d) => d.number)
  const restartsPerPart = parts.length > 1 && parts.slice(1).some((_, pi) => drafts.find((d) => d.partIndex === pi + 1)?.number === 1)
  const scopes = restartsPerPart ? parts.map((_, pi) => drafts.filter((d) => d.partIndex === pi)) : [drafts]
  for (const scope of scopes) {
    const seen = new Set<number>()
    scope.forEach((d, i) => {
      if (seen.has(d.number)) issues.push({ severity: 'warning', message: `เลขข้อ ${d.number} ซ้ำในข้อความที่วาง (บรรทัด ${d.line}) — ระบบจัดเลขใหม่ให้ ตรวจว่าไม่ได้วางข้อเดียวกันสองครั้ง`, line: d.line, number: d.number })
      else if (i > 0 && d.number !== scope[i - 1].number + 1) issues.push({ severity: 'info', message: `เลขข้อในข้อความกระโดดจาก ${scope[i - 1].number} เป็น ${d.number} — ระบบจัดเลขใหม่ให้ต่อเนื่อง`, line: d.line, number: d.number })
      seen.add(d.number)
    })
  }
  if (!numbers.length) issues.push({ severity: 'error', message: 'ไม่พบข้อสอบในข้อความ — แต่ละข้อต้องขึ้นต้นด้วยเลขข้อ เช่น "1." หรือ "๑."' })
  for (const x of ignored.slice(0, 8)) issues.push({ severity: 'info', message: `บรรทัด ${x.line} ไม่ได้นำเข้า: "${x.text.slice(0, 50)}"`, line: x.line })
  if (ignored.length > 8) issues.push({ severity: 'info', message: `และอีก ${ignored.length - 8} บรรทัดที่ไม่ได้นำเข้า` })

  const out: ParsedPart[] = parts.map((p, pi) => ({ title: p.title, passages: p.passages, items: partItems[pi].map(({ _source: _s, _line: _l, ...rest }) => rest as ParsedItem) }))
  const nonEmpty = out.filter((p) => p.items.length || p.passages.length)
  return {
    parts: nonEmpty,
    issues,
    stats: { questions: drafts.length, withAnswer, withScore, passages: nonEmpty.reduce((n, p) => n + p.passages.length, 0), parts: nonEmpty.length, choiceCounts },
  }
}
