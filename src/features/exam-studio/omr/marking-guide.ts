import { GRID, HEADER, labelBox, qrQuietRect, type GeometryPage, type Rect, type SheetGeometry } from './geometry'

/**
 * The "ตัวอย่างการฝน" box: a small printed instruction showing one right and three wrong ways to
 * mark a bubble. It is NOT part of the answer grid — the reader never looks at it, and it never moves
 * or shrinks anything the reader does look at (bubbles, numbers, QR, corner marks). It is placed in
 * paper the grid leaves free, right of the answers first; when that space is narrow the box is made
 * smaller, and when no space is free the box is simply left out.
 *
 * Everything is in millimetres, origin at the top-left of one answer sheet (as in geometry.ts).
 */

export type GuideKind = 'correct' | 'half' | 'cross' | 'tick'
export interface GuideCircle { x: number; y: number; r: number; /** choice letter printed inside an empty sample bubble */ label: string | null; mark: GuideKind | null }
export interface GuideRow { kind: GuideKind; y: number; circles: GuideCircle[]; arrow: { tipX: number; tailX: number; y: number; head: number } | null; label: { x: number; y: number; text: string; bold: boolean; sizePt: number } }
/** full: four bubbles, an arrow and a word per row (as on the school's sample); compact: two bubbles; grid: 2 × 2 examples (under the answers) */
export type GuideLayout = 'full' | 'compact' | 'grid'
export interface MarkingGuide {
  layout: GuideLayout
  box: Rect
  scale: number
  radius: number
  title: { x: number; y: number; text: string; sizePt: number }
  rule: { x1: number; x2: number; y: number }
  rows: GuideRow[]
}

/** the instruction above the grid; the emphasised words are printed in bold */
export const GUIDE_EMPHASIS = 'เต็มวงและทึบ'
export const GUIDE_TITLE = 'ตัวอย่างการฝน'

/** the box at full size: 20 % of the sheet's width (18–22 % asked); never wider */
export const GUIDE_W = 42
const SIZES: Record<GuideLayout, { w: number; h: number; min: number }> = {
  full: { w: GUIDE_W, h: 28.6, min: 32 },
  compact: { w: 26.5, h: 28.6, min: 23 },
  grid: { w: 38, h: 17, min: 34 },
}
/** paper kept free between the box and anything the reader looks at */
export const GUIDE_CLEARANCE = 4
/** the box starts under the instruction band and the sheet code under the QR */
const GUIDE_TOP = 44
/** nothing of the box goes below this line (the bottom corner marks and the foot line are under it) */
const GUIDE_BOTTOM = 134

const ROWS: { kind: GuideKind; text: string }[] = [
  { kind: 'correct', text: 'ถูกวิธี' },
  { kind: 'half', text: 'ผิดวิธี' },
  { kind: 'cross', text: 'ผิดวิธี' },
  { kind: 'tick', text: 'ผิดวิธี' },
]

/** the area every printed part the reader uses takes on this page (bubbles, numbers, choice letters) */
export function gridExtent(g: SheetGeometry, gp: GeometryPage): { left: number; right: number; top: number; bottom: number } {
  const xs: number[] = []
  const ys: number[] = []
  for (const b of gp.bubbles) { xs.push(b.x - g.bubbleRadius, b.x + g.bubbleRadius); ys.push(b.y - g.bubbleRadius, b.y + g.bubbleRadius) }
  for (const l of gp.labels) { const r = labelBox(l); xs.push(r.x, r.x + r.w) }
  for (const h of gp.heads) for (const x of h.xs) { xs.push(x - 2, x + 2); ys.push(h.y - 2.5) }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}

/**
 * Where the box goes on this page of the sheet, or null when there is no free paper for it. Tried in
 * order: the full box right of the answers, then left of them; a narrower box right, then left; a
 * small 2 × 2 box under the answers (right-aligned). A box is made smaller (never below a readable
 * size) before the next place is tried; bubbles are never moved or shrunk for it.
 */
export function markingGuideFor(g: SheetGeometry, gp: GeometryPage): MarkingGuide | null {
  const grid = gridExtent(g, gp)
  const right = { from: grid.right + GUIDE_CLEARANCE, to: GRID.right }
  const left = { from: GRID.left, to: grid.left - GUIDE_CLEARANCE }
  for (const layout of ['full', 'compact'] as const) {
    for (const side of [right, left]) {
      const free = side.to - side.from
      const size = SIZES[layout]
      if (free < size.min) continue
      const w = Math.min(size.w, free)
      const guide = build(layout, side.from + (free - w) / 2, GUIDE_TOP, w / size.w, g.choiceLabels)
      if (fits(g, gp, guide.box)) return guide
    }
  }
  const size = SIZES.grid
  const top = grid.bottom + GUIDE_CLEARANCE
  if (GUIDE_BOTTOM - top >= size.h * (size.min / size.w)) {
    const k = Math.min(1, (GUIDE_BOTTOM - top) / size.h)
    for (const x of [GRID.right - size.w * k, (g.sheet.width - size.w * k) / 2]) {
      const guide = build('grid', x, top, k, g.choiceLabels)
      if (fits(g, gp, guide.box)) return guide
    }
  }
  return null
}

