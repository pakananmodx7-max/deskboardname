import { openPackage, readPart, savePackage, writePart } from '../package.ts'
import { closest, descendants, firstChild, fragment, getAttr, insertAfter, insertBefore, parseXml, removeNode, serializeXml, type XmlElement } from '../xml/lossless.ts'
import { ANCHOR_PREFIX } from './anchors.ts'
import { allParagraphs, paragraphText, runStartingAt, runsInRange } from './paragraph.ts'

/**
 * Instrumenting = producing a copy of the original DOCX with anchors
 * (bookmarks) at the mapped positions. The visible content and every
 * formatting property stay the same; only invisible bookmark elements are
 * added (and a run is split when a field starts or ends inside it).
 */

export type ParagraphLocator =
  /** n-th paragraph of the part (0-based, document order, tables included) */
  | { index: number }
  /** paragraph whose text contains this string (n-th match, 0-based) */
  | { contains: string; occurrence?: number }

export interface FieldAnchorSpec {
  kind: 'field'
  /** bookmark name; must start with "sd_" */
  name: string
  /** default word/document.xml */
  part?: string
  paragraph: ParagraphLocator
  /** the current text of the field inside that paragraph … */
  text?: string
  /** … its n-th occurrence in the paragraph (0-based) */
  occurrence?: number
  /** or explicit character offsets */
  start?: number
  end?: number
}

export interface BlockAnchorSpec {
  kind: 'block'
  name: string
  part?: string
  from: ParagraphLocator
  /** last paragraph of the prototype (default = from) */
  to?: ParagraphLocator
  /**
   * The original holds several filled-in items; the first is the prototype
   * and the paragraphs after it up to (and including) this one are the other
   * items — they are removed from the instrumented copy (their content is
   * data, kept in the document's values, not part of the template).
   */
  removeThrough?: ParagraphLocator
}

export type AnchorSpec = FieldAnchorSpec | BlockAnchorSpec

export interface InstrumentResult {
  bytes: Uint8Array
  anchors: { name: string; kind: 'field' | 'block'; part: string; paragraphIndex: number; text: string }[]
}

const NAME_RE = /^sd_[A-Za-z0-9_]{1,36}$/

export function locateParagraph(paragraphs: XmlElement[], locator: ParagraphLocator): number {
  if ('index' in locator) {
    if (locator.index < 0 || locator.index >= paragraphs.length) throw new Error(`ไม่พบย่อหน้าลำดับ ${locator.index}`)
    return locator.index
  }
  let seen = 0
  for (let i = 0; i < paragraphs.length; i++) {
    if (paragraphText(paragraphs[i]).includes(locator.contains)) {
      if (seen === (locator.occurrence ?? 0)) return i
      seen++
    }
  }
  throw new Error(`ไม่พบย่อหน้าที่มีข้อความ "${locator.contains}"`)
}

