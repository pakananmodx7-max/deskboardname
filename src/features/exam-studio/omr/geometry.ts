import { CHOICE_LETTERS, type ChoiceStyle } from '../model'
import { round3, SHEET_H, SHEET_W } from './units'

/**
 * Shared template geometry of the objective (OMR) answer sheet.
 *
 * This file is the ONLY place where the position of a registration mark, the QR code or an answer
 * bubble is decided. The PDF generator draws from the object built here and the reader (Phase 11.5)
 * will look at the same object — neither keeps its own copy of any coordinate.
 *
 * A saved template version stores the serialised geometry and its checksum, so paper that was
 * printed from version N is always read with version N's positions, even after this code changes.
 *
 * Coordinates: millimetres, origin at the top-left corner of ONE answer sheet (210 × 148).
 */

export const GEOMETRY_SCHEMA = 'classn-omr/1'

/** what the teacher may change. Positions are never typed in; they follow from these. */
export interface OmrLayoutInput {
  questionCount: number
  choiceCount: number
  choiceStyle: ChoiceStyle
  /** exam sets (A–D). Two or more adds a row of set bubbles. */
  setLabels: string[]
  /** 'auto' or a fixed number of columns */
  columns: 'auto' | number
}

export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
/** one answer bubble: question (1-based), choice (0-based), centre in mm */
export interface Bubble { q: number; c: number; x: number; y: number }
export interface QuestionLabel { q: number; /** right edge of the number */ xRight: number; y: number }
export interface ColumnHead { /** centres of the choice letters above a column */ xs: number[]; y: number }

export interface GeometryPage {
  page: number
  firstQuestion: number
  lastQuestion: number
  columns: number
  rows: number
  rowPitch: number
  heads: ColumnHead[]
  labels: QuestionLabel[]
  bubbles: Bubble[]
}

export interface SheetGeometry {
  schema: typeof GEOMETRY_SCHEMA
  unit: 'mm'
  origin: 'top-left'
  sheet: { width: number; height: number }
  /** printers cannot print to the edge: nothing is placed closer than this */
  printMargin: number
  marks: {
    /** side of the square corner marks */
    size: number
    /** centres */
    tl: Point; tr: Point; bl: Point; br: Point
    /** extra bar next to the top-left mark: tells which way is up */
    orientation: Rect
    /** ink-free distance kept around every mark */
    quiet: number
  }
  qr: { /** top-left of the module area */ x: number; y: number; size: number; modules: number; quiet: number }
  bubbleRadius: number
  questionCount: number
  choiceCount: number
  choiceLabels: string[]
  /** set (variant) bubbles, or null when the exam has a single set */
  variant: null | { labels: string[]; bubbles: { label: string; x: number; y: number }[] }
  pages: GeometryPage[]
}

// ---- fixed parts of every sheet -------------------------------------------------------------

export const PRINT_MARGIN = 6
export const MARK_SIZE = 5
export const MARK_QUIET = 2
const MARK_C = PRINT_MARGIN + MARK_SIZE / 2 // 8.5
export const QR_MODULES = 25 // QR version 2
export const QR_MODULE_MM = 0.8
export const QR_SIZE = QR_MODULES * QR_MODULE_MM // 20
export const QR_QUIET = 4 * QR_MODULE_MM // 3.2, the four-module quiet zone of the QR standard
/** smallest module that is still safe to print and photograph */
export const QR_MIN_MODULE_MM = 0.6

export const BUBBLE_R = 2.2
/** centre-to-centre distances. The minimums keep at least 1 mm of paper between two bubbles. */
export const ROW_PITCH = 6.5
export const MIN_ROW_PITCH = 5.4
export const CHOICE_PITCH = 6.4
export const LABEL_W = 8
export const MIN_COL_GAP = 4
export const MAX_COL_GAP = 14
export const MAX_COLUMNS = 6
export const MAX_PAGES = 4

/** the area the answer grid may use */
export const GRID = { left: 12, right: 198, headY: 46, firstRowY: 51, lastRowY: SHEET_H - PRINT_MARGIN - MARK_SIZE - MARK_QUIET - BUBBLE_R } // lastRowY = 132.8
/** set bubbles sit on this line of the header */
export const VARIANT = { y: 38.5, firstX: 40, pitch: 7 }
/** where the header text may go (the renderer keeps to these boxes) */
export const HEADER = {
  text: { x: 23, y: 6, w: 145, h: 17 } as Rect,
  student: { x: 14, y: 24, w: 154, h: 9.5 } as Rect,
  band: { x: 14, y: 35, w: 154, h: 7 } as Rect,
  codeText: { x: 170.6, y: 33.2, w: 26.4, h: 2.6 } as Rect,
}

