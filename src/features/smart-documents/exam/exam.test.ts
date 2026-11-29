import { describe, expect, it } from 'vitest'

import { applyCommands, validateData, type DocumentCommand, type JsonObject } from '../core/index.ts'
import { EXAM_SAMPLES } from '../layouts/testing/samples.ts'
import { DEMO_EXAM_DRAFT } from '../demo/demo-templates.ts'
import { EXAM_SCHEMA } from '../templates/exam-template.ts'
import { compileExamIntent, EXAM_INTENTS } from './hermes.ts'
import {
  addItemCommand, addPartCommand, addPassageCommand, changeKindCommand, duplicateItemCommand, examItems, examTotals, fillTokens, linkPassageCommand,
  matchingOrder, moveItemCommand, newItem, partsOf, removeItemCommand, removePassageCommand,
} from './model.ts'
import { statedTotals, validateExam } from './validate.ts'
import { addVariantCommand, choicesMayMove, readVariants, variantData } from './variants.ts'

const run = (data: JsonObject, ...commands: (DocumentCommand | null)[]) => applyCommands(data, commands.filter((c): c is DocumentCommand => !!c), EXAM_SCHEMA)
const schemaIssues = (data: JsonObject) => validateData(EXAM_SCHEMA, data).filter((i) => i.kind !== 'required')
const FULL = EXAM_SAMPLES.p100
const rules = (data: JsonObject) => validateExam(data).map((f) => f.rule)

