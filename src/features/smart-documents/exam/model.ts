import { isObject, type DataPath, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import { assignStarts, collectInstances, instanceKey, type NumberedBlock } from '../fidelity/numbering.ts'
import { EXAM_DENSITIES, EXAM_LAYOUTS, EXAM_TEMPLATE, NUMBERING_MODES, type ExamDensity, type ExamLayoutKind, type ItemKind } from '../templates/exam-template.ts'

/**
 * Smart Exam Builder (Phase 5B, ADR-0024) — the logic, without a screen.
 * Reads exam data (templates/exam-template.ts) and answers in Document
 * Commands only, like the Committee Builder: no new command type, no Core
 * change, no migration.
 */

const text = (v: JsonValue | undefined): string => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim())
const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])
const num = (v: JsonValue | undefined): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

export interface ExamPart {
  index: number
  title: string
  instructions: string
  passages: JsonObject[]
  items: JsonObject[]
}

export interface ExamItem {
  part: number
  index: number
  item: JsonObject
  kind: ItemKind
  /** the number printed on the paper, from the Global Numbering Engine */
  number: number
  path: DataPath
}

/**
 * Exams saved before Phase 5B kept `questions` (choices) and `essay` at the
 * top level. They are read as parts, so an old draft still prints.
 */
export function partsOf(data: JsonObject): ExamPart[] {
  const parts = list(data.parts)
  if (parts.length || !(Array.isArray(data.questions) || Array.isArray(data.essay))) {
    return parts.map((p, index) => ({ index, title: text(p.title), instructions: text(p.instructions), passages: list(p.passages), items: list(p.items) }))
  }
  const legacy: ExamPart[] = []
  const questions = list(data.questions).map((q) => ({ ...q, kind: 'choice' }))
  const essay = list(data.essay).map((q) => ({ ...q, kind: 'essay' }))
  if (questions.length) legacy.push({ index: 0, title: essay.length ? 'ตอนที่ 1 ปรนัย' : '', instructions: '', passages: [], items: questions })
  if (essay.length) legacy.push({ index: legacy.length, title: questions.length ? 'ตอนที่ 2 อัตนัย' : '', instructions: '', passages: [], items: essay })
  return legacy
}

/** the layout an exam asks for; exams saved before Phase 5B.1 with two columns keep newspaper columns */
export function examLayoutOf(data: JsonObject): ExamLayoutKind {
  const chosen = text(data.examLayout)
  if ((EXAM_LAYOUTS as readonly string[]).includes(chosen)) return chosen as ExamLayoutKind
  return data.columns === 2 || data.columns === '2' ? 'columns' : 'school-table'
}

/** share of the table width the left column takes (30–70 %, default half) */
export function leftColumnShare(data: JsonObject): number {
  const n = num(data.leftColumnPercent)
  return n === null ? 0.5 : Math.min(70, Math.max(30, n)) / 100
}

export interface ExamSpacing {
  density: ExamDensity
  /** hanging indent of questions and choices */
  indentCm: number
  questionBeforePt: number
  /** after the last choice (or the last line) of a question */
  questionAfterPt: number
  partBeforePt: number
  /** inside the cells of the school table */
  cellPaddingPt: { top: number; right: number; bottom: number; left: number }
  /** short choices two to a line (on a tab stop) */
  pairChoices: boolean
  /** answer lines of an essay question added to (or taken from) what the teacher set, never below 2 */
  essayLinesDelta: number
}

const DENSITY: Record<ExamDensity, Omit<ExamSpacing, 'density' | 'indentCm'>> = {
  compact: { questionBeforePt: 0, questionAfterPt: 0, partBeforePt: 2, cellPaddingPt: { top: 1, right: 3, bottom: 1, left: 3 }, pairChoices: true, essayLinesDelta: -1 },
  standard: { questionBeforePt: 0, questionAfterPt: 0, partBeforePt: 4, cellPaddingPt: { top: 2, right: 5, bottom: 2, left: 5 }, pairChoices: false, essayLinesDelta: 0 },
  spacious: { questionBeforePt: 4, questionAfterPt: 2, partBeforePt: 8, cellPaddingPt: { top: 4, right: 8, bottom: 4, left: 8 }, pairChoices: false, essayLinesDelta: 2 },
}

