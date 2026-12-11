import type { Block } from './model'

/** drag-and-drop type of a toolbox item */
export const DND_TYPE = 'application/x-classn-written-block'

/** the patch a south-handle drag of `dy` mm makes to a block */
export function resizeHeightPatch(b: Block, placedH: number, dy: number): Partial<Block> | null {
  const c = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))
  switch (b.type) {
    case 'box': case 'drawing': case 'image': case 'map': return { h: c(b.h + dy, 10, 250) } as Partial<Block>
    case 'question': return b.answer === 'none' ? null : ({ answerHeight: c(b.answerHeight + dy / Math.max(1, b.subs.length), 8, 250) } as Partial<Block>)
    case 'lines': return { lines: c((placedH + dy) / b.lineGap, 1, 60) } as Partial<Block>
    case 'table': return { rowHeight: c((placedH + dy) / b.rows, 5, 40) } as Partial<Block>
    default: return null
  }
}
