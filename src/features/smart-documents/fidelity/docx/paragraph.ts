import {
  childElements, cloneNode, descendants, firstChild, fragment, getAttr, insertAfter, insertBefore, isElement, removeNode,
  setText, textOf, type XmlElement, type XmlNode,
} from '../xml/lossless.ts'

/**
 * Paragraph text model for WordprocessingML. Word splits visible text into
 * many runs (spell-check marks, revisions ids, mixed scripts); anchors and
 * replacements work on the paragraph's character offsets and only touch the
 * runs inside the requested range.
 */

/** A node that contributes characters to the paragraph text. */
export interface TextPiece {
  node: XmlElement
  run: XmlElement
  start: number
  end: number
  text: string
}

const CHAR_OF: Record<string, string> = { 'w:tab': '\t', 'w:br': '\n', 'w:cr': '\n', 'w:noBreakHyphen': '‑' }
/** containers whose runs are not part of the visible paragraph text */
const SKIP = new Set(['w:del', 'w:moveFrom', 'w:pPr', 'w:rPr', 'mc:Fallback'])

export function mainDocumentParts(paths: Iterable<string>): string[] {
  const out: string[] = []
  for (const p of paths) if (/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(p)) out.push(p)
  return out.sort((a, b) => (a === 'word/document.xml' ? -1 : b === 'word/document.xml' ? 1 : a.localeCompare(b)))
}

/** every w:p of a part in document order (body, tables, text boxes, content controls) */
export function allParagraphs(root: XmlElement): XmlElement[] {
  return [...descendants(root, 'w:p')]
}

/** runs of a paragraph in document order, excluding deleted text and nested paragraphs (text boxes) */
export function paragraphRuns(p: XmlElement): XmlElement[] {
  const runs: XmlElement[] = []
  const walk = (el: XmlElement) => {
    for (const c of el.children) {
      if (!isElement(c) || SKIP.has(c.name)) continue
      if (c.name === 'w:r') runs.push(c)
      else if (c.name !== 'w:p') walk(c)
    }
  }
  walk(p)
  return runs
}

export function paragraphPieces(p: XmlElement): TextPiece[] {
  const pieces: TextPiece[] = []
  let at = 0
  for (const run of paragraphRuns(p)) {
    for (const node of childElements(run)) {
      const text = node.name === 'w:t' ? textOf(node) : CHAR_OF[node.name]
      if (text === undefined) continue
      pieces.push({ node, run, start: at, end: at + text.length, text })
      at += text.length
    }
  }
  return pieces
}

export function paragraphText(p: XmlElement): string {
  let out = ''
  for (const piece of paragraphPieces(p)) out += piece.text
  return out
}

export function paragraphStyle(p: XmlElement): string | null {
  const pPr = firstChild(p, 'w:pPr')
  const style = pPr && firstChild(pPr, 'w:pStyle')
  return style ? (getAttr(style, 'w:val') ?? null) : null
}

function newTextNode(text: string): XmlElement {
  const t = fragment('<w:t xml:space="preserve"></w:t>')
  setText(t, text)
  return t
}

/** nodes for a text value: tabs and line breaks become w:tab / w:br */
export function textNodes(value: string): XmlElement[] {
  const out: XmlElement[] = []
  for (const part of value.split(/(\t|\r?\n)/)) {
    if (part === '') continue
    if (part === '\t') out.push(fragment('<w:tab/>'))
    else if (part === '\n' || part === '\r\n') out.push(fragment('<w:br/>'))
    else out.push(newTextNode(part))
  }
  return out
}

/**
 * Makes sure a run boundary exists at `offset` (paragraph character offset).
 * A run is split by cloning its open tag and w:rPr, so both halves keep the
 * exact formatting. Returns nothing; callers re-read the pieces afterwards.
 */
