import { openPackage, readPart, type OoxmlPackage } from '../fidelity/package.ts'
import { paragraphRuns } from '../fidelity/docx/paragraph.ts'
import { childElements, decodeXml, firstChild, getAttr, isElement, parseXml, textOf, type XmlElement } from '../fidelity/xml/lossless.ts'
import type { OpenBlock, OpenContent, OpenRow } from './model.ts'

/**
 * Reads a Word file into (1) the document's content — the text of every block, which becomes the
 * document's data — and (2) its Skeleton — the formatting of every block, read from the original
 * and used to draw the page. The Skeleton is never stored: it is read again from the original file.
 *
 * Block ids are positions in the original: body paragraphs p0, p1 …, tables t0 …, anything else
 * o0 …; table rows t0r0 …; header and footer blocks carry their part ("header1:p0"). The writer
 * (docx-write.ts) finds the same elements by the same rule.
 */

// ── what a run is ──────────────────────────────────────────────────────

const TEXT_CHILD = new Set(['w:t', 'w:tab', 'w:br', 'w:cr', 'w:noBreakHyphen', 'w:softHyphen'])
const IGNORED_CHILD = new Set(['w:rPr', 'w:lastRenderedPageBreak', 'w:proofErr'])

/** a run that carries only text (and tabs / line breaks): its text can be rewritten without losing anything */
export function isTextRun(run: XmlElement): boolean {
  let any = false
  for (const c of childElements(run)) {
    if (IGNORED_CHILD.has(c.name)) continue
    if (!TEXT_CHILD.has(c.name)) return false
    // a page or column break is layout, not text
    if (c.name === 'w:br' && /w:type="(page|column)"/.test(c.open)) return false
    any = true
  }
  return any || childElements(run).every((c) => IGNORED_CHILD.has(c.name))
}

export function runText(run: XmlElement): string {
  let out = ''
  for (const c of childElements(run)) {
    if (c.name === 'w:t') out += textOf(c)
    else if (c.name === 'w:tab') out += '\t'
    else if (c.name === 'w:br' || c.name === 'w:cr') out += '\n'
    else if (c.name === 'w:noBreakHyphen') out += '‑'
  }
  return out
}

/** the text runs of a paragraph, in order — the unit the editor and the export share */
export const textRuns = (p: XmlElement): XmlElement[] => paragraphRuns(p).filter(isTextRun)

export const paragraphOwnText = (p: XmlElement): string => textRuns(p).map(runText).join('')

// ── ids ────────────────────────────────────────────────────────────────

export interface BodyItem { id: string; kind: 'p' | 't' | 'o'; el: XmlElement }

/** the blocks of a body / header / footer element in order, with their ids (the final sectPr is not a block) */
export function blockItems(container: XmlElement, prefix = ''): BodyItem[] {
  const counters = { p: 0, t: 0, o: 0 }
  const out: BodyItem[] = []
  for (const el of childElements(container)) {
    if (el.name === 'w:sectPr') continue
    // bookmarks and similar markers between blocks are not content
    if (/^w:(bookmarkStart|bookmarkEnd|proofErr|permStart|permEnd|commentRangeStart|commentRangeEnd|moveFromRangeStart|moveFromRangeEnd|moveToRangeStart|moveToRangeEnd)$/.test(el.name)) continue
    const kind = el.name === 'w:p' ? 'p' : el.name === 'w:tbl' ? 't' : 'o'
    out.push({ id: `${prefix}${kind}${counters[kind]++}`, kind, el })
  }
  return out
}

export const tableRows = (tbl: XmlElement): XmlElement[] => childElements(tbl, 'w:tr')
export const rowCells = (tr: XmlElement): XmlElement[] => childElements(tr, 'w:tc')
/** the paragraphs of a cell that are edited as its text (a table nested in the cell is kept as it is) */
export const cellParagraphs = (tc: XmlElement): XmlElement[] => childElements(tc, 'w:p')

export const bodyOf = (documentXml: string): XmlElement => {
  const root = parseXml(documentXml).root
  const doc = childElements(root).find((e) => e.name === 'w:document')
  const body = doc && firstChild(doc, 'w:body')
  if (!body) throw new Error('ไฟล์ Word นี้ไม่มีเนื้อหา (ไม่พบ w:body)')
  return body
}

