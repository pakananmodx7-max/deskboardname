import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, type PDFPage } from '@cantoo/pdf-lib'

/**
 * PDF triage (ADR-0014 §PDF). A PDF is a final-form format: what can be done
 * with it depends on what kind of PDF it is, so every imported PDF is
 * classified before any promise about editing is made.
 */

export type PdfKind =
  /** has AcroForm fields → values can be filled reliably */
  | 'form'
  /** real text (exported from Word etc.), no fields → overlay on fixed areas only, no reflow */
  | 'text'
  /** pages are images (scanner/phone) → no text to read; overlay by coordinates only, OCR is a separate step */
  | 'scanned'
  /** some pages text, some scanned */
  | 'mixed'

export interface PdfPageInfo { index: number; width: number; height: number; fonts: string[]; images: number; hasText: boolean }

export interface PdfInspection {
  kind: PdfKind
  pages: PdfPageInfo[]
  fields: { name: string; type: string; value: string }[]
  fonts: string[]
  producer: string
  creator: string
  /** what the engine may honestly offer for this file */
  capabilities: { fillFields: boolean; overlayFixedAreas: boolean; readText: boolean; reflowText: false; needsOcr: boolean }
  warnings: string[]
}

function resolveDict(page: PDFPage, value: unknown): PDFDict | undefined {
  const v = value instanceof PDFRef ? page.doc.context.lookup(value) : value
  return v instanceof PDFDict ? v : undefined
}

function pageContentHasText(page: PDFPage): boolean {
  const contents = page.node.Contents()
  const streams: unknown[] = contents instanceof PDFArray ? contents.asArray().map((r) => page.doc.context.lookup(r)) : contents ? [contents] : []
  for (const s of streams) {
    if (!(s instanceof PDFRawStream)) continue
    let text: string
    try {
      text = new TextDecoder('latin1').decode(decodePDFRawStream(s).decode())
    } catch {
      continue
    }
    if (/\bBT\b[\s\S]*?(?:\bTj\b|\bTJ\b)/.test(text)) return true
  }
  return false
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspection> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  const warnings: string[] = []
  if (doc.isEncrypted) warnings.push('ไฟล์ถูกเข้ารหัส/จำกัดสิทธิ์ — อาจแก้ไขไม่ได้')
  const allFonts = new Set<string>()
  const pages: PdfPageInfo[] = doc.getPages().map((page, index) => {
    const resources = page.node.Resources()
    const fonts: string[] = []
    let images = 0
    const fontDict = resources && resolveDict(page, resources.get(PDFName.of('Font')))
    if (fontDict) {
      for (const [, ref] of fontDict.entries()) {
        const f = resolveDict(page, ref)
        const base = f?.get(PDFName.of('BaseFont'))
        if (base) {
          const name = base.toString().replace(/^\//, '').replace(/^[A-Z]{6}\+/, '').replace(/#20/g, ' ')
          fonts.push(name)
          allFonts.add(name)
        }
      }
    }
    const xobjects = resources && resolveDict(page, resources.get(PDFName.of('XObject')))
    if (xobjects) {
      for (const [, ref] of xobjects.entries()) {
        const x = ref instanceof PDFRef ? page.doc.context.lookup(ref) : ref
        const dict = x instanceof PDFRawStream ? x.dict : x instanceof PDFDict ? x : undefined
        if (dict?.get(PDFName.of('Subtype'))?.toString() === '/Image') images++
      }
    }
    const { width, height } = page.getSize()
    return { index, width, height, fonts, images, hasText: fonts.length > 0 && pageContentHasText(page) }
  })
  let fields: PdfInspection['fields'] = []
  try {
    fields = doc.getForm().getFields().map((f) => {
      const type = f.constructor.name.replace(/^PDF/, '').replace(/Field$/, '')
      const anyField = f as unknown as { getText?: () => string | undefined; isChecked?: () => boolean; getSelected?: () => string | string[] | undefined }
      const value = anyField.getText?.() ?? (anyField.isChecked ? String(anyField.isChecked()) : String(anyField.getSelected?.() ?? ''))
      return { name: f.getName(), type, value: value ?? '' }
    })
  } catch {
    warnings.push('อ่านช่องฟอร์มไม่ได้')
  }
  const textPages = pages.filter((p) => p.hasText).length
  const scannedPages = pages.filter((p) => !p.hasText && p.images > 0).length
  const kind: PdfKind = fields.length > 0 ? 'form' : scannedPages === 0 ? 'text' : textPages === 0 ? 'scanned' : 'mixed'
  if (kind === 'scanned' || kind === 'mixed') warnings.push('มีหน้าที่เป็นภาพสแกน — ไม่มีข้อความให้อ่านหรือแทนที่ ต้องใช้ OCR หรือขอไฟล์ต้นฉบับ')
  if (kind === 'text') warnings.push('PDF ไม่มีช่องฟอร์ม — ทำได้เฉพาะวางข้อความทับพื้นที่ที่กำหนด (ความยาวต้องพอดีช่องเดิม) เพิ่ม/ลดบรรทัดไม่ได้ ควรขอไฟล์ Word ต้นฉบับ')
  return {
    kind,
    pages,
    fields,
    fonts: [...allFonts].sort(),
    producer: doc.getProducer() ?? '',
    creator: doc.getCreator() ?? '',
    capabilities: { fillFields: fields.length > 0, overlayFixedAreas: true, readText: textPages > 0, reflowText: false, needsOcr: scannedPages > 0 },
    warnings,
  }
}
