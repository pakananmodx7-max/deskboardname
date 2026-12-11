/**
 * Written Exam Designer — the document a teacher builds: an ordered list of blocks on pages of a
 * real paper size. Everything is plain data (schema `classn-written/1`) so it can be stored, copied,
 * versioned and laid out identically on screen and in the PDF.
 *
 * Kept apart on purpose, for the grading phase:
 *   question content  → QuestionBlock.text / note / subs[].text
 *   maximum score     → QuestionBlock.score / subs[].score
 *   grading reference → QuestionBlock.rubric (never printed, never sent to students)
 *   answer area       → computed by the layout (regions keyed by the stable `qid`)
 * A question keeps its `qid` when it is moved, resized or renumbered.
 */
export const WRITTEN_SCHEMA = 'classn-written/1'

export type FontFamily = 'sarabun' | 'noto'
export type Align = 'left' | 'center' | 'right'
export type PaperSize = 'a4' | 'a5'
export type Orientation = 'portrait' | 'landscape'
export type DocKind = 'exam' | 'answer'

export interface PageSetup {
  size: PaperSize
  orientation: Orientation
  margin: { top: number; right: number; bottom: number; left: number }
  header: string
  footer: string
  pageNumbers: boolean
  /** name / room / number / code line at the top of every page */
  studentStrip: boolean
  /** QR and corner marks on every page (ties each page to one student and exam) */
  qr: boolean
  font: FontFamily
  /** base text size in points */
  fontSize: number
}

interface Base { id: string; /** mm from the left margin */ x: number; /** mm; 0 = to the right margin */ w: number; /** mm above the block */ gap: number }
interface Styled { size: number; bold: boolean; italic: boolean; underline: boolean; align: Align; lineHeight: number; color: string; font: FontFamily | null; pad: number; border: boolean }

export interface TextBlock extends Base, Styled { type: 'text'; text: string; paraGap: number }
export interface HeadingBlock extends Base { type: 'heading'; text: string; level: 1 | 2 | 3; align: Align }
export interface InstructionsBlock extends Base { type: 'instructions'; title: string; text: string }
export interface SubQuestion { id: string; text: string; score: number | null }
export interface QuestionBlock extends Base {
  type: 'question'
  /** stable identity for scores and grading; never changes with layout */
  qid: string
  /** null = numbered automatically in order */
  number: number | null
  text: string
  note: string
  score: number | null
  subs: SubQuestion[]
  answer: 'lines' | 'box' | 'none'
  /** mm of writing space (per sub-question when there are any) */
  answerHeight: number
  lineGap: number
  /** small box for the teacher's mark, apart from the student's writing space */
  scoreCell: boolean
  /** grading reference — for the teacher only, never printed */
  rubric: string
}
export interface AnswerLinesBlock extends Base { type: 'lines'; lines: number; lineGap: number }
export interface AnswerBoxBlock extends Base { type: 'box'; h: number; label: string }
export interface TableBlock extends Base { type: 'table'; rows: number; cols: number; cells: string[][]; headerRow: boolean; rowHeight: number }
export interface ImageBlock extends Base { type: 'image' | 'map'; /** storage path inside the private bucket; '' = not chosen yet */ path: string; h: number; caption: string; align: Align; /** width / height of the picture */ ratio: number }
export interface DrawingBlock extends Base { type: 'drawing'; h: number; grid: boolean; label: string }
export interface ScoreBoxBlock extends Base { type: 'score'; label: string }
export interface SignatureBlock extends Base { type: 'signature'; label: string; align: Align }
export interface DividerBlock extends Base { type: 'divider'; thickness: number; dashed: boolean }
export interface PageBreakBlock extends Base { type: 'break' }

export type Block =
  | TextBlock | HeadingBlock | InstructionsBlock | QuestionBlock | AnswerLinesBlock | AnswerBoxBlock | TableBlock | ImageBlock
  | DrawingBlock | ScoreBoxBlock | SignatureBlock | DividerBlock | PageBreakBlock
export type BlockType = Block['type']

