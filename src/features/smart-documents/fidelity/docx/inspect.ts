import { openPackage, readPart, type OoxmlPackage } from '../package.ts'
import { closest, descendants, firstChild, getAttr, parseXml, serializeNode, type XmlElement } from '../xml/lossless.ts'
import { listAnchors } from './anchors.ts'
import { allParagraphs, mainDocumentParts, paragraphRuns, paragraphStyle, paragraphText } from './paragraph.ts'

export interface ParagraphInfo {
  index: number
  text: string
  style: string | null
  inTable: boolean
  /** formatting signature: equal signatures = same paragraph and run formatting */
  format: string
  /** paragraph properties only */
  paragraphFormat: string
  /** the distinct run formattings used in the paragraph */
  runFormats: string[]
}

export interface DocxInspection {
  parts: string[]
  paragraphs: ParagraphInfo[]
  fonts: string[]
  page: { widthTwips: number | null; heightTwips: number | null; orientation: string; margins: Record<string, number> } | null
  headers: string[]
  footers: string[]
  images: number
  tables: number
  bookmarks: string[]
  contentControls: string[]
}

const RSID = /\sw:rsid[A-Za-z]*="[^"]*"/g

/**
 * Formatting signature of a paragraph, independent of its text and of how
 * the text is split into runs: paragraph properties + the sequence of
 * distinct run formattings (adjacent equal ones merged).
 */
export function formatSignature(p: XmlElement): string {
  const pPr = firstChild(p, 'w:pPr')
  const parts: string[] = [pPr ? serializeNode(pPr).replace(RSID, '') : '']
  let last: string | null = null
  for (const run of paragraphRuns(p)) {
    const rPr = firstChild(run, 'w:rPr')
    const sig = rPr ? serializeNode(rPr).replace(RSID, '') : ''
    if (sig !== last) parts.push(sig)
    last = sig
  }
  return parts.join('|')
}

export function formatParts(p: XmlElement): { paragraphFormat: string; runFormats: string[] } {
  const pPr = firstChild(p, 'w:pPr')
  const runs = new Set<string>()
  for (const run of paragraphRuns(p)) {
    const rPr = firstChild(run, 'w:rPr')
    runs.add(rPr ? serializeNode(rPr).replace(RSID, '') : '')
  }
  return { paragraphFormat: pPr ? serializeNode(pPr).replace(RSID, '') : '', runFormats: [...runs].sort() }
}

export function inspectPart(xml: string): { paragraphs: ParagraphInfo[]; root: XmlElement } {
  const doc = parseXml(xml)
  const paragraphs = allParagraphs(doc.root).map((p, index) => ({
    index,
    text: paragraphText(p),
    style: paragraphStyle(p),
    inTable: closest(p, 'w:tc') !== null,
    format: formatSignature(p),
    ...formatParts(p),
  }))
  return { paragraphs, root: doc.root }
}

export async function inspectDocx(input: Uint8Array | OoxmlPackage): Promise<DocxInspection> {
  const pkg = input instanceof Uint8Array ? await openPackage(input) : input
  if (!pkg.parts.has('word/document.xml')) throw new Error('ไม่ใช่ไฟล์ Word (.docx)')
  const { paragraphs, root } = inspectPart(readPart(pkg, 'word/document.xml'))
  const fonts = new Set<string>()
  for (const path of mainDocumentParts(pkg.order).concat(pkg.parts.has('word/styles.xml') ? ['word/styles.xml'] : [])) {
    for (const m of readPart(pkg, path).matchAll(/<w:rFonts\b[^>]*>/g)) {
      for (const a of m[0].matchAll(/\sw:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"/g)) fonts.add(a[1])
    }
  }
  let page: DocxInspection['page'] = null
  const sect = [...descendants(root, 'w:sectPr')].pop()
  if (sect) {
    const size = firstChild(sect, 'w:pgSz')
    const mar = firstChild(sect, 'w:pgMar')
    const margins: Record<string, number> = {}
    if (mar) for (const k of ['top', 'right', 'bottom', 'left', 'header', 'footer']) margins[k] = Number(getAttr(mar, `w:${k}`) ?? 0)
    page = {
      widthTwips: size ? Number(getAttr(size, 'w:w')) : null,
      heightTwips: size ? Number(getAttr(size, 'w:h')) : null,
      orientation: (size && getAttr(size, 'w:orient')) || 'portrait',
      margins,
    }
  }
  const anchors = listAnchors(root)
  return {
    parts: [...pkg.order],
    paragraphs,
    fonts: [...fonts].sort(),
    page,
    headers: pkg.order.filter((p) => /^word\/header\d*\.xml$/.test(p)),
    footers: pkg.order.filter((p) => /^word\/footer\d*\.xml$/.test(p)),
    images: pkg.order.filter((p) => p.startsWith('word/media/')).length,
    tables: [...descendants(root, 'w:tbl')].length,
    bookmarks: anchors.bookmarks,
    contentControls: anchors.tags,
  }
}