export async function instrumentDocx(original: Uint8Array, specs: AnchorSpec[]): Promise<InstrumentResult> {
  const pkg = await openPackage(original)
  const names = new Set<string>()
  for (const s of specs) {
    if (!NAME_RE.test(s.name)) throw new Error(`ชื่อจุดยึด "${s.name}" ไม่ถูกต้อง (ต้องขึ้นต้นด้วย ${ANCHOR_PREFIX} และยาวไม่เกิน 39 ตัวอักษร)`)
    if (names.has(s.name)) throw new Error(`ชื่อจุดยึดซ้ำ: ${s.name}`)
    names.add(s.name)
  }
  const byPart = new Map<string, AnchorSpec[]>()
  for (const s of specs) {
    const part = s.part ?? 'word/document.xml'
    byPart.set(part, [...(byPart.get(part) ?? []), s])
  }
  // bookmark ids must be unique in the whole document
  let nextId = 1
  for (const path of pkg.order) {
    if (!/^word\/.*\.xml$/.test(path)) continue
    for (const m of readPart(pkg, path).matchAll(/<w:bookmarkStart\b[^>]*\sw:id="(\d+)"/g)) nextId = Math.max(nextId, Number(m[1]) + 1)
  }

  const anchors: InstrumentResult['anchors'] = []
  for (const [part, list] of byPart) {
    const doc = parseXml(readPart(pkg, part))
    const paragraphs = allParagraphs(doc.root)
    // paragraph indexes and character offsets are not changed by adding bookmarks,
    // so every spec is resolved against the original numbering
    const remove: XmlElement[] = []
    for (const spec of list) {
      const id = String(nextId++)
      const startEl = fragment(`<w:bookmarkStart w:id="${id}" w:name="${spec.name}"/>`)
      const endEl = fragment(`<w:bookmarkEnd w:id="${id}"/>`)
      if (spec.kind === 'block') {
        const a = locateParagraph(paragraphs, spec.from)
        const b = spec.to ? locateParagraph(paragraphs, spec.to) : a
        if (b < a) throw new Error(`จุดยึด ${spec.name}: ย่อหน้าสุดท้ายอยู่ก่อนย่อหน้าแรก`)
        const first = paragraphs[a]
        const pPr = firstChild(first, 'w:pPr')
        if (pPr) insertAfter(first, startEl, pPr)
        else insertBefore(first, startEl, first.children[0] ?? null)
        insertBefore(paragraphs[b], endEl, null)
        anchors.push({ name: spec.name, kind: 'block', part, paragraphIndex: a, text: paragraphs.slice(a, b + 1).map(paragraphText).join('\n') })
        if (spec.removeThrough) {
          const c = locateParagraph(paragraphs, spec.removeThrough)
          for (let k = b + 1; k <= c; k++) remove.push(paragraphs[k])
        }
        continue
      }
      const index = locateParagraph(paragraphs, spec.paragraph)
      const p = paragraphs[index]
      const text = paragraphText(p)
      let start = spec.start
      let end = spec.end
      if (spec.text !== undefined) {
        let from = -1
        for (let k = 0; k <= (spec.occurrence ?? 0); k++) {
          from = text.indexOf(spec.text, from + 1)
          if (from < 0) throw new Error(`จุดยึด ${spec.name}: ไม่พบข้อความ "${spec.text}" ในย่อหน้า "${text.slice(0, 60)}"`)
        }
        start = from
        end = from + spec.text.length
      }
      if (start === undefined || end === undefined || start < 0 || end < start || end > text.length) {
        throw new Error(`จุดยึด ${spec.name}: ช่วงข้อความไม่ถูกต้อง`)
      }
      if (end > start) {
        const runs = runsInRange(p, start, end)
        const firstRun = runs[0]
        const lastRun = runs[runs.length - 1]
        if (!firstRun?.parent || !lastRun?.parent) throw new Error(`จุดยึด ${spec.name}: ไม่พบข้อความในช่วงที่ระบุ`)
        insertBefore(firstRun.parent, startEl, firstRun)
        insertAfter(lastRun.parent, endEl, lastRun)
      } else {
        const at = runStartingAt(p, start)
        if (at?.parent) {
          insertBefore(at.parent, startEl, at)
          insertBefore(at.parent, endEl, at)
        } else {
          insertBefore(p, startEl, null)
          insertBefore(p, endEl, null)
        }
      }
      anchors.push({ name: spec.name, kind: 'field', part, paragraphIndex: index, text: text.slice(start, end) })
    }
    for (const p of remove) {
      // a paragraph inside a table row that only holds removed paragraphs takes its row with it
      const row = closest(p, 'w:tr')
      if (row && [...descendants(row, 'w:p')].every((x) => remove.includes(x))) removeNode(row)
      else removeNode(p)
    }
    writePart(pkg, part, serializeXml(doc))
  }
  return { bytes: await savePackage(pkg), anchors }
}

/** names of anchors (bookmarks with the system prefix) already present */
export function existingAnchorNames(root: XmlElement): string[] {
  const out: string[] = []
  for (const el of descendants(root, 'w:bookmarkStart')) {
    const n = getAttr(el, 'w:name')
    if (n?.startsWith(ANCHOR_PREFIX)) out.push(n)
  }
  return out
}