export interface WrittenDoc {
  schema: typeof WRITTEN_SCHEMA
  /** 'exam' prints the questions with their answer space; 'answer' prints the answer spaces only */
  kind: DocKind
  title: string
  page: PageSetup
  /** number of the first automatically numbered question */
  startNumber: number
  blocks: Block[]
}

export const PAPER_MM: Record<PaperSize, { w: number; h: number }> = { a4: { w: 210, h: 297 }, a5: { w: 148, h: 210 } }
export const MIN_MARGIN = 10
export const MAX_BLOCKS = 300
export const MAX_QUESTIONS = 100
export const BLOCK_TYPES: BlockType[] = ['text', 'heading', 'instructions', 'question', 'lines', 'box', 'table', 'image', 'map', 'drawing', 'score', 'signature', 'divider', 'break']

export const BLOCK_LABELS: Record<BlockType, string> = {
  text: 'ข้อความ', heading: 'หัวข้อ', instructions: 'คำชี้แจง', question: 'คำถาม', lines: 'เส้นบรรทัดคำตอบ', box: 'กรอบคำตอบ', table: 'ตาราง',
  image: 'รูปภาพ', map: 'แผนที่', drawing: 'พื้นที่วาดภาพ', score: 'ช่องคะแนน', signature: 'ลายมือชื่อ', divider: 'เส้นคั่น', break: 'ขึ้นหน้าใหม่',
}

export function pageSize(p: Pick<PageSetup, 'size' | 'orientation'>): { w: number; h: number } {
  const s = PAPER_MM[p.size]
  return p.orientation === 'portrait' ? { w: s.w, h: s.h } : { w: s.h, h: s.w }
}

let seq = 0
/** ids only need to be unique inside one document */
export function newId(prefix = 'b'): string {
  seq += 1
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '').slice(0, 12) : `${Date.now().toString(36)}${seq.toString(36)}`
  return `${prefix}_${rnd}`
}

const style = (over: Partial<Styled> = {}): Styled => ({ size: 0, bold: false, italic: false, underline: false, align: 'left', lineHeight: 1.45, color: '#000000', font: null, pad: 0, border: false, ...over })

export function newBlock(type: BlockType): Block {
  const base = { id: newId(), x: 0, w: 0, gap: 3 }
  switch (type) {
    case 'text': return { ...base, type, ...style(), text: 'พิมพ์ข้อความที่นี่', paraGap: 1.5 }
    case 'heading': return { ...base, type, text: 'หัวข้อ', level: 2, align: 'left', gap: 4 }
    case 'instructions': return { ...base, type, title: 'คำชี้แจง', text: 'ให้นักเรียนเขียนคำตอบลงในพื้นที่ที่กำหนดให้ ด้วยปากกาสีน้ำเงินหรือสีดำ' }
    case 'question': return { ...base, type, qid: newId('q'), number: null, text: 'พิมพ์โจทย์ที่นี่', note: '', score: null, subs: [], answer: 'lines', answerHeight: 40, lineGap: 8, scoreCell: true, rubric: '', gap: 5 }
    case 'lines': return { ...base, type, lines: 6, lineGap: 8 }
    case 'box': return { ...base, type, h: 40, label: '' }
    case 'table': return { ...base, type, rows: 3, cols: 3, cells: Array.from({ length: 3 }, () => ['', '', '']), headerRow: true, rowHeight: 8 }
    case 'image': return { ...base, type, path: '', h: 50, caption: '', align: 'center', ratio: 1.5, w: 80 }
    case 'map': return { ...base, type, path: '', h: 70, caption: 'แผนที่ประกอบคำถาม', align: 'center', ratio: 1.4, w: 110 }
    case 'drawing': return { ...base, type, h: 60, grid: false, label: 'พื้นที่วาดภาพ' }
    case 'score': return { ...base, type, label: 'สำหรับครูผู้ตรวจ' }
    case 'signature': return { ...base, type, label: 'ผู้ตรวจ', align: 'right', gap: 8 }
    case 'divider': return { ...base, type, thickness: 0.3, dashed: false }
    case 'break': return { ...base, type, gap: 0 }
  }
}