function build(layout: GuideLayout, bx: number, by: number, k: number, letters: string[]): MarkingGuide {
  const r = 1.6 * k
  const size = SIZES[layout]
  const w = size.w * k
  const rows = ROWS.map((row, i): GuideRow => {
    if (layout === 'grid') {
      // two columns of two: the example bubble with its word beside it
      const y = by + (10 + Math.floor(i / 2) * 4.9) * k
      const x0 = bx + (2.2 + (i % 2) * 18.6) * k
      return { kind: row.kind, y, circles: [{ x: x0 + 1.6 * k, y, r, label: null, mark: row.kind }], arrow: null, label: { x: x0 + 4.4 * k, y: y + 1.05 * k, text: row.text, bold: row.kind === 'correct', sizePt: 7.5 * k } }
    }
    const y = by + (9.8 + i * 5.2) * k
    const count = layout === 'full' ? 4 : 2
    const circles = Array.from({ length: count }, (_, c): GuideCircle => ({ x: bx + (3.6 + c * 4.1) * k, y, r, label: c < count - 1 ? letters[c] ?? null : null, mark: c === count - 1 ? row.kind : null }))
    const after = bx + (3.6 + (count - 1) * 4.1 + 1.6) * k
    const tip = after + 1.6 * k
    const tail = tip + (layout === 'full' ? 7.4 : 4.8) * k
    return { kind: row.kind, y, circles, arrow: { tipX: tip, tailX: tail, y, head: 1.3 * k }, label: { x: tail + 1.6 * k, y: y + 1.05 * k, text: row.text, bold: row.kind === 'correct', sizePt: 7.5 * k } }
  })
  return {
    layout,
    box: { x: bx, y: by, w, h: size.h * k },
    scale: k,
    radius: r,
    title: { x: bx + w / 2, y: by + 4.4 * k, text: GUIDE_TITLE, sizePt: 8 * k },
    rule: { x1: bx + 1.5 * k, x2: bx + w - 1.5 * k, y: by + 6.1 * k },
    rows,
  }
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by })

/** every keep-out area of the sheet; the box may touch none of them */
export function keepOut(g: SheetGeometry, gp: GeometryPage): { name: string; rect: Rect }[] {
  const h = g.marks.size / 2
  const out: { name: string; rect: Rect }[] = [
    ...[g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br].map((c, i) => ({ name: `mark-${i}`, rect: grow({ x: c.x - h, y: c.y - h, w: g.marks.size, h: g.marks.size }, g.marks.quiet + 1) })),
    { name: 'orientation', rect: grow(g.marks.orientation, g.marks.quiet) },
    { name: 'qr', rect: qrQuietRect(g) },
    { name: 'code', rect: HEADER.codeText },
    { name: 'header', rect: HEADER.text },
    { name: 'student', rect: HEADER.student },
    { name: 'band', rect: HEADER.band },
    // the foot line between the bottom marks
    { name: 'foot', rect: { x: 0, y: g.sheet.height - 10, w: g.sheet.width, h: 10 } },
    ...gp.bubbles.map((b) => ({ name: `q${b.q}c${b.c}`, rect: grow({ x: b.x - g.bubbleRadius, y: b.y - g.bubbleRadius, w: 2 * g.bubbleRadius, h: 2 * g.bubbleRadius }, GUIDE_CLEARANCE - 0.5) })),
    ...gp.labels.map((l) => ({ name: `label${l.q}`, rect: grow(labelBox(l), 1) })),
    ...gp.heads.flatMap((hd, i) => hd.xs.map((x, c) => ({ name: `head${i}-${c}`, rect: { x: x - 2, y: hd.y - 3, w: 4, h: 4 } }))),
    ...(g.variant?.bubbles ?? []).map((b) => ({ name: `set-${b.label}`, rect: grow({ x: b.x - g.bubbleRadius, y: b.y - g.bubbleRadius, w: 2 * g.bubbleRadius, h: 2 * g.bubbleRadius }, 1) })),
  ]
  return out
}

/** the names of keep-out areas a box would touch (empty: it is safe to print) */
export function guideCollisions(g: SheetGeometry, gp: GeometryPage, box: Rect): string[] {
  const printable: Rect = { x: g.printMargin, y: g.printMargin, w: g.sheet.width - 2 * g.printMargin, h: g.sheet.height - 2 * g.printMargin }
  const out = keepOut(g, gp).filter((k) => overlaps(box, k.rect)).map((k) => k.name)
  if (box.x < printable.x || box.y < printable.y || box.x + box.w > printable.x + printable.w || box.y + box.h > printable.y + printable.h) out.push('printable')
  return out
}

const fits = (g: SheetGeometry, gp: GeometryPage, box: Rect) => guideCollisions(g, gp, box).length === 0

/** a half-filled bubble (left half), as an SVG path in sheet millimetres */
export const halfDiscPath = (x: number, y: number, r: number) => `M ${x} ${y - r} A ${r} ${r} 0 0 0 ${x} ${y + r} Z`
/** the tick drawn inside a bubble */
export const tickPoints = (x: number, y: number, r: number): [number, number][] => [[x - r * 0.62, y + r * 0.02], [x - r * 0.15, y + r * 0.55], [x + r * 0.7, y - r * 0.62]]
/** the cross drawn over a bubble (it runs a little past the outline, as a student would draw it) */
export const crossLines = (x: number, y: number, r: number): [[number, number], [number, number]][] => {
  const d = r * 0.95
  return [[[x - d, y - d], [x + d, y + d]], [[x - d, y + d], [x + d, y - d]]]
}

/** splits an instruction into plain and emphasised pieces (only the guide's own phrase is emphasised) */
export function emphasisPieces(text: string): { text: string; bold: boolean }[] {
  const i = text.indexOf(GUIDE_EMPHASIS)
  if (i < 0) return [{ text, bold: false }]
  return [{ text: text.slice(0, i), bold: false }, { text: GUIDE_EMPHASIS, bold: true }, { text: text.slice(i + GUIDE_EMPHASIS.length), bold: false }].filter((p) => p.text)
}
