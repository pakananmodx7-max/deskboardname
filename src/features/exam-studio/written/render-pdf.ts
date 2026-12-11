import {
  beginText, endText, grayscale, PDFDocument, PDFHexString, rgb, setFillingColor, setFontAndSize, setTextMatrix, showText, type PDFFont, type PDFImage, type PDFPage,
} from '@cantoo/pdf-lib'

import { formatSheetCode, qrMatrix } from '../omr/sheet-code'
import { faceFor, SLANT, type FaceKey, type FontSet } from './fonts'
import { PT_MM, QR_MODULES, type DocLayout, type Prim, type StudentField } from './layout'
import { PREVIEW_SHEET_CODE, writtenQrPayload } from './sheet-code'

/**
 * Draws a laid-out written-exam document into a PDF, once per student. Positions come straight
 * from the layout in millimetres (converted to points — nothing is scaled to fit); text is shaped
 * with fontkit and written as glyphs of the embedded font, so Thai vowels and tone marks sit where
 * the font puts them. Only the fonts a document really uses are embedded.
 */
export interface WrittenSheet { code: string; studentName?: string; studentCode?: string; classroomName?: string; number?: number | null }
export interface WrittenImage { bytes: Uint8Array; type: 'png' | 'jpg' }
type QrCreate = Parameters<typeof qrMatrix>[0]
export interface RenderWrittenOptions { layout: DocLayout; fonts: FontSet; fontkit: unknown; qrCreate: QrCreate; sheets: WrittenSheet[]; images: Record<string, WrittenImage>; title: string }
export interface RenderWrittenResult { bytes: Uint8Array; pages: number; sheetsDrawn: number; shortened: string[]; fontsUsed: FaceKey[] }

const mm = (v: number) => v / PT_MM
const hex = (c: string) => rgb(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255)

