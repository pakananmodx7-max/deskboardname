/**
 * Native Document Layout — the page model every built-in document type is
 * laid out in (ADR-0020).
 *
 * A layout function turns a document's DATA into this model; two writers
 * read it: `export/layout-docx.ts` (the real .docx) and
 * `ui/layout-preview.tsx` (the approximate on-screen page). Because both
 * read the same blocks, the form, the preview and the Word file cannot
 * drift apart, and no field title ever reaches the page unless the layout
 * of that document type puts it there.
 *
 * It is deliberately small: paragraphs, images from the asset library,
 * tables (borderless tables are how columns are aligned — they behave the
 * same in Word, LibreOffice and HTML) and page breaks.
 */

export type Align = 'left' | 'center' | 'right' | 'justify'

export interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  /** point size when it differs from the document's */
  sizePt?: number
  /** a blank the user still has to fill in (rendered as a dotted gap) */
  blank?: boolean
  /**
   * Field Mapping of this run: the dotted data path whose text it shows,
   * UNCHANGED. Only such runs can be edited on the page — the edit is a
   * `set_field` on that path, so the form and the page stay one document.
   */
  field?: string
}

/**
 * What a paragraph IS. The role picks the paragraph style (in Word: a named
 * style the user can restyle in one place); anything set on the block
 * itself is a deliberate exception to that style.
 *   body     เนื้อความ: justified, first line indented by the style's indent
 *   center   หัวเรื่องกึ่งกลาง
 *   heading  หัวข้อ: stays with the next paragraph, with the style's gap above
 *   plain    everything else
 */
export type ParagraphRole = 'body' | 'center' | 'heading' | 'plain'

export interface ParagraphBlock {
  kind: 'paragraph'
  runs: Run[]
  role?: ParagraphRole
  /** left tab stops, measured from the left margin; a "\t" in a run moves to the next one */
  tabsCm?: number[]
  align?: Align
  /** first-line indent */
  firstLineCm?: number
  leftCm?: number
  /** hanging indent (the first line starts this far left of leftCm) */
  hangingCm?: number
  beforePt?: number
  afterPt?: number
  keepNext?: boolean
  /** a solid rule under the paragraph (memo "เรื่อง" line) */
  ruleBelow?: boolean
}

/** pictures from the asset library, or one carried in the document data ('data': a question's picture, map or graph) */
export type AssetKey = 'garuda' | 'school-logo' | 'data'

export interface ImageData {
  mime: 'image/png' | 'image/jpeg'
  /** base64 of the file */
  base64: string
  /** pixel size read from the file header, for the aspect ratio */
  width: number
  height: number
}

export interface ImageBlock {
  kind: 'image'
  asset: AssetKey
  /** only for asset 'data' */
  data?: ImageData
  heightCm: number
  /** keeps a wide picture inside its column: the height shrinks so the width never exceeds this */
  maxWidthCm?: number
  leftCm?: number
  align?: Align
  afterPt?: number
}

export interface TableCell {
  /** a cell may hold one more table (a passage's table inside an exam column) */
  blocks: (ParagraphBlock | ImageBlock | TableBlock)[]
  span?: number
  vAlign?: 'top' | 'center' | 'bottom'
  /** bottom rule of this cell only (dotted fill-in line) */
  bottom?: 'dotted' | 'single'
  shade?: boolean
  /**
   * this cell continues the cell above it in the same column (a vertical
   * merge: "รายชื่อนักเรียน" over two header rows); its own blocks are not shown
   */
  mergeUp?: boolean
}

/** where each cell of a row starts, in grid columns */
export const cellStarts = (row: { cells: { span?: number }[] }): number[] => {
  let column = 0
  return row.cells.map((c) => {
    const start = column
    column += c.span ?? 1
    return start
  })
}

/** how many rows a cell covers: itself and the merged cells right below it */
export function rowSpanOf(rows: { cells: { span?: number; mergeUp?: boolean }[] }[], rowIndex: number, start: number): number {
  let n = 1
  for (let r = rowIndex + 1; r < rows.length; r++) {
    const starts = cellStarts(rows[r])
    const k = starts.indexOf(start)
    if (k < 0 || !rows[r].cells[k].mergeUp) break
    n++
  }
  return n
}

export interface TableRow {
  cells: TableCell[]
  /** repeat on every page */
  header?: boolean
}