const blockWidth = (choices: number) => LABEL_W + 2 * BUBBLE_R + (choices - 1) * CHOICE_PITCH
export const maxColumnsFor = (choices: number) => Math.min(MAX_COLUMNS, Math.floor((GRID.right - GRID.left + MIN_COL_GAP) / (blockWidth(choices) + MIN_COL_GAP)))
export const MAX_ROWS = Math.floor((GRID.lastRowY - GRID.firstRowY) / MIN_ROW_PITCH) + 1 // 16
export const COMFORT_ROWS = Math.floor((GRID.lastRowY - GRID.firstRowY) / ROW_PITCH) + 1 // 13
/** how many questions one sheet holds without shrinking a bubble */
export const capacityFor = (choices: number) => maxColumnsFor(choices) * MAX_ROWS

export interface LayoutPlan { pages: number; perPage: number; columns: number; rows: number; minColumns: number; maxColumns: number }

/** how the questions are split into pages, columns and rows. Throws nothing; see checkLayoutInput. */
export function planLayout(input: OmrLayoutInput): LayoutPlan {
  const maxColumns = maxColumnsFor(input.choiceCount)
  const cap = maxColumns * MAX_ROWS
  const pages = Math.max(1, Math.ceil(input.questionCount / cap))
  const perPage = Math.ceil(input.questionCount / pages)
  const minColumns = Math.max(1, Math.ceil(perPage / MAX_ROWS))
  const auto = Math.min(maxColumns, Math.max(minColumns, Math.ceil(perPage / COMFORT_ROWS), perPage > 10 ? 2 : 1))
  const columns = input.columns === 'auto' ? auto : Math.min(maxColumns, Math.max(minColumns, Math.round(input.columns)))
  return { pages, perPage, columns, rows: Math.ceil(perPage / columns), minColumns, maxColumns }
}

export interface LayoutIssue { level: 'error' | 'warning'; message: string }

/** problems with the teacher's choices, in plain Thai */
export function checkLayoutInput(input: OmrLayoutInput): LayoutIssue[] {
  const out: LayoutIssue[] = []
  if (!Number.isInteger(input.questionCount) || input.questionCount < 1) out.push({ level: 'error', message: 'จำนวนข้อต้องเป็นจำนวนเต็มตั้งแต่ 1 ข้อขึ้นไป' })
  if (!Number.isInteger(input.choiceCount) || input.choiceCount < 2 || input.choiceCount > 5) out.push({ level: 'error', message: 'จำนวนตัวเลือกต้องอยู่ระหว่าง 2–5 ตัวเลือก' })
  if (input.setLabels.length > 4 || input.setLabels.some((s) => !['A', 'B', 'C', 'D'].includes(s)) || new Set(input.setLabels).size !== input.setLabels.length) out.push({ level: 'error', message: 'ชุดข้อสอบต้องเป็น A–D และไม่ซ้ำกัน' })
  if (out.length) return out
  const plan = planLayout(input)
  if (plan.pages > MAX_PAGES) {
    out.push({ level: 'error', message: `${input.questionCount} ข้อ (${input.choiceCount} ตัวเลือก) ต้องใช้กระดาษคำตอบเกิน ${MAX_PAGES} หน้าต่อคน ระบบไม่ย่อวงคำตอบให้เล็กลง กรุณาแบ่งเป็นหลายรายการสอบ` })
  } else if (plan.pages > 1) {
    out.push({ level: 'warning', message: `ครึ่ง A4 หนึ่งหน้ารองรับได้สูงสุด ${capacityFor(input.choiceCount)} ข้อสำหรับ ${input.choiceCount} ตัวเลือก โดยไม่ย่อวงคำตอบ จึงแบ่งเป็น ${plan.pages} หน้าต่อคน (หน้าละไม่เกิน ${plan.perPage} ข้อ) แต่ละหน้ามี QR ของตัวเอง` })
  }
  if (input.columns !== 'auto' && (input.columns < plan.minColumns || input.columns > plan.maxColumns)) {
    out.push({ level: 'warning', message: `จำนวนคอลัมน์ที่ใช้ได้สำหรับแบบนี้คือ ${plan.minColumns}–${plan.maxColumns} คอลัมน์ ระบบปรับเป็น ${plan.columns} คอลัมน์` })
  }
  return out
}

