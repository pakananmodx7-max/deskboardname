import type { JsonObject, JsonValue } from '../core/index.ts'

/**
 * Open Document — a Word file opened as a document (not turned into a template first).
 *
 * The document's data IS its content: every paragraph, every table row and cell, the header and the
 * footer, in order, as plain text. That one JSON value is what the page shows, what the form edits,
 * what the assistant reads and proposes changes to, what revisions store, and what the Word export
 * writes back into a copy of the original file. Nothing keeps a second copy of the text.
 *
 * Formatting is NOT in the data: it stays in the original file (stored once, never changed). A block
 * points at the element of the original it comes from (`id`); a new block names the element whose
 * formatting it borrows (`like`). Fonts, sizes, numbering, tables, pictures, header, footer and page
 * setup therefore come from the original — the export changes only the text that was changed.
 */

export interface OpenParagraph {
  /** the element of the original this paragraph is (absent or reused → a new paragraph) */
  id?: string
  /** a new paragraph takes the formatting of this one */
  like?: string
  text: string
}

export interface OpenRow {
  id?: string
  like?: string
  /** one entry per cell; a cell is a list of paragraph texts */
  cells: string[][]
}

export interface OpenTable {
  id?: string
  like?: string
  rows: OpenRow[]
}

/** something of the original that is shown and kept but not edited as text (a content control, a picture frame) */
export interface OpenOther {
  id: string
  fixed: true
}

export type OpenBlock = OpenParagraph | OpenTable | OpenOther

export interface OpenPage {
  orientation?: 'portrait' | 'landscape'
  marginsCm?: { top: number; right: number; bottom: number; left: number }
}

export interface OpenContent {
  body: OpenBlock[]
  header: OpenBlock[]
  footer: OpenBlock[]
  page: OpenPage
}

export const isTable = (b: unknown): b is OpenTable => !!b && typeof b === 'object' && !Array.isArray(b) && Array.isArray((b as JsonObject).rows)
export const isOther = (b: unknown): b is OpenOther => !!b && typeof b === 'object' && !Array.isArray(b) && (b as JsonObject).fixed === true
export const isParagraph = (b: unknown): b is OpenParagraph => !!b && typeof b === 'object' && !Array.isArray(b) && typeof (b as JsonObject).text === 'string' && !isTable(b)

export function contentOf(data: JsonObject): OpenContent {
  const list = (v: JsonValue | undefined) => (Array.isArray(v) ? (v as unknown as OpenBlock[]) : [])
  return { body: list(data.body), header: list(data.header), footer: list(data.footer), page: (data.page && typeof data.page === 'object' && !Array.isArray(data.page) ? data.page : {}) as unknown as OpenPage }
}

/**
 * New text for runs that had `parts` as their text. Only the stretch that changed moves: the text
 * before and after it stays in the run it was in, and new text joins the run where the change
 * starts. So a bold word stays bold when the words around it are edited. The page and the Word
 * export both use this — they cannot disagree about which run holds which character.
 */
export function distribute(parts: readonly string[], next: string): string[] {
  const old = parts.join('')
  if (old === next) return [...parts]
  if (parts.length === 0) return [next]
  let pre = 0
  while (pre < old.length && pre < next.length && old[pre] === next[pre]) pre++
  let suf = 0
  while (suf < old.length - pre && suf < next.length - pre && old[old.length - 1 - suf] === next[next.length - 1 - suf]) suf++
  const cutEnd = old.length - suf
  const middle = next.slice(pre, next.length - suf)
  // the run that receives the new text: the one holding the character before the change, else the first with text
  let owner = 0
  let at = 0
  if (pre > 0) {
    for (let i = 0; i < parts.length; i++) {
      if (at < pre && pre <= at + parts[i].length) { owner = i; break }
      at += parts[i].length
    }
  } else owner = Math.max(0, parts.findIndex((x) => x.length > 0))
  const out: string[] = []
  at = 0
  for (let i = 0; i < parts.length; i++) {
    const start = at
    const end = at + parts[i].length
    at = end
    const keepBefore = parts[i].slice(0, Math.max(0, Math.min(end, pre) - start))
    const keepAfter = parts[i].slice(Math.max(0, Math.max(start, cutEnd) - start))
    out.push(i === owner ? keepBefore + middle + keepAfter : keepBefore + keepAfter)
  }
  return out
}

/**
 * Which element of the original a block takes its formatting from, for the page and the export
 * alike: its own `id` the first time that id appears; otherwise `like`; otherwise the nearest
 * earlier block of the same kind; otherwise none (plain formatting).
 */
export function resolveSources<T extends { id?: string; like?: string }>(blocks: readonly T[], known: (id: string) => boolean, sameKind: (b: T) => boolean = () => true): { source: string | null; isNew: boolean }[] {
  const used = new Set<string>()
  const out: { source: string | null; isNew: boolean }[] = []
  let lastSource: string | null = null
  blocks.forEach((b) => {
    let source: string | null = null
    let isNew = true
    if (b.id && known(b.id) && !used.has(b.id)) {
      source = b.id
      isNew = false
      used.add(b.id)
    } else if (b.like && known(b.like)) source = b.like
    else if (sameKind(b)) source = lastSource
    out.push({ source, isNew })
    if (source && sameKind(b)) lastSource = source
  })
  return out
}
