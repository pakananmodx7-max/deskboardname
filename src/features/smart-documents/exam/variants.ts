import { isObject, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import { examItems, kindOf, partsOf, seededRandom, shuffled } from './model.ts'

/**
 * Exam variants — ชุด A / B / C … (Phase 5B).
 *
 * ชุด A is the exam as written. Every other set is DERIVED from it when a
 * file is produced, from a stored seed, so editing a question once changes
 * every set, and a set is the same every time it is printed.
 *
 *   order      questions are shuffled inside their own part; parts keep
 *              their order. Questions answered from one passage move as ONE
 *              block and keep their order, so the passage stays above them.
 *   choices    shuffled only in a choice question that allows it: not when
 *              the teacher locked it, and not when a choice refers to the
 *              others ("ถูกทุกข้อ", "ไม่มีข้อใดถูก", "ทั้ง ก และ ข", "ข้อ ข และ ค")
 *              — their meaning depends on the order. True/false, fill-in
 *              and essay questions have no choices to move.
 *   key        the answer follows its choice, so every set has its own key.
 */

export interface VariantSpec {
  label: string
  seed: number
  shuffleQuestions: boolean
  shuffleChoices: boolean
}

export interface VariantQuestion {
  /** number on this set's paper */
  number: number
  /** number of the same question in ชุด A */
  original: number
}

const text = (v: JsonValue | undefined): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])

/** a choice whose meaning depends on the others or on their order */
const REFERS_TO_OTHERS = /(ถูกทุกข้อ|ผิดทุกข้อ|ถูกทั้งหมด|ทุกข้อที่กล่าวมา|ไม่มีข้อใด|ไม่มีข้อถูก|ทั้ง\s*[กขคงจ]|ข้อ\s*[กขคงจ]\b|ข้อ\s*[กขคงจ]\s*(และ|หรือ)|^[กขคงจ]\s*(และ|หรือ)\s*[กขคงจ]|all of the above|none of the above|both [a-e]\b)/i

export function choicesMayMove(item: JsonObject): boolean {
  if (kindOf(item) !== 'choice' || item.lockChoices === true) return false
  const choices = list(item.choices).map((c) => text(c.text))
  return choices.length > 1 && !choices.some((c) => REFERS_TO_OTHERS.test(c))
}

export function readVariants(data: JsonObject): VariantSpec[] {
  return list(data.variants)
    .filter((v) => text(v.label) && typeof v.seed === 'number')
    .map((v) => ({ label: text(v.label), seed: v.seed as number, shuffleQuestions: v.shuffleQuestions !== false, shuffleChoices: v.shuffleChoices !== false }))
}

/** questions of a part grouped so that the questions of one passage are one block */
function blocksOf(items: JsonObject[]): JsonObject[][] {
  const blocks: JsonObject[][] = []
  for (const item of items) {
    const id = text(item.passage)
    const last = blocks[blocks.length - 1]
    if (id && last && text(last[0].passage) === id) last.push(item)
    else blocks.push([item])
  }
  return blocks
}

/** the exam data of one set: same questions, its own order of questions and choices, answers remapped */
export function variantData(data: JsonObject, spec: VariantSpec): { data: JsonObject; questions: VariantQuestion[] } {
  const random = seededRandom(spec.seed)
  const original = new Map(examItems(data).map((q) => [q.item, q.number]))
  const parts = partsOf(data).map((part) => {
    const blocks = blocksOf(part.items)
    const order = spec.shuffleQuestions ? shuffled(blocks, random) : blocks
    const items = order.flat().map((item) => {
      if (!spec.shuffleChoices || !choicesMayMove(item)) return item
      const choices = list(item.choices)
      const perm = shuffled(choices.map((_, i) => i), random)
      const answer = typeof item.answer === 'number' ? perm.indexOf(item.answer - 1) + 1 : item.answer
      return { ...item, choices: perm.map((i) => choices[i]), ...(answer === undefined ? {} : { answer }), _from: item }
    })
    return { title: part.title, instructions: part.instructions, passages: part.passages, items }
  })
  const next: JsonObject = { ...data, parts: parts.map((p) => ({ ...p, items: p.items.map(({ _from: _drop, ...rest }) => rest as JsonObject) })) as unknown as JsonValue }
  delete next.questions
  delete next.essay
  const questions = examItems(next).map((q, i) => {
    const source = (parts[q.part].items[q.index] as JsonObject & { _from?: JsonObject })._from ?? parts[q.part].items[q.index]
    return { number: q.number, original: original.get(source) ?? i + 1 }
  })
  return { data: next, questions }
}

const LETTERS = ['B', 'C', 'D', 'E', 'F', 'G', 'H']

/** the next set: next free letter, a fresh seed — one command */
export function addVariantCommand(data: JsonObject, seed: number = Math.floor(Math.random() * 2 ** 31) + 1): DocumentCommand {
  const used = new Set(readVariants(data).map((v) => v.label))
  const label = LETTERS.find((l) => !used.has(l)) ?? `ชุด ${used.size + 2}`
  return { type: 'add_block_item', path: ['variants'], item: { label, seed, shuffleQuestions: true, shuffleChoices: true } }
}

export const removeVariantCommand = (index: number): DocumentCommand => ({ type: 'remove_block_item', path: ['variants'], index })
export const updateVariantCommand = (index: number, patch: JsonObject): DocumentCommand => ({ type: 'update_block_item', path: ['variants'], index, patch })