export function splitRunAt(p: XmlElement, offset: number): void {
  const pieces = paragraphPieces(p)
  const inside = pieces.find((x) => x.start < offset && offset < x.end)
  const run = inside ? inside.run : pieces.find((x) => x.start === offset && pieces.some((y) => y.run === x.run && y.start < offset))?.run
  if (!run || !run.parent) return
  const rPr = firstChild(run, 'w:rPr')
  const second: XmlElement = { ...run, children: [], parent: null }
  if (rPr) second.children.push(cloneNode(rPr, second))

  // children that start at/after the offset move to the second run
  const startOf = new Map<XmlNode, number>()
  for (const x of pieces) if (x.run === run) startOf.set(x.node, x.start)
  let moving = false
  for (const child of [...run.children]) {
    if (child === rPr) continue
    if (!moving) {
      if (inside && child === inside.node) {
        const cut = offset - inside.start
        const right = cloneNode(inside.node)
        setText(inside.node, inside.text.slice(0, cut))
        setText(right, inside.text.slice(cut))
        right.parent = second
        second.children.push(right)
        moving = true
        continue
      }
      const s = startOf.get(child)
      if (s !== undefined && s >= offset) moving = true
    }
    if (moving) {
      removeNode(child)
      child.parent = second
      second.children.push(child)
    }
  }
  insertAfter(run.parent, second, run)
}

/** runs fully covered by [start, end) after boundaries exist at both ends */
export function runsInRange(p: XmlElement, start: number, end: number): XmlElement[] {
  splitRunAt(p, start)
  splitRunAt(p, end)
  const covered: XmlElement[] = []
  for (const piece of paragraphPieces(p)) {
    if (piece.start >= start && piece.end <= end && piece.end > piece.start && !covered.includes(piece.run)) covered.push(piece.run)
  }
  return covered
}

/** the run boundary node at `offset`: the first run starting there, or null at the end of the text */
export function runStartingAt(p: XmlElement, offset: number): XmlElement | null {
  splitRunAt(p, offset)
  return paragraphPieces(p).find((x) => x.start >= offset)?.run ?? null
}

const TEXT_CHILDREN = new Set(['w:t', 'w:tab', 'w:br', 'w:cr', 'w:noBreakHyphen', 'w:softHyphen'])

/**
 * Replaces the text carried by `nodes` (a consecutive sibling range) with
 * `value`. The first run keeps its formatting and receives the text; other
 * runs in the range lose their text (and are removed when nothing else is
 * left in them). When the range has no run, one is created with the
 * formatting of the nearest run of the paragraph.
 */
export function setRangeText(nodes: XmlNode[], value: string, context: { parent: XmlElement; after: XmlNode | null }): string {
  const runs: XmlElement[] = []
  const collect = (list: XmlNode[]) => {
    for (const n of list) {
      if (!isElement(n) || SKIP.has(n.name)) continue
      if (n.name === 'w:r') runs.push(n)
      else if (n.name !== 'w:p') collect(n.children)
    }
  }
  collect(nodes)
  let before = ''
  for (const run of runs) for (const c of childElements(run)) before += c.name === 'w:t' ? textOf(c) : (CHAR_OF[c.name] ?? '')

  let target = runs.find((r) => childElements(r).some((c) => TEXT_CHILDREN.has(c.name))) ?? runs[0]
  if (!target) {
    target = fragment('<w:r></w:r>')
    const model = nearestRun(context.parent, context.after)
    const rPr = model && firstChild(model, 'w:rPr')
    if (rPr) target.children.push(cloneNode(rPr, target))
    if (context.after) insertAfter(context.parent, target, context.after)
    else insertBefore(context.parent, target, context.parent.children[0] ?? null)
  }
  for (const run of runs) {
    for (const c of childElements(run)) if (TEXT_CHILDREN.has(c.name)) removeNode(c)
    if (run !== target && childElements(run).every((c) => c.name === 'w:rPr')) removeNode(run)
  }
  for (const node of textNodes(value)) {
    node.parent = target
    target.children.push(node)
  }
  return before
}

function nearestRun(parent: XmlElement, ref: XmlNode | null): XmlElement | undefined {
  const p = parent.name === 'w:p' ? parent : (function up(e: XmlElement | null): XmlElement | null { return !e || e.name === 'w:p' ? e : up(e.parent) })(parent)
  if (!p) return undefined
  const runs = paragraphRuns(p)
  if (!ref) return runs[0]
  // last run that comes before the reference node in document order
  const order = [...descendants(p)]
  const refAt = order.indexOf(ref as XmlElement)
  let best: XmlElement | undefined
  for (const r of runs) {
    if (order.indexOf(r) < refAt) best = r
  }
  return best ?? runs[0]
}
