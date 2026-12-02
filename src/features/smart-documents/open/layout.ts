import type { NumberingLevel, RunFormat, Segment, SkCell, SkParagraph, SkRow, SkSection, SkTable, Skeleton } from './docx-read.ts'
import { distribute, isOther, isTable, resolveSources, type OpenBlock, type OpenContent, type OpenParagraph, type OpenRow, type OpenTable } from './model.ts'

/**
 * What the page shows for an opened document: the CONTENT (the document's data) drawn with the
 * formatting of the original file (the Skeleton). It follows the same rules as the Word export —
 * the same run takes the same characters (`distribute`), a new block copies the same element, a
 * copied block loses its pictures — so the page and the file show the same text in the same runs.
 *
 * Every editable paragraph carries the data path of its text ("body.3.text",
 * "body.5.rows.2.cells.1.0"), so an edit on the page is one `set_field` on the document.
 */

export interface RenderRun { text: string; format: RunFormat }

export interface RenderParagraph {
  kind: 'p'
  path: string
  text: string
  runs: RenderRun[]
  /** pictures, page-number results … in their places among the runs */
  segments: (Segment | { kind: 'text'; run: number })[]
  format: SkParagraph['format'] | null
  /** the automatic number Word puts in front ("๑)", "1.2", "•") */
  number: string | null
  isNew: boolean
}

export interface RenderCell { paragraphs: RenderParagraph[]; span: number; mergeUp: boolean; rowSpan: number; shade: string | null; vAlign: SkCell['vAlign']; nested: boolean }
export interface RenderRow { path: string; cells: RenderCell[]; header: boolean; isNew: boolean }
export interface RenderTable { kind: 't'; path: string; widthsCm: number[]; rows: RenderRow[]; borders: boolean; indentCm: number; align: SkTable['align'] }
export interface RenderOther { kind: 'o'; path: string; text: string }
export type RenderBlock = RenderParagraph | RenderTable | RenderOther

export interface RenderBand { columns: number; gapCm: number; blocks: RenderBlock[] }
export interface RenderSheet { section: SkSection; bands: RenderBand[]; header: RenderBlock[]; footer: RenderBlock[] }

export interface RenderModel { sheets: RenderSheet[]; fonts: string[]; limits: string[]; empty: boolean }

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'
const THAI_LETTERS = 'กขคงจฉชซฌญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮ'
const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]

export function formatNumber(n: number, format: string): string {
  switch (format) {
    case 'thaiNumbers': return String(n).replace(/\d/g, (d) => THAI_DIGITS[Number(d)])
    case 'thaiLetters': return THAI_LETTERS[(n - 1) % THAI_LETTERS.length] ?? String(n)
    case 'lowerLetter': return String.fromCharCode(96 + (((n - 1) % 26) + 1))
    case 'upperLetter': return String.fromCharCode(64 + (((n - 1) % 26) + 1))
    case 'lowerRoman':
    case 'upperRoman': {
      let v = n
      let out = ''
      for (const [k, s] of ROMAN) while (v >= k) { out += s; v -= k }
      return format === 'upperRoman' ? out.toUpperCase() : out
    }
    case 'none': return ''
    default: return String(n)
  }
}

/** counts list numbers in document order, the way Word does for one list (numId) and its levels */
export class NumberCounter {
  private counts = new Map<string, number[]>()
  private numbering: Skeleton['numbering']
  constructor(numbering: Skeleton['numbering']) {
    this.numbering = numbering
  }
  next(num: { numId: string; ilvl: number } | null): string | null {
    if (!num) return null
    const levels = this.numbering.get(num.numId)
    const level = levels?.get(num.ilvl)
    if (!levels || !level) return null
    const counts = this.counts.get(num.numId) ?? []
    for (let l = 0; l < num.ilvl; l++) if (counts[l] === undefined) counts[l] = levels.get(l)?.start ?? 1
    counts[num.ilvl] = counts[num.ilvl] === undefined ? level.start : counts[num.ilvl] + 1
    counts.length = num.ilvl + 1
    this.counts.set(num.numId, counts)
    if (level.format === 'bullet') return bullet(level)
    return level.text.replace(/%(\d)/g, (_m, d: string) => {
      const l = Number(d) - 1
      const lv: NumberingLevel | undefined = levels.get(l)
      return counts[l] === undefined ? '' : formatNumber(counts[l], lv?.format ?? 'decimal')
    })
  }
}

/** Word bullets are often a private-use Symbol/Wingdings character: shown as a plain bullet */
const bullet = (level: NumberingLevel) => (/^[-]/.test(level.text) || !level.text ? '•' : level.text)

interface Build { skeleton: Skeleton; counter: NumberCounter }

