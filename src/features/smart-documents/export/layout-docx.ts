import { xmlSafeText } from './xml-safe.ts'
import { CELL_PADDING_PT, cellStarts, imageBox, rowSpanOf, PAGE_TWIPS, resolveParagraph, type ImageBlock, type LayoutDocument, type ParagraphBlock, type ParagraphRole, type Run, type TableBlock } from '../layouts/model.ts'

/**
 * Writes a Native Document Layout as a real .docx (A4, the layout's font
 * and margins). This is the file a teacher opens in Microsoft Word — the
 * authoritative output (ADR-0016) — and the file a Rendering Service turns
 * into the page images of the "ผลลัพธ์จริง" tab.
 *
 * It only translates the layout model; nothing here knows what an order or
 * an exam is.
 *
 * Typography is carried the way Word expects it, so the file stays easy to
 * edit: named paragraph styles (เนื้อความ / กึ่งกลาง / หัวข้อ) hold the line
 * spacing, the paragraph spacing and the first-line indent; positions are
 * made with indents, tab stops and tables — never with runs of spaces or
 * empty paragraphs.
 */

/** paragraph style ids written to the file, by role */
export const STYLE_IDS: Record<ParagraphRole, string> = { plain: 'ClassNNormal', body: 'ClassNBody', center: 'ClassNCenter', heading: 'ClassNHeading' }
const STYLE_NAMES: Record<ParagraphRole, string> = { plain: 'ปกติ (Class N)', body: 'เนื้อความ (Class N)', center: 'กึ่งกลาง (Class N)', heading: 'หัวข้อ (Class N)' }

export interface LayoutAssets {
  /** PNG bytes of the Garuda emblem (defaults to the stored asset) */
  garuda?: Uint8Array
  /** PNG/JPEG bytes of the school's logo from the School Profile */
  schoolLogo?: { bytes: Uint8Array; type: 'png' | 'jpg'; ratio: number } | null
}

const CM = 567 // twips per cm
const PX_PER_CM = 96 / 2.54

