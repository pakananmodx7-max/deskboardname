import type { Block, LayoutDocument, ParagraphBlock, TableBlock } from './model.ts'

/**
 * Orphan control for Thai paragraphs.
 *
 * Thai is written without spaces between words, so a renderer may break a
 * line before a very short last word and leave "นี้" or "ดังนี้" alone on a
 * line. Word has no setting for that. What every renderer does honour is a
 * no-break mark INSIDE the text, so the last few characters of a paragraph
 * are tied to the word before them:
 *
 *   • a space in the tail becomes U+00A0 (no-break space)
 *   • a word boundary in the tail gets two zero-width marks: U+200D, which
 *     is Microsoft Word's own "No-Width Non Break", and U+2060 (word
 *     joiner), which Unicode line breaking never breaks around —
 *     LibreOffice and browsers honour the second and ignore the first
 *     (checked by rendering; Word itself cannot be run here, see ADR-0020).
 *     U+FEFF would also work in LibreOffice but the docx writer drops it.
 *
 * Only the last dozen characters of a paragraph are touched, and never
 * between a consonant and the vowel or tone mark that sits on it. Nothing is
 * resized or re-spaced, and a template can switch the pass off
 * ("x-style": { "orphanControl": false }).
 */

const NBSP = '\u00A0'
const NO_BREAK = '\u200D\u2060'
/** the last line keeps at least this many visible characters */
const MIN_TAIL = 12
/** paragraphs shorter than this fit on one line anyway */
const MIN_PARAGRAPH = 60

/** marks that belong to the consonant before them (above/below vowels, tone marks, sara am) — never separated from it */
const COMBINING = /[\u0E31\u0E33-\u0E3A\u0E47-\u0E4E]/

/** grapheme clusters of Thai text: a base character with the marks that sit on it */
function clusters(text: string): string[] {
  const out: string[] = []
  for (const ch of text) {
    if (out.length && COMBINING.test(ch)) out[out.length - 1] += ch
    else out.push(ch)
  }
  return out
}

type WordSegmenter = new (locale: string, options: { granularity: 'word' }) => { segment(input: string): Iterable<{ segment: string; index: number }> }

/** character offsets where a Thai word starts, from the platform's dictionary (empty when it has none) */
function wordStarts(text: string): number[] {
  const Segmenter = (Intl as unknown as { Segmenter?: WordSegmenter }).Segmenter
  if (!Segmenter) return []
  return [...new Segmenter('th', { granularity: 'word' }).segment(text)].map((s) => s.index)
}

/**
 * Ties the end of `text` together so it cannot be split across lines.
 *
 * The tied part always STARTS at a word boundary — otherwise the word it
 * cuts into would be left as a fragment that no dictionary recognises, and
 * the renderer would break it anywhere. Inside the tied part the no-break
 * marks go between every cluster, not only at this platform's word
 * boundaries: Word, LibreOffice and browsers each use their own Thai
 * dictionary, and a mark at one engine's boundary does not stop another
 * engine breaking one syllable later.
 */
export function keepTailTogether(text: string, minTail = MIN_TAIL): string {
  if (text.includes('\u2060') || text.includes(NBSP)) return text
  const trimmed = text.replace(/\s+$/, '')
  // where the last `minTail` visible characters begin
  let at = trimmed.length
  let visible = 0
  for (const part of clusters(trimmed).reverse()) {
    if (visible >= minTail) break
    at -= part.length
    if (!/^\s$/.test(part)) visible += 1
  }
  if (at <= 0) return text
  // back up to the start of the word that position falls in (or to the last space when there is no dictionary)
  const starts = wordStarts(trimmed)
  const boundary = starts.length ? Math.max(...starts.filter((i) => i <= at)) : trimmed.lastIndexOf(' ', at) + 1
  if (boundary <= 0 || trimmed.length - boundary > minTail * 3) return text
  const head = trimmed.slice(0, boundary)
  const parts = clusters(trimmed.slice(boundary))
  let glued = ''
  parts.forEach((part, i) => {
    if (/^\s$/.test(part)) glued += NBSP
    else {
      if (i > 0 && !/^\s$/.test(parts[i - 1])) glued += NO_BREAK
      glued += part
    }
  })
  return head + glued
}

function fixParagraph(block: ParagraphBlock): ParagraphBlock {
  const length = block.runs.reduce((n, r) => n + r.text.length, 0)
  if (length < MIN_PARAGRAPH || block.tabsCm?.length) return block
  const last = block.runs.length - 1
  const run = block.runs[last]
  if (!run || run.blank || run.text.trim().length < MIN_TAIL) return block
  const runs = block.runs.slice()
  runs[last] = { ...run, text: keepTailTogether(run.text) }
  return { ...block, runs }
}

const fixTable = (table: TableBlock): TableBlock => ({
  ...table,
  rows: table.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell, blocks: cell.blocks.map((b) => (b.kind === 'paragraph' ? fixParagraph(b) : b)) })) })),
})

export function applyOrphanControl(doc: LayoutDocument): LayoutDocument {
  if (!doc.style.orphanControl) return doc
  const fix = (block: Block): Block => (block.kind === 'paragraph' ? fixParagraph(block) : block.kind === 'table' ? fixTable(block) : block)
  return { ...doc, blocks: doc.blocks.map(fix) }
}

/** text without the invisible no-break marks (for search, comparison and tests) */
export const visibleText = (text: string) => text.replace(/[\u200D\u2060]/g, '').replaceAll(NBSP, ' ')