export const HEADER_FOOTER = /^word\/(header|footer)(\d*)\.xml$/
export const partPrefix = (path: string) => `${path.replace(/^word\//, '').replace(/\.xml$/, '')}:`

/** every element of the part that holds blocks (w:hdr / w:ftr) */
export function partRoot(xml: string): XmlElement | null {
  const root = parseXml(xml).root
  return childElements(root).find((e) => e.name === 'w:hdr' || e.name === 'w:ftr') ?? null
}

export function headerFooterParts(pkg: OoxmlPackage): { header: string[]; footer: string[] } {
  const header: string[] = []
  const footer: string[] = []
  for (const path of [...pkg.parts.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    const m = HEADER_FOOTER.exec(path)
    if (m) (m[1] === 'header' ? header : footer).push(path)
  }
  return { header, footer }
}

// ── formatting ─────────────────────────────────────────────────────────

export interface RunFormat {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  sizePt?: number
  font?: string
  color?: string
  highlight?: string
  vertAlign?: 'superscript' | 'subscript'
}

export interface ParagraphFormat {
  align: 'left' | 'center' | 'right' | 'justify' | 'distribute'
  leftCm: number
  rightCm: number
  firstLineCm: number
  hangingCm: number
  beforePt: number
  afterPt: number
  /** auto = multiple of a single line; exact / atLeast = points */
  line: { rule: 'auto'; value: number } | { rule: 'exact' | 'atLeast'; pt: number }
  tabsCm: number[]
  keepNext: boolean
  pageBreakBefore: boolean
  num: { numId: string; ilvl: number } | null
  styleName: string | null
  /** the run format of the paragraph mark (what new text in an empty paragraph gets) */
  mark: RunFormat
}

export type Segment = { kind: 'text'; run: number } | { kind: 'image'; src: string | null; widthCm: number; heightCm: number; name: string } | { kind: 'page-break' } | { kind: 'field-result'; text: string }

export interface SkParagraph {
  kind: 'p'
  id: string
  format: ParagraphFormat
  runs: { text: string; format: RunFormat }[]
  segments: Segment[]
  /** the section that ends with this paragraph */
  section: SkSection | null
}

export interface SkCell {
  paragraphs: SkParagraph[]
  span: number
  vMerge: 'restart' | 'continue' | null
  shade: string | null
  nested: boolean
  vAlign: 'top' | 'center' | 'bottom'
}

export interface SkRow { id: string; table: string; cells: SkCell[]; header: boolean }

export interface SkTable {
  kind: 't'
  id: string
  widthsCm: number[]
  rows: SkRow[]
  borders: boolean
  indentCm: number
  align: 'left' | 'center' | 'right'
}

export interface SkOther { kind: 'o'; id: string; text: string; name: string }

export interface SkSection {
  widthCm: number
  heightCm: number
  landscape: boolean
  marginsCm: { top: number; right: number; bottom: number; left: number }
  columns: number
  columnGapCm: number
  start: 'continuous' | 'nextPage' | 'evenPage' | 'oddPage' | 'nextColumn'
  header: string | null
  footer: string | null
}

export interface NumberingLevel { start: number; format: string; text: string; leftCm: number; hangingCm: number }

export interface Skeleton {
  blocks: Map<string, SkParagraph | SkTable | SkOther>
  rows: Map<string, SkRow>
  finalSection: SkSection
  numbering: Map<string, Map<number, NumberingLevel>>
  /** header/footer part path → block ids of that part */
  parts: Map<string, string[]>
  fonts: string[]
  /** things the page cannot show as they are in Word (reported, never hidden) */
  limits: string[]
}

const twipCm = (v: string | undefined | null) => (v ? Number(v) / 567 : 0)
const attr = (el: XmlElement | undefined, name: string) => (el ? getAttr(el, name) : undefined)
const on = (el: XmlElement | undefined) => !!el && !/w:val="(0|false|none)"/.test(el.open)

interface StyleDef { basedOn: string | null; pPr?: XmlElement; rPr?: XmlElement; name: string | null; type: string }

function readStyles(xml: string | null): { styles: Map<string, StyleDef>; defaults: { pPr?: XmlElement; rPr?: XmlElement }; defaultParagraph: string | null; tableStyles: Map<string, XmlElement | undefined> } {
  const styles = new Map<string, StyleDef>()
  const tableStyles = new Map<string, XmlElement | undefined>()
  const defaults: { pPr?: XmlElement; rPr?: XmlElement } = {}
  let defaultParagraph: string | null = null
  if (!xml) return { styles, defaults, defaultParagraph, tableStyles }
  const root = childElements(parseXml(xml).root).find((e) => e.name === 'w:styles')
  if (!root) return { styles, defaults, defaultParagraph, tableStyles }
  const docDefaults = firstChild(root, 'w:docDefaults')
  if (docDefaults) {
    const rd = firstChild(docDefaults, 'w:rPrDefault')
    const pd = firstChild(docDefaults, 'w:pPrDefault')
    defaults.rPr = rd && firstChild(rd, 'w:rPr')
    defaults.pPr = pd && firstChild(pd, 'w:pPr')
  }
  for (const s of childElements(root, 'w:style')) {
    const id = attr(s, 'w:styleId')
    if (!id) continue
    const type = attr(s, 'w:type') ?? 'paragraph'
    const based = firstChild(s, 'w:basedOn')
    const name = firstChild(s, 'w:name')
    styles.set(id, { basedOn: attr(based, 'w:val') ?? null, pPr: firstChild(s, 'w:pPr'), rPr: firstChild(s, 'w:rPr'), name: attr(name, 'w:val') ?? null, type })
    if (type === 'paragraph' && /w:default="(1|true)"/.test(s.open)) defaultParagraph = id
    if (type === 'table') tableStyles.set(id, firstChild(s, 'w:tblPr'))
  }
  return { styles, defaults, defaultParagraph, tableStyles }
}

function readNumbering(xml: string | null): Map<string, Map<number, NumberingLevel>> {
  const out = new Map<string, Map<number, NumberingLevel>>()
  if (!xml) return out
  const root = childElements(parseXml(xml).root).find((e) => e.name === 'w:numbering')
  if (!root) return out
  const abstract = new Map<string, Map<number, NumberingLevel>>()
  for (const a of childElements(root, 'w:abstractNum')) {
    const levels = new Map<number, NumberingLevel>()
    for (const lvl of childElements(a, 'w:lvl')) {
      const pPr = firstChild(lvl, 'w:pPr')
      const ind = pPr && firstChild(pPr, 'w:ind')
      levels.set(Number(attr(lvl, 'w:ilvl') ?? 0), {
        start: Number(attr(firstChild(lvl, 'w:start'), 'w:val') ?? 1),
        format: attr(firstChild(lvl, 'w:numFmt'), 'w:val') ?? 'decimal',
        text: attr(firstChild(lvl, 'w:lvlText'), 'w:val') ?? '',
        leftCm: twipCm(attr(ind, 'w:left') ?? attr(ind, 'w:start')),
        hangingCm: twipCm(attr(ind, 'w:hanging')),
      })
    }
    abstract.set(attr(a, 'w:abstractNumId') ?? '', levels)
  }
  for (const n of childElements(root, 'w:num')) {
    const levels = abstract.get(attr(firstChild(n, 'w:abstractNumId'), 'w:val') ?? '')
    if (levels) out.set(attr(n, 'w:numId') ?? '', levels)
  }
  return out
}

function applyRunProps(target: RunFormat, rPr: XmlElement | undefined, thai: boolean): void {
  if (!rPr) return
  const b = firstChild(rPr, thai ? 'w:bCs' : 'w:b') ?? firstChild(rPr, 'w:b')
  if (b) target.bold = on(b)
  const i = firstChild(rPr, thai ? 'w:iCs' : 'w:i') ?? firstChild(rPr, 'w:i')
  if (i) target.italic = on(i)
  const u = firstChild(rPr, 'w:u')
  if (u) target.underline = on(u)
  const strike = firstChild(rPr, 'w:strike')
  if (strike) target.strike = on(strike)
  const sz = firstChild(rPr, thai ? 'w:szCs' : 'w:sz') ?? firstChild(rPr, 'w:sz')
  if (sz && attr(sz, 'w:val')) target.sizePt = Number(attr(sz, 'w:val')) / 2
  const fonts = firstChild(rPr, 'w:rFonts')
  const font = fonts && (thai ? attr(fonts, 'w:cs') ?? attr(fonts, 'w:ascii') : attr(fonts, 'w:ascii') ?? attr(fonts, 'w:hAnsi') ?? attr(fonts, 'w:cs'))
  if (font) target.font = font
  const color = attr(firstChild(rPr, 'w:color'), 'w:val')
  if (color && color !== 'auto') target.color = `#${color}`
  const highlight = attr(firstChild(rPr, 'w:highlight'), 'w:val')
  if (highlight && highlight !== 'none') target.highlight = highlight
  const shd = firstChild(rPr, 'w:shd')
  const fill = shd && attr(shd, 'w:fill')
  if (fill && fill !== 'auto' && !target.highlight) target.highlight = `#${fill}`
  const va = attr(firstChild(rPr, 'w:vertAlign'), 'w:val')
  if (va === 'superscript' || va === 'subscript') target.vertAlign = va
}

function applyParagraphProps(target: ParagraphFormat, pPr: XmlElement | undefined): void {
  if (!pPr) return
  const jc = attr(firstChild(pPr, 'w:jc'), 'w:val')
  if (jc) target.align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' ? 'justify' : jc === 'distribute' || jc === 'thaiDistribute' ? 'distribute' : 'left'
  const ind = firstChild(pPr, 'w:ind')
  if (ind) {
    const left = attr(ind, 'w:left') ?? attr(ind, 'w:start')
    if (left !== undefined) target.leftCm = twipCm(left)
    const right = attr(ind, 'w:right') ?? attr(ind, 'w:end')
    if (right !== undefined) target.rightCm = twipCm(right)
    if (attr(ind, 'w:firstLine') !== undefined) { target.firstLineCm = twipCm(attr(ind, 'w:firstLine')); target.hangingCm = 0 }
    if (attr(ind, 'w:hanging') !== undefined) { target.hangingCm = twipCm(attr(ind, 'w:hanging')); target.firstLineCm = 0 }
  }
  const spacing = firstChild(pPr, 'w:spacing')
  if (spacing) {
    if (attr(spacing, 'w:before') !== undefined) target.beforePt = Number(attr(spacing, 'w:before')) / 20
    if (attr(spacing, 'w:after') !== undefined) target.afterPt = Number(attr(spacing, 'w:after')) / 20
    const line = attr(spacing, 'w:line')
    if (line !== undefined) {
      const rule = attr(spacing, 'w:lineRule') ?? 'auto'
      target.line = rule === 'auto' ? { rule: 'auto', value: Number(line) / 240 } : { rule: rule === 'exact' ? 'exact' : 'atLeast', pt: Number(line) / 20 }
    }
  }
  const tabs = firstChild(pPr, 'w:tabs')
  if (tabs) {
    const stops = new Set(target.tabsCm)
    for (const t of childElements(tabs, 'w:tab')) {
      const pos = twipCm(attr(t, 'w:pos'))
      if (attr(t, 'w:val') === 'clear') stops.delete(pos)
      else stops.add(pos)
    }
    target.tabsCm = [...stops].sort((a, b) => a - b)
  }
  const keepNext = firstChild(pPr, 'w:keepNext')
  if (keepNext) target.keepNext = on(keepNext)
  const pb = firstChild(pPr, 'w:pageBreakBefore')
  if (pb) target.pageBreakBefore = on(pb)
  const numPr = firstChild(pPr, 'w:numPr')
  if (numPr) {
    const numId = attr(firstChild(numPr, 'w:numId'), 'w:val') ?? '0'
    target.num = numId === '0' ? null : { numId, ilvl: Number(attr(firstChild(numPr, 'w:ilvl'), 'w:val') ?? 0) }
  }
}

function readSection(sectPr: XmlElement | undefined, rels: Map<string, string>): SkSection {
  const pgSz = sectPr && firstChild(sectPr, 'w:pgSz')
  const pgMar = sectPr && firstChild(sectPr, 'w:pgMar')
  const cols = sectPr && firstChild(sectPr, 'w:cols')
  const w = Number(attr(pgSz, 'w:w') ?? 11906)
  const h = Number(attr(pgSz, 'w:h') ?? 16838)
  const ref = (kind: 'w:headerReference' | 'w:footerReference') => {
    const refs = sectPr ? childElements(sectPr, kind) : []
    const pick = refs.find((r) => attr(r, 'w:type') === 'default') ?? refs[0]
    const target = pick && rels.get(attr(pick, 'r:id') ?? '')
    return target ? `word/${target.replace(/^\.?\//, '')}` : null
  }
  const type = attr(sectPr && firstChild(sectPr, 'w:type'), 'w:val')
  return {
    widthCm: w / 567,
    heightCm: h / 567,
    landscape: attr(pgSz, 'w:orient') === 'landscape' || w > h,
    marginsCm: { top: twipCm(attr(pgMar, 'w:top') ?? '1440'), right: twipCm(attr(pgMar, 'w:right') ?? '1440'), bottom: twipCm(attr(pgMar, 'w:bottom') ?? '1440'), left: twipCm(attr(pgMar, 'w:left') ?? '1440') },
    columns: Math.max(1, Number(attr(cols, 'w:num') ?? 1)),
    columnGapCm: twipCm(attr(cols, 'w:space') ?? '708'),
    start: type === 'continuous' || type === 'evenPage' || type === 'oddPage' || type === 'nextColumn' ? type : 'nextPage',
    header: ref('w:headerReference'),
    footer: ref('w:footerReference'),
  }
}

function readRels(pkg: OoxmlPackage, part: string): Map<string, string> {
  const path = part.replace(/^word\//, 'word/_rels/') + '.rels'
  const out = new Map<string, string>()
  if (!pkg.parts.has(path)) return out
  const xml = readPart(pkg, path)
  for (const m of xml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]*)"/.exec(m[1])?.[1]
    const target = /\bTarget="([^"]*)"/.exec(m[1])?.[1]
    const mode = /\bTargetMode="([^"]*)"/.exec(m[1])?.[1]
    if (id && target && mode !== 'External') out.set(id, decodeXml(target))
  }
  return out
}

