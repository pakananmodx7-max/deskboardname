import { xmlSafeText } from '../../export/xml-safe.ts'
/**
 * Lossless XML model for OOXML parts (ADR-0014).
 *
 * Every node keeps the exact source text of its tags and text, so
 * serialize(parse(xml)) === xml byte for byte, and an edit changes only the
 * nodes it touches. No DOM, no dependency: runs in the browser, Node and
 * Deno. It is NOT a validating parser — it handles what Word, Excel and
 * LibreOffice write (elements, attributes, text, CDATA, comments, PIs).
 */

export interface XmlElement {
  kind: 'element'
  /** qualified name, e.g. "w:p" */
  name: string
  /** raw open tag exactly as in the source, e.g. `<w:p w:rsidR="00A1">` or `<w:tab/>` */
  open: string
  selfClosing: boolean
  children: XmlNode[]
  /** raw close tag ("" when self-closing) */
  close: string
  parent: XmlElement | null
}

export interface XmlText {
  kind: 'text'
  /** raw (still entity-encoded) text, or a raw comment / CDATA / PI / doctype */
  raw: string
  /** true for comments, CDATA, PIs, doctype: never treated as character data */
  opaque: boolean
  parent: XmlElement | null
}

export type XmlNode = XmlElement | XmlText

export interface XmlDocument {
  /** everything is a child of this synthetic root (prolog, root element, trailing whitespace) */
  root: XmlElement
}

const NAME_END = /[\s/>]/

export function parseXml(source: string): XmlDocument {
  const root: XmlElement = { kind: 'element', name: '#document', open: '', selfClosing: false, children: [], close: '', parent: null }
  let current = root
  let i = 0
  const n = source.length
  while (i < n) {
    const lt = source.indexOf('<', i)
    if (lt < 0) {
      current.children.push({ kind: 'text', raw: source.slice(i), opaque: false, parent: current })
      break
    }
    if (lt > i) current.children.push({ kind: 'text', raw: source.slice(i, lt), opaque: false, parent: current })
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4)
      if (end < 0) throw new Error('XML: unterminated comment')
      current.children.push({ kind: 'text', raw: source.slice(lt, end + 3), opaque: true, parent: current })
      i = end + 3
    } else if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9)
      if (end < 0) throw new Error('XML: unterminated CDATA')
      current.children.push({ kind: 'text', raw: source.slice(lt, end + 3), opaque: true, parent: current })
      i = end + 3
    } else if (source.startsWith('<?', lt) || source.startsWith('<!', lt)) {
      const end = source.indexOf('>', lt)
      if (end < 0) throw new Error('XML: unterminated declaration')
      current.children.push({ kind: 'text', raw: source.slice(lt, end + 1), opaque: true, parent: current })
      i = end + 1
    } else if (source[lt + 1] === '/') {
      const end = source.indexOf('>', lt)
      if (end < 0) throw new Error('XML: unterminated close tag')
      const name = source.slice(lt + 2, end).trim()
      if (current === root || current.name !== name) throw new Error(`XML: unexpected </${name}> (open: ${current.name})`)
      current.close = source.slice(lt, end + 1)
      current = current.parent as XmlElement
      i = end + 1
    } else {
      const end = tagEnd(source, lt)
      const open = source.slice(lt, end + 1)
      let j = 1
      while (j < open.length && !NAME_END.test(open[j])) j++
      const selfClosing = open[open.length - 2] === '/'
      const el: XmlElement = { kind: 'element', name: open.slice(1, j), open, selfClosing, children: [], close: '', parent: current }
      current.children.push(el)
      if (!selfClosing) current = el
      i = end + 1
    }
  }
  if (current !== root) throw new Error(`XML: <${current.name}> is not closed`)
  return { root }
}

/** index of the ">" that ends the tag starting at `lt` (quotes may contain ">") */
function tagEnd(source: string, lt: number): number {
  let quote = ''
  for (let i = lt + 1; i < source.length; i++) {
    const c = source[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") quote = c
    else if (c === '>') return i
  }
  throw new Error('XML: unterminated tag')
}

export function serializeNode(node: XmlNode): string {
  if (node.kind === 'text') return node.raw
  if (node.selfClosing) return node.open
  let out = node.open
  for (const child of node.children) out += serializeNode(child)
  return out + node.close
}

export function serializeXml(doc: XmlDocument): string {
  return doc.root.children.map(serializeNode).join('')
}

// ── text / attribute helpers ─────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function decodeXml(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, ref: string) => {
    if (ref[0] === '#') {
      const code = ref[1] === 'x' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[ref] ?? m
  })
}