function paragraph(b: Build, path: string, text: string, source: SkParagraph | null, mode: 'same' | 'copy' | 'emptied-copy'): RenderParagraph {
  if (!source) return { kind: 'p', path, text, runs: [{ text, format: {} }], segments: [{ kind: 'text', run: 0 }], format: null, number: null, isNew: true }
  const parts = source.runs.map((r) => r.text)
  // what the writer does: a copied cell paragraph / row is emptied first, then filled
  const base = mode === 'emptied-copy' ? parts.map(() => '') : parts
  const texts = source.runs.length ? distribute(base, text) : [text]
  const runs: RenderRun[] = source.runs.length ? source.runs.map((r, i) => ({ text: texts[i], format: r.format })) : [{ text, format: source.format.mark }]
  // a copy has no pictures, fields or breaks of its own (the writer leaves them out)
  const segments = mode === 'same' ? (source.runs.length ? source.segments : [...source.segments, { kind: 'text' as const, run: 0 }]) : runs.map((_, i) => ({ kind: 'text' as const, run: i }))
  return { kind: 'p', path, text, runs, segments, format: source.format, number: b.counter.next(source.format.num), isNew: mode !== 'same' }
}

function rowSpans(rows: RenderRow[]): void {
  // a cell continuing the one above (vMerge) is not drawn; the cell above spans it
  const grid: (RenderCell | undefined)[][] = rows.map((r) => {
    const line: (RenderCell | undefined)[] = []
    for (const c of r.cells) { line.push(c); for (let k = 1; k < c.span; k++) line.push(undefined) }
    return line
  })
  grid.forEach((line, ri) => line.forEach((cell, col) => {
    if (!cell || cell.mergeUp) return
    let n = 1
    while (grid[ri + n]?.[col]?.mergeUp) n++
    cell.rowSpan = n
  }))
}

function table(b: Build, path: string, block: OpenTable, source: SkTable | null, copied: boolean): RenderTable {
  const rows = (block.rows ?? []) as OpenRow[]
  const known = (id: string) => b.skeleton.rows.has(id)
  const sources = resolveSources(rows, known)
  const lastRow = source?.rows[source.rows.length - 1] ?? null
  const out: RenderRow[] = rows.map((row, ri) => {
    const { source: rowSource, isNew } = sources[ri]
    const sk: SkRow | null = (rowSource ? b.skeleton.rows.get(rowSource) : null) ?? lastRow
    const fresh = isNew || copied
    // the export writes only into the cells the row has: a value beyond them is not shown either
    const values = sk ? (row.cells ?? []).slice(0, sk.cells.length) : (row.cells ?? [])
    const cells: RenderCell[] = values.map((texts, ci) => {
      const cell = sk?.cells[ci]
      const list = Array.isArray(texts) ? texts.map(String) : [String(texts)]
      return {
        paragraphs: list.map((t, pi) => {
          const sp = cell?.paragraphs[pi] ?? cell?.paragraphs[cell.paragraphs.length - 1] ?? null
          const extra = !!cell && pi >= cell.paragraphs.length
          return paragraph(b, `${path}.rows.${ri}.cells.${ci}.${pi}`, t, sp, isNew ? 'emptied-copy' : extra ? 'emptied-copy' : copied ? 'copy' : 'same')
        }),
        span: cell?.span ?? 1,
        // a copied row starts its own cells (the writer turns "restart" into "continue" only for rows below a merge)
        mergeUp: cell?.vMerge === 'continue',
        rowSpan: 1,
        shade: cell?.shade ?? null,
        vAlign: cell?.vAlign ?? 'top',
        nested: cell?.nested ?? false,
      }
    })
    return { path: `${path}.rows.${ri}`, cells, header: !!sk?.header && !fresh, isNew: fresh }
  })
  rowSpans(out)
  const cols = Math.max(1, ...out.map((r) => r.cells.reduce((a, c) => a + c.span, 0)))
  const widths = source?.widthsCm.length ? source.widthsCm : Array.from({ length: cols }, () => 16 / cols)
  return { kind: 't', path, widthsCm: widths, rows: out, borders: source ? source.borders : true, indentCm: source?.indentCm ?? 0, align: source?.align ?? 'left' }
}

function blocks(b: Build, list: OpenBlock[], root: string): { block: RenderBlock; section: SkSection | null; breakBefore: boolean; breakAfter: boolean }[] {
  const paragraphs = list.filter((x): x is OpenParagraph => !isTable(x) && !isOther(x))
  const tables = list.filter((x): x is OpenTable => isTable(x))
  const known = (kind: 'p' | 't') => (id: string) => b.skeleton.blocks.get(id)?.kind === kind
  const pSources = new Map(paragraphs.map((x, i) => [x, resolveSources(paragraphs, known('p'))[i]]))
  const tSources = new Map(tables.map((x, i) => [x, resolveSources(tables, known('t'))[i]]))
  return list.map((x, i) => {
    const path = `${root}.${i}`
    if (isOther(x)) {
      const sk = b.skeleton.blocks.get(x.id)
      return { block: { kind: 'o', path, text: sk?.kind === 'o' ? sk.text : '' }, section: null, breakBefore: false, breakAfter: false }
    }
    if (isTable(x)) {
      const { source, isNew } = tSources.get(x)!
      return { block: table(b, path, x, source ? (b.skeleton.blocks.get(source) as SkTable) : null, isNew), section: null, breakBefore: false, breakAfter: false }
    }
    const { source, isNew } = pSources.get(x)!
    const sk = source ? (b.skeleton.blocks.get(source) as SkParagraph) : null
    const block = paragraph(b, `${path}.text`, String(x.text ?? ''), sk, isNew ? 'copy' : 'same')
    return {
      block,
      // only the original paragraph ends its section (a copy does not carry the section break)
      section: !isNew && sk?.section ? sk.section : null,
      breakBefore: !!sk?.format.pageBreakBefore,
      breakAfter: !isNew && !!sk?.segments.some((s) => s.kind === 'page-break'),
    }
  })
}