function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }

interface Ctx {
  pkg: OoxmlPackage
  styles: ReturnType<typeof readStyles>
  rels: Map<string, string>
  part: string
  fonts: Set<string>
  limits: Set<string>
  imageCache: Map<string, string | null>
}

function styleChain(ctx: Ctx, id: string | null): StyleDef[] {
  const chain: StyleDef[] = []
  let at = id
  for (let guard = 0; at && guard < 20; guard++) {
    const s = ctx.styles.styles.get(at)
    if (!s) break
    chain.unshift(s)
    at = s.basedOn
  }
  return chain
}

function paragraphFormat(ctx: Ctx, p: XmlElement): { format: ParagraphFormat; styleRuns: (XmlElement | undefined)[] } {
  const format: ParagraphFormat = { align: 'left', leftCm: 0, rightCm: 0, firstLineCm: 0, hangingCm: 0, beforePt: 0, afterPt: 0, line: { rule: 'auto', value: 1 }, tabsCm: [], keepNext: false, pageBreakBefore: false, num: null, styleName: null, mark: {} }
  const pPr = firstChild(p, 'w:pPr')
  const styleId = attr(pPr && firstChild(pPr, 'w:pStyle'), 'w:val') ?? ctx.styles.defaultParagraph
  const chain = styleChain(ctx, styleId)
  applyParagraphProps(format, ctx.styles.defaults.pPr)
  for (const s of chain) applyParagraphProps(format, s.pPr)
  applyParagraphProps(format, pPr)
  format.styleName = chain[chain.length - 1]?.name ?? null
  // a numbered paragraph without its own indent takes the indent of its list level
  if (format.num && !(pPr && firstChild(pPr, 'w:ind'))) {
    const level = readNumberingCache.get(ctx.pkg)?.get(format.num.numId)?.get(format.num.ilvl)
    if (level) { format.leftCm = level.leftCm; format.hangingCm = level.hangingCm; format.firstLineCm = 0 }
  }
  const styleRuns = [ctx.styles.defaults.rPr, ...chain.map((s) => s.rPr)]
  const mark: RunFormat = {}
  for (const r of styleRuns) applyRunProps(mark, r, true)
  applyRunProps(mark, pPr && firstChild(pPr, 'w:rPr'), true)
  format.mark = mark
  return { format, styleRuns }
}

