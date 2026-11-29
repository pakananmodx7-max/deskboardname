import { xmlSafeText } from './xml-safe.ts'
import { CELL_PADDING_PT, resolveParagraph, type ImageBlock, type LayoutDocument, type ParagraphBlock, type ParagraphRole, type Run, type TableBlock } from '../layouts/model.ts'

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
    AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, LineRuleType, Packer, PageBreak, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow,
    Tab, TabStopType, TextRun, VerticalAlign, WidthType,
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

  const table = (b: TableBlock) => {
    const ruled = b.border !== 'none'
    const edge = ruled ? LINE : NONE
    const total = b.widthsCm.reduce((a, w) => a + w, 0)
    return new Table({
      layout: TableLayoutType.FIXED,
      width: { size: Math.round(total * CM), type: WidthType.DXA },
      columnWidths: b.widthsCm.map((w) => Math.round(w * CM)),
      indent: { size: Math.round((b.leftCm ?? 0) * CM), type: WidthType.DXA },
      borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
      // alignment tables keep the text on the page margin; ruled tables get normal cell padding
      margins: Object.fromEntries(Object.entries(CELL_PADDING_PT[ruled ? 'ruled' : 'plain']).map(([side, points]) => [side, points * 20])) as { top: number; right: number; bottom: number; left: number },
      rows: b.rows.map((r) => {
        let column = 0
        return new TableRow({
          tableHeader: r.header,
          cantSplit: b.border === 'box',
          children: r.cells.map((c) => {
            const span = c.span ?? 1
            const width = b.widthsCm.slice(column, column + span).reduce((a, w) => a + w, 0)
            column += span
            const children = c.blocks.map((x) => (x.kind === 'image' ? picture(x) : paragraph(x))).filter((x): x is InstanceType<typeof Paragraph> => !!x)
            return new TableCell({
              children: children.length ? children : [paragraph({ kind: 'paragraph', runs: [] })],
              columnSpan: span > 1 ? span : undefined,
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

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []
  for (const block of doc.blocks) {
    if (block.kind === 'paragraph') children.push(paragraph(block))
    else if (block.kind === 'image') {
      const pic = picture(block)
      if (pic) children.push(pic)
    } else if (block.kind === 'table') {
      children.push(table(block))
      // Word needs a paragraph between two tables and after a table at the end of a cell/section
      children.push(new Paragraph({ children: [], spacing: { before: 0, after: Math.round((block.afterPt ?? 0) * 20), line: 20, lineRule: 'exact' } }))
    } else children.push(new Paragraph({ children: [new PageBreak()] }))
  }

  const small = (text: string) => new TextRun({ text, font, size: 24, sizeComplexScript: 24, color: '808080' })
  const m = doc.page.marginsCm
  const file = new Document({
    title: xmlSafeText(doc.title),
    creator: 'Class N',
    styles: {
      // w:lang bidi="th-TH": Word then breaks lines with its Thai dictionary and proofs the text as Thai
      // character scale 100 % is written out; character spacing is Normal because no run carries w:spacing at all
      default: { document: { run: { font, size: half(doc.font.sizePt), sizeComplexScript: half(doc.font.sizePt), scale: 100, language: { value: 'en-US', bidirectional: 'th-TH' } }, paragraph: { spacing: { before: 0, after: 0, line, lineRule: LineRuleType.AUTO } } } },
      paragraphStyles: (['plain', 'body', 'center', 'heading'] as const).map(styleOf),
    },
    sections: [{
      properties: {
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: Math.round(m.top * CM), right: Math.round(m.right * CM), bottom: Math.round(m.bottom * CM), left: Math.round(m.left * CM), header: 340, footer: 400 },
        },
      },
      headers: doc.watermark ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [small(`${doc.watermark} — ยังไม่ใช่เอกสารที่ลงนาม`)] })] }) } : undefined,
      footers: doc.pageNumbers ? { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [small('หน้า '), new TextRun({ children: [PageNumber.CURRENT], font, size: 24, sizeComplexScript: 24, color: '808080' })] })] }) } : undefined,
      children,
    }],
  })
  return new Uint8Array(await (await Packer.toBlob(file)).arrayBuffer())
}