/**
 * The spacing of an exam paper: the density preset, with what the teacher
 * set in Template Settings on top (indent, cell margin). Line spacing is the
 * page format's own setting. The font size is never part of it.
 */
export function examSpacing(data: JsonObject, layout: ExamLayoutKind = examLayoutOf(data)): ExamSpacing {
  const chosen = text(data.examDensity)
  const density = (EXAM_DENSITIES as readonly string[]).includes(chosen) ? (chosen as ExamDensity) : 'standard'
  const preset = DENSITY[density]
  const indent = num(data.questionIndentCm)
  const padding = num(data.cellPaddingPt)
  return {
    density,
    ...preset,
    // the other layouts keep their own wider rhythm: space between questions, a wider indent
    ...(layout === 'school-table' ? {} : { questionBeforePt: { compact: 2, standard: 4, spacious: 8 }[density], partBeforePt: { compact: 4, standard: 8, spacious: 12 }[density], pairChoices: false }),
    indentCm: indent === null ? (layout === 'school-table' ? 0.6 : 0.9) : Math.min(1.5, Math.max(0.3, indent)),
    cellPaddingPt: padding === null ? preset.cellPaddingPt : (() => {
      const side = Math.min(12, Math.max(1, padding))
      const edge = Math.max(1, Math.round(side * 0.4))
      return { top: edge, right: side, bottom: edge, left: side }
    })(),
  }
}

export const kindOf = (item: JsonObject): ItemKind => {
  const k = text(item.kind)
  return k === 'true-false' || k === 'matching' || k === 'fill' || k === 'essay' ? k : 'choice'
}

/** numbering continues through the paper, or restarts in every part (the template's numbering blocks, with the user's choice) */
function numberedBlocks(data: JsonObject): (NumberedBlock & { path: string })[] {
  const restart = text(data.numbering) === NUMBERING_MODES[1] ? 'parts' : 'document'
  return EXAM_TEMPLATE.repeatableBlocks
    .filter((b) => b.key === 'parts' || b.key === 'items')
    .map((b) => ({ key: b.key, path: b.path, parent: b.key === 'items' ? 'parts' : null, numbering: b.key === 'items' ? { ...b.numbering, restart } : b.numbering }))
}

const readRel = (scope: JsonValue | undefined, rel: string): JsonValue | undefined => (isObject(scope) ? scope[rel] : undefined)

/** every question of the paper with its number — numbers come from the Global Numbering Engine, never from the data */
export function examItems(data: JsonObject): ExamItem[] {
  const parts = partsOf(data)
  const shaped = { parts: parts.map((p) => ({ items: p.items })) }
  const blocks = numberedBlocks(data)
  const starts = assignStarts(blocks, collectInstances(blocks, shaped, readRel))
  return parts.flatMap((part) => {
    const start = starts.get(instanceKey('items', `parts[${part.index}]`)) ?? 1
    return part.items.map((item, index) => ({ part: part.index, index, item, kind: kindOf(item), number: start + index, path: ['parts', part.index, 'items', index] }))
  })
}

/** score of one question: what the teacher set; a matching question without one scores a point per pair */
export function itemScore(item: JsonObject): number {
  const s = num(item.score)
  if (s !== null) return s
  if (kindOf(item) === 'matching') return list(item.pairs).length
  return kindOf(item) === 'essay' ? 0 : 1
}

export interface ExamTotals {
  questions: number
  fullScore: number
  parts: { title: string; questions: number; score: number }[]
  byKind: Partial<Record<ItemKind, number>>
}

export function examTotals(data: JsonObject): ExamTotals {
  const parts = partsOf(data)
  const byKind: Partial<Record<ItemKind, number>> = {}
  const perPart = parts.map((p) => {
    for (const item of p.items) byKind[kindOf(item)] = (byKind[kindOf(item)] ?? 0) + 1
    return { title: p.title, questions: p.items.length, score: p.items.reduce((sum, item) => sum + itemScore(item), 0) }
  })
  return { questions: perPart.reduce((n, p) => n + p.questions, 0), fullScore: perPart.reduce((n, p) => n + p.score, 0), parts: perPart, byKind }
}