const readNumberingCache = new WeakMap<OoxmlPackage, Map<string, Map<number, NumberingLevel>>>()

function runFormat(ctx: Ctx, styleRuns: (XmlElement | undefined)[], run: XmlElement, text: string): RunFormat {
  const thai = /[฀-๿]/.test(text) || !!firstChild(firstChild(run, 'w:rPr') ?? run, 'w:cs')
  const out: RunFormat = {}
  for (const r of styleRuns) applyRunProps(out, r, thai)
  const rPr = firstChild(run, 'w:rPr')
  const rStyle = attr(rPr && firstChild(rPr, 'w:rStyle'), 'w:val')
  if (rStyle) for (const s of styleChain(ctx, rStyle)) applyRunProps(out, s.rPr, thai)
  applyRunProps(out, rPr, thai)
  if (out.font) ctx.fonts.add(out.font)
  return out
}

function imageOf(ctx: Ctx, run: XmlElement): Segment | null {
  const drawing = firstChild(run, 'w:drawing')
  const pict = firstChild(run, 'w:pict') ?? firstChild(run, 'w:object')
  if (!drawing && !pict) return null
  let widthCm = 3
  let heightCm = 3
  let embed: string | undefined
  let name = 'รูปภาพ'
  if (drawing) {
    const xml = serialize(drawing)
    const ext = /<wp:extent\s+cx="(\d+)"\s+cy="(\d+)"/.exec(xml)
    if (ext) { widthCm = Number(ext[1]) / 360000; heightCm = Number(ext[2]) / 360000 }
    embed = /r:embed="([^"]+)"/.exec(xml)?.[1]
    name = /<wp:docPr[^>]*\bname="([^"]*)"/.exec(xml)?.[1] ?? name
    if (/wps:txbx|<wps:wsp/.test(xml)) ctx.limits.add('มีกล่องข้อความหรือรูปวาด: แสดงเป็นกรอบ และส่งออกตามต้นฉบับโดยไม่แก้')
    if (/<wp:anchor/.test(xml)) ctx.limits.add('มีรูปภาพที่วางลอยบนหน้ากระดาษ: บนหน้าจอแสดงในบรรทัด ส่วนไฟล์ Word ยังวางตำแหน่งเดิม')
  } else {
    const xml = serialize(pict!)
    embed = /r:id="([^"]+)"/.exec(xml)?.[1]
    ctx.limits.add('มีรูปภาพหรือวัตถุแบบเก่า (VML/OLE): แสดงเป็นกรอบ และส่งออกตามต้นฉบับ')
  }
  let src: string | null = null
  const target = embed ? ctx.rels.get(embed) : undefined
  if (target) {
    const path = target.startsWith('/') ? target.slice(1) : `word/${target}`.replace(/\/[^/]+\/\.\.\//g, '/')
    if (ctx.imageCache.has(path)) src = ctx.imageCache.get(path)!
    else {
      const bytes = ctx.pkg.parts.get(path)
      const mime = IMAGE_MIME[path.split('.').pop()?.toLowerCase() ?? '']
      src = bytes && mime ? `data:${mime};base64,${base64(bytes)}` : null
      if (bytes && !mime) ctx.limits.add('มีรูปภาพชนิดที่เบราว์เซอร์แสดงไม่ได้ (เช่น EMF/WMF): แสดงเป็นกรอบ ไฟล์ Word ที่ส่งออกยังมีรูปเดิม')
      ctx.imageCache.set(path, src)
    }
  }
  return { kind: 'image', src, widthCm, heightCm, name }
}

