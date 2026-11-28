import { closest, descendants, firstChild, getAttr, isElement, removeNode, type XmlElement, type XmlNode } from '../xml/lossless.ts'

/**
 * Anchors mark where data goes in an instrumented DOCX (ADR-0002/0014):
 *  - a bookmark (w:bookmarkStart / w:bookmarkEnd) — invisible, no layout effect
 *  - a content control (w:sdt with w:tag) — what a person adds in Word
 * The original file is never changed: anchors live in the instrumented copy.
 */

/** bookmarks created by this system start with this prefix and are removed from generated documents */
export const ANCHOR_PREFIX = 'sd_'

export interface AnchorRef {
  /** bookmark name */
  bookmark?: string
  /** content-control tag */
  tag?: string
}

export interface ResolvedAnchor {
  kind: 'bookmark' | 'sdt'
  /** bookmarkStart, or the w:sdt element */
  start: XmlElement
  /** bookmarkEnd (bookmark only) */
  end: XmlElement | null
}

export function bookmarkName(el: XmlElement): string | undefined {
  return el.name === 'w:bookmarkStart' ? getAttr(el, 'w:name') : undefined
}

export function sdtTag(sdt: XmlElement): string | undefined {
  const pr = firstChild(sdt, 'w:sdtPr')
  const tag = pr && firstChild(pr, 'w:tag')
  return tag ? getAttr(tag, 'w:val') : undefined
}

/** Finds every occurrence of an anchor inside the given scope nodes (document order). */
export function findAnchors(scope: XmlNode[], ref: AnchorRef): ResolvedAnchor[] {
  const out: ResolvedAnchor[] = []
  const ends = new Map<string, XmlElement[]>()
  const starts: XmlElement[] = []
  const visit = (el: XmlElement) => {
    if (ref.bookmark !== undefined) {
      if (el.name === 'w:bookmarkStart' && getAttr(el, 'w:name') === ref.bookmark) starts.push(el)
      else if (el.name === 'w:bookmarkEnd') {
        const id = getAttr(el, 'w:id') ?? ''
        const list = ends.get(id)
        if (list) list.push(el)
        else ends.set(id, [el])
      }
    } else if (ref.tag !== undefined && el.name === 'w:sdt' && sdtTag(el) === ref.tag) {
      out.push({ kind: 'sdt', start: el, end: null })
    }
  }
  for (const node of scope) {
    if (!isElement(node)) continue
    visit(node)
    for (const d of descendants(node)) visit(d)
  }
  for (const start of starts) {
    const end = (ends.get(getAttr(start, 'w:id') ?? '') ?? [])[0] ?? null
    out.push({ kind: 'bookmark', start, end })
  }
  return out
}

/** siblings strictly between two nodes of the same parent */
export function between(start: XmlNode, end: XmlNode): XmlNode[] | null {
  if (!start.parent || start.parent !== end.parent) return null
  const list = start.parent.children
  const a = list.indexOf(start)
  const b = list.indexOf(end)
  return a >= 0 && b > a ? list.slice(a + 1, b) : null
}

/** The paragraphs or table rows a block anchor covers (consecutive siblings). */
export function blockUnits(anchor: ResolvedAnchor, unit: 'paragraph' | 'row'): XmlElement[] {
  if (anchor.kind === 'sdt') {
    const content = firstChild(anchor.start, 'w:sdtContent')
    return content ? content.children.filter((c): c is XmlElement => isElement(c, unit === 'row' ? 'w:tr' : undefined) && (unit === 'row' || c.name === 'w:p' || c.name === 'w:tbl')) : []
  }
  const name = unit === 'row' ? 'w:tr' : 'w:p'
  const first = closest(anchor.start, name)
  const last = anchor.end ? closest(anchor.end, name) : first
  if (!first || !last || !first.parent || first.parent !== last.parent) {
    throw new Error(`จุดยึดของส่วนที่เพิ่ม/ลดได้ "${bookmarkName(anchor.start) ?? ''}" ต้องเริ่มและจบใน${unit === 'row' ? 'แถวของตารางเดียวกัน' : 'ย่อหน้าระดับเดียวกัน'}`)
  }
  const list = first.parent.children
  return list.slice(list.indexOf(first), list.indexOf(last) + 1).filter((c): c is XmlElement => isElement(c))
}

/** Removes this system's bookmarks (prefix) — generated documents carry no anchors. */
export function stripAnchors(root: XmlElement, prefix = ANCHOR_PREFIX): number {
  const ids = new Set<string>()
  const remove: XmlElement[] = []
  for (const el of descendants(root, 'w:bookmarkStart')) {
    if ((getAttr(el, 'w:name') ?? '').startsWith(prefix)) {
      ids.add(getAttr(el, 'w:id') ?? '')
      remove.push(el)
    }
  }
  for (const el of descendants(root, 'w:bookmarkEnd')) if (ids.has(getAttr(el, 'w:id') ?? '')) remove.push(el)
  for (const el of remove) removeNode(el)
  return ids.size
}

export function listAnchors(root: XmlElement): { bookmarks: string[]; tags: string[] } {
  const bookmarks: string[] = []
  const tags: string[] = []
  for (const el of descendants(root)) {
    if (el.name === 'w:bookmarkStart') {
      const n = getAttr(el, 'w:name')
      if (n && n !== '_GoBack') bookmarks.push(n)
    } else if (el.name === 'w:sdt') {
      const t = sdtTag(el)
      if (t) tags.push(t)
    }
  }
  return { bookmarks, tags }
}
