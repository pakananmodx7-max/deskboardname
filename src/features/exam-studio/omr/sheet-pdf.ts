import {
  beginText, endText, grayscale, LineCapStyle, PDFDocument, PDFHexString, setFillingColor, setFontAndSize, setTextMatrix, showText, type PDFFont, type PDFPage,
} from '@cantoo/pdf-lib'

import { HEADER, type SheetGeometry } from './geometry'
import { crossLines, emphasisPieces, halfDiscPath, markingGuideFor, tickPoints } from './marking-guide'
import { formatSheetCode, PREVIEW_SHEET_CODE, qrMatrix, sheetQrPayload } from './sheet-code'
import type { OmrSpec, SheetInstance, SheetText } from './spec'
import { mmToPt, PAPERS, sheetToPagePt, type PaperKind } from './units'

/**
 * Draws answer sheets into a PDF. Every machine-read element (corner marks, orientation bar, QR,
 * bubbles) is drawn as a vector shape straight from the shared geometry, in millimetres converted
 * to points — nothing is scaled to fit. Thai text is shaped with fontkit (marks and tone marks
 * placed by the font's own rules) and written as positioned glyphs of the embedded Sarabun font.
 */

export type { OmrSpec, SheetInstance, SheetText } from './spec'
export { DEFAULT_INSTRUCTIONS, defaultSpec } from './spec'

export interface SheetFonts { fontkit: unknown; regular: Uint8Array; bold: Uint8Array }
type QrCreate = Parameters<typeof qrMatrix>[0]

interface KitFont {
  unitsPerEm: number
  layout(text: string): { glyphs: { id: number }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] }
}
interface Face { kit: KitFont; pdf: PDFFont }

const isMark = (ch: string) => /[ัิ-ฺ็-๎]/.test(ch)

function widthMm(face: Face, text: string, sizePt: number): number {
  const run = face.kit.layout(text)
  const units = run.positions.reduce((n, p) => n + p.xAdvance, 0)
  return ((units * sizePt) / face.kit.unitsPerEm) * (25.4 / 72)
}

/** shrinks, then shortens with "…" — text never leaves its box */
export function fitText(face: Face, text: string, maxMm: number, sizePt: number, minPt: number): { text: string; size: number; cut: boolean } {
  let size = sizePt
  while (size > minPt && widthMm(face, text, size) > maxMm) size = Math.max(minPt, size - 0.5)
  if (widthMm(face, text, size) <= maxMm) return { text, size, cut: false }
  let chars = [...text]
  while (chars.length > 1 && widthMm(face, `${chars.join('')}…`, size) > maxMm) {
    chars = chars.slice(0, -1)
    while (chars.length > 1 && isMark(chars[chars.length - 1]) === false && chars[chars.length - 1] === ' ') chars = chars.slice(0, -1)
  }
  return { text: `${chars.join('')}…`, size, cut: true }
}

function segments(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: 'word' }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter
  if (Seg) return [...new Seg('th', { granularity: 'word' }).segment(text)].map((s) => s.segment)
  return text.split(/(\s+)/).filter(Boolean)
}

/** wraps into at most `maxLines` lines; the last line is shortened when the text is longer */
export function wrapText(face: Face, text: string, maxMm: number, sizePt: number, maxLines: number): { lines: string[]; cut: boolean } {
  const lines: string[] = []
  let line = ''
  const words = segments(text.replace(/\s+/g, ' ').trim())
  for (let i = 0; i < words.length; i++) {
    const next = line + words[i]
    if (line && widthMm(face, next.trimEnd(), sizePt) > maxMm) {
      if (lines.length === maxLines - 1) {
        const rest = (line + words.slice(i).join('')).trim()
        return { lines: [...lines, fitText(face, rest, maxMm, sizePt, sizePt).text], cut: true }
      }
      lines.push(line.trimEnd())
      line = words[i].trimStart()
    } else line = next
  }
  if (line.trim()) lines.push(line.trimEnd())
  return { lines, cut: false }
}