function serialize(el: XmlElement): string {
  return el.open + el.children.map((c) => (c.kind === 'text' ? c.raw : serialize(c))).join('') + el.close
}

function readParagraph(ctx: Ctx, id: string, p: XmlElement): SkParagraph {
  const { format, styleRuns } = paragraphFormat(ctx, p)
  const runs: SkParagraph['runs'] = []
  const segments: Segment[] = []
  let inField = 0
  let fieldResult = false
  for (const run of paragraphRuns(p)) {
    const fld = firstChild(run, 'w:fldChar')
    if (fld) {
      const type = attr(fld, 'w:fldCharType')
      if (type === 'begin') { inField++; fieldResult = false } else if (type === 'separate') fieldResult = true
      else if (type === 'end') { inField = Math.max(0, inField - 1); fieldResult = false }
      continue
    }
    if (isTextRun(run)) {
      const text = runText(run)
      // the shown result of a field (a page number) is drawn but is not text the user edits
      if (inField && fieldResult) {
        segments.push({ kind: 'field-result', text })
        continue
      }
      if (inField) continue
      runs.push({ text, format: runFormat(ctx, styleRuns, run, text) })
      segments.push({ kind: 'text', run: runs.length - 1 })
      continue
    }
    const image = imageOf(ctx, run)
    if (image) segments.push(image)
    else if (childElements(run).some((c) => c.name === 'w:br' && /w:type="page"/.test(c.open))) segments.push({ kind: 'page-break' })
    else if (firstChild(run, 'w:sym')) {
      const sym = firstChild(run, 'w:sym')!
      const code = parseInt(attr(sym, 'w:char') ?? '', 16)
      if (Number.isFinite(code)) segments.push({ kind: 'field-result', text: String.fromCodePoint(code >= 0xf000 ? code - 0xf000 : code) })
    }
  }
  if (format.mark.font) ctx.fonts.add(format.mark.font)
  const pPr = firstChild(p, 'w:pPr')
  const sectPr = pPr && firstChild(pPr, 'w:sectPr')
  return { kind: 'p', id, format, runs, segments, section: sectPr ? readSection(sectPr, ctx.rels) : null }
}