const trimNumber = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

/** "{จำนวนข้อ}", "{คะแนนเต็ม}", "{จำนวนตอน}" in instructions, filled from the questions */
export function fillTokens(value: string, totals: ExamTotals): string {
  return value
    .replace(/\{จำนวนข้อ\}/g, String(totals.questions))
    .replace(/\{คะแนนเต็ม\}/g, trimNumber(totals.fullScore))
    .replace(/\{จำนวนตอน\}/g, String(totals.parts.length))
}

/** "1–3" or "5" — the numbers of the questions answered from one passage */
export function numberRange(numbers: number[]): string {
  if (numbers.length === 0) return ''
  const sorted = [...numbers].sort((a, b) => a - b)
  return sorted.length === 1 ? String(sorted[0]) : `${sorted[0]}–${sorted[sorted.length - 1]}`
}

// ── a seeded order (variants and the right column of matching questions) ──

/** small deterministic generator: the same seed always gives the same order */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0 || 1
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const hash = (value: string): number => {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619)
  return h >>> 0
}

/**
 * The order of the right-hand column of a matching question: shuffled (or
 * the answers would sit next to their questions), the same every time the
 * paper and its key are produced. Returns indexes of `pairs`.
 */
export function matchingOrder(item: JsonObject, seed = 0): number[] {
  const pairs = list(item.pairs)
  const indexes = pairs.map((_, i) => i)
  if (pairs.length < 2) return indexes
  const random = seededRandom(hash(pairs.map((p) => `${text(p.left)}|${text(p.right)}`).join('\n')) ^ seed)
  let order = shuffled(indexes, random)
  // never leave every answer beside its own question
  for (let tries = 0; tries < 5 && order.every((v, i) => v === i); tries++) order = shuffled(indexes, random)
  return order
}

// ── commands ─────────────────────────────────────────────────────────

export const newId = (prefix: string, random: () => number = Math.random) => `${prefix}${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`

/** an empty question of a kind, ready to fill in */
export function newItem(kind: ItemKind, choiceCount = 4): JsonObject {
  switch (kind) {
    case 'true-false':
      return { kind, text: '', score: 1 }
    case 'matching':
      return { kind, text: 'จงจับคู่ข้อความทางซ้ายกับคำตอบทางขวาที่สัมพันธ์กัน', pairs: Array.from({ length: 4 }, () => ({ left: '', right: '' })) }
    case 'fill':
      return { kind, text: '', accepted: [{ text: '' }], score: 1 }
    case 'essay':
      return { kind, text: '', guide: '', lines: 4, score: 5 }
    default:
      return { kind: 'choice', text: '', choices: Array.from({ length: Math.min(5, Math.max(4, choiceCount)) }, () => ({ text: '' })), score: 1 }
  }
}

const itemsPath = (part: number): DataPath => ['parts', part, 'items']

export const addItemCommand = (part: number, kind: ItemKind, choiceCount = 4, at?: number): DocumentCommand =>
  ({ type: 'add_block_item', path: itemsPath(part), item: newItem(kind, choiceCount), ...(at === undefined ? {} : { index: at }) })

export const duplicateItemCommand = (part: number, index: number, item: JsonObject): DocumentCommand =>
  ({ type: 'add_block_item', path: itemsPath(part), item: JSON.parse(JSON.stringify(item)) as JsonObject, index: index + 1 })

export const removeItemCommand = (part: number, index: number): DocumentCommand => ({ type: 'remove_block_item', path: itemsPath(part), index })

