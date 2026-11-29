import { CELL_PADDING_PT, imageBox, paragraphMeasure, SINGLE_LINE_EM, type Block, type LayoutStyle, type ParagraphBlock, type TableBlock } from './model.ts'

/**
 * How tall blocks will be on paper, in centimetres — an ESTIMATE used only
 * to decide where a column of an exam table ends (Phase 5B.1). Lines are
 * counted from the average width of TH SarabunPSK characters, rounded up
 * and given a margin, so the estimate errs on the tall side: a column may
 * end a little early, but should not run past its page.
 */

const PT_CM = 0.03528
/** Thai line breaking ends lines earlier than an average-width count suggests */
const LINE_SLACK = 1.04
/** a paragraph estimated a hair over a whole number of lines still fits them (measured against LibreOffice output) */
const LINE_TOLERANCE = 0.15

export const lineHeightCm = (style: LayoutStyle) => style.fontSizePt * SINGLE_LINE_EM * style.lineSpacing * PT_CM

function paragraphCm(block: ParagraphBlock, style: LayoutStyle, widthCm: number): number {
  const size = block.runs.reduce((max, run) => Math.max(max, run.sizePt ?? style.fontSizePt), style.fontSizePt)
  const scaled = { ...style, fontSizePt: size }
  const tabbed = block.runs.some((r) => r.text.includes('\t'))
  const lines = tabbed ? 1 : Math.max(1, Math.ceil(paragraphMeasure(block, scaled, widthCm).lines * LINE_SLACK - LINE_TOLERANCE))
  return lines * lineHeightCm(scaled) + ((block.beforePt ?? 0) + (block.afterPt ?? 0)) * PT_CM
}

function tableCm(block: TableBlock, style: LayoutStyle): number {
  const pad = block.paddingPt ?? CELL_PADDING_PT[block.border === 'none' ? 'plain' : 'ruled']
  return block.rows.reduce((sum, row) => {
    let column = 0
    const tallest = Math.max(0, ...row.cells.map((cell) => {
      const span = cell.span ?? 1
      const width = block.widthsCm.slice(column, column + span).reduce((a, w) => a + w, 0) - (pad.left + pad.right) * PT_CM
      column += span
      return blocksCm(cell.blocks, style, width)
    }))
    return sum + tallest + (pad.top + pad.bottom) * PT_CM
  }, 0) + (block.afterPt ?? 0) * PT_CM
}

export function blocksCm(blocks: Block[], style: LayoutStyle, widthCm: number): number {
  let total = 0
  for (const block of blocks) {
    if (block.kind === 'paragraph') total += paragraphCm(block, style, widthCm)
    else if (block.kind === 'image') {
      const ratio = block.data ? block.data.width / block.data.height : 1
      total += imageBox({ ...block, maxWidthCm: Math.min(block.maxWidthCm ?? widthCm, widthCm) }, ratio).heightCm + (block.afterPt ?? 0) * PT_CM
    } else if (block.kind === 'table') total += tableCm(block, style)
  }
  return total
}