/** text runs exactly as the writer counts them: a field's code and result are not among them */
export function editableRuns(p: XmlElement): XmlElement[] {
  const out: XmlElement[] = []
  let inField = 0
  for (const run of paragraphRuns(p)) {
    const fld = firstChild(run, 'w:fldChar')
    if (fld) {
      const type = attr(fld, 'w:fldCharType')
      if (type === 'begin') inField++
      else if (type === 'end') inField = Math.max(0, inField - 1)
      continue
    }
    if (inField) continue
    if (isTextRun(run)) out.push(run)
  }
  return out
}

export const editableText = (p: XmlElement): string => editableRuns(p).map(runText).join('')

function readTable(ctx: Ctx, id: string, tbl: XmlElement): SkTable {
  const grid = firstChild(tbl, 'w:tblGrid')
  const widthsCm = grid ? childElements(grid, 'w:gridCol').map((g) => twipCm(attr(g, 'w:w'))) : []
  const tblPr = firstChild(tbl, 'w:tblPr')
  const ownBorders = tblPr && firstChild(tblPr, 'w:tblBorders')
  const styleId = attr(tblPr && firstChild(tblPr, 'w:tblStyle'), 'w:val')
  const styleBorders = styleId ? ctx.styles.tableStyles.get(styleId) : undefined
  const bordersEl = ownBorders ?? (styleBorders && firstChild(styleBorders, 'w:tblBorders'))
  const borders = !!bordersEl && childElements(bordersEl).some((b) => !/w:val="(nil|none)"/.test(b.open))
  const jc = attr(tblPr && firstChild(tblPr, 'w:jc'), 'w:val')
  const rows: SkRow[] = tableRows(tbl).map((tr, ri) => {
    const rowId = `${id}r${ri}`
    const trPr = firstChild(tr, 'w:trPr')
    const cells: SkCell[] = rowCells(tr).map((tc, ci) => {
      const tcPr = firstChild(tc, 'w:tcPr')
      const vMerge = tcPr && firstChild(tcPr, 'w:vMerge')
      const fill = attr(tcPr && firstChild(tcPr, 'w:shd'), 'w:fill')
      const vAlign = attr(tcPr && firstChild(tcPr, 'w:vAlign'), 'w:val')
      const nested = childElements(tc, 'w:tbl').length > 0
      if (nested) ctx.limits.add('มีตารางซ้อนในตาราง: ตารางด้านในแสดงและส่งออกตามต้นฉบับ แต่ยังแก้บนหน้าจอไม่ได้')
      return {
        paragraphs: cellParagraphs(tc).map((cp, pi) => readParagraph(ctx, `${rowId}c${ci}p${pi}`, cp)),
        span: Number(attr(tcPr && firstChild(tcPr, 'w:gridSpan'), 'w:val') ?? 1),
        vMerge: vMerge ? (attr(vMerge, 'w:val') === 'restart' ? 'restart' : 'continue') : null,
        shade: fill && fill !== 'auto' ? `#${fill}` : null,
        nested,
        vAlign: vAlign === 'center' ? 'center' : vAlign === 'bottom' ? 'bottom' : 'top',
      }
    })
    return { id: rowId, table: id, cells, header: !!(trPr && firstChild(trPr, 'w:tblHeader')) }
  })
  return { kind: 't', id, widthsCm, rows, borders, indentCm: twipCm(attr(tblPr && firstChild(tblPr, 'w:tblInd'), 'w:w')), align: jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : 'left' }
}

