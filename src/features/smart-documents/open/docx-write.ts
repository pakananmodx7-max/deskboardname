import { openPackage, readPart, savePackage, writePart } from '../fidelity/package.ts'
import { textNodes } from '../fidelity/docx/paragraph.ts'
import { childElements, cloneNode, descendants, firstChild, fragment, insertBefore, isElement, parseXml, removeNode, serializeXml, setAttr, type XmlElement } from '../fidelity/xml/lossless.ts'
import { blockItems, cellParagraphs, editableRuns, headerFooterParts, partPrefix, partRoot, rowCells, runText, tableRows } from './docx-read.ts'
import { contentOf, distribute, isOther, isTable, resolveSources, type OpenBlock, type OpenContent, type OpenParagraph, type OpenRow, type OpenTable } from './model.ts'
import type { JsonObject } from '../core/index.ts'

/**
 * Writes an opened document back into a COPY of its original Word file.
 *
 * Only what the content changed is touched: a paragraph whose text is the same keeps every byte;
 * a changed paragraph keeps its runs and their formatting, and only the text inside them moves
 * (`distribute`). A new paragraph or row is a copy of the one it is `like`, so it has the same
 * fonts, indents, borders and numbering. Removed blocks are removed. Styles, numbering, pictures,
 * header/footer parts that did not change, and every other part of the package keep their bytes.
 *
 * A paragraph that ends a section (it carries the page setup of the pages before it) is never
 * dropped: if the content no longer has it, it stays as an empty paragraph, so the page setup of
 * the document cannot be lost by deleting text.
 */

export interface WriteReport {
  paragraphsChanged: number
  paragraphsAdded: number
  blocksRemoved: number
  rowsAdded: number
  rowsRemoved: number
  partsChanged: string[]
  /** blocks of the content that pointed at nothing and had nothing to borrow formatting from (written plain) */
  plain: number
}

const stripForCopy = (el: XmlElement): XmlElement => {
  // a copy must not repeat what Word requires to be unique, nor a section break or a picture
  for (const d of [...descendants(el)]) {
    if (/^w:(bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd|commentReference|sectPr|footnoteReference|endnoteReference)$/.test(d.name)) removeNode(d)
    else if (d.name === 'w:r' && childElements(d).some((c) => /^(w:drawing|w:pict|w:object|w:fldChar|w:instrText)$/.test(c.name))) removeNode(d)
  }
  for (const d of [el, ...descendants(el)]) {
    d.open = d.open.replace(/\s(w14:paraId|w14:textId|w:rsidR|w:rsidRPr|w:rsidRDefault|w:rsidP|w:rsidDel|w:rsidTr)="[^"]*"/g, '')
  }
  return el
}

/** sets the text of a paragraph through its own runs; returns whether anything changed */
function setParagraphText(p: XmlElement, text: string): boolean {
  const runs = editableRuns(p)
  const before = runs.map(runText)
  if (before.join('') === text) return false
  if (runs.length === 0) {
    // no text run yet: a new one with the formatting of the paragraph mark
    const run = fragment('<w:r></w:r>')
    const pPr = firstChild(p, 'w:pPr')
    const markRPr = pPr && firstChild(pPr, 'w:rPr')
    if (markRPr) run.children.push(cloneNode(markRPr, run))
    for (const n of textNodes(text)) { n.parent = run; run.children.push(n) }
    p.children.push(run)
    run.parent = p
    return true
  }
  const next = distribute(before, text)
  runs.forEach((run, i) => {
    if (next[i] === before[i]) return
    for (const c of childElements(run)) if (/^w:(t|tab|br|cr|noBreakHyphen|softHyphen)$/.test(c.name)) removeNode(c)
    for (const n of textNodes(next[i])) { n.parent = run; run.children.push(n) }
  })
  return true
}