export function defaultPage(): PageSetup {
  return { size: 'a4', orientation: 'portrait', margin: { top: 15, right: 15, bottom: 15, left: 15 }, header: '', footer: '', pageNumbers: true, studentStrip: true, qr: true, font: 'sarabun', fontSize: 14 }
}

export interface WrittenFacts { title: string; subject: string; term: string; questionCount: number; maxScore: number; questionScores: number[] | null }

/** a starting document for an exam: heading, instructions, one question per configured question, score box */
export function starterDoc(kind: DocKind, facts: WrittenFacts | null): WrittenDoc {
  const blocks: Block[] = []
  const h = newBlock('heading') as HeadingBlock
  h.text = facts ? facts.title : kind === 'exam' ? 'ข้อสอบอัตนัย' : 'กระดาษคำตอบอัตนัย'
  h.level = 1
  h.align = 'center'
  blocks.push(h)
  if (facts) {
    const t = newBlock('text') as TextBlock
    t.text = [facts.subject, facts.term].filter(Boolean).join(' · ')
    t.align = 'center'
    t.gap = 1
    blocks.push(t)
  }
  blocks.push(newBlock('instructions'))
  const n = facts ? facts.questionCount : 2
  for (let i = 0; i < n; i++) {
    const q = newBlock('question') as QuestionBlock
    q.text = `โจทย์ข้อที่ ${i + 1}`
    q.score = facts ? (facts.questionScores?.[i] ?? Math.round((facts.maxScore / facts.questionCount) * 100) / 100) : null
    blocks.push(q)
  }
  blocks.push(newBlock('score'))
  return { schema: WRITTEN_SCHEMA, kind, title: facts ? facts.title : 'เอกสารใหม่', page: defaultPage(), startNumber: 1, blocks }
}

// ── reading untrusted JSON ───────────────────────────────────────────
const num = (v: unknown, d: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)
/** control characters other than tab, line feed and carriage return are dropped */
const clean = (t: string) => [...t].filter((ch) => { const c = ch.charCodeAt(0); return c > 31 || c === 9 || c === 10 || c === 13 }).join('')
const str = (v: unknown, d = '', max = 4000) => (typeof v === 'string' ? clean(v).slice(0, max) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const pick = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
const ALIGN = ['left', 'center', 'right'] as const
const color = (v: unknown) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '#000000')
const idOf = (v: unknown, prefix: string) => (typeof v === 'string' && /^[a-z]_[A-Za-z0-9]{4,40}$/.test(v) ? v : newId(prefix))
/** storage paths are "<owner uuid>/<doc uuid>/<file>.png|jpg" — anything else is dropped */
export const isAssetPath = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg)$/.test(v)

type Raw = Record<string, unknown>