/** builds the geometry. Call checkLayoutInput first; this assumes the input has no error. */
export function buildGeometry(input: OmrLayoutInput): SheetGeometry {
  const plan = planLayout(input)
  const choices = input.choiceCount
  const block = blockWidth(choices)
  const width = GRID.right - GRID.left
  const gap = plan.columns > 1 ? Math.min(MAX_COL_GAP, (width - plan.columns * block) / (plan.columns - 1)) : 0
  const total = plan.columns * block + (plan.columns - 1) * gap
  const startX = GRID.left + (width - total) / 2
  const pages: GeometryPage[] = []
  let q = 1
  for (let p = 1; p <= plan.pages; p++) {
    const count = Math.min(plan.perPage, input.questionCount - q + 1)
    const rows = Math.ceil(count / plan.columns)
    const rowPitch = rows > 1 ? Math.min(ROW_PITCH, (GRID.lastRowY - GRID.firstRowY) / (rows - 1)) : ROW_PITCH
    const page: GeometryPage = { page: p, firstQuestion: q, lastQuestion: q + count - 1, columns: plan.columns, rows, rowPitch: round3(rowPitch), heads: [], labels: [], bubbles: [] }
    for (let col = 0; col < plan.columns; col++) {
      const x0 = startX + col * (block + gap)
      const xs = Array.from({ length: choices }, (_, c) => round3(x0 + LABEL_W + BUBBLE_R + c * CHOICE_PITCH))
      const inColumn = Math.min(rows, count - col * rows)
      if (inColumn <= 0) break
      page.heads.push({ xs, y: GRID.headY })
      for (let r = 0; r < inColumn; r++) {
        const y = round3(GRID.firstRowY + r * rowPitch)
        page.labels.push({ q, xRight: round3(x0 + LABEL_W - 1.6), y })
        for (let c = 0; c < choices; c++) page.bubbles.push({ q, c, x: xs[c], y })
        q++
      }
    }
    pages.push(page)
  }
  return {
    schema: GEOMETRY_SCHEMA,
    unit: 'mm',
    origin: 'top-left',
    sheet: { width: SHEET_W, height: SHEET_H },
    printMargin: PRINT_MARGIN,
    marks: {
      size: MARK_SIZE,
      tl: { x: MARK_C, y: MARK_C },
      tr: { x: SHEET_W - MARK_C, y: MARK_C },
      bl: { x: MARK_C, y: SHEET_H - MARK_C },
      br: { x: SHEET_W - MARK_C, y: SHEET_H - MARK_C },
      orientation: { x: 14, y: PRINT_MARGIN, w: 6, h: 2.5 },
      quiet: MARK_QUIET,
    },
    qr: { x: round3(SHEET_W - PRINT_MARGIN - MARK_SIZE - MARK_QUIET - QR_QUIET - QR_SIZE), y: round3(PRINT_MARGIN + QR_QUIET), size: QR_SIZE, modules: QR_MODULES, quiet: QR_QUIET },
    bubbleRadius: BUBBLE_R,
    questionCount: input.questionCount,
    choiceCount: choices,
    choiceLabels: CHOICE_LETTERS[input.choiceStyle].slice(0, choices),
    variant: input.setLabels.length > 1
      ? { labels: [...input.setLabels], bubbles: input.setLabels.map((label, i) => ({ label, x: round3(VARIANT.firstX + i * VARIANT.pitch), y: VARIANT.y })) }
      : null,
    pages,
  }
}

// ---- checks on a finished geometry ----------------------------------------------------------

const markRects = (g: SheetGeometry): Rect[] => {
  const h = g.marks.size / 2
  return [...[g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br].map((c) => ({ x: c.x - h, y: c.y - h, w: g.marks.size, h: g.marks.size })), g.marks.orientation]
}
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })
const circleHitsRect = (cx: number, cy: number, radius: number, r: Rect) => {
  const nx = Math.max(r.x, Math.min(cx, r.x + r.w))
  const ny = Math.max(r.y, Math.min(cy, r.y + r.h))
  return (cx - nx) ** 2 + (cy - ny) ** 2 < radius ** 2
}
const rectsOverlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const inside = (r: Rect, outer: Rect) => r.x >= outer.x - 1e-9 && r.y >= outer.y - 1e-9 && r.x + r.w <= outer.x + outer.w + 1e-9 && r.y + r.h <= outer.y + outer.h + 1e-9

/** space kept for a question number (two or three digits) left of its first bubble */
export const labelBox = (l: QuestionLabel): Rect => ({ x: l.xRight - (LABEL_W - 2), y: l.y - 1.6, w: LABEL_W - 2, h: 3.2 })
export const qrQuietRect = (g: SheetGeometry): Rect => grow({ x: g.qr.x, y: g.qr.y, w: g.qr.size, h: g.qr.size }, g.qr.quiet)

/**
 * Checks the measurements that matter for printing and reading. An empty list means the sheet may
 * be exported. These are checked on the numbers the PDF is drawn from, not on a screen preview.
 */