function withPage(section: SkSection, page: OpenContent['page']): SkSection {
  let s = section
  if (page.orientation) {
    const landscape = page.orientation === 'landscape'
    const long = Math.max(s.widthCm, s.heightCm)
    const short = Math.min(s.widthCm, s.heightCm)
    s = { ...s, landscape, widthCm: landscape ? long : short, heightCm: landscape ? short : long }
  }
  if (page.marginsCm) s = { ...s, marginsCm: { ...s.marginsCm, ...page.marginsCm } }
  return s
}

export function buildRenderModel(skeleton: Skeleton, content: OpenContent): RenderModel {
  const b: Build = { skeleton, counter: new NumberCounter(skeleton.numbering) }
  const items = blocks(b, content.body, 'body')
  // header and footer have numbering of their own
  const hf = (list: OpenBlock[], root: 'header' | 'footer') => blocks({ skeleton, counter: new NumberCounter(skeleton.numbering) }, list, root)
  const header = hf(content.header, 'header')
  const footer = hf(content.footer, 'footer')
  const partBlocks = (part: string | null, all: typeof header, list: OpenBlock[]) => {
    if (!part) return []
    const ids = new Set(skeleton.parts.get(part) ?? [])
    const prefix = `${part.replace(/^word\//, '').replace(/\.xml$/, '')}:`
    return all.filter((_, i) => ids.has(String(list[i].id ?? '')) || String(list[i].id ?? (list[i] as { like?: string }).like ?? '').startsWith(prefix)).map((x) => x.block)
  }

  // sections: the blocks up to a paragraph that ends a section belong to that section
  const groups: { section: SkSection; items: typeof items }[] = []
  let current: typeof items = []
  for (const item of items) {
    current.push(item)
    if (item.section) { groups.push({ section: item.section, items: current }); current = [] }
  }
  groups.push({ section: skeleton.finalSection, items: current })

  const sheets: RenderSheet[] = []
  let lastHeader: string | null = null
  let lastFooter: string | null = null
  const newSheet = (section: SkSection) => {
    lastHeader = section.header ?? lastHeader
    lastFooter = section.footer ?? lastFooter
    const sheet: RenderSheet = { section: withPage(section, content.page), bands: [], header: partBlocks(lastHeader, header, content.header), footer: partBlocks(lastFooter, footer, content.footer) }
    sheets.push(sheet)
    return sheet
  }
  groups.forEach((group, gi) => {
    let sheet = gi === 0 || group.section.start !== 'continuous' || sheets.length === 0 ? newSheet(group.section) : sheets[sheets.length - 1]
    let band: RenderBand = { columns: group.section.columns, gapCm: group.section.columnGapCm, blocks: [] }
    sheet.bands.push(band)
    for (const item of group.items) {
      if (item.breakBefore && band.blocks.length) {
        sheet = newSheet(group.section)
        band = { columns: group.section.columns, gapCm: group.section.columnGapCm, blocks: [] }
        sheet.bands.push(band)
      }
      band.blocks.push(item.block)
      if (item.breakAfter) {
        sheet = newSheet(group.section)
        band = { columns: group.section.columns, gapCm: group.section.columnGapCm, blocks: [] }
        sheet.bands.push(band)
      }
    }
  })
  for (const sheet of sheets) sheet.bands = sheet.bands.filter((x) => x.blocks.length)
  const visible = sheets.filter((s) => s.bands.length)
  const empty = !content.body.some((x) => (isTable(x) ? (x.rows as OpenRow[]).some((r) => r.cells.some((c) => c.some((t) => String(t).trim()))) : !isOther(x) && String((x as OpenParagraph).text ?? '').trim()))
  return { sheets: visible.length ? visible : sheets.slice(0, 1), fonts: skeleton.fonts, limits: skeleton.limits, empty }
}

/** every text the page shows, for marking what a proposal changes */
export function renderTexts(model: RenderModel): Set<string> {
  const out = new Set<string>()
  const visit = (blocks: RenderBlock[]) => blocks.forEach((b) => {
    if (b.kind === 'p') out.add(b.text)
    else if (b.kind === 't') b.rows.forEach((r) => r.cells.forEach((c) => c.paragraphs.forEach((p) => out.add(p.text))))
  })
  for (const s of model.sheets) { visit(s.header); visit(s.footer); s.bands.forEach((band) => visit(band.blocks)) }
  return out
}