function readBlock(r: Raw): Block | null {
  const type = pick(r.type, BLOCK_TYPES, 'text')
  if (!BLOCK_TYPES.includes(r.type as BlockType)) return null
  const d = newBlock(type)
  const base = { id: idOf(r.id, 'b'), x: num(r.x, 0, 0, 280), w: num(r.w, d.w, 0, 290), gap: num(r.gap, d.gap, 0, 60) }
  switch (d.type) {
    case 'text': return { ...base, type: 'text', text: str(r.text), paraGap: num(r.paraGap, 1.5, 0, 20), size: num(r.size, 0, 0, 48), bold: bool(r.bold, false), italic: bool(r.italic, false), underline: bool(r.underline, false), align: pick(r.align, ALIGN, 'left'), lineHeight: num(r.lineHeight, 1.45, 1, 3), color: color(r.color), font: r.font === 'sarabun' || r.font === 'noto' ? r.font : null, pad: num(r.pad, 0, 0, 20), border: bool(r.border, false) }
    case 'heading': return { ...base, type: 'heading', text: str(r.text, '', 300), level: pick(r.level as never, [1, 2, 3] as never, 2 as never), align: pick(r.align, ALIGN, 'left') }
    case 'instructions': return { ...base, type: 'instructions', title: str(r.title, 'คำชี้แจง', 80), text: str(r.text) }
    case 'question': {
      const subs = Array.isArray(r.subs) ? r.subs.slice(0, 10).map((s) => { const o = (s ?? {}) as Raw; return { id: idOf(o.id, 's'), text: str(o.text, '', 1000), score: o.score === null || o.score === undefined ? null : num(o.score, 0, 0, 1000) } }) : []
      return { ...base, type: 'question', qid: idOf(r.qid, 'q'), number: r.number === null || r.number === undefined ? null : Math.round(num(r.number, 1, 1, 999)), text: str(r.text), note: str(r.note, '', 600), score: r.score === null || r.score === undefined ? null : num(r.score, 0, 0, 1000), subs, answer: pick(r.answer, ['lines', 'box', 'none'] as const, 'lines'), answerHeight: num(r.answerHeight, 40, 0, 270), lineGap: num(r.lineGap, 8, 5, 20), scoreCell: bool(r.scoreCell, true), rubric: str(r.rubric, '', 2000) }
    }
    case 'lines': return { ...base, type: 'lines', lines: Math.round(num(r.lines, 6, 1, 60)), lineGap: num(r.lineGap, 8, 5, 20) }
    case 'box': return { ...base, type: 'box', h: num(r.h, 40, 8, 270), label: str(r.label, '', 120) }
    case 'table': {
      const rows = Math.round(num(r.rows, 3, 1, 30))
      const cols = Math.round(num(r.cols, 3, 1, 8))
      const src = Array.isArray(r.cells) ? r.cells : []
      const cells = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => str((Array.isArray(src[i]) ? (src[i] as unknown[])[j] : ''), '', 400)))
      return { ...base, type: 'table', rows, cols, cells, headerRow: bool(r.headerRow, true), rowHeight: num(r.rowHeight, 8, 5, 60) }
    }
    case 'image': case 'map': return { ...base, type: d.type, path: isAssetPath(r.path) ? r.path : '', h: num(r.h, 50, 10, 270), caption: str(r.caption, '', 200), align: pick(r.align, ALIGN, 'center'), ratio: num(r.ratio, 1.5, 0.1, 10) }
    case 'drawing': return { ...base, type: 'drawing', h: num(r.h, 60, 10, 270), grid: bool(r.grid, false), label: str(r.label, '', 120) }
    case 'score': return { ...base, type: 'score', label: str(r.label, '', 120) }
    case 'signature': return { ...base, type: 'signature', label: str(r.label, 'ผู้ตรวจ', 80), align: pick(r.align, ALIGN, 'right') }
    case 'divider': return { ...base, type: 'divider', thickness: num(r.thickness, 0.3, 0.1, 2), dashed: bool(r.dashed, false) }
    case 'break': return { ...base, type: 'break' }
  }
}

/** turns stored or pasted JSON into a valid document; unknown blocks and fields are dropped */
export function normalizeDoc(input: unknown): WrittenDoc {
  const r = (input && typeof input === 'object' ? input : {}) as Raw
  const p = (r.page && typeof r.page === 'object' ? r.page : {}) as Raw
  const m = (p.margin && typeof p.margin === 'object' ? p.margin : {}) as Raw
  const d = defaultPage()
  const page: PageSetup = {
    size: pick(p.size, ['a4', 'a5'] as const, 'a4'), orientation: pick(p.orientation, ['portrait', 'landscape'] as const, 'portrait'),
    margin: { top: num(m.top, 15, MIN_MARGIN, 40), right: num(m.right, 15, MIN_MARGIN, 40), bottom: num(m.bottom, 15, MIN_MARGIN, 40), left: num(m.left, 15, MIN_MARGIN, 40) },
    header: str(p.header, '', 200), footer: str(p.footer, '', 200), pageNumbers: bool(p.pageNumbers, d.pageNumbers), studentStrip: bool(p.studentStrip, d.studentStrip), qr: bool(p.qr, d.qr),
    font: pick(p.font, ['sarabun', 'noto'] as const, 'sarabun'), fontSize: num(p.fontSize, 14, 9, 22),
  }
  const seen = new Set<string>()
  const blocks: Block[] = []
  for (const raw of Array.isArray(r.blocks) ? r.blocks.slice(0, MAX_BLOCKS) : []) {
    const b = raw && typeof raw === 'object' ? readBlock(raw as Raw) : null
    if (!b) continue
    if (seen.has(b.id)) b.id = newId()
    seen.add(b.id)
    if (b.type === 'question') { if (seen.has(b.qid)) b.qid = newId('q'); seen.add(b.qid) }
    blocks.push(b)
  }
  return { schema: WRITTEN_SCHEMA, kind: pick(r.kind, ['exam', 'answer'] as const, 'exam'), title: str(r.title, 'เอกสารใหม่', 160) || 'เอกสารใหม่', page, startNumber: Math.round(num(r.startNumber, 1, 1, 900)), blocks }
}