export interface TableBlock {
  kind: 'table'
  /** column widths; they should add up to the text width */
  widthsCm: number[]
  rows: TableRow[]
  /**
   * 'none' = alignment only, 'grid' = a real ruled table, 'box' = one frame
   * per row (sign-off chain), 'open' = the spacing of a ruled table without
   * its lines (an exam table with its borders switched off)
   */
  border: 'none' | 'grid' | 'box' | 'open'
  leftCm?: number
  afterPt?: number
  /**
   * Never broken across a page or a column (the choices of a question). In
   * Word: rows that cannot split, and every row kept with the next.
   */
  keepTogether?: boolean
  /** cell margins of this table, when it sets its own (an exam table's density) */
  paddingPt?: { top: number; right: number; bottom: number; left: number }
}

export interface PageBreakBlock {
  kind: 'page-break'
}

export type Block = ParagraphBlock | ImageBlock | TableBlock | PageBreakBlock

/**
 * Typography and page settings of a layout. Every value has a default per
 * document type and can be overridden by the TEMPLATE (`"x-style"` in the
 * root of its field schema) — so line spacing, paragraph spacing, the
 * first-line indent and the margins are changed in the template's data,
 * never in code.
 */
export interface LayoutStyle {
  fontFamily: string
  fontSizePt: number
  /** 1 = single */
  lineSpacing: number
  /** space before / after an ordinary paragraph */
  paragraphBeforePt: number
  paragraphAfterPt: number
  /** ย่อหน้า: first-line indent of body paragraphs */
  firstLineCm: number
  /**
   * How body text is justified in the Word file.
   *   both             Justify (w:jc="both") — the default. Word stretches the
   *                    spaces of a line; letters keep their normal spacing.
   *   thai-distribute  Thai Distributed (w:jc="thaiDistribute"): Word spreads
   *                    the slack BETWEEN LETTERS, which pulls the letters of a
   *                    short line far apart — opt-in only.
   *   left             no justification
   */
  justify: 'both' | 'thai-distribute' | 'left'
  /** space above a heading / a new part of the document */
  sectionGapPt: number
  /** room for the handwritten signature above the typed name */
  signatureGapPt: number
  /**
   * Tie the last few characters of a long paragraph together with invisible
   * no-break marks, so a short word is never alone on a line. OFF by default:
   * the marks stay in the Word file and get in the way of search, copy and
   * editing there. A template may opt in.
   */
  orphanControl: boolean
  /**
   * Relative widths of the name-list columns of a committee (number + first
   * name, last name, position, role). The position column is dropped when a
   * document switches it off; the rest keep their proportions.
   */
  memberColumns: [number, number, number, number]
  marginsCm: { top: number; right: number; bottom: number; left: number }
}

export interface LayoutDocument {
  /** layout key, e.g. "official-order" */
  layout: string
  title: string
  page: { size: PageSize; marginsCm: { top: number; right: number; bottom: number; left: number } }
  /**
   * The blocks from `fromBlock` on are set in `count` newspaper columns (an
   * exam in two columns under a full-width header). In Word this is a
   * continuous section break; on screen, CSS columns.
   */
  columns?: { count: 2; fromBlock: number; gapCm: number }
  font: { family: string; sizePt: number }
  style: LayoutStyle
  blocks: Block[]
  /** "หน้า n" in the footer (multi-page teaching documents) */
  pageNumbers?: boolean
  /** labels of the blanks still showing on the page — the document is laid out correctly without them */
  blanks: string[]
  /** short note printed in the header of a non-final document */
  watermark?: string | null
}

export const A4_CM = { width: 21, height: 29.7 }

export type PageSize = 'A4' | 'Letter'
export const PAGE_CM: Record<PageSize, { width: number; height: number }> = { A4: A4_CM, Letter: { width: 21.59, height: 27.94 } }
/** page size in twips, as Word writes it */
export const PAGE_TWIPS: Record<PageSize, { width: number; height: number }> = { A4: { width: 11906, height: 16838 }, Letter: { width: 12240, height: 15840 } }

/** text width of a layout, in cm */
export const textWidthCm = (doc: Pick<LayoutDocument, 'page'>) => PAGE_CM[doc.page.size].width - doc.page.marginsCm.left - doc.page.marginsCm.right

/** width of one column of text (the whole text width when the page has one column) */
export const columnWidthCm = (doc: Pick<LayoutDocument, 'page' | 'columns'>) => (doc.columns ? (textWidthCm(doc) - doc.columns.gapCm) / doc.columns.count : textWidthCm(doc))

/** the picture's size on the page: its height, unless that would make it wider than allowed */
export function imageBox(block: Pick<ImageBlock, 'heightCm' | 'maxWidthCm'>, ratio: number): { widthCm: number; heightCm: number } {
  const width = block.heightCm * ratio
  if (block.maxWidthCm && width > block.maxWidthCm) return { widthCm: block.maxWidthCm, heightCm: block.maxWidthCm / ratio }
  return { widthCm: width, heightCm: block.heightCm }
}