export interface RenderOptions {
  geometry: SheetGeometry
  spec: OmrSpec
  text: SheetText
  sheets: SheetInstance[]
  paper: PaperKind
  fonts: SheetFonts
  /** `create` of the qrcode package */
  qrCreate: QrCreate
}

export interface RenderResult { bytes: Uint8Array; pages: number; sheetsDrawn: number; /** texts that had to be shortened */ shortened: string[] }

export async function renderSheetsPdf(o: RenderOptions): Promise<RenderResult> {
  const { geometry: g, spec, text } = o
  const paper = PAPERS[o.paper]
  const doc = await PDFDocument.create()
  doc.registerFontkit(o.fonts.fontkit as Parameters<PDFDocument['registerFontkit']>[0])
  const kit = o.fonts.fontkit as { create(bytes: Uint8Array): KitFont }
  // whole fonts (not subsets): the text is written as glyph ids of the shaped run
  const regular: Face = { kit: kit.create(o.fonts.regular), pdf: await doc.embedFont(o.fonts.regular, { subset: false }) }
  const bold: Face = { kit: kit.create(o.fonts.bold), pdf: await doc.embedFont(o.fonts.bold, { subset: false }) }
  doc.setTitle('Answer sheets')
  doc.setProducer('Class N Smart Exam Studio')
  doc.setCreator('Class N Smart Exam Studio')
  const shortened = new Set<string>()

  let page: PDFPage | null = null
  let slot = 0
  let drawn = 0
  const black = grayscale(0)

  const nextSlot = () => {
    if (!page || slot >= paper.slots.length) {
      page = doc.addPage([mmToPt(paper.width), mmToPt(paper.height)])
      slot = 0
      if (paper.cutY !== null) {
        const y = mmToPt(paper.height - paper.cutY)
        page.drawLine({ start: { x: mmToPt(3), y }, end: { x: mmToPt(paper.width - 3), y }, thickness: 0.4, color: grayscale(0.55), dashArray: [4, 3] })
      }
    }
    return { page: page as PDFPage, slot: slot++ }
  }

  for (const sheet of o.sheets) {
    for (const gp of g.pages) {
      const at = nextSlot()
      const pg = at.page
      const P = (x: number, y: number) => sheetToPagePt(paper, at.slot, x, y)
      const rect = (x: number, y: number, w: number, h: number, color = black) => {
        const p = P(x, y + h)
        pg.drawRectangle({ x: p.x, y: p.y, width: mmToPt(w), height: mmToPt(h), color })
      }
      const draw = (face: Face, s: string, x: number, baseline: number, size: number, align: 'left' | 'center' | 'right' = 'left', gray = 0) => {
        if (!s) return
        const run = face.kit.layout(s)
        const k = size / face.kit.unitsPerEm
        const total = run.positions.reduce((n, p) => n + p.xAdvance, 0) * k
        const start = P(x, baseline)
        const x0 = align === 'left' ? start.x : align === 'center' ? start.x - total / 2 : start.x - total
        const key = pg.node.newFontDictionary(face.pdf.name, face.pdf.ref)
        const ops = [beginText(), setFillingColor(grayscale(gray)), setFontAndSize(key, size)]
        let pen = 0
        run.glyphs.forEach((glyph, i) => {
          const pos = run.positions[i]
          ops.push(setTextMatrix(1, 0, 0, 1, x0 + (pen + pos.xOffset) * k, start.y + pos.yOffset * k), showText(PDFHexString.of(glyph.id.toString(16).padStart(4, '0'))))
          pen += pos.xAdvance
        })
        ops.push(endText())
        pg.pushOperators(...ops)
      }
      const fit = (face: Face, s: string, x: number, baseline: number, maxMm: number, size: number, min: number, what: string, align: 'left' | 'right' = 'left') => {
        const f = fitText(face, s, maxMm, size, min)
        if (f.cut) shortened.add(what)
        draw(face, f.text, x, baseline, f.size, align)
      }
      const circle = (x: number, y: number, r: number, fill: number | null, border = 0.85) => {
        const c = P(x, y)
        pg.drawEllipse({ x: c.x, y: c.y, xScale: mmToPt(r), yScale: mmToPt(r), ...(fill === null ? { borderColor: black, borderWidth: border } : { color: grayscale(fill) }) })
      }
      const dots = (x1: number, x2: number, y: number) => {
        const a = P(x1, y)
        const b = P(x2, y)
        pg.drawLine({ start: a, end: b, thickness: 0.5, color: grayscale(0.35), dashArray: [0.8, 1.6] })
      }

      // --- machine-read parts: corner marks, orientation bar, QR ---
      const h = g.marks.size / 2
      for (const c of [g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br]) rect(c.x - h, c.y - h, g.marks.size, g.marks.size)
      rect(g.marks.orientation.x, g.marks.orientation.y, g.marks.orientation.w, g.marks.orientation.h)
      const matrix = qrMatrix(o.qrCreate, sheetQrPayload(sheet.code, gp.page))
      const m = g.qr.size / g.qr.modules
      matrix.forEach((row, r) => {
        let c = 0
        while (c < row.length) {
          if (!row[c]) { c++; continue }
          let end = c
          while (end + 1 < row.length && row[end + 1]) end++
          // a hair of overlap so neighbouring runs leave no seam when rasterised
          rect(g.qr.x + c * m, g.qr.y + r * m, (end - c + 1) * m + 0.02, m + 0.02)
          c = end + 1
        }
      })
      const preview = sheet.code === PREVIEW_SHEET_CODE
      draw(regular, preview ? 'ตัวอย่าง' : `${formatSheetCode(sheet.code)}${g.pages.length > 1 ? ` · ${gp.page}/${g.pages.length}` : ''}`, g.qr.x + g.qr.size / 2, HEADER.codeText.y + 2.1, 5.5, 'center', 0.25)

      // --- header text ---
      const T = HEADER.text
      const meta = [spec.show.subject ? text.subject : '', spec.show.term ? text.term : '', spec.show.score ? text.score : ''].filter(Boolean).join('  ·  ')
      const kindLabel = `กระดาษคำตอบ${g.pages.length > 1 ? ` หน้า ${gp.page}/${g.pages.length}` : ''}`
      if (spec.headerStyle === 'full') {
        if (spec.show.school) fit(bold, text.school, T.x, T.y + 4.6, T.w - 34, 12, 8, 'ชื่อโรงเรียน')
        draw(regular, kindLabel, T.x + T.w, T.y + 4.6, 9, 'right', 0.2)
        fit(bold, text.examTitle, T.x, T.y + 10.2, T.w, 11, 7.5, 'ชื่อการสอบ')
        if (meta) fit(regular, meta, T.x, T.y + 15.2, T.w, 9, 6.5, 'รายวิชาและภาคเรียน')
      } else {
        fit(bold, text.examTitle, T.x, T.y + 5.6, T.w - 34, 13, 8, 'ชื่อการสอบ')
        draw(regular, kindLabel, T.x + T.w, T.y + 5.6, 9, 'right', 0.2)
        const line = [spec.show.school ? text.school : '', meta].filter(Boolean).join('  ·  ')
        if (line) fit(regular, line, T.x, T.y + 12.4, T.w, 9.5, 6.5, 'รายวิชาและภาคเรียน')
      }

      // --- student box ---
      const S = HEADER.student
      const top = P(S.x, S.y + S.h)
      pg.drawRectangle({ x: top.x, y: top.y, width: mmToPt(S.w), height: mmToPt(S.h), borderColor: grayscale(0.25), borderWidth: 0.6 })
      const base = S.y + 6.3
      const showCode = spec.show.studentCode
      const cols = showCode
        ? { name: [16, 80], room: [98, 28], num: [128, 16], code: [146, 21] }
        : { name: [16, 96], room: [114, 30], num: [146, 21], code: [0, 0] }
      if (sheet.kind === 'personalized') {
        draw(regular, 'ชื่อ', cols.name[0], base, 8.5, 'left', 0.3)
        fit(bold, sheet.studentName ?? '', cols.name[0] + 6, base, cols.name[1] - 6, 11, 7, 'ชื่อนักเรียน')
        draw(regular, 'ห้อง', cols.room[0], base, 8.5, 'left', 0.3)
        fit(bold, sheet.classroomName ?? '', cols.room[0] + 7, base, cols.room[1] - 7, 10.5, 7, 'ชื่อห้องเรียน')
        draw(regular, 'เลขที่', cols.num[0], base, 8.5, 'left', 0.3)
        draw(bold, sheet.number != null ? String(sheet.number) : '–', cols.num[0] + 8.5, base, 10.5)
        if (showCode) {
          draw(regular, 'รหัส', cols.code[0], base, 8.5, 'left', 0.3)
          fit(bold, sheet.studentCode || '–', cols.code[0] + 7, base, cols.code[1] - 7, 10, 6.5, 'รหัสนักเรียน')
        }
      } else {
        draw(regular, 'ชื่อ-สกุล', cols.name[0], base, 9)
        dots(cols.name[0] + 13, cols.name[0] + cols.name[1] - 1, base + 0.4)
        draw(regular, 'ห้อง', cols.room[0], base, 9)
        dots(cols.room[0] + 7, cols.room[0] + cols.room[1] - 1, base + 0.4)
        draw(regular, 'เลขที่', cols.num[0], base, 9)
        dots(cols.num[0] + 8.5, cols.num[0] + cols.num[1] - 1, base + 0.4)
        if (showCode) {
          draw(regular, 'รหัส', cols.code[0], base, 9)
          dots(cols.code[0] + 7, cols.code[0] + cols.code[1] - 1, base + 0.4)
        }
      }

      // --- set bubbles and instructions ---
      const B = HEADER.band
      let textX = B.x
      if (g.variant) {
        draw(sheet.setLabel ? bold : regular, 'ชุดข้อสอบ', B.x, g.variant.bubbles[0].y + 1.1, 9)
        for (const vb of g.variant.bubbles) {
          const printed = sheet.setLabel === vb.label
          const pencil = sheet.filledSet === vb.label
          if (printed) circle(vb.x, vb.y, g.bubbleRadius, 0)
          else {
            if (pencil) circle(vb.x, vb.y, g.bubbleRadius * 0.92, 0.18)
            circle(vb.x, vb.y, g.bubbleRadius, null)
            if (!pencil) draw(regular, vb.label, vb.x, vb.y + 0.85, 7, 'center', 0.45)
          }
        }
        const last = g.variant.bubbles[g.variant.bubbles.length - 1]
        textX = last.x + g.bubbleRadius + 2.5
        if (sheet.setLabel) { draw(bold, `ชุด ${sheet.setLabel}`, textX, last.y + 1.1, 10); textX += 13 }
      }
      if (spec.show.instructions && spec.instructions.trim()) {
        const w = wrapText(regular, spec.instructions, B.x + B.w - textX, 8, 2)
        if (w.cut) shortened.add('คำชี้แจง')
        w.lines.forEach((line, i) => {
          // the guide's phrase ("เต็มวงและทึบ") is set in bold; everything else as before
          let x = textX
          for (const piece of emphasisPieces(line)) {
            const face = piece.bold ? bold : regular
            draw(face, piece.text, x, B.y + (w.lines.length === 1 ? 4.6 : 2.9 + i * 3.3), 8)
            x += widthMm(face, piece.text, 8)
          }
        })
      }

      // --- answer grid ---
      for (const head of gp.heads) head.xs.forEach((x, c) => draw(bold, g.choiceLabels[c], x, head.y + 1, 8.5, 'center'))
      for (const l of gp.labels) draw(regular, String(l.q), l.xRight, l.y + 1.05, 8.5, 'right')
      for (const b of gp.bubbles) {
        const pencil = sheet.filled?.[b.q]?.includes(b.c)
        if (pencil) circle(b.x, b.y, g.bubbleRadius * 0.92, 0.18)
        circle(b.x, b.y, g.bubbleRadius, null)
        if (!pencil && spec.bubbleLabels === 'inside') draw(regular, g.choiceLabels[b.c], b.x, b.y + 0.8, 6.5, 'center', 0.55)
      }

      // --- marking guide: an instruction only, in paper the grid leaves free (never read, never moves the grid) ---
      const guide = spec.show.markingGuide ? markingGuideFor(g, gp) : null
      if (spec.show.markingGuide && !guide) shortened.add('ตัวอย่างการฝน (ไม่มีพื้นที่ว่างพอ จึงไม่ได้พิมพ์)')
      if (guide) {
        const origin = P(0, 0)
        const svg = (path: string, opts: { color?: ReturnType<typeof grayscale>; borderColor?: ReturnType<typeof grayscale>; borderWidth?: number }) => pg.drawSvgPath(path, { x: origin.x, y: origin.y, scale: mmToPt(1), ...opts })
        const line = (a: [number, number], b: [number, number], mm: number) => pg.drawLine({ start: P(a[0], a[1]), end: P(b[0], b[1]), thickness: mmToPt(mm), color: black, lineCap: LineCapStyle.Round })
        const { box: bx } = guide
        const rr = 1.4 * guide.scale
        svg(`M ${bx.x + rr} ${bx.y} H ${bx.x + bx.w - rr} A ${rr} ${rr} 0 0 1 ${bx.x + bx.w} ${bx.y + rr} V ${bx.y + bx.h - rr} A ${rr} ${rr} 0 0 1 ${bx.x + bx.w - rr} ${bx.y + bx.h} H ${bx.x + rr} A ${rr} ${rr} 0 0 1 ${bx.x} ${bx.y + bx.h - rr} V ${bx.y + rr} A ${rr} ${rr} 0 0 1 ${bx.x + rr} ${bx.y} Z`, { borderColor: grayscale(0.3), borderWidth: 0.2 })
        draw(bold, guide.title.text, guide.title.x, guide.title.y, guide.title.sizePt, 'center')
        pg.drawLine({ start: P(guide.rule.x1, guide.rule.y), end: P(guide.rule.x2, guide.rule.y), thickness: mmToPt(0.12), color: grayscale(0.55) })
        for (const row of guide.rows) {
          for (const c of row.circles) {
            if (c.mark === 'correct') circle(c.x, c.y, c.r, 0)
            else if (c.mark === 'half') svg(halfDiscPath(c.x, c.y, c.r), { color: black })
            if (c.mark !== 'correct') circle(c.x, c.y, c.r, null, 0.6)
            if (c.mark === 'cross') for (const [a, b] of crossLines(c.x, c.y, c.r)) line(a, b, 0.32 * guide.scale)
            if (c.mark === 'tick') { const t = tickPoints(c.x, c.y, c.r); line(t[0], t[1], 0.3 * guide.scale); line(t[1], t[2], 0.3 * guide.scale) }
            if (c.label) draw(regular, c.label, c.x, c.y + 0.6 * guide.scale, 4.8 * guide.scale, 'center', 0.5)
          }
          const a = row.arrow
          if (a) {
            line([a.tipX + a.head * 0.6, a.y], [a.tailX, a.y], 0.18 * guide.scale)
            svg(`M ${a.tipX} ${a.y} L ${a.tipX + a.head} ${a.y - a.head * 0.55} L ${a.tipX + a.head} ${a.y + a.head * 0.55} Z`, { color: black })
          }
          draw(row.label.bold ? bold : regular, row.label.text, row.label.x, row.label.y, row.label.sizePt)
        }
      }

      // --- foot line (between the bottom marks, clear of their quiet zone) ---
      draw(preview ? bold : regular, preview ? 'ตัวอย่างสำหรับดูรูปแบบเท่านั้น — ยังไม่ได้ออกรหัสกระดาษ ห้ามใช้สอบ' : 'ห้ามพับ ขีดเขียน หรือทำเครื่องหมายบนสี่เหลี่ยมสีดำที่มุมกระดาษและบน QR', g.sheet.width / 2, g.sheet.height - 7.6, preview ? 8 : 6.5, 'center', preview ? 0 : 0.35)
      drawn++
    }
  }
  if (!page) doc.addPage([mmToPt(paper.width), mmToPt(paper.height)])
  return { bytes: await doc.save(), pages: doc.getPageCount(), sheetsDrawn: drawn, shortened: [...shortened] }
}