function setCellText(tc: XmlElement, texts: string[], report: WriteReport): void {
  const paragraphs = cellParagraphs(tc)
  const model = paragraphs[paragraphs.length - 1]
  texts.forEach((text, i) => {
    let p = paragraphs[i]
    if (!p) {
      p = stripForCopy(cloneNode(model ?? fragment('<w:p/>')))
      const anchor = paragraphs[paragraphs.length - 1]
      const at = anchor ? tc.children.indexOf(anchor) + 1 + (i - paragraphs.length) : tc.children.length
      tc.children.splice(Math.min(at, tc.children.length), 0, p)
      p.parent = tc
      setParagraphText(p, '')
      report.paragraphsAdded++
    }
    if (setParagraphText(p, text)) report.paragraphsChanged++
  })
  // fewer paragraphs: the extra ones go, but a cell always keeps one (Word requires it)
  for (let i = paragraphs.length - 1; i >= Math.max(1, texts.length); i--) {
    removeNode(paragraphs[i])
    report.blocksRemoved++
  }
}

const emptyCellRow = (tr: XmlElement) => {
  for (const tc of rowCells(tr)) for (const p of cellParagraphs(tc)) for (const run of editableRuns(p)) for (const c of childElements(run)) if (/^w:(t|tab|br|cr)$/.test(c.name)) removeNode(c)
}

/**
 * Rows of a table in content order. A row is the original row with its id (the first time it
 * appears), or a copy of the row it is `like` (else of the row before it), emptied and then filled.
 * `own` are the rows of THIS table element (a copied table has copied rows); `all` are the rows of
 * every table of the part, for a row that borrows its formatting from another table.
 */
function writeTable(tbl: XmlElement, table: OpenTable, own: Map<string, XmlElement>, all: Map<string, XmlElement>, report: WriteReport): void {
  const sources = resolveSources(table.rows as OpenRow[], (id) => own.has(id) || all.has(id))
  const existing = tableRows(tbl)
  const built: XmlElement[] = (table.rows as OpenRow[]).map((row, i) => {
    const { source, isNew } = sources[i]
    let tr: XmlElement
    if (source && !isNew && own.has(source)) tr = own.get(source)!
    else {
      const model = (source && (own.get(source) ?? all.get(source))) || existing[existing.length - 1]
      tr = stripForCopy(cloneNode(model ?? fragment('<w:tr><w:tc><w:p/></w:tc></w:tr>')))
      // a copied row of a vertically merged column starts its own cell
      for (const tc of rowCells(tr)) {
        const tcPr = firstChild(tc, 'w:tcPr')
        const vMerge = tcPr && firstChild(tcPr, 'w:vMerge')
        if (vMerge && /w:val="restart"/.test(vMerge.open)) vMerge.open = vMerge.open.replace(/\s*w:val="restart"/, '')
      }
      emptyCellRow(tr)
      report.rowsAdded++
    }
    const cells = rowCells(tr)
    ;(row.cells ?? []).forEach((texts, ci) => {
      if (cells[ci]) setCellText(cells[ci], Array.isArray(texts) ? texts.map(String) : [String(texts)], report)
    })
    return tr
  })
  const kept = new Set(built)
  for (const tr of existing) if (!kept.has(tr)) report.rowsRemoved++
  // the table keeps its properties and grid; its rows are the built ones, in content order
  tbl.children = tbl.children.filter((c) => !(isElement(c) && c.name === 'w:tr'))
  for (const tr of built) { tr.parent = tbl; tbl.children.push(tr) }
}

const rowsOf = (tbl: XmlElement, id: string) => new Map(tableRows(tbl).map((tr, ri) => [`${id}r${ri}`, tr]))