const fromBase64 = (b64: string): Uint8Array => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function exportLayoutDocx(doc: LayoutDocument, assets: LayoutAssets = {}): Promise<Uint8Array> {
  const {
    AlignmentType, VerticalMergeType, BorderStyle, Document, Footer, Header, ImageRun, LineRuleType, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow,
    SectionType, Tab, TabStopType, TextRun, VerticalAlign, WidthType,
  } = await import('docx')
  const emblem = await import('../assets/garuda-emblem.ts')
  const garuda = assets.garuda ?? fromBase64(emblem.GARUDA_PNG_BASE64)
  const garudaRatio = emblem.GARUDA_PNG_WIDTH / emblem.GARUDA_PNG_HEIGHT

  const family = doc.font.family
  const font = { ascii: family, hAnsi: family, cs: family, eastAsia: family }
  const half = (pt: number) => Math.round(pt * 2)

  /** a "\t" in the text is a real tab element (<w:tab/>), which moves to the paragraph's next tab stop */
  const pieces = (text: string) => xmlSafeText(text).split('\t').flatMap((piece, i) => (i === 0 ? [piece] : [new Tab(), piece]))
  const run = (r: Run) =>
    new TextRun({
      ...(r.text.includes('\t') ? { children: pieces(r.text) } : { text: xmlSafeText(r.text) }), font, size: half(r.sizePt ?? doc.font.sizePt), sizeComplexScript: half(r.sizePt ?? doc.font.sizePt),
      bold: r.bold, boldComplexScript: r.bold, italics: r.italic, italicsComplexScript: r.italic,
      underline: r.underline ? {} : undefined,
    })

  // Justify is w:jc="both" unless the template opts into Thai Distributed (which spreads LETTERS apart in Word)
  const ALIGN = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: doc.style.justify === 'thai-distribute' ? AlignmentType.THAI_DISTRIBUTE : AlignmentType.BOTH } as const

  const style = doc.style
  const line = Math.round(240 * style.lineSpacing)
  const twips = (cmValue: number) => Math.round(cmValue * CM)

  /**
   * A paragraph carries its style id and ONLY what differs from that style,
   * so changing "เนื้อความ (Class N)" in Word restyles every body paragraph.
   */
  const paragraph = (b: ParagraphBlock) => {
    const r = resolveParagraph(b, style)
    const base = resolveParagraph({ kind: 'paragraph', runs: [], role: r.role }, style)
    const indent = r.leftCm !== base.leftCm || r.hangingCm !== base.hangingCm || r.firstLineCm !== base.firstLineCm
    const spacing = r.beforePt !== base.beforePt || r.afterPt !== base.afterPt
    return new Paragraph({
      style: STYLE_IDS[r.role],
      children: b.runs.length ? b.runs.map(run) : [run({ text: '' })],
      alignment: r.align !== base.align ? ALIGN[r.align] : undefined,
      indent: indent ? { left: twips(r.leftCm), ...(r.hangingCm ? { hanging: twips(r.hangingCm) } : { firstLine: twips(r.firstLineCm) }) } : undefined,
      spacing: spacing ? { before: Math.round(r.beforePt * 20), after: Math.round(r.afterPt * 20), line, lineRule: LineRuleType.AUTO } : undefined,
      keepNext: r.keepNext !== base.keepNext ? r.keepNext : undefined,
      tabStops: b.tabsCm?.map((position) => ({ type: TabStopType.LEFT, position: twips(position) })),
      border: b.ruleBelow ? { bottom: { style: BorderStyle.SINGLE, size: 8, space: 2, color: '000000' } } : undefined,
    })
  }

  const styleOf = (role: ParagraphRole) => {
    const r = resolveParagraph({ kind: 'paragraph', runs: [], role }, style)
    return {
      id: STYLE_IDS[role], name: STYLE_NAMES[role], basedOn: role === 'plain' ? undefined : STYLE_IDS.plain, next: role === 'heading' ? STYLE_IDS.body : STYLE_IDS[role], quickFormat: true,
      run: { font, size: half(style.fontSizePt), sizeComplexScript: half(style.fontSizePt) },
      paragraph: {
        alignment: ALIGN[r.align],
        indent: { left: twips(r.leftCm), firstLine: twips(r.firstLineCm) },
        spacing: { before: Math.round(r.beforePt * 20), after: Math.round(r.afterPt * 20), line, lineRule: LineRuleType.AUTO },
        keepNext: r.keepNext,
      },
    }
  }

  const picture = (b: ImageBlock) => {
    // a picture of the document itself (a question's picture, map or graph): PNG or JPEG only
    if (b.asset === 'data') {
      if (!b.data) return null
      const box = imageBox(b, b.data.width / b.data.height)
      return new Paragraph({
        alignment: ALIGN[b.align ?? 'center'],
        indent: b.leftCm ? { left: Math.round(b.leftCm * CM) } : undefined,
        spacing: { before: 0, after: Math.round((b.afterPt ?? 0) * 20) },
        children: [new ImageRun({ data: fromBase64(b.data.base64), type: b.data.mime === 'image/png' ? 'png' : 'jpg', transformation: { width: Math.round(box.widthCm * PX_PER_CM), height: Math.round(box.heightCm * PX_PER_CM) } })],
      })
    }
    const logo = b.asset === 'school-logo' ? assets.schoolLogo : null
    if (b.asset === 'school-logo' && !logo) return null
    const ratio = logo ? logo.ratio : garudaRatio
    const height = b.heightCm * PX_PER_CM
    return new Paragraph({
      alignment: ALIGN[b.align ?? 'center'],
      spacing: { before: 0, after: Math.round((b.afterPt ?? 0) * 20) },
      children: [new ImageRun({ data: logo ? logo.bytes : garuda, type: logo ? logo.type : 'png', transformation: { width: Math.round(height * ratio), height: Math.round(height) } })],
    })
  }

  const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }
  const LINE = { style: BorderStyle.SINGLE, size: 6, color: '000000' }
  const DOTTED = { style: BorderStyle.DOTTED, size: 6, color: '000000' }

  const table = (b: TableBlock): InstanceType<typeof Table> => {
    const ruled = b.border !== 'none'
    const edge = b.border === 'grid' || b.border === 'box' ? LINE : NONE
    const total = b.widthsCm.reduce((a, w) => a + w, 0)
    return new Table({
      layout: TableLayoutType.FIXED,
      width: { size: Math.round(total * CM), type: WidthType.DXA },
      columnWidths: b.widthsCm.map((w) => Math.round(w * CM)),
      indent: { size: Math.round((b.leftCm ?? 0) * CM), type: WidthType.DXA },
      borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
      // alignment tables keep the text on the page margin; ruled tables get normal cell padding
      margins: Object.fromEntries(Object.entries(b.paddingPt ?? CELL_PADDING_PT[ruled ? 'ruled' : 'plain']).map(([side, points]) => [side, Math.round(points * 20)])) as { top: number; right: number; bottom: number; left: number },
      rows: b.rows.map((r, rowIndex) => {
        let column = 0
        const starts = cellStarts(r)
        return new TableRow({
          tableHeader: r.header,
          cantSplit: b.border === 'box' || b.keepTogether,
          children: r.cells.map((c, cellIndex) => {
            const span = c.span ?? 1
            // a vertical merge: the top cell restarts it, the cells below continue it
            const merge = c.mergeUp ? VerticalMergeType.CONTINUE : rowSpanOf(b.rows, rowIndex, starts[cellIndex]) > 1 ? VerticalMergeType.RESTART : undefined
            const width = b.widthsCm.slice(column, column + span).reduce((a, w) => a + w, 0)
            column += span
            // a table kept together: every row but the last stays with the next one
            const keep = b.keepTogether && rowIndex < b.rows.length - 1
            const children = c.blocks.flatMap((x): (InstanceType<typeof Paragraph> | InstanceType<typeof Table> | null)[] =>
              x.kind === 'image' ? [picture(x)]
                // a table inside a cell is followed by a paragraph: Word requires a cell to end with one
                : x.kind === 'table' ? [table(x), new Paragraph({ children: [], spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' } })]
                  : [paragraph(keep ? { ...x, keepNext: true } : x)]).filter((x): x is InstanceType<typeof Paragraph> | InstanceType<typeof Table> => !!x)
            return new TableCell({
              children: children.length ? children : [paragraph({ kind: 'paragraph', runs: [] })],
              columnSpan: span > 1 ? span : undefined,
              verticalMerge: merge,
              width: { size: Math.round(width * CM), type: WidthType.DXA },
              verticalAlign: c.vAlign === 'bottom' ? VerticalAlign.BOTTOM : c.vAlign === 'center' ? VerticalAlign.CENTER : VerticalAlign.TOP,
              shading: c.shade ? { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } : undefined,
              borders: { top: edge, left: edge, right: edge, bottom: c.bottom === 'dotted' ? DOTTED : c.bottom === 'single' ? LINE : edge },
            })
          }),
        })
      }),
    })
  }

  type Child = InstanceType<typeof Paragraph> | InstanceType<typeof Table>
  // blocks before `columns.fromBlock` go in a full-width section; the rest in a continuous section of newspaper columns
  const head: Child[] = []
  const body: Child[] = []
  const split = doc.columns ? doc.columns.fromBlock : doc.blocks.length
  for (const [index, block] of doc.blocks.entries()) {
    const children = index < split ? head : body
    if (block.kind === 'paragraph') children.push(paragraph(block))
    else if (block.kind === 'image') {
      const pic = picture(block)
      if (pic) children.push(pic)
    } else if (block.kind === 'table') {
      children.push(table(block))
      // Word needs a paragraph between two tables and after a table at the end of a cell/section;
      // when a page break follows, this 1 pt paragraph STARTS the next page (page break before) instead of
      // a full-height paragraph holding the break — which, under a table that fills its page, would itself
      // run on to the next page and leave that page blank
      const breaks = doc.blocks[index + 1]?.kind === 'page-break'
      children.push(new Paragraph({ children: [], pageBreakBefore: breaks || undefined, spacing: { before: 0, after: Math.round((block.afterPt ?? 0) * 20), line: 20, lineRule: 'exact' } }))
    } else if (doc.blocks[index - 1]?.kind !== 'table') {
      // a 1 pt paragraph that starts the next page — never a full-height paragraph holding a break, which a full page pushes on to a page of its own
      children.push(new Paragraph({ children: [], pageBreakBefore: true, spacing: { before: 0, after: 0, line: 20, lineRule: 'exact' } }))
    }
  }

  const small = (text: string) => new TextRun({ text, font, size: 24, sizeComplexScript: 24, color: '808080' })
  const m = doc.page.marginsCm
  const page = {
    size: PAGE_TWIPS[doc.page.size],
    margin: { top: Math.round(m.top * CM), right: Math.round(m.right * CM), bottom: Math.round(m.bottom * CM), left: Math.round(m.left * CM), header: 340, footer: 400 },
  }
  const headers = doc.watermark ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [small(`${doc.watermark} — ยังไม่ใช่เอกสารที่ลงนาม`)] })] }) } : undefined
  const footers = doc.pageNumbers ? { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [small('หน้า '), new TextRun({ children: [PageNumber.CURRENT], font, size: 24, sizeComplexScript: 24, color: '808080' })] })] }) } : undefined
  const sections = [{ properties: { page }, headers, footers, children: head }]
  if (doc.columns && body.length) {
    sections.push({
      properties: { page, type: SectionType.CONTINUOUS, column: { count: doc.columns.count, space: Math.round(doc.columns.gapCm * CM), equalWidth: true } } as typeof sections[number]['properties'],
      headers, footers, children: body,
    })
  }
  const file = new Document({
    title: xmlSafeText(doc.title),
    creator: 'Class N',
    styles: {
      // w:lang bidi="th-TH": Word then breaks lines with its Thai dictionary and proofs the text as Thai
      // character scale 100 % is written out; character spacing is Normal because no run carries w:spacing at all
      default: { document: { run: { font, size: half(doc.font.sizePt), sizeComplexScript: half(doc.font.sizePt), scale: 100, language: { value: 'en-US', bidirectional: 'th-TH' } }, paragraph: { spacing: { before: 0, after: 0, line, lineRule: LineRuleType.AUTO } } } },
      paragraphStyles: (['plain', 'body', 'center', 'heading'] as const).map(styleOf),
    },
    sections,
  })
  return new Uint8Array(await (await Packer.toBlob(file)).arrayBuffer())
}