function otherText(el: XmlElement): string {
  return [...descendantsOf(el, 'w:t')].map(textOf).join('')
}
function* descendantsOf(el: XmlElement, name: string): Generator<XmlElement> {
  for (const c of el.children) {
    if (!isElement(c)) continue
    if (c.name === name) yield c
    yield* descendantsOf(c, name)
  }
}

function contentOfItems(ctx: Ctx, items: BodyItem[], skeleton: Skeleton): OpenBlock[] {
  return items.map((item): OpenBlock => {
    if (item.kind === 'p') {
      const sk = readParagraph(ctx, item.id, item.el)
      skeleton.blocks.set(item.id, sk)
      return { id: item.id, text: sk.runs.map((r) => r.text).join('') }
    }
    if (item.kind === 't') {
      const sk = readTable(ctx, item.id, item.el)
      skeleton.blocks.set(item.id, sk)
      for (const row of sk.rows) skeleton.rows.set(row.id, row)
      const rows: OpenRow[] = sk.rows.map((row) => ({ id: row.id, cells: row.cells.map((cell) => cell.paragraphs.map((cp) => cp.runs.map((r) => r.text).join(''))) }))
      return { id: item.id, rows }
    }
    skeleton.blocks.set(item.id, { kind: 'o', id: item.id, text: otherText(item.el), name: item.el.name })
    ctx.limits.add('มีส่วนควบคุมเนื้อหาหรือองค์ประกอบพิเศษ: แสดงข้อความและส่งออกตามต้นฉบับ แต่ยังแก้บนหน้าจอไม่ได้')
    return { id: item.id, fixed: true }
  })
}

