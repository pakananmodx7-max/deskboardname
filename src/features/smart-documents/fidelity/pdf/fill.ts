import { beginText, endText, PDFDocument, PDFHexString, PDFTextField, rgb, setFillingColor, setFontAndSize, setTextMatrix, showText, type PDFFont, type PDFPage } from '@cantoo/pdf-lib'

import type { TextShaper } from './shaping.ts'

/**
 * PDF output paths (never "edit any PDF"):
 *  1. fillPdfForm  — AcroForm fields get values (reliable; fields keep their place and size).
 *  2. overlayPdf   — on PDFs without fields: cover a fixed rectangle and draw the new
 *                    text over it. The page is otherwise untouched; nothing reflows.
 * Both embed a Thai font (subset) because the fonts inside a PDF are subsets
 * that only contain the glyphs of the old text.
 */

export interface PdfFont {
  /** the fontkit module (injected so this file has no hard dependency on it) */
  fontkit: unknown
  /** TTF/OTF bytes of a Thai font the school may embed */
  bytes: Uint8Array
  /** bold face of the same family (optional) */
  boldBytes?: Uint8Array
  /**
   * OpenType shaper (HarfBuzz). REQUIRED for Thai text with stacked marks:
   * without it tone marks float. When given, fonts are embedded whole (not
   * subset) so shaped glyph ids can be written directly.
   */
  shaper?: TextShaper
}

/** draws shaped glyphs at exact positions (one text matrix per glyph) */
function drawShaped(page: PDFPage, pdfFont: PDFFont, shaped: ReturnType<TextShaper>, x: number, y: number, size: number): void {
  const key = page.node.newFontDictionary(pdfFont.name, pdfFont.ref)
  const k = size / shaped.unitsPerEm
  const ops = [beginText(), setFillingColor(rgb(0, 0, 0)), setFontAndSize(key, size)]
  let pen = 0
  for (const g of shaped.glyphs) {
    ops.push(setTextMatrix(1, 0, 0, 1, x + (pen + g.xOffset) * k, y + g.yOffset * k), showText(PDFHexString.of(g.gid.toString(16).padStart(4, '0'))))
    pen += g.xAdvance
  }
  ops.push(endText())
  page.pushOperators(...ops)
}

async function embed(doc: PDFDocument, font: PdfFont): Promise<PDFFont> {
  doc.registerFontkit(font.fontkit as Parameters<PDFDocument['registerFontkit']>[0])
  // shaped glyph ids are ids of the full font, so the font cannot be subset by pdf-lib's own subsetter
  return doc.embedFont(font.bytes, { subset: !font.shaper })
}

export interface PdfFormReport { filled: string[]; unknown: string[]; skipped: string[]; shaped: boolean }

export async function fillPdfForm(bytes: Uint8Array, values: Record<string, string>, font: PdfFont, options: { flatten?: boolean; fontSize?: number } = {}): Promise<{ bytes: Uint8Array; report: PdfFormReport }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const thai = await embed(doc, font)
  const form = doc.getForm()
  const report: PdfFormReport = { filled: [], unknown: [], skipped: [], shaped: false }
  const size = options.fontSize ?? 16
  const names = new Set(form.getFields().map((f) => f.getName()))
  for (const [name, value] of Object.entries(values)) {
    if (!names.has(name)) {
      report.unknown.push(name)
      continue
    }
    const field = form.getField(name)
    if (!(field instanceof PDFTextField)) {
      report.skipped.push(name)
      continue
    }
    if (font.shaper && options.flatten) {
      // flattened output: draw the value ourselves with shaped glyphs (correct tone marks), then drop the field
      for (const widget of field.acroField.getWidgets()) {
        const rect = widget.getRectangle()
        const page = doc.getPages().find((p) => p.ref === widget.P()) ?? doc.getPages()[0]
        drawShaped(page, thai, font.shaper(value, font.bytes), rect.x + 2, rect.y + (rect.height - size) / 2 + size * 0.25, size)
      }
      form.removeField(field)
      report.shaped = true
    } else {
      field.setText(value)
      // the default appearance uses a Latin-only font: Thai would show as "????".
      // An interactive field is drawn by pdf-lib (and later by the viewer) WITHOUT shaping.
      field.updateAppearances(thai)
    }
    report.filled.push(name)
  }
  if (options.flatten && !font.shaper) form.flatten({ updateFieldAppearances: false })
  return { bytes: await doc.save({ updateFieldAppearances: false }), report }
}

export interface PdfOverlayItem {
  /** 0-based page */
  page: number
  /** rectangle in PDF points, origin bottom-left */
  x: number
  y: number
  width: number
  height: number
  text: string
  size: number
  align?: 'left' | 'center' | 'right'
  /** paint the rectangle white first (hides the old text; it is still inside the file) */
  cover?: boolean
  /** exact baseline (PDF points from the bottom); default: vertically centred in the rectangle */
  baseline?: number
  /** a second embedded font (e.g. bold) to use for this item */
  bold?: boolean
  /** shrink the text (down to 70%) when it is wider than the rectangle; otherwise report overflow */
  shrinkToFit?: boolean
}

export interface PdfOverlayReport { drawn: number; overflow: { index: number; text: string; needed: number; available: number }[] }

export async function overlayPdf(bytes: Uint8Array, items: PdfOverlayItem[], font: PdfFont): Promise<{ bytes: Uint8Array; report: PdfOverlayReport }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const regular = await embed(doc, font)
  const boldFont = font.boldBytes ? await doc.embedFont(font.boldBytes, { subset: !font.shaper }) : regular
  const pages = doc.getPages()
  const report: PdfOverlayReport = { drawn: 0, overflow: [] }
  items.forEach((item, index) => {
    const page = pages[item.page]
    if (!page) throw new Error(`ไม่มีหน้า ${item.page + 1} ในไฟล์ PDF`)
    const thai = item.bold ? boldFont : regular
    const shaped = font.shaper ? font.shaper(item.text, item.bold && font.boldBytes ? font.boldBytes : font.bytes) : null
    const measure = (s: number) => (shaped ? (shaped.advance * s) / shaped.unitsPerEm : thai.widthOfTextAtSize(item.text, s))
    let size = item.size
    let width = measure(size)
    if (width > item.width && item.shrinkToFit) {
      size = Math.max(item.size * 0.7, (item.size * item.width) / width)
      width = measure(size)
    }
    // text that does not fit is reported, never silently clipped or spilled over neighbours
    if (width > item.width + 0.5) report.overflow.push({ index, text: item.text, needed: +width.toFixed(1), available: item.width })
    if (item.cover !== false) page.drawRectangle({ x: item.x, y: item.y, width: item.width, height: item.height, color: rgb(1, 1, 1) })
    const x = item.align === 'center' ? item.x + (item.width - width) / 2 : item.align === 'right' ? item.x + item.width - width : item.x
    const y = item.baseline ?? item.y + (item.height - size) / 2 + size * 0.22
    if (shaped) drawShaped(page, thai, shaped, x, y, size)
    else page.drawText(item.text, { x, y, size, font: thai, color: rgb(0, 0, 0) })
    report.drawn++
  })
  return { bytes: await doc.save({ updateFieldAppearances: false }), report }
}