describe('exam data', () => {
  it('the demo exam and the samples fit the template schema', () => {
    for (const data of [DEMO_EXAM_DRAFT, EXAM_SAMPLES.p10, EXAM_SAMPLES.p50, FULL]) expect(schemaIssues(data)).toEqual([])
  })

  it('numbers every question with the Global Numbering Engine, continuous or per part', () => {
    expect(examItems(FULL).map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const perPart = { ...FULL, numbering: 'เริ่มใหม่ทุกตอน' }
    expect(examItems(perPart).map((q) => q.number)).toEqual([1, 2, 3, 4, 1, 2, 3, 1])
  })

  it('computes the count and the full score from the questions, and fills the instruction tokens', () => {
    const totals = examTotals(FULL)
    // 4 choice + tf 1 + matching 3 pairs + fill 1 + essay 5
    expect([totals.questions, totals.fullScore]).toEqual([8, 14])
    expect(totals.parts.map((p) => p.questions)).toEqual([4, 3, 1])
    expect(fillTokens('มีทั้งหมด {จำนวนข้อ} ข้อ คะแนนเต็ม {คะแนนเต็ม} คะแนน {จำนวนตอน} ตอน', totals)).toBe('มีทั้งหมด 8 ข้อ คะแนนเต็ม 14 คะแนน 3 ตอน')
  })

  it('reads an exam saved before Phase 5B (questions / essay) as parts', () => {
    const legacy = { questions: [{ text: 'ก', choices: [{ text: '1' }], answer: 1 }], essay: [{ text: 'ข', score: 3 }] }
    expect(partsOf(legacy).map((p) => [p.title, p.items.length])).toEqual([['ตอนที่ 1 ปรนัย', 1], ['ตอนที่ 2 อัตนัย', 1]])
    expect(examTotals(legacy).fullScore).toBe(4)
  })
})

describe('exam commands', () => {
  const base: JsonObject = { examTitle: 'ทดสอบ', choiceCount: 5, parts: [{ title: 'ตอนที่ 1', instructions: '', passages: [], items: [] }] }

  it('adds each kind of question in a valid empty shape', () => {
    let data = base
    for (const kind of ['choice', 'true-false', 'matching', 'fill', 'essay'] as const) data = run(data, addItemCommand(0, kind, 5))
    expect(partsOf(data)[0].items.map((i) => i.kind)).toEqual(['choice', 'true-false', 'matching', 'fill', 'essay'])
    expect((partsOf(data)[0].items[0].choices as unknown[]).length).toBe(5)
    expect(schemaIssues(data)).toEqual([])
  })

  it('duplicates, moves within and across parts, and removes', () => {
    let data = run(base, addItemCommand(0, 'choice'), addItemCommand(0, 'essay'), addPartCommand('ตอนที่ 2'))
    data = run(data, { type: 'set_field', path: ['parts', 0, 'items', 0, 'text'], value: 'ข้อแรก' })
    data = run(data, duplicateItemCommand(0, 0, partsOf(data)[0].items[0]))
    expect(partsOf(data)[0].items.map((i) => i.text)).toEqual(['ข้อแรก', 'ข้อแรก', ''])
    data = run(data, moveItemCommand(data, { part: 0, index: 2 }, { part: 0, index: 0 }))
    expect(partsOf(data)[0].items[0].kind).toBe('essay')
    data = run(data, moveItemCommand(data, { part: 0, index: 0 }, { part: 1 }))
    expect(partsOf(data).map((p) => p.items.length)).toEqual([2, 1])
    data = run(data, removeItemCommand(0, 1))
    expect(examTotals(data).questions).toBe(2)
  })

  it('changes the kind of a question, keeping its text and picture', () => {
    const data = run(base, addItemCommand(0, 'choice'), { type: 'set_field', path: ['parts', 0, 'items', 0, 'text'], value: 'น้ำเดือดที่ 100 °C' })
    const next = run(data, changeKindCommand(0, 0, partsOf(data)[0].items[0], 'true-false'))
    expect(partsOf(next)[0].items[0]).toEqual({ kind: 'true-false', text: 'น้ำเดือดที่ 100 °C', score: 1 })
  })

  it('keeps the questions of one passage together, and unlinks them when the passage goes', () => {
    let data = run(base, addItemCommand(0, 'choice'), addItemCommand(0, 'choice'), addItemCommand(0, 'choice'), addPassageCommand(0, 'pa'))
    data = run(data, linkPassageCommand(data, 0, 0, 'pa'))
    data = run(data, linkPassageCommand(data, 0, 2, 'pa'))
    expect(partsOf(data)[0].items.map((i) => i.passage ?? '')).toEqual(['pa', 'pa', ''])
    data = run(data, removePassageCommand(data, 0, 0))
    expect(partsOf(data)[0].passages).toEqual([])
    expect(partsOf(data)[0].items.every((i) => !i.passage)).toBe(true)
  })

  it('orders the right column of a matching question the same way every time, never left beside its answer', () => {
    const item = newItem('matching')
    item.pairs = [{ left: 'ก', right: '1' }, { left: 'ข', right: '2' }, { left: 'ค', right: '3' }, { left: 'ง', right: '4' }]
    const order = matchingOrder(item)
    expect(order).toEqual(matchingOrder(item))
    expect([...order].sort()).toEqual([0, 1, 2, 3])
    expect(order.every((v, i) => v === i)).toBe(false)
  })
})

describe('exam validation', () => {
  it('passes a complete exam', () => {
    expect(validateExam(FULL).filter((f) => f.severity === 'error')).toEqual([])
  })

  it('finds missing choices, keys, text and repeated questions — with the printed number', () => {
    const broken = JSON.parse(JSON.stringify(FULL)) as JsonObject
    const items = (broken.parts as JsonObject[])[0].items as JsonObject[]
    items[0].choices = [{ text: 'ก' }, { text: '' }, { text: 'ค' }]
    delete items[1].answer
    items[2].text = items[3].text
    ;((broken.parts as JsonObject[])[1].items as JsonObject[])[0].answer = null
    ;((broken.parts as JsonObject[])[1].items as JsonObject[])[2].accepted = []
    const found = validateExam(broken)
    expect(found.find((f) => f.rule === 'exam_choices' && f.number === 1)?.message).toContain('มีตัวเลือก 3 ตัว (ข้อสอบนี้กำหนด 4 ตัวเลือก)')
    expect(found.some((f) => f.rule === 'exam_answer' && f.number === 2)).toBe(true)
    expect(found.some((f) => f.rule === 'exam_duplicate' && f.number === 4)).toBe(true)
    expect(found.some((f) => f.rule === 'exam_answer' && f.number === 5)).toBe(true)
    expect(found.some((f) => f.rule === 'exam_answer' && f.number === 7)).toBe(true)
  })

  it('compares what the instructions state with the questions', () => {
    expect(statedTotals('ข้อสอบมี ๓๐ ข้อ คะแนนเต็ม 40 คะแนน')).toEqual({ questions: 30, score: 40 })
    expect(statedTotals('มี {จำนวนข้อ} ข้อ')).toEqual({ questions: null, score: null })
    const wrong = { ...FULL, instructions: 'ข้อสอบมีทั้งหมด 10 ข้อ คะแนนเต็ม 20 คะแนน' }
    const found = validateExam(wrong)
    expect(found.find((f) => f.rule === 'exam_count')?.message).toBe('คำชี้แจงระบุ 10 ข้อ แต่มีข้อสอบ 8 ข้อ')
    expect(found.find((f) => f.rule === 'exam_total')?.message).toBe('คำชี้แจงระบุคะแนนเต็ม 20 แต่คะแนนรวมของข้อสอบเป็น 14')
  })

  it('reports passage questions that are not together, and links to a removed passage', () => {
    const data = JSON.parse(JSON.stringify(FULL)) as JsonObject
    const items = (data.parts as JsonObject[])[0].items as JsonObject[]
    items[0].passage = 'ps1' // 1 and 3–4 use the passage, 2 does not
    items[1].passage = 'gone'
    expect(rules(data).filter((r) => r === 'exam_passage')).toHaveLength(2)
  })

  it('points out numbering that restarts in every part', () => {
    expect(validateExam({ ...FULL, numbering: 'เริ่มใหม่ทุกตอน' }).some((f) => f.rule === 'exam_numbering' && f.severity === 'info')).toBe(true)
    expect(rules(FULL)).not.toContain('exam_numbering')
  })
})

describe('exam variants', () => {
  const spec = { label: 'B', seed: 20261129, shuffleQuestions: true, shuffleChoices: true }

  it('is the same every time for the same seed, and keeps every question once', () => {
    const a = variantData(FULL, spec)
    expect(variantData(FULL, spec)).toEqual(a)
    expect(a.questions.map((q) => q.original).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(examItems(a.data).map((q) => q.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('shuffles only inside a part and keeps the questions of a passage together and in order', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { data } = variantData(FULL, { ...spec, seed })
      const parts = partsOf(data)
      expect(parts.map((p) => p.items.length)).toEqual([4, 3, 1])
      const linked = parts[0].items.map((i, n) => (i.passage === 'ps1' ? n : -1)).filter((n) => n >= 0)
      expect(linked[1] - linked[0]).toBe(1)
      expect(parts[0].items[linked[0]].text).toBe('ธาตุประกอบด้วยอะตอมกี่ชนิด')
    }
  })

  it('moves the answer with its choice, and leaves choices that refer to the others in place', () => {
    for (let seed = 1; seed < 40; seed++) {
      const { data } = variantData(FULL, { ...spec, seed })
      for (const q of examItems(data).filter((x) => x.kind === 'choice')) {
        const choices = (q.item.choices as JsonObject[]).map((c) => c.text)
        const original = examItems(FULL).find((o) => o.item.text === q.item.text)!
        const right = (original.item.choices as JsonObject[])[(original.item.answer as number) - 1].text
        expect(choices[(q.item.answer as number) - 1]).toBe(right)
        if (!choicesMayMove(original.item)) expect(choices).toEqual((original.item.choices as JsonObject[]).map((c) => c.text))
      }
    }
    expect(choicesMayMove(examItems(FULL)[3].item)).toBe(false) // "ถูกทุกข้อ"
  })

  it('without shuffling the set equals ชุด A', () => {
    const { data, questions } = variantData(FULL, { ...spec, shuffleQuestions: false, shuffleChoices: false })
    expect(partsOf(data).map((p) => p.items)).toEqual(partsOf(FULL).map((p) => p.items))
    expect(questions.every((q) => q.number === q.original)).toBe(true)
  })

  it('adds sets B, C … as data, one command each', () => {
    let data = run(FULL, addVariantCommand(FULL, 7))
    data = run(data, addVariantCommand(data, 8))
    expect(readVariants(data).map((v) => v.label)).toEqual(['B', 'C'])
    expect(schemaIssues(data)).toEqual([])
  })
})

describe('Hermes exam intents (no model call)', () => {
  it('lists six intents and marks only the rewriting one as needing a model', () => {
    expect(EXAM_INTENTS.map((i) => i.name)).toEqual(['exam.create', 'exam.add_question', 'exam.edit_question', 'exam.adjust_difficulty', 'exam.check_answers', 'exam.create_variant'])
    expect(EXAM_INTENTS.filter((i) => i.llm).map((i) => i.name)).toEqual(['exam.adjust_difficulty'])
  })

  it('compiles into commands the reducer accepts, with what is left open', () => {
    const empty: JsonObject = { examTitle: 'ใหม่', parts: [] }
    const created = compileExamIntent('exam.create', { parts: [{ title: 'ตอนที่ 1', kind: 'choice', count: 3 }, { title: 'ตอนที่ 2', kind: 'essay', count: 1 }] }, empty)
    const data = run(empty, ...created.commands)
    expect(examTotals(data).questions).toBe(4)
    expect(created.open[0]).toContain('4 ข้อ')
    const edit = compileExamIntent('exam.edit_question', { number: 2, text: 'โจทย์ใหม่', choices: ['ก', 'ข', 'ค', 'ง'], answer: 3 }, data)
    expect(partsOf(run(data, ...edit.commands))[0].items[1]).toMatchObject({ text: 'โจทย์ใหม่', answer: 3 })
    const harder = compileExamIntent('exam.adjust_difficulty', { number: 1, level: 'ยาก' }, data)
    expect(harder.open[0]).toContain('Phase 6')
    expect(compileExamIntent('exam.check_answers', {}, data).open.length).toBeGreaterThan(0)
    expect(readVariants(run(data, ...compileExamIntent('exam.create_variant', {}, data).commands))).toHaveLength(1)
  })
})