/** fixed key order, so equal documents give equal text (used for checksums and "unsaved" checks) */
export const serializeDoc = (doc: WrittenDoc) => JSON.stringify(normalizeDoc(doc))

// ── questions, numbering, scores ─────────────────────────────────────
export interface NumberedQuestion { qid: string; blockId: string; number: number; score: number | null; subs: { id: string; label: string; score: number | null }[] }

export function numberQuestions(doc: WrittenDoc): NumberedQuestion[] {
  let next = doc.startNumber
  const out: NumberedQuestion[] = []
  for (const b of doc.blocks) {
    if (b.type !== 'question') continue
    const number = b.number ?? next
    next = number + 1
    out.push({ qid: b.qid, blockId: b.id, number, score: b.score, subs: b.subs.map((s, i) => ({ id: s.id, label: `${number}.${i + 1}`, score: s.score })) })
  }
  return out
}

export const totalScore = (doc: WrittenDoc) => Math.round(numberQuestions(doc).reduce((n, q) => n + (q.score ?? 0), 0) * 100) / 100

export interface DocProblem { level: 'error' | 'warning'; message: string; blockId?: string }
const same = (a: number, b: number) => Math.abs(a - b) < 0.005
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

/** numbering and marks, against the exam's written part when the document belongs to an exam */
export function checkQuestions(doc: WrittenDoc, facts: Pick<WrittenFacts, 'questionCount' | 'maxScore' | 'questionScores'> | null): DocProblem[] {
  const out: DocProblem[] = []
  const qs = numberQuestions(doc)
  if (qs.length === 0) { out.push({ level: facts ? 'error' : 'warning', message: 'เอกสารนี้ยังไม่มีคำถาม' }); return out }
  if (qs.length > MAX_QUESTIONS) out.push({ level: 'error', message: `คำถามมากเกินไป (สูงสุด ${MAX_QUESTIONS} ข้อ)` })
  const seen = new Map<number, number>()
  qs.forEach((q, i) => {
    seen.set(q.number, (seen.get(q.number) ?? 0) + 1)
    if (i > 0 && q.number <= qs[i - 1].number && seen.get(q.number) === 1) out.push({ level: 'error', message: `เลขข้อไม่เรียงลำดับ: ข้อ ${q.number} อยู่หลังข้อ ${qs[i - 1].number}`, blockId: q.blockId })
    if (q.score === null || q.score <= 0) out.push({ level: 'error', message: `ข้อ ${q.number} ยังไม่ได้กำหนดคะแนน`, blockId: q.blockId })
    const scored = q.subs.filter((s) => s.score !== null)
    if (scored.length > 0 && q.score !== null) {
      if (scored.length !== q.subs.length) out.push({ level: 'error', message: `ข้อ ${q.number} มีข้อย่อยที่ยังไม่ได้กำหนดคะแนน`, blockId: q.blockId })
      else if (!same(scored.reduce((n, s) => n + (s.score ?? 0), 0), q.score)) out.push({ level: 'error', message: `ข้อ ${q.number}: คะแนนข้อย่อยรวมได้ ${fmt(scored.reduce((n, s) => n + (s.score ?? 0), 0))} ไม่เท่ากับคะแนนของข้อ (${fmt(q.score)})`, blockId: q.blockId })
    }
  })
  for (const [n, count] of seen) if (count > 1) out.push({ level: 'error', message: `เลขข้อ ${n} ซ้ำกัน ${count} ข้อ` })
  if (facts) {
    if (qs.length !== facts.questionCount) out.push({ level: 'error', message: `รายการสอบกำหนดข้อเขียน ${facts.questionCount} ข้อ แต่เอกสารมี ${qs.length} ข้อ` })
    const total = totalScore(doc)
    if (!same(total, facts.maxScore)) out.push({ level: 'error', message: `คะแนนรวมของเอกสาร ${fmt(total)} คะแนน ไม่เท่ากับคะแนนเต็มอัตนัยของรายการสอบ (${fmt(facts.maxScore)} คะแนน)` })
    if (facts.questionScores && qs.length === facts.questionCount) {
      qs.forEach((q, i) => { if (q.score !== null && !same(q.score, facts.questionScores![i])) out.push({ level: 'error', message: `ข้อ ${q.number}: คะแนน ${fmt(q.score)} ไม่ตรงกับที่รายการสอบกำหนด (${fmt(facts.questionScores![i])})`, blockId: q.blockId }) })
    }
  }
  return out
}

