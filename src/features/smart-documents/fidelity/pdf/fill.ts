import { PDFDocument, PDFTextField, rgb, type PDFFont } from '@cantoo/pdf-lib'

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
}

async function embed(doc: PDFDocument, font: PdfFont): Promise<PDFFont> {
  doc.registerFontkit(font.fontkit as Parameters<PDFDocument['registerFontkit']>[0])
  return doc.embedFont(font.bytes, { subset: true })
}

export interface PdfFormReport { filled: string[]; unknown: string[]; skipped: string[] }

export async function fillPdfForm(bytes: Uint8Array, values: Record<string, string>, font: PdfFont, options: { flatten?: boolean } = {}): Promise<{ bytes: Uint8Array; report: PdfFormReport }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const thai = await embed(doc, font)
  const form = doc.getForm()
  const report: PdfFormReport = { filled: [], unknown: [], skipped: [] }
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
    field.setText(value)
    // the default appearance uses a Latin-only font: Thai would show as "????"
    field.updateAppearances(thai)
    report.filled.push(name)
  }
  if (options.flatten) form.flatten({ updateFieldAppearances: false })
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
  const boldFont = font.boldBytes ? await doc.embedFont(font.boldBytes, { subset: true }) : regular
  const pages = doc.getPages()
  const report: PdfOverlayReport = { drawn: 0, overflow: [] }
  items.forEach((item, index) => {
    const page = pages[item.page]
    if (!page) throw new Error(`ไม่มีหน้า ${item.page + 1} ในไฟล์ PDF`)
    const thai = item.bold ? boldFont : regular
    let size = item.size
    let width = thai.widthOfTextAtSize(item.text, size)
    if (width > item.width && item.shrinkToFit) {
      size = Math.max(item.size * 0.7, (item.size * item.width) / width)
      width = thai.widthOfTextAtSize(item.text, size)
    }
    // text that does not fit is reported, never silently clipped or spilled over neighbours
    if (width > item.width + 0.5) report.overflow.push({ index, text: item.text, needed: +width.toFixed(1), available: item.width })
    if (item.cover !== false) page.drawRectangle({ x: item.x, y: item.y, width: item.width, height: item.height, color: rgb(1, 1, 1) })
    const x = item.align === 'center' ? item.x + (item.width - width) / 2 : item.align === 'right' ? item.x + item.width - width : item.x
    page.drawText(item.text, { x, y: item.baseline ?? item.y + (item.height - size) / 2 + size * 0.22, size, font: thai, color: rgb(0, 0, 0) })
    report.drawn++
  })
  return { bytes: await doc.save({ updateFieldAppearances: false }), report }
}