/** within a part a move is a reorder; to another part the question leaves its passage (passages belong to a part) */
export function moveItemCommand(data: JsonObject, from: { part: number; index: number }, to: { part: number; index?: number }): DocumentCommand | null {
  const parts = partsOf(data)
  const source = parts[from.part]
  const target = parts[to.part]
  if (!source?.items[from.index] || !target) return null
  if (from.part === to.part) {
    const at = Math.max(0, Math.min(to.index ?? source.items.length - 1, source.items.length - 1))
    return at === from.index ? null : { type: 'move_block_item', path: itemsPath(from.part), from: from.index, to: at }
  }
  const transfer: DocumentCommand = { type: 'transfer_block_item', from: { path: itemsPath(from.part), index: from.index }, to: { path: itemsPath(to.part), ...(to.index === undefined ? {} : { index: Math.min(to.index, target.items.length) }) } }
  if (!text(source.items[from.index].passage)) return transfer
  const landed = to.index === undefined ? target.items.length : Math.min(to.index, target.items.length)
  return { type: 'batch', commands: [transfer, { type: 'set_field', path: [...itemsPath(to.part), landed, 'passage'], value: '' }] }
}

export const setItemCommand = (part: number, index: number, key: string, value: JsonValue): DocumentCommand =>
  value === null || value === undefined || value === '' ? { type: 'clear_field', path: [...itemsPath(part), index, key] } : { type: 'set_field', path: [...itemsPath(part), index, key], value }

/** a new kind keeps the question text, score and picture; what belongs to the old kind is dropped */
export function changeKindCommand(part: number, index: number, item: JsonObject, kind: ItemKind, choiceCount = 4): DocumentCommand {
  const fresh = newItem(kind, choiceCount)
  const keep: JsonObject = {
    // an empty question takes the new kind's own wording (a matching question has an instruction line)
    text: text(item.text) ? (item.text as JsonValue) : (fresh.text ?? ''),
    ...(item.image ? { image: item.image } : {}), ...(item.table ? { table: item.table } : {}),
    ...(item.passage ? { passage: item.passage } : {}), ...(item.difficulty ? { difficulty: item.difficulty } : {}),
  }
  return { type: 'set_field', path: [...itemsPath(part), index], value: { ...fresh, ...keep } }
}

export const addPartCommand = (title: string): DocumentCommand => ({ type: 'add_block_item', path: ['parts'], item: { title, instructions: '', passages: [], items: [] } })
export const removePartCommand = (part: number): DocumentCommand => ({ type: 'remove_block_item', path: ['parts'], index: part })
export const movePartCommand = (part: number, to: number, count: number): DocumentCommand | null =>
  to < 0 || to >= count || to === part ? null : { type: 'move_block_item', path: ['parts'], from: part, to }

export const addPassageCommand = (part: number, id: string): DocumentCommand =>
  ({ type: 'add_block_item', path: ['parts', part, 'passages'], item: { id, title: 'อ่านข้อความต่อไปนี้ แล้วตอบคำถาม', text: '' } })

/** a passage goes; the questions that used it stay, without it */
export function removePassageCommand(data: JsonObject, part: number, index: number): DocumentCommand | null {
  const p = partsOf(data)[part]
  const passage = p?.passages[index]
  if (!passage) return null
  const id = text(passage.id)
  const unlink: DocumentCommand[] = p.items.flatMap((item, i) => (id && text(item.passage) === id ? [{ type: 'set_field', path: [...itemsPath(part), i, 'passage'], value: '' } as DocumentCommand] : []))
  return { type: 'batch', commands: [...unlink, { type: 'remove_block_item', path: ['parts', part, 'passages'], index }] }
}

/**
 * Link a question to a passage, and keep the passage's questions together:
 * the question moves right after the last question already linked to it.
 */
export function linkPassageCommand(data: JsonObject, part: number, index: number, passageId: string): DocumentCommand | null {
  const p = partsOf(data)[part]
  if (!p?.items[index]) return null
  const set: DocumentCommand = { type: 'set_field', path: [...itemsPath(part), index, 'passage'], value: passageId }
  if (!passageId) return set
  const linked = p.items.map((item, i) => (text(item.passage) === passageId ? i : -1)).filter((i) => i >= 0 && i !== index)
  if (!linked.length) return set
  const last = Math.max(...linked)
  const target = index < last ? last : last + 1
  if (target === index || (index > last && index === last + 1)) return set
  return { type: 'batch', commands: [set, { type: 'move_block_item', path: itemsPath(part), from: index, to: target }] }
}