function newTable(table: OpenTable): XmlElement {
  const cols = Math.max(1, ...(table.rows as OpenRow[]).map((r) => r.cells?.length ?? 1))
  const width = Math.floor(9000 / cols)
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  const rows = (table.rows as OpenRow[]).map((r) => `<w:tr>${Array.from({ length: cols }, (_, i) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${((r.cells?.[i] ?? ['']) as string[]).map(() => '<w:p/>').join('') || '<w:p/>'}</w:tc>`).join('')}</w:tr>`).join('')
  const tbl = fragment(`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`)
  ;(table.rows as OpenRow[]).forEach((r, ri) => rowCells(tableRows(tbl)[ri]).forEach((tc, ci) => cellParagraphs(tc).forEach((p, pi) => setParagraphText(p, String(r.cells?.[ci]?.[pi] ?? '')))))
  return tbl
}

/** rewrites one container (body, header, footer) from its blocks */
function writeContainer(container: XmlElement, blocks: OpenBlock[], prefix: string, report: WriteReport): boolean {
  const items = blockItems(container, prefix)
  const byId = new Map(items.map((i) => [i.id, i]))
  const rows = new Map<string, XmlElement>()
  for (const i of items) if (i.kind === 't') tableRows(i.el).forEach((tr, ri) => rows.set(`${i.id}r${ri}`, tr))
  const before = serializeNode(container)

  const paragraphs = blocks.filter((b): b is OpenParagraph => !isTable(b) && !isOther(b))
  const tables = blocks.filter((b): b is OpenTable => isTable(b))
  const pSources = resolveSources(paragraphs, (id) => byId.get(id)?.kind === 'p')
  const tSources = resolveSources(tables, (id) => byId.get(id)?.kind === 't')
  const pAt = new Map(paragraphs.map((b, i) => [b, pSources[i]]))
  const tAt = new Map(tables.map((b, i) => [b, tSources[i]]))

  const out: XmlElement[] = []
  const used = new Set<XmlElement>()
  for (const block of blocks) {
    if (isOther(block)) {
      const item = byId.get(block.id)
      if (item && item.kind === 'o' && !used.has(item.el)) { out.push(item.el); used.add(item.el) }
      continue
    }
    if (isTable(block)) {
      const { source, isNew } = tAt.get(block)!
      const original = source ? byId.get(source)!.el : null
      const table = original && !isNew ? original : original ? stripForCopy(cloneNode(original)) : newTable(block)
      if (original) writeTable(table, block, rowsOf(table, source!), rows, report)
      out.push(table)
      used.add(table)
      continue
    }
    const { source, isNew } = pAt.get(block)!
    let p: XmlElement
    if (source && !isNew) p = byId.get(source)!.el
    else {
      p = source ? stripForCopy(cloneNode(byId.get(source)!.el)) : fragment('<w:p/>')
      if (!source) report.plain++
      report.paragraphsAdded++
    }
    if (setParagraphText(p, String(block.text ?? '')) && !isNew) report.paragraphsChanged++
    out.push(p)
    used.add(p)
  }

  // a paragraph that ends a section is never lost: it stays, emptied, after the last block before it
  for (const [idx, item] of items.entries()) {
    if (used.has(item.el)) continue
    const pPr = item.kind === 'p' ? firstChild(item.el, 'w:pPr') : undefined
    if (!(pPr && firstChild(pPr, 'w:sectPr'))) {
      report.blocksRemoved++
      continue
    }
    setParagraphText(item.el, '')
    let at = -1
    for (let k = idx - 1; k >= 0 && at < 0; k--) at = out.indexOf(items[k].el)
    out.splice(at + 1, 0, item.el)
    used.add(item.el)
  }

  // replace the blocks of the container, keeping everything that is not a block (sectPr, bookmarks between blocks) in place
  const blockEls = new Set(items.map((i) => i.el))
  const rest = container.children.filter((c) => !(isElement(c) && blockEls.has(c)))
  const sectPr = rest.find((c) => isElement(c, 'w:sectPr'))
  container.children = rest.filter((c) => c !== sectPr)
  for (const el of out) insertBefore(container, el, null)
  if (sectPr) insertBefore(container, sectPr, null)
  // Word requires a body (and a header) to hold at least one paragraph
  if (!out.length) insertBefore(container, fragment('<w:p/>'), sectPr ?? null)
  return serializeNode(container) !== before
}

function serializeNode(el: XmlElement): string {
  return el.open + el.children.map((c) => (c.kind === 'text' ? c.raw : serializeNode(c))).join('') + el.close
}

function applyPage(body: XmlElement, page: OpenContent['page']): boolean {
  if (!page.orientation && !page.marginsCm) return false
  const sections = [...descendants(body, 'w:sectPr')]
  for (const s of sections) {
    const pgSz = firstChild(s, 'w:pgSz')
    if (pgSz && page.orientation) {
      const w = Number(/w:w="(\d+)"/.exec(pgSz.open)?.[1] ?? 11906)
      const h = Number(/w:h="(\d+)"/.exec(pgSz.open)?.[1] ?? 16838)
      const landscape = page.orientation === 'landscape'
      setAttr(pgSz, 'w:w', String(landscape ? Math.max(w, h) : Math.min(w, h)))
      setAttr(pgSz, 'w:h', String(landscape ? Math.min(w, h) : Math.max(w, h)))
      if (landscape) setAttr(pgSz, 'w:orient', 'landscape')
      else pgSz.open = pgSz.open.replace(/\s*w:orient="[^"]*"/, '')
    }
    const pgMar = firstChild(s, 'w:pgMar')
    if (pgMar && page.marginsCm) {
      for (const side of ['top', 'right', 'bottom', 'left'] as const) {
        const v = page.marginsCm[side]
        if (typeof v === 'number' && Number.isFinite(v)) setAttr(pgMar, `w:${side}`, String(Math.round(v * 567)))
      }
    }
  }
  return sections.length > 0
}

export interface WriteOptions {
  /**
   * Yellow highlighting marks the editable parts of a school template in the editor only: it is
   * removed from every text part of the file that is handed out (Word, and the PDF made from it).
   */
  removeYellowHighlight?: boolean
}

const YELLOW = /<w:highlight\s+w:val="yellow"\s*\/>/g

export async function writeOpenDocument(original: Uint8Array, data: JsonObject, options: WriteOptions = {}): Promise<{ bytes: Uint8Array; report: WriteReport }> {
  const content = contentOf(data)
  const pkg = await openPackage(original)
  const report: WriteReport = { paragraphsChanged: 0, paragraphsAdded: 0, blocksRemoved: 0, rowsAdded: 0, rowsRemoved: 0, partsChanged: [], plain: 0 }

  const doc = parseXml(readPart(pkg, 'word/document.xml'))
  const realDoc = childElements(doc.root).find((e) => e.name === 'w:document')
  const realBody = realDoc && firstChild(realDoc, 'w:body')
  if (!realBody) throw new Error('ไฟล์ Word นี้ไม่มีเนื้อหา (ไม่พบ w:body)')
  const changedBody = writeContainer(realBody, content.body, '', report)
  const changedPage = applyPage(realBody, content.page)
  if (changedBody || changedPage) {
    writePart(pkg, 'word/document.xml', serializeXml(doc))
    report.partsChanged.push('word/document.xml')
  }

  const { header, footer } = headerFooterParts(pkg)
  for (const [path, blocks] of [...header.map((p) => [p, content.header] as const), ...footer.map((p) => [p, content.footer] as const)]) {
    const prefix = partPrefix(path)
    const mine = blocks.filter((b) => String(b.id ?? (b as { like?: string }).like ?? '').startsWith(prefix))
    // a part whose blocks are not in the content at all (the content was made before it was read) is left alone
    if (!blocks.some((b) => String(b.id ?? (b as { like?: string }).like ?? '').startsWith(prefix))) continue
    const xml = readPart(pkg, path)
    const parsed = parseXml(xml)
    const root = childElements(parsed.root).find((e) => e.name === 'w:hdr' || e.name === 'w:ftr')
    if (!root || !partRoot(xml)) continue
    if (writeContainer(root, mine, prefix, report)) {
      writePart(pkg, path, serializeXml(parsed))
      report.partsChanged.push(path)
    }
  }
  if (options.removeYellowHighlight) {
    for (const path of [...pkg.parts.keys()]) {
      if (!/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(path)) continue
      const xml = readPart(pkg, path)
      if (xml.search(YELLOW) < 0) continue
      writePart(pkg, path, xml.replace(YELLOW, ''))
      if (!report.partsChanged.includes(path)) report.partsChanged.push(path)
    }
  }
  return { bytes: report.partsChanged.length ? await savePackage(pkg) : original, report }
}