export function checkGeometry(g: SheetGeometry): string[] {
  const out: string[] = []
  const printable: Rect = { x: g.printMargin, y: g.printMargin, w: g.sheet.width - 2 * g.printMargin, h: g.sheet.height - 2 * g.printMargin }
  const marks = markRects(g)
  if (marks.some((m) => !inside(m, printable))) out.push('เครื่องหมายมุมกระดาษอยู่นอกพื้นที่ที่เครื่องพิมพ์พิมพ์ได้')
  for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) if (rectsOverlap(grow(marks[i], g.marks.quiet / 2), grow(marks[j], g.marks.quiet / 2))) out.push('เครื่องหมายมุมกระดาษอยู่ชิดกันเกินไป')
  const qrQuiet = qrQuietRect(g)
  if (g.qr.size / g.qr.modules < QR_MIN_MODULE_MM - 1e-9) out.push('QR มีขนาดเล็กเกินไป')
  if (!inside(qrQuiet, { x: 0, y: g.printMargin, w: g.sheet.width, h: g.sheet.height })) out.push('QR อยู่นอกหน้ากระดาษ')
  if (marks.some((m) => rectsOverlap(m, qrQuiet))) out.push('เครื่องหมายมุมกระดาษล้ำเข้าไปในพื้นที่ว่างรอบ QR')
  const guarded = marks.map((m) => grow(m, g.marks.quiet))
  const all: { x: number; y: number; name: string }[] = []
  let expected = 0
  let nextQuestion = 1
  for (const page of g.pages) {
    if (page.firstQuestion !== nextQuestion) out.push(`หน้า ${page.page}: เลขข้อไม่ต่อเนื่อง`)
    nextQuestion = page.lastQuestion + 1
    expected += (page.lastQuestion - page.firstQuestion + 1) * g.choiceCount
    const here = [...page.bubbles.map((b) => ({ x: b.x, y: b.y, name: `ข้อ ${b.q}` })), ...(g.variant?.bubbles ?? []).map((b) => ({ x: b.x, y: b.y, name: `ชุด ${b.label}` }))]
    for (const b of here) {
      if (!inside({ x: b.x - g.bubbleRadius, y: b.y - g.bubbleRadius, w: 2 * g.bubbleRadius, h: 2 * g.bubbleRadius }, printable)) out.push(`${b.name}: วงคำตอบล้นขอบกระดาษ`)
      if (guarded.some((m) => circleHitsRect(b.x, b.y, g.bubbleRadius, m))) out.push(`${b.name}: วงคำตอบอยู่ใกล้เครื่องหมายมุมกระดาษเกินไป`)
      if (circleHitsRect(b.x, b.y, g.bubbleRadius, qrQuiet)) out.push(`${b.name}: วงคำตอบล้ำพื้นที่ QR`)
    }
    for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      if (Math.hypot(here[i].x - here[j].x, here[i].y - here[j].y) < 2 * g.bubbleRadius + 1 - 1e-6) out.push(`${here[i].name} และ ${here[j].name}: วงคำตอบอยู่ชิดหรือทับกัน`)
    }
    for (const l of page.labels) {
      const box = labelBox(l)
      if (page.bubbles.some((b) => circleHitsRect(b.x, b.y, g.bubbleRadius + 0.3, box))) out.push(`ข้อ ${l.q}: เลขข้อทับวงคำตอบ`)
    }
    const seen = new Set(page.bubbles.map((b) => `${b.q}:${b.c}`))
    if (seen.size !== page.bubbles.length) out.push(`หน้า ${page.page}: มีวงคำตอบซ้ำ`)
    for (const b of page.bubbles) if (b.c < 0 || b.c >= g.choiceCount || b.q < page.firstQuestion || b.q > page.lastQuestion) out.push(`หน้า ${page.page}: ตำแหน่งตัวเลือกไม่ถูกต้อง`)
    all.push(...page.bubbles.map((b) => ({ x: b.x, y: b.y, name: '' })))
  }
  if (nextQuestion - 1 !== g.questionCount) out.push('จำนวนข้อบนกระดาษไม่ครบ')
  if (all.length !== expected || expected !== g.questionCount * g.choiceCount) out.push('จำนวนวงคำตอบไม่ตรงกับจำนวนข้อและตัวเลือก')
  if (g.choiceLabels.length !== g.choiceCount) out.push('จำนวนตัวอักษรตัวเลือกไม่ตรงกับจำนวนตัวเลือก')
  return [...new Set(out)]
}

// ---- serialising ----------------------------------------------------------------------------

/** the exact text that is stored and checksummed (key order is fixed by buildGeometry) */
export const serializeGeometry = (g: SheetGeometry): string => JSON.stringify(g)

export function parseGeometry(text: string): SheetGeometry {
  const g = JSON.parse(text) as SheetGeometry
  if (g?.schema !== GEOMETRY_SCHEMA || g.unit !== 'mm' || !Array.isArray(g.pages)) throw new Error('รูปแบบ Geometry ของแม่แบบไม่ถูกต้อง')
  return g
}

/** SHA-256 (hex) of the stored text — the database computes the same value with sha256() */
export async function geometryChecksum(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
