import { describe, expect, it } from 'vitest'

import { applyCommands, validateData, type JsonObject } from '../core/index.ts'
import { EXAM_SCHEMA } from '../templates/exam-template.ts'
import { importCommand, suggestedChoiceCount } from './import.ts'
import { examItems, partsOf } from './model.ts'
import { cleanLine, parseExamText, splitInlineChoices } from './parse.ts'
import { variantData } from './variants.ts'

const THAI = '๐๑๒๓๔๕๖๗๘๙'
const thai = (n: number) => String(n).replace(/\d/g, (d) => THAI[Number(d)])
const LETTERS = ['ก', 'ข', 'ค', 'ง']
const LATIN = ['A', 'B', 'C', 'D']
let n = 0
const ids = () => `p${++n}`
const answerOf = (q: number) => q % 4 // 0..3

/** every choice says which question and which choice it is, so a misplaced choice is visible */
const choiceText = (q: number, c: number) => `ตัวเลือก ${q}-${LETTERS[c]}`

type Style = 'word-thai' | 'chatgpt' | 'gemini-inline' | 'hermes-marked'
function exam(count: number, style: Style): string {
  const out: string[] = []
  for (let q = 1; q <= count; q++) {
    const a = answerOf(q)
    if (style === 'word-thai') {
      out.push(`${thai(q)}. ปัจจัยข้อใดสำคัญที่สุดสำหรับคำถามที่ ${q}`, ...LETTERS.map((l, c) => `${l}. ${choiceText(q, c)}`))
    } else if (style === 'chatgpt') {
      out.push(`**${q}. ปัจจัยข้อใดสำคัญที่สุดสำหรับคำถามที่ ${q}**`, ...LATIN.map((l, c) => `   ${l}) ${choiceText(q, c)}`), `**คำตอบ:** ${LATIN[a]}`, '')
    } else if (style === 'gemini-inline') {
      out.push(`${q}. ปัจจัยข้อใดสำคัญที่สุดสำหรับคำถามที่ ${q} ${LETTERS.map((l, c) => `${l}. ${choiceText(q, c)}`).join(' ')}`, `เฉลย: ${LETTERS[a]}`)
    } else {
      out.push(`ข้อ ${q} ปัจจัยข้อใดสำคัญที่สุด`, 'สำหรับคำถามที่ ' + q, ...LETTERS.map((l, c) => `(${l}) ${choiceText(q, c)}${c === a ? ' *' : ''}`))
    }
  }
  if (style === 'word-thai') out.push('', 'เฉลย', Array.from({ length: count }, (_, i) => `${thai(i + 1)}. ${LETTERS[answerOf(i + 1)]}`).join(' '))
  return out.join('\n')
}

const run = (data: JsonObject, parsed: ReturnType<typeof parseExamText>, mode: 'append' | 'replace' | 'new-parts' = 'append') =>
  applyCommands(data, [importCommand(data, parsed, { mode, part: 0 })!], EXAM_SCHEMA)
const empty: JsonObject = { examTitle: 'ทดสอบ', choiceCount: 4, parts: [{ title: 'ตอนที่ 1', instructions: '', passages: [], items: [] }] }

describe('parsing pasted exams of 20, 40, 60 and 100 questions', () => {
  for (const count of [20, 40, 60, 100]) {
    for (const style of ['word-thai', 'chatgpt', 'gemini-inline', 'hermes-marked'] as Style[]) {
      it(`${count} questions, ${style}`, () => {
        const parsed = parseExamText(exam(count, style), { choiceCount: 4, idFactory: ids })
        expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([])
        const data = run(empty, parsed)
        const items = examItems(data)
        // nothing lost, nothing repeated
        expect(items.map((q) => q.number)).toEqual(Array.from({ length: count }, (_, i) => i + 1))
        for (const q of items) {
          // every choice sits under its own question
          expect((q.item.choices as JsonObject[]).map((c) => c.text)).toEqual(LETTERS.map((_, c) => choiceText(q.number, c)))
          expect(q.item.answer).toBe(answerOf(q.number) + 1)
          expect(String(q.item.text)).toContain(`คำถามที่ ${q.number}`)
        }
        expect(validateData(EXAM_SCHEMA, data).filter((i) => i.kind !== 'required')).toEqual([])
      })
    }
  }
})