export interface ReadResult { content: OpenContent; skeleton: Skeleton }

export async function readOpenDocument(bytes: Uint8Array): Promise<ReadResult> {
  const pkg = await openPackage(bytes)
  if (!pkg.parts.has('word/document.xml')) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ Word (.docx)')
  const optional = (path: string) => (pkg.parts.has(path) ? readPart(pkg, path) : null)
  const styles = readStyles(optional('word/styles.xml'))
  const numbering = readNumbering(optional('word/numbering.xml'))
  readNumberingCache.set(pkg, numbering)
  const fonts = new Set<string>()
  const limits = new Set<string>()
  const imageCache = new Map<string, string | null>()
  const skeleton: Skeleton = { blocks: new Map(), rows: new Map(), finalSection: null as unknown as SkSection, numbering, parts: new Map(), fonts: [], limits: [] }

  const docRels = readRels(pkg, 'word/document.xml')
  const body = bodyOf(readPart(pkg, 'word/document.xml'))
  const ctx: Ctx = { pkg, styles, rels: docRels, part: 'word/document.xml', fonts, limits, imageCache }
  const bodyBlocks = contentOfItems(ctx, blockItems(body), skeleton)
  skeleton.finalSection = readSection(firstChild(body, 'w:sectPr'), docRels)

  const { header: headerParts, footer: footerParts } = headerFooterParts(pkg)
  const readParts = (paths: string[]) => paths.flatMap((path) => {
    const root = partRoot(readPart(pkg, path))
    if (!root) return []
    const blocks = contentOfItems({ ...ctx, rels: readRels(pkg, path), part: path }, blockItems(root, partPrefix(path)), skeleton)
    skeleton.parts.set(path, blocks.map((b) => String(b.id)))
    return blocks
  })
  const header = readParts(headerParts)
  const footer = readParts(footerParts)

  if (pkg.parts.has('word/footnotes.xml') && /<w:footnote\b(?![^>]*w:type=)/.test(readPart(pkg, 'word/footnotes.xml'))) limits.add('มีเชิงอรรถ: ส่งออกตามต้นฉบับ แต่ยังไม่แสดงและแก้บนหน้าจอ')
  if (pkg.parts.has('word/comments.xml')) limits.add('มีความคิดเห็น (Comment) ในไฟล์: เก็บไว้ในไฟล์ที่ส่งออก แต่ไม่แสดงบนหน้าจอ')
  if (/<w:ins\b|<w:del\b/.test(readPart(pkg, 'word/document.xml'))) limits.add('มีการติดตามการแก้ไข (Track Changes) ค้างอยู่: หน้าจอแสดงข้อความหลังรับการแก้ไข ควรยอมรับ/ปฏิเสธใน Word ก่อน')

  skeleton.fonts = [...fonts]
  skeleton.limits = [...limits]
  return { content: { body: bodyBlocks, header, footer, page: {} }, skeleton }
}
