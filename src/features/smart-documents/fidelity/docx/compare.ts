import { openPackage, readPart, sameBytes } from '../package.ts'
import { inspectPart, type ParagraphInfo } from './inspect.ts'
import { mainDocumentParts } from './paragraph.ts'

/**
 * Structural comparison of two DOCX files (Fidelity Test Suite, ADR-0014).
 * It separates four things that a visual diff mixes together:
 *   - layout fidelity: page setup, styles, fonts, images and the formatting
 *     of every paragraph (independent of its text);
 *   - content changes: paragraphs whose text changed but not their format;
 *   - structural changes: paragraphs added or removed;
 *   - format changes: the only category that means "the look was altered".
 */

export interface ParagraphChange {
  part: string
  indexBefore: number
  indexAfter: number
  before: string
  after: string
  formatSame: boolean
}

export interface DocxComparison {
  partsIdentical: string[]
  partsChanged: string[]
  partsAdded: string[]
  partsRemoved: string[]
  paragraphs: { before: number; after: number; unchanged: number }
  textChanged: ParagraphChange[]
  added: { part: string; index: number; text: string; formatKnown: boolean }[]
  removed: { part: string; index: number; text: string }[]
  /** unchanged-text paragraphs whose formatting differs — should be empty */
  formatChanged: ParagraphChange[]
  /** page setup, styles, numbering, theme, fonts, settings, media, headers/footers relations untouched */
  layoutPartsUntouched: boolean
  /** true when nothing but text inside existing/cloned formatting changed */
  formatPreserved: boolean
}

type Pair = [number, number]

/** longest common subsequence of paragraph texts → aligned index pairs */
function align(a: string[], b: string[]): Pair[] {
  const n = a.length
  const m = b.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const pairs: Pair[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) pairs.push([i++, j++])
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++
    else j++
  }
  return pairs
}

function comparePart(part: string, before: ParagraphInfo[], after: ParagraphInfo[], out: DocxComparison): void {
  const pairs = align(before.map((p) => p.text), after.map((p) => p.text))
  // New or changed text may mix scripts differently (Thai / Latin runs), so its run SEQUENCE can differ
  // from every original paragraph. What must hold: the paragraph formatting is one the original has, and
  // every run formatting in it is one the original uses with that paragraph formatting.
  const knownRuns = new Map<string, Set<string>>()
  for (const p of before) {
    const set = knownRuns.get(p.paragraphFormat) ?? new Set<string>()
    for (const r of p.runFormats) set.add(r)
    knownRuns.set(p.paragraphFormat, set)
  }
  const known = (p: ParagraphInfo) => {
    const set = knownRuns.get(p.paragraphFormat)
    return !!set && p.runFormats.every((r) => set.has(r))
  }
  const sameLook = (b: ParagraphInfo, a: ParagraphInfo) => b.format === a.format || (b.paragraphFormat === a.paragraphFormat && a.runFormats.every((r) => b.runFormats.includes(r)))
  out.paragraphs.before += before.length
  out.paragraphs.after += after.length
  let pi = 0
  let pj = 0
  // inside a gap, paragraphs that differ only in their numbers ("9." → "11." after an insertion) are the
  // same paragraph renumbered: pair those first, so an inserted item is not compared with its neighbour
  const loose = (t: string) => t.replace(/[0-9๐-๙\s]/g, '')
  const gap = (ai: number, bj: number) => {
    const b = before.slice(pi, ai)
    const a = after.slice(pj, bj)
    const inner = align(b.map((p) => loose(p.text)), a.map((p) => loose(p.text)))
    let x = 0
    let y = 0
    const rest = (bx: number, ay: number) => {
      // what is left between two renumbered pairs: equal counts = edited in place, otherwise removed / added
      const k = bx - x === ay - y ? bx - x : 0
      for (let n = 0; n < k; n++) out.textChanged.push({ part, indexBefore: b[x + n].index, indexAfter: a[y + n].index, before: b[x + n].text, after: a[y + n].text, formatSame: sameLook(b[x + n], a[y + n]) })
      for (let n = x + k; n < bx; n++) out.removed.push({ part, index: b[n].index, text: b[n].text })
      for (let n = y + k; n < ay; n++) out.added.push({ part, index: a[n].index, text: a[n].text, formatKnown: known(a[n]) })
    }
    for (const [bx, ay] of inner) {
      rest(bx, ay)
      if (b[bx].text === a[ay].text) out.paragraphs.unchanged++
      else out.textChanged.push({ part, indexBefore: b[bx].index, indexAfter: a[ay].index, before: b[bx].text, after: a[ay].text, formatSame: sameLook(b[bx], a[ay]) })
      x = bx + 1
      y = ay + 1
    }
    rest(b.length, a.length)
  }
  for (const [ai, bj] of pairs) {
    gap(ai, bj)
    out.paragraphs.unchanged++
    if (before[ai].format !== after[bj].format) {
      out.formatChanged.push({ part, indexBefore: ai, indexAfter: bj, before: before[ai].text, after: after[bj].text, formatSame: false })
    }
    pi = ai + 1
    pj = bj + 1
  }
  gap(before.length, after.length)
}

export async function compareDocx(beforeBytes: Uint8Array, afterBytes: Uint8Array): Promise<DocxComparison> {
  const a = await openPackage(beforeBytes)
  const b = await openPackage(afterBytes)
  const out: DocxComparison = {
    partsIdentical: [], partsChanged: [], partsAdded: [], partsRemoved: [],
    paragraphs: { before: 0, after: 0, unchanged: 0 },
    textChanged: [], added: [], removed: [], formatChanged: [],
    layoutPartsUntouched: true, formatPreserved: true,
  }
  for (const path of a.order) {
    if (!b.parts.has(path)) out.partsRemoved.push(path)
    else if (sameBytes(a.parts.get(path), b.parts.get(path))) out.partsIdentical.push(path)
    else out.partsChanged.push(path)
  }
  for (const path of b.order) if (!a.parts.has(path)) out.partsAdded.push(path)

  const textParts = new Set(mainDocumentParts([...a.order, ...b.order]))
  out.layoutPartsUntouched = out.partsAdded.length === 0 && out.partsRemoved.length === 0 && out.partsChanged.every((p) => textParts.has(p))
  for (const part of textParts) {
    if (!a.parts.has(part) || !b.parts.has(part)) continue
    const before = inspectPart(readPart(a, part))
    const after = inspectPart(readPart(b, part))
    comparePart(part, before.paragraphs, after.paragraphs, out)
    // section properties (page size, margins, header/footer references) must be the same
    const sect = (xml: string) => (xml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g) ?? []).join('').replace(/\sw:rsid[A-Za-z]*="[^"]*"/g, '')
    if (sect(readPart(a, part)) !== sect(readPart(b, part))) out.layoutPartsUntouched = false
  }
  out.formatPreserved =
    out.layoutPartsUntouched && out.formatChanged.length === 0 && out.textChanged.every((c) => c.formatSame) && out.added.every((p) => p.formatKnown)
  return out
}