/** Thai marks that sit above or below a consonant and take no width of their own */
const ZERO_WIDTH = /[\u0E31\u0E34-\u0E3A\u0E47-\u0E4E\u200B-\u200D\u2060\uFEFF]/g

/**
 * Average advance of a character of the document font, as a share of the
 * font size. Measured on TH SarabunPSK body text (about 0.217 cm per
 * character at 16 pt). It is only used to tell a SHORT paragraph from a long
 * one — never to break lines.
 */
const AVERAGE_ADVANCE_EM = 0.385

/** how the text of a paragraph compares to the room it has: estimated lines, and the spaces a line would have */
export function paragraphMeasure(block: ParagraphBlock, style: LayoutStyle, widthCm?: number): { lines: number; spacesPerLine: number } {
  const text = block.runs.map((run) => run.text).join('')
  const sizeCm = style.fontSizePt * 0.03528
  const room = Math.max(1, (widthCm ?? A4_CM.width - style.marginsCm.left - style.marginsCm.right) - (block.leftCm ?? 0))
  const firstLine = block.hangingCm ? 0 : (block.firstLineCm ?? (block.role === 'body' ? style.firstLineCm : 0))
  const lines = (text.replace(ZERO_WIDTH, '').length * sizeCm * AVERAGE_ADVANCE_EM + firstLine) / room
  const spaces = (text.trim().match(/\s+/g) ?? []).length
  return { lines, spacesPerLine: lines > 0 ? spaces / Math.max(1, lines) : 0 }
}

/**
 * Whether a paragraph that ASKS for justification is actually justified.
 * This is the one rule for the on-screen page and the Word file alike.
 *
 * Justify (w:jc="both") puts the slack of a line into its SPACES, and Thai
 * text has few of them. So a paragraph is only justified when it is safe:
 *   - the template has not switched justification off
 *   - it has no dotted gap (one unbreakable chunk)
 *   - it clearly runs over more than one line — a short paragraph, or one
 *     still being written, is set flush left
 *   - a line has enough spaces to share the slack; otherwise a single gap
 *     would be stretched across the line
 * Thai Distributed spreads the slack between letters instead, so the last
 * condition does not apply to it.
 */
export function justifies(block: ParagraphBlock, style: LayoutStyle, widthCm?: number): boolean {
  if (style.justify === 'left' || block.runs.some((run) => run.blank)) return false
  // the style definition itself (no text) keeps the role's nominal alignment
  if (block.runs.every((run) => run.text === '')) return true
  const { lines, spacesPerLine } = paragraphMeasure(block, style, widthCm)
  if (lines < 1.6) return false
  return style.justify === 'thai-distribute' || spacesPerLine >= 2
}

/**
 * Height of a single-spaced line of TH SarabunPSK as a share of the font size
 * (what Word and LibreOffice give a line at spacing 1.0). The on-screen page
 * multiplies it by the style's line spacing, so its lines are as tall as the file's.
 */
export const SINGLE_LINE_EM = 1.135

/** room for text beside the cell border of an alignment table / a ruled table, in points — shared by both writers */
export const CELL_PADDING_PT = { plain: { top: 0, right: 3, bottom: 0, left: 0 }, ruled: { top: 2, right: 5, bottom: 2, left: 5 } } as const

/**
 * The paragraph as it is actually set: the role's defaults, then the block's
 * own exceptions. BOTH writers (the Word file and the on-screen page) take
 * every paragraph value from here — alignment, indents, spacing — so there
 * is one layout configuration, not two.
 */
export function resolveParagraph(block: ParagraphBlock, style: LayoutStyle, widthCm?: number) {
  const role = block.role ?? 'plain'
  const hangingCm = block.hangingCm ?? 0
  const wanted = block.align ?? (role === 'body' ? 'justify' : role === 'center' ? 'center' : 'left')
  const align = wanted === 'justify' && !justifies(block, style, widthCm) ? 'left' : wanted
  return {
    role,
    align,
    leftCm: block.leftCm ?? 0,
    hangingCm,
    firstLineCm: hangingCm ? 0 : (block.firstLineCm ?? (role === 'body' ? style.firstLineCm : 0)),
    beforePt: block.beforePt ?? (role === 'heading' ? style.sectionGapPt : style.paragraphBeforePt),
    afterPt: block.afterPt ?? style.paragraphAfterPt,
    keepNext: block.keepNext ?? role === 'heading',
  } as const
}