export function encodeXmlText(text: string): string {
  // a character XML 1.0 cannot hold would make Word refuse the whole file (export/xml-safe.ts)
  return xmlSafeText(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function encodeXmlAttr(text: string): string {
  return encodeXmlText(text).replace(/"/g, '&quot;')
}

/** decoded character data of the direct text children */
export function textOf(el: XmlElement): string {
  let out = ''
  for (const c of el.children) if (c.kind === 'text' && !c.opaque) out += decodeXml(c.raw)
  return out
}

export function getAttr(el: XmlElement, name: string): string | undefined {
  const m = new RegExp(`\\s${escapeRe(name)}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(el.open)
  return m ? decodeXml(m[2] ?? m[3] ?? '') : undefined
}

/** Sets (or adds) one attribute; the rest of the open tag stays byte-identical. */
export function setAttr(el: XmlElement, name: string, value: string): void {
  const re = new RegExp(`(\\s${escapeRe(name)}\\s*=\\s*)("[^"]*"|'[^']*')`)
  const encoded = `"${encodeXmlAttr(value)}"`
  if (re.test(el.open)) el.open = el.open.replace(re, (_m, pre: string) => pre + encoded)
  else el.open = el.open.replace(/\s*(\/?)>$/, (_m, slash: string) => ` ${name}=${encoded}${slash}>`)
}

export function removeAttr(el: XmlElement, name: string): void {
  el.open = el.open.replace(new RegExp(`\\s${escapeRe(name)}\\s*=\\s*("[^"]*"|'[^']*')`), '')
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ── tree helpers ─────────────────────────────────────────────────────

export function isElement(node: XmlNode | undefined | null, name?: string): node is XmlElement {
  return !!node && node.kind === 'element' && (name === undefined || node.name === name)
}

export function childElements(el: XmlElement, name?: string): XmlElement[] {
  return el.children.filter((c): c is XmlElement => isElement(c, name))
}

export function firstChild(el: XmlElement, name: string): XmlElement | undefined {
  return el.children.find((c): c is XmlElement => isElement(c, name))
}

/** depth-first, document order */
export function* descendants(el: XmlElement, name?: string): Generator<XmlElement> {
  for (const c of el.children) {
    if (c.kind !== 'element') continue
    if (name === undefined || c.name === name) yield c
    yield* descendants(c, name)
  }
}

export function closest(node: XmlNode, name: string): XmlElement | null {
  let p: XmlElement | null = node.kind === 'element' ? node : node.parent
  while (p && p.name !== name) p = p.parent
  return p
}

export function cloneNode<T extends XmlNode>(node: T, parent: XmlElement | null = null): T {
  if (node.kind === 'text') return { ...node, parent } as T
  const copy: XmlElement = { ...node, children: [], parent }
  copy.children = node.children.map((c) => cloneNode(c, copy))
  return copy as T
}

/** Builds an element from an XML fragment string (one root element). */
export function fragment(xml: string): XmlElement {
  const el = parseXml(xml).root.children[0]
  if (!isElement(el)) throw new Error('fragment: expected an element')
  el.parent = null
  return el
}

export function insertBefore(parent: XmlElement, node: XmlNode, ref: XmlNode | null): void {
  node.parent = parent
  const at = ref ? parent.children.indexOf(ref) : -1
  if (at < 0) parent.children.push(node)
  else parent.children.splice(at, 0, node)
}

export function insertAfter(parent: XmlElement, node: XmlNode, ref: XmlNode): void {
  node.parent = parent
  const at = parent.children.indexOf(ref)
  parent.children.splice(at < 0 ? parent.children.length : at + 1, 0, node)
}

export function removeNode(node: XmlNode): void {
  const p = node.parent
  if (!p) return
  const at = p.children.indexOf(node)
  if (at >= 0) p.children.splice(at, 1)
  node.parent = null
}

/** Replaces the character data of an element with one text node. */
export function setText(el: XmlElement, text: string): void {
  if (el.selfClosing) {
    el.selfClosing = false
    el.open = el.open.replace(/\s*\/>$/, '>')
    el.close = `</${el.name}>`
  }
  el.children = [{ kind: 'text', raw: encodeXmlText(text), opaque: false, parent: el }]
}
