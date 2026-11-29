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

export type AssetKey = 'garuda' | 'school-logo'

export interface ImageBlock {
  kind: 'image'
  asset: AssetKey
  heightCm: number
  align?: Align
  afterPt?: number
}

export interface TableCell {
  blocks: (ParagraphBlock | ImageBlock)[]
  span?: number
  vAlign?: 'top' | 'center' | 'bottom'
  /** bottom rule of this cell only (dotted fill-in line) */
  bottom?: 'dotted' | 'single'
  shade?: boolean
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
  /** 'none' = alignment only, 'grid' = a real ruled table, 'box' = one frame per row (sign-off chain) */
  border: 'none' | 'grid' | 'box'
  leftCm?: number
  afterPt?: number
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
  page: { size: 'A4'; marginsCm: { top: number; right: number; bottom: number; left: number } }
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

/** text width of a layout, in cm */
export const textWidthCm = (doc: Pick<LayoutDocument, 'page'>) => A4_CM.width - doc.page.marginsCm.left - doc.page.marginsCm.right

/** The paragraph as it is actually set: the role's defaults, then the block's own exceptions. */
export function resolveParagraph(block: ParagraphBlock, style: LayoutStyle) {
  const role = block.role ?? 'plain'
  const hangingCm = block.hangingCm ?? 0
  const wanted = block.align ?? (role === 'body' ? 'justify' : role === 'center' ? 'center' : 'left')
  // A paragraph that still has a dotted gap is not justified: a gap is one
  // unbreakable chunk, and justifying around it would stretch the line.
  const align = wanted === 'justify' && (style.justify === 'left' || block.runs.some((run) => run.blank)) ? 'left' : wanted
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