describe('what the parser recognises', () => {
  it('cleans what copying brings along', () => {
    expect(cleanLine('  **1. คำถาม** ​ ')).toBe('1. คำถาม')
    expect(cleanLine('### ตอนที่ 2')).toBe('ตอนที่ 2')
    expect(cleanLine('เติมคำ ____ ลงในช่อง')).toBe('เติมคำ ____ ลงในช่อง')
    expect(splitInlineChoices('ข้อใด ก. หนึ่ง ข. สอง ค. สาม ง. สี่')).toEqual({ head: 'ข้อใด', choices: ['หนึ่ง', 'สอง', 'สาม', 'สี่'] })
    expect(splitInlineChoices('ไม่มีตัวเลือก ก. อย่างเดียว')).toBeNull()
  })

  it('reads parts, a passage with its range, every kind, scores and multi-line text', () => {
    const text = [
      'ตอนที่ 1 ปรนัย',
      '๑. ข้อใดเป็นหน่วยของแรง',
      'ก. นิวตัน *',
      'ข. จูล',
      'ค. วัตต์',
      'ง. ปาสคาล',
      'อ่านข้อความต่อไปนี้ แล้วตอบคำถามข้อ 2–3',
      'น้ำถูกให้ความร้อนอย่างสม่ำเสมอ',
      '| เวลา | อุณหภูมิ |',
      '|---|---|',
      '| 0 | 25 |',
      '2. อุณหภูมิเพิ่มขึ้น',
      'นาทีละกี่องศา (2 คะแนน)',
      'ก. 5 ข. 10 ค. 15 ง. 20',
      'ตอบ: ข',
      '3. ข้อใดถูกต้อง',
      'ก. น้ำเย็นลง',
      'ข. น้ำร้อนขึ้นเรื่อย ๆ',
      'จนเดือด',
      'ค. ไม่เปลี่ยน',
      'ง. ถูกทุกข้อ',
      'ตอนที่ 2 ถูกหรือผิด',
      '4. น้ำเดือดที่ 100 องศาเซลเซียส',
      'เฉลย: ถูก',
      '5. ทองคำเป็นสารประกอบ',
      'ตอนที่ 3 เติมคำ',
      '6. หน่วยพื้นฐานของสิ่งมีชีวิตคือ ..........',
      'เฉลย: เซลล์',
      'ตอนที่ 4 อัตนัย',
      '7. จงอธิบายการเปลี่ยนสถานะของน้ำ (5 คะแนน)',
    ].join('\n')
    const parsed = parseExamText(text, { choiceCount: 4, idFactory: ids })
    expect(parsed.stats).toMatchObject({ questions: 7, parts: 4, passages: 1 })
    const [p1, p2, p3, p4] = parsed.parts
    expect(p1.items[0]).toMatchObject({ kind: 'choice', answer: 1, score: 1 })
    expect(p1.items[1]).toMatchObject({ text: 'อุณหภูมิเพิ่มขึ้น\nนาทีละกี่องศา', score: 2, answer: 2, passage: p1.passages[0].id })
    expect((p1.items[2].choices as JsonObject[])[1].text).toBe('น้ำร้อนขึ้นเรื่อย ๆ จนเดือด')
    expect(p1.items[2].passage).toBe(p1.passages[0].id)
    expect(p1.items[2].answer).toBeUndefined() // no answer in the text: none invented
    expect(p1.passages[0]).toMatchObject({ text: 'น้ำถูกให้ความร้อนอย่างสม่ำเสมอ', table: 'เวลา | อุณหภูมิ\n0 | 25' })
    expect(p2.items.map((i) => [i.kind, i.answer])).toEqual([['true-false', 1], ['true-false', undefined]])
    expect(p3.items[0]).toMatchObject({ kind: 'fill', text: 'หน่วยพื้นฐานของสิ่งมีชีวิตคือ ____', accepted: [{ text: 'เซลล์' }] })
    expect(p4.items[0]).toMatchObject({ kind: 'essay', score: 5 })
  })

  it('does not take "ตอบสนอง…" for an answer, or "10.30 น." for question 10', () => {
    const parsed = parseExamText(['1. ข้อใดกล่าวถูก', 'ตอบสนองต่อสิ่งเร้าได้เร็ว', '10.30 น. เป็นเวลาเริ่มสอบ', 'ก. ก ข. ข ค. ค ง. ง'].join('\n'), { idFactory: ids })
    expect(parsed.stats.questions).toBe(1)
    expect(parsed.parts[0].items[0].text).toBe('ข้อใดกล่าวถูก\nตอบสนองต่อสิ่งเร้าได้เร็ว\n10.30 น. เป็นเวลาเริ่มสอบ')
    expect(parsed.parts[0].items[0].answer).toBeUndefined()
  })

  it('reports what it could not understand, and lines it left out', () => {
    const parsed = parseExamText(['แบบทดสอบวิทยาศาสตร์', '1. คำถามที่ไม่มีตัวเลือก', '2. คำถามปกติ', 'ก. a', 'ข. b', 'ค. c', 'ง. d', 'เฉลย: ซ', '2. ซ้ำเลขเดิม', 'ก. a ข. b ค. c ง. d'].join('\n'), { choiceCount: 4, idFactory: ids })
    const messages = parsed.issues.map((i) => i.message)
    expect(messages.some((m) => m.startsWith('ข้อ 1: ไม่พบตัวเลือก'))).toBe(true)
    expect(messages.some((m) => m.includes('อ่านเฉลย "ซ" ไม่ออก'))).toBe(true)
    expect(messages.some((m) => m.startsWith('เลขข้อ 2 ซ้ำ'))).toBe(true)
    expect(messages.some((m) => m.includes('บรรทัด 1 ไม่ได้นำเข้า'))).toBe(true)
    expect(parseExamText('ข้อความที่ไม่มีข้อสอบ').issues[0].message).toContain('ไม่พบข้อสอบ')
  })

  it('suggests 5 choices when the pasted exam uses ก–จ', () => {
    const five = Array.from({ length: 10 }, (_, i) => [`${i + 1}. คำถาม ${i + 1}`, 'ก. 1', 'ข. 2', 'ค. 3', 'ง. 4', 'จ. 5'].join('\n')).join('\n')
    expect(suggestedChoiceCount(parseExamText(five, { idFactory: ids }), 4)).toBe(5)
  })
})

