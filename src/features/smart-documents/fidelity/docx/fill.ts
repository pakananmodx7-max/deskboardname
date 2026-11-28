import { openPackage, readPart, savePackage, writePart } from '../package.ts'
import { cloneNode, firstChild, insertBefore, isElement, parseXml, removeNode, serializeXml, closest, type XmlElement, type XmlNode } from '../xml/lossless.ts'
import { between, blockUnits, findAnchors, stripAnchors, type AnchorRef, type ResolvedAnchor } from './anchors.ts'
import { mainDocumentParts, paragraphRuns, setRangeText } from './paragraph.ts'

/**
 * Fill engine: instrumented DOCX + values → generated DOCX.
 * Only text inside anchors changes; repeatable blocks are cloned from their
 * prototype so every copy keeps the prototype's exact formatting. Parts
 * without anchors are written back byte-identical.
 */

export interface FieldTarget extends AnchorRef {
  /** value key, relative to the enclosing block item */
  key: string
  /** key of the block whose items carry this field (null = document level) */
  block?: string | null
  /** what to do when the value is empty */
  whenEmpty?: 'keep' | 'remove-paragraph'
}

export interface BlockTarget extends AnchorRef {
  key: string
  /** enclosing block (null = document level) */
  parent?: string | null
  unit?: 'paragraph' | 'row'
}

export interface DocxManifest {
  fields: FieldTarget[]
  blocks: BlockTarget[]
}

/** Values of one scope: the document, or one item of a repeatable block. */
export interface RenderItem {
  fields: Record<string, string>
  blocks?: Record<string, RenderItem[]>
}

export interface FieldChange {
  key: string
  /** block path with item numbers, e.g. "groups[2].members[1]" ("" = document level) */
  scope: string
  part: string
  before: string
  after: string
}

export interface FillReport {
  /** document-level fields whose text differs from the template's */
  changes: FieldChange[]
  /** every field that was written (changed or not) */
  fieldsWritten: number
  blocks: { key: string; scope: string; prototypeUnits: number; items: number }[]
  /** anchors named in the manifest that the file does not contain */
  missing: string[]
  partsChanged: string[]
}

export interface FillOptions {
  /** remove this system's bookmarks from the result (default true) */
  stripAnchors?: boolean
  /** restrict to these parts (default: document, headers, footers, notes) */
  parts?: string[]
}

export async function fillDocx(instrumented: Uint8Array, manifest: DocxManifest, data: RenderItem, options: FillOptions = {}): Promise<{ bytes: Uint8Array; report: FillReport }> {
  const pkg = await openPackage(instrumented)
  const report: FillReport = { changes: [], fieldsWritten: 0, blocks: [], missing: [], partsChanged: [] }
  const found = new Set<string>()
  for (const part of options.parts ?? mainDocumentParts(pkg.order)) {
    const source = readPart(pkg, part)
    const doc = parseXml(source)
    fillScope([doc.root], manifest, null, data, '', part, report, found)
    if (options.stripAnchors !== false) stripAnchors(doc.root)
    const out = serializeXml(doc)
    if (out !== source) {
      writePart(pkg, part, out)
      report.partsChanged.push(part)
    }
  }
  for (const f of manifest.fields) if (!found.has(`f:${f.block ?? ''}:${f.key}:${f.bookmark ?? f.tag}`)) report.missing.push(f.bookmark ?? f.tag ?? f.key)
  for (const b of manifest.blocks) if (!found.has(`b:${b.key}`)) report.missing.push(b.bookmark ?? b.tag ?? b.key)
  return { bytes: await savePackage(pkg), report }
}

function fillScope(scope: XmlNode[], manifest: DocxManifest, blockKey: string | null, item: RenderItem, path: string, part: string, report: FillReport, found: Set<string>): void {
  // 1) expand the blocks that belong to this scope (outer before inner)
  for (const block of manifest.blocks) {
    if ((block.parent ?? null) !== blockKey) continue
    for (const anchor of findAnchors(scope, block)) {
      found.add(`b:${block.key}`)
      const units = blockUnits(anchor, block.unit ?? 'paragraph')
      if (units.length === 0) continue
      const container = units[0].parent as XmlElement
      const items = item.blocks?.[block.key] ?? []
      report.blocks.push({ key: block.key, scope: path, prototypeUnits: units.length, items: items.length })
      items.forEach((child, i) => {
        const clones = units.map((u) => cloneNode(u))
        for (const c of clones) insertBefore(container, c, units[0])
        fillScope(clones, manifest, block.key, child, `${path}${path ? '.' : ''}${block.key}[${i + 1}]`, part, report, found)
      })
      // a block with no items is switched off, not broken: its anchors exist in the template
      if (items.length === 0) markPresent(units, manifest, block.key, found)
      for (const u of units) removeNode(u)
      // an anchor that sat outside the removed units (content control wrapper) stays as an empty wrapper
    }
  }
  // 2) fill the fields of this scope
  for (const field of manifest.fields) {
    if ((field.block ?? null) !== blockKey) continue
    for (const anchor of findAnchors(scope, field)) {
      found.add(`f:${field.block ?? ''}:${field.key}:${field.bookmark ?? field.tag}`)
      const value = item.fields[field.key] ?? ''
      const before = writeField(anchor, value)
      report.fieldsWritten++
      // inside a block the "before" text is the prototype's, not this item's previous value:
      // item-level changes are reported from the data diff (changes.ts), not from the file
      if (blockKey === null && before !== value) report.changes.push({ key: field.key, scope: path, part, before, after: value })
      if (value === '' && field.whenEmpty === 'remove-paragraph') {
        const p = closest(anchor.start, 'w:p')
        if (p && paragraphRuns(p).every((r) => !r.children.some((c) => isElement(c, 'w:t') || isElement(c, 'w:drawing')))) removeNode(p)
      }
    }
  }
}

function markPresent(units: XmlNode[], manifest: DocxManifest, blockKey: string, found: Set<string>): void {
  for (const f of manifest.fields) {
    if ((f.block ?? null) === blockKey && findAnchors(units, f).length > 0) found.add(`f:${f.block ?? ''}:${f.key}:${f.bookmark ?? f.tag}`)
  }
  for (const b of manifest.blocks) {
    if ((b.parent ?? null) !== blockKey || findAnchors(units, b).length === 0) continue
    found.add(`b:${b.key}`)
    markPresent(units, manifest, b.key, found)
  }
}

function writeField(anchor: ResolvedAnchor, value: string): string {
  if (anchor.kind === 'sdt') {
    const content = firstChild(anchor.start, 'w:sdtContent')
    if (!content) return ''
    // block-level control: write into its first paragraph
    const p = content.children.find((c): c is XmlElement => isElement(c, 'w:p'))
    const host = p ?? content
    const pPr = p ? firstChild(p, 'w:pPr') : undefined
    return setRangeText(host.children.filter((c) => c !== pPr), value, { parent: host, after: pPr ?? null })
  }
  if (!anchor.end) throw new Error('จุดยึดไม่มีจุดสิ้นสุด (w:bookmarkEnd)')
  const nodes = between(anchor.start, anchor.end)
  if (!nodes) throw new Error('จุดยึดของช่องข้อมูลต้องเริ่มและจบในย่อหน้าเดียวกัน')
  return setRangeText(nodes, value, { parent: anchor.start.parent as XmlElement, after: anchor.start })
}