// ── editing operations (pure; the editor keeps the history) ──────────
export const findBlock = (doc: WrittenDoc, id: string) => doc.blocks.find((b) => b.id === id) ?? null
export const updateBlock = (doc: WrittenDoc, id: string, patch: Partial<Block>): WrittenDoc => ({ ...doc, blocks: doc.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)) })
export const removeBlocks = (doc: WrittenDoc, ids: string[]): WrittenDoc => ({ ...doc, blocks: doc.blocks.filter((b) => !ids.includes(b.id)) })
export function insertBlock(doc: WrittenDoc, block: Block, index: number): WrittenDoc {
  if (doc.blocks.length >= MAX_BLOCKS) return doc
  const at = Math.min(doc.blocks.length, Math.max(0, index))
  return { ...doc, blocks: [...doc.blocks.slice(0, at), block, ...doc.blocks.slice(at)] }
}
/** moves the blocks (kept in their order) so that they start at `index` of the remaining list */
export function moveBlocks(doc: WrittenDoc, ids: string[], index: number): WrittenDoc {
  const moving = doc.blocks.filter((b) => ids.includes(b.id))
  if (moving.length === 0) return doc
  const before = doc.blocks.slice(0, Math.max(0, index)).filter((b) => !ids.includes(b.id)).length
  const rest = doc.blocks.filter((b) => !ids.includes(b.id))
  return { ...doc, blocks: [...rest.slice(0, before), ...moving, ...rest.slice(before)] }
}
/** copies get new ids — and a copied question is a new question (new qid) */
export function duplicateBlocks(doc: WrittenDoc, ids: string[]): { doc: WrittenDoc; newIds: string[] } {
  const newIds: string[] = []
  const blocks: Block[] = []
  for (const b of doc.blocks) {
    blocks.push(b)
    if (!ids.includes(b.id) || blocks.length + (doc.blocks.length - blocks.length) >= MAX_BLOCKS) continue
    const copy = JSON.parse(JSON.stringify(b)) as Block
    copy.id = newId()
    if (copy.type === 'question') { copy.qid = newId('q'); copy.number = null; copy.subs = copy.subs.map((s) => ({ ...s, id: newId('s') })) }
    newIds.push(copy.id)
    blocks.push(copy)
  }
  return { doc: { ...doc, blocks }, newIds }
}
/** a whole-document copy for "ทำสำเนา" and templates: same content, every identity new */
export function cloneDoc(doc: WrittenDoc): WrittenDoc {
  const d = JSON.parse(JSON.stringify(doc)) as WrittenDoc
  d.blocks.forEach((b) => { b.id = newId(); if (b.type === 'question') { b.qid = newId('q'); b.subs.forEach((s) => { s.id = newId('s') }) } })
  return d
}

/** what the grading phase needs from a published version, independent of layout */
export interface QuestionMapEntry { qid: string; number: number; maxScore: number; subs: { id: string; label: string; maxScore: number | null }[] }
export const questionMap = (doc: WrittenDoc): QuestionMapEntry[] => numberQuestions(doc).map((q) => ({ qid: q.qid, number: q.number, maxScore: q.score ?? 0, subs: q.subs.map((s) => ({ id: s.id, label: s.label, maxScore: s.score })) }))