describe('importing into the exam', () => {
  const twenty = parseExamText(exam(20, 'word-thai'), { choiceCount: 4, idFactory: ids })

  it('appends after the questions already there, renumbered, as one command', () => {
    const once = run(empty, twenty)
    const twice = run(once, twenty)
    expect(examItems(twice).map((q) => q.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
    // one command (a batch is applied as one revision): one Undo takes the whole import back
    const command = importCommand(once, twenty, { mode: 'append', part: 0 })!
    expect(Array.isArray(command)).toBe(false)
    expect(command.type === 'batch' ? command.commands.every((c) => c.type === 'set_field') : command.type === 'set_field').toBe(true)
  })

  it('replaces the questions of the chosen part', () => {
    const once = run(empty, twenty)
    expect(examItems(run(once, parseExamText(exam(40, 'chatgpt'), { idFactory: ids }), 'replace'))).toHaveLength(40)
  })

  it('adds the parts of the text as new parts', () => {
    const text = ['ตอนที่ 1', '1. ก ข', 'ก. a ข. b ค. c ง. d', 'ตอนที่ 2', '1. จงอธิบาย'].join('\n')
    const data = run(empty, parseExamText(text, { idFactory: ids }), 'new-parts')
    expect(partsOf(data).map((p) => [p.title, p.items.length])).toEqual([['ตอนที่ 1', 0], ['ตอนที่ 1', 1], ['ตอนที่ 2', 1]])
  })

  it('sets A, B and C of an imported 60-question exam each keep the right answer with its question', () => {
    const data = run(empty, parseExamText(exam(60, 'gemini-inline'), { idFactory: ids }))
    for (const [label, seed] of [['B', 11], ['C', 97]] as const) {
      const derived = variantData(data, { label, seed, shuffleQuestions: true, shuffleChoices: true }).data
      for (const q of examItems(derived)) {
        const right = (q.item.choices as JsonObject[])[(q.item.answer as number) - 1].text as string
        const source = Number(/คำถามที่ (\d+)/.exec(String(q.item.text))![1])
        expect(right).toBe(choiceText(source, answerOf(source)))
      }
    }
  })
})