export async function renderWrittenPdf(o: RenderWrittenOptions): Promise<RenderWrittenResult> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(o.fontkit as Parameters<PDFDocument['registerFontkit']>[0])
  doc.setTitle(o.title)
  doc.setProducer('Class N Smart Exam Studio')
  doc.setCreator('Class N Smart Exam Studio')
  const embedded = new Map<FaceKey, PDFFont>()
  const font = async (key: FaceKey) => {
    let f = embedded.get(key)
    if (!f) { f = await doc.embedFont(o.fonts.files[key], { subset: false }); embedded.set(key, f) }
    return f
  }
  // embed every face the layout mentions before drawing (drawing itself is synchronous)
  const all = o.layout.pages.flatMap((p) => [...p.furniture, ...p.blocks.flatMap((b) => b.prims)])
  for (const p of all) if (p.t === 'text' || p.t === 'field') await font(faceFor(p.family, p.style).key)
  const pictures = new Map<string, PDFImage>()
  for (const p of all) {
    if (p.t !== 'image' || pictures.has(p.path)) continue
    const img = o.images[p.path]
    if (img) pictures.set(p.path, img.type === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes))
  }
  const shortened = new Set<string>()
  let drawn = 0

  for (const sheet of o.sheets) {
    const preview = sheet.code === PREVIEW_SHEET_CODE
    const values: Record<StudentField, string> = {
      name: sheet.studentName ?? '', room: sheet.classroomName ?? '', number: sheet.number === null || sheet.number === undefined ? '' : String(sheet.number),
      studentCode: sheet.studentCode ?? '', sheetCode: preview ? 'ตัวอย่าง — ห้ามใช้สอบ' : formatSheetCode(sheet.code),
    }
    for (const page of o.layout.pages) {
      const pg: PDFPage = doc.addPage([mm(page.w), mm(page.h)])
      const Y = (y: number) => mm(page.h - y)
      const width = (key: FaceKey, s: string, size: number) => { const f = o.fonts.kit[key]; return (f.layout(s).positions.reduce((n, p) => n + p.xAdvance, 0) / f.unitsPerEm) * size * PT_MM }
      const drawText = (s: string, x: number, y: number, family: Parameters<typeof faceFor>[0], style: Parameters<typeof faceFor>[1], size: number, color: string, align: 'left' | 'center' | 'right', underline = false) => {
        if (!s) return
        const { key, slant } = faceFor(family, style)
        const kit = o.fonts.kit[key]
        const pdf = embedded.get(key) as PDFFont
        const run = kit.layout(s)
        const k = size / kit.unitsPerEm
        const total = run.positions.reduce((n, p) => n + p.xAdvance, 0) * k
        const x0 = mm(x) - (align === 'left' ? 0 : align === 'center' ? total / 2 : total)
        const ref = pg.node.newFontDictionary(pdf.name, pdf.ref)
        const ops = [beginText(), setFillingColor(hex(color)), setFontAndSize(ref, size)]
        let pen = 0
        run.glyphs.forEach((glyph, i) => {
          const pos = run.positions[i]
          ops.push(setTextMatrix(1, 0, slant ? SLANT : 0, 1, x0 + (pen + pos.xOffset) * k, Y(y) + pos.yOffset * k), showText(PDFHexString.of(glyph.id.toString(16).padStart(4, '0'))))
          pen += pos.xAdvance
        })
        ops.push(endText())
        pg.pushOperators(...ops)
        if (underline) pg.drawLine({ start: { x: x0, y: Y(y) - size * 0.12 }, end: { x: x0 + total, y: Y(y) - size * 0.12 }, thickness: Math.max(0.4, size * 0.05), color: hex(color) })
      }
      const draw = (p: Prim) => {
        switch (p.t) {
          case 'text': drawText(p.text, p.x, p.y, p.family, p.style, p.size, p.color, p.align, p.underline); break
          case 'line': pg.drawLine({ start: { x: mm(p.x1), y: Y(p.y1) }, end: { x: mm(p.x2), y: Y(p.y2) }, thickness: mm(p.width), color: grayscale(p.gray), ...(p.dash ? { dashArray: [mm(p.dash[0]), mm(p.dash[1])] } : {}) }); break
          case 'rect': pg.drawRectangle({ x: mm(p.x), y: Y(p.y + p.h), width: mm(p.w), height: mm(p.h), borderColor: grayscale(p.gray), borderWidth: mm(p.width) }); break
          case 'image': { const img = pictures.get(p.path); if (img) pg.drawImage(img, { x: mm(p.x), y: Y(p.y + p.h), width: mm(p.w), height: mm(p.h) }); else pg.drawRectangle({ x: mm(p.x), y: Y(p.y + p.h), width: mm(p.w), height: mm(p.h), borderColor: grayscale(0.6), borderWidth: 0.5 }); break }
          case 'mark': pg.drawRectangle({ x: mm(p.x), y: Y(p.y + p.size), width: mm(p.size), height: mm(p.size), color: grayscale(0) }); break
          case 'qr': {
            const matrix = qrMatrix(o.qrCreate, writtenQrPayload(sheet.code, page.index + 1))
            const cell = p.size / QR_MODULES
            matrix.forEach((row, r) => {
              let c = 0
              while (c < row.length) {
                if (!row[c]) { c++; continue }
                let end = c
                while (end + 1 < row.length && row[end + 1]) end++
                pg.drawRectangle({ x: mm(p.x + c * cell), y: Y(p.y + (r + 1) * cell), width: mm((end - c + 1) * cell), height: mm(cell), color: grayscale(0) })
                c = end + 1
              }
            })
            break
          }
          case 'field': {
            let s = values[p.field]
            if (!s) break
            const { key } = faceFor(p.family, p.style)
            let size = p.size
            while (size > 7 && width(key, s, size) > p.maxW) size -= 0.5
            if (width(key, s, size) > p.maxW) {
              let chars = [...s]
              while (chars.length > 1 && width(key, `${chars.join('')}…`, size) > p.maxW) chars = chars.slice(0, -1)
              s = `${chars.join('')}…`
              shortened.add(p.field)
            }
            drawText(s, p.x, p.y, p.family, p.style, size, p.field === 'sheetCode' ? '#555555' : '#000000', p.align)
            break
          }
        }
      }
      page.furniture.forEach(draw)
      for (const b of page.blocks) b.prims.forEach(draw)
    }
    drawn++
  }
  return { bytes: await doc.save(), pages: doc.getPageCount(), sheetsDrawn: drawn, shortened: [...shortened], fontsUsed: [...embedded.keys()] }
}
