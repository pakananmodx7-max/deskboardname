import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PDFDocument } from '@cantoo/pdf-lib'
import * as fontkitModule from 'fontkit'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'

import { buildGeometry, checkGeometry, qrQuietRect, type SheetGeometry } from './geometry'
import { formatSheetCode, isSheetCode, parseSheetQrPayload, PREVIEW_SHEET_CODE, qrMatrix, sheetQrPayload } from './sheet-code'
import { defaultSpec, renderSheetsPdf, type OmrSpec, type SheetInstance, type SheetText } from './sheet-pdf'
import { mmToPt, mmToPx, PAPERS, type PaperKind } from './units'

/**
 * These tests look at the PDF FILE: page sizes are read back from it, and (where poppler's
 * pdftoppm is installed) it is rasterised and the corner marks, bubbles and QR are measured on the
 * pixels. Nothing here checks an HTML preview. All names are invented.
 */

const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
const fonts = {
  fontkit,
  regular: new Uint8Array(readFileSync('src/assets/fonts/sarabun/Sarabun-Regular.ttf')),
  bold: new Uint8Array(readFileSync('src/assets/fonts/sarabun/Sarabun-Bold.ttf')),
}
const qrCreate = QRCode.create as unknown as Parameters<typeof qrMatrix>[0]
const has = (tool: string) => spawnSync(tool, ['-v']).error === undefined
const RASTER = has('pdftoppm')
const TEXT = has('pdftotext')
const DPI = 200

const text: SheetText = { school: 'โรงเรียนสักงามวิทยา', examTitle: 'สอบกลางภาค ภาคเรียนที่ 2 (ชุดตัวอย่าง)', subject: 'สังคมศึกษา (ส33101)', term: 'ภาคเรียนที่ 2/2569', score: 'ปรนัย 40 ข้อ 20 คะแนน' }
const code = (n: number) => n.toString(16).toUpperCase().padStart(20, 'A1B2C3D4E5F6071829AB'.slice(0, 20 - n.toString(16).length))
const student = (n: number, extra: Partial<SheetInstance> = {}): SheetInstance => ({ code: code(n), kind: 'personalized', studentName: `เด็กชายทดสอบ ตัวอย่างที่${n}`, studentCode: `9${String(n).padStart(4, '0')}`, classroomName: 'ม.6/1 ทดสอบ', number: n, ...extra })
const spec = (q: number, c: number, extra: Partial<OmrSpec> = {}): OmrSpec => ({ ...defaultSpec({ questionCount: q, choiceCount: c, choiceStyle: 'thai', setLabels: [] }), ...extra })
const render = (s: OmrSpec, sheets: SheetInstance[], paper: PaperKind, t: SheetText = text) => renderSheetsPdf({ geometry: buildGeometry(s), spec: s, text: t, sheets, paper, fonts, qrCreate })

interface Gray { width: number; height: number; data: Uint8Array }
/** rasterises one page to 8-bit grey with poppler */
function rasterise(bytes: Uint8Array, page: number, dpi = DPI): Gray {
  const dir = mkdtempSync(join(tmpdir(), 'omr-'))
  writeFileSync(join(dir, 'in.pdf'), bytes)
  execFileSync('pdftoppm', ['-r', String(dpi), '-gray', '-f', String(page), '-l', String(page), '-singlefile', join(dir, 'in.pdf'), join(dir, 'out')])
  const buf = readFileSync(join(dir, 'out.pgm'))
  // "P5\n<w> <h>\n255\n" then the pixels
  const head = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(buf.subarray(0, 40).toString('latin1'))
  if (!head) throw new Error('unexpected PGM header')
  return { width: Number(head[1]), height: Number(head[2]), data: new Uint8Array(buf.subarray(head[0].length)) }
}
/** share of dark pixels (0–1) in a disc or box of the sheet, measured in sheet millimetres */
function darkness(img: Gray, paper: PaperKind, slot: number, shape: { x: number; y: number; r?: number; w?: number; h?: number }, dpi = DPI): number {
  const s = PAPERS[paper].slots[slot]
  const px = (mm: number) => mmToPx(mm, dpi)
  const x0 = Math.floor(px(s.x + shape.x - (shape.r ?? 0)))
  const y0 = Math.floor(px(s.y + shape.y - (shape.r ?? 0)))
  const x1 = Math.ceil(px(s.x + shape.x + (shape.r ?? shape.w ?? 0)))
  const y1 = Math.ceil(px(s.y + shape.y + (shape.r ?? shape.h ?? 0)))
  let dark = 0
  let all = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (shape.r !== undefined && Math.hypot(x + 0.5 - px(s.x + shape.x), y + 0.5 - px(s.y + shape.y)) > px(shape.r)) continue
    all++
    if (img.data[y * img.width + x] < 128) dark++
  }
  return all ? dark / all : 0
}
function readQr(img: Gray, paper: PaperKind, slot: number, g: SheetGeometry, dpi = DPI): string | null {
  const s = PAPERS[paper].slots[slot]
  const q = qrQuietRect(g)
  const x0 = Math.round(mmToPx(s.x + q.x, dpi))
  const y0 = Math.round(mmToPx(s.y + q.y, dpi))
  const w = Math.round(mmToPx(q.w, dpi))
  const h = Math.round(mmToPx(q.h, dpi))
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = img.data[(y0 + y) * img.width + x0 + x]
    rgba.set([v, v, v, 255], (y * w + x) * 4)
  }
  return jsQR(rgba, w, h)?.data ?? null
}
/** a very small reader, enough to prove the bubbles are where the geometry says */
function readAnswers(img: Gray, paper: PaperKind, slot: number, g: SheetGeometry, page = 0): Record<number, number[]> {
  const out: Record<number, number[]> = {}
  for (const b of g.pages[page].bubbles) if (darkness(img, paper, slot, { x: b.x, y: b.y, r: g.bubbleRadius * 0.6 }) > 0.5) (out[b.q] ??= []).push(b.c)
  return out
}

describe('sheet codes and QR', () => {
  it('the payload is an opaque reference: prefix, 20 hex characters and the page — nothing personal', () => {
    const payload = sheetQrPayload('0123456789ABCDEF0123', 2)
    expect(payload).toBe('SES1:0123456789ABCDEF01232')
    expect(parseSheetQrPayload(payload)).toEqual({ code: '0123456789ABCDEF0123', page: 2, preview: false })
    expect(parseSheetQrPayload(sheetQrPayload(PREVIEW_SHEET_CODE, 1))?.preview).toBe(true)
    for (const bad of ['', 'SES1:123', 'SES2:0123456789ABCDEF01231', 'SES1:0123456789abcdef01231', 'SES1:0123456789ABCDEF01230', 'https://example.test/?s=1']) expect(parseSheetQrPayload(bad)).toBeNull()
    expect(() => sheetQrPayload('เด็กชายทดสอบ', 1)).toThrow()
    expect(() => sheetQrPayload('0123456789ABCDEF0123', 0)).toThrow()
    expect(isSheetCode('0123456789ABCDEF0123')).toBe(true)
    expect(formatSheetCode('0123456789ABCDEF0123')).toBe('0123-4567-89AB-CDEF-0123')
  })

  it('the module matrix is a real QR: 25 × 25 and jsQR reads the payload back from it', () => {
    const payload = sheetQrPayload('A1B2C3D4E5F60718293A', 1)
    const m = qrMatrix(qrCreate, payload)
    expect(m).toHaveLength(25)
    const scale = 6
    const quiet = 4
    const side = (25 + 2 * quiet) * scale
    const rgba = new Uint8ClampedArray(side * side * 4).fill(255)
    m.forEach((row, r) => row.forEach((dark, c) => {
      if (!dark) return
      for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) rgba.set([0, 0, 0, 255], (((r + quiet) * scale + y) * side + (c + quiet) * scale + x) * 4)
    }))
    expect(jsQR(rgba, side, side)?.data).toBe(payload)
  })
})

describe('answer sheet PDF', () => {
  it('A4 pages are 210 × 297 mm with two sheets each; an odd class leaves the last half empty, with no invented student', async () => {
    const out = await render(spec(40, 4), [student(1), student(2), student(3)], 'a4x2')
    expect(out.sheetsDrawn).toBe(3)
    expect(out.pages).toBe(2)
    const doc = await PDFDocument.load(out.bytes)
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(mmToPt(210), 2)
      expect(p.getHeight()).toBeCloseTo(mmToPt(297), 2)
    }
    if (RASTER) {
      const g = buildGeometry(spec(40, 4))
      const last = rasterise(out.bytes, 2)
      expect(parseSheetQrPayload(readQr(last, 'a4x2', 0, g) ?? '')?.code).toBe(code(3))
      // the bottom half of the last page has no marks, no bubbles, no QR
      expect(darkness(last, 'a4x2', 1, { x: 6, y: 6, w: 198, h: 136 })).toBe(0)
    }
  })

  it('A5 pages are 210 × 148 mm landscape, one sheet per page', async () => {
    const out = await render(spec(30, 4), [student(1), student(2), student(3)], 'a5')
    expect(out.pages).toBe(3)
    const doc = await PDFDocument.load(out.bytes)
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(mmToPt(210), 2)
      expect(p.getHeight()).toBeCloseTo(mmToPt(148), 2)
    }
  })

  it('a sheet with more questions than one page holds prints one page per part, each with its own QR page number', async () => {
    const s = spec(100, 5)
    const out = await render(s, [student(1)], 'a4x2')
    expect(out.sheetsDrawn).toBe(2)
    expect(out.pages).toBe(1)
    if (RASTER) {
      const g = buildGeometry(s)
      const img = rasterise(out.bytes, 1)
      expect(parseSheetQrPayload(readQr(img, 'a4x2', 0, g) ?? '')).toEqual({ code: code(1), page: 1, preview: false })
      expect(parseSheetQrPayload(readQr(img, 'a4x2', 1, g) ?? '')).toEqual({ code: code(1), page: 2, preview: false })
    }
  })

  it('embeds the Thai fonts and keeps the text readable as text', async () => {
    const out = await render(spec(20, 4), [student(1)], 'a5')
    const dir = mkdtempSync(join(tmpdir(), 'omr-'))
    writeFileSync(join(dir, 'a.pdf'), out.bytes)
    if (has('pdfimages')) expect(execFileSync('pdfimages', ['-list', join(dir, 'a.pdf')]).toString().trim().split('\n').length).toBeLessThanOrEqual(2)
    if (has('pdffonts')) {
      const listed = execFileSync('pdffonts', [join(dir, 'a.pdf')]).toString()
      const rows = listed.split('\n').filter((l) => /Sarabun/.test(l))
      // regular and bold, both embedded (the "emb" column) — the PDF needs no font on the printing computer
      expect(rows.length).toBe(2)
      for (const row of rows) expect(row).toMatch(/Identity-H\s+yes/)
    }
    if (TEXT) {
      const extracted = execFileSync('pdftotext', ['-layout', join(dir, 'a.pdf'), '-']).toString().normalize('NFC')
      expect(extracted).toContain('โรงเรียนสักงามวิทยา')
      expect(extracted).toContain('กระดาษ')
      expect(extracted).toContain('ม.6/1')
    }
  })

  it('long Thai names, subjects and instructions are shrunk or shortened inside their boxes and reported', async () => {
    const long: SheetText = { ...text, examTitle: 'การทดสอบวัดผลสัมฤทธิ์ทางการเรียนกลางภาค กลุ่มสาระการเรียนรู้สังคมศึกษา ศาสนา และวัฒนธรรม ชั้นมัธยมศึกษาปีที่ 6 ภาคเรียนที่ 2 ปีการศึกษา 2569 ฉบับที่หนึ่ง', subject: 'สังคมศึกษา ศาสนา และวัฒนธรรมเพิ่มเติม หน้าที่พลเมืองและประวัติศาสตร์ไทยสมัยใหม่ (ส33101)' }
    const s = spec(40, 4, { instructions: 'คำชี้แจงทดสอบข้อความยาวมาก '.repeat(20) })
    const out = await render(s, [student(1, { studentName: 'เด็กหญิงกัญญาณัฐวรรณพัชร์ชนกนันท์ธนัชพรรณ วิริยะอุตสาหกิจเจริญรุ่งเรืองสกุลไทยยืนยงทดสอบ', classroomName: 'มัธยมศึกษาปีที่ 6 ห้อง 12 ทดสอบชื่อยาว', studentCode: '12345678901234567890' })], 'a5', long)
    expect(out.shortened).toEqual(expect.arrayContaining(['ชื่อการสอบ', 'ชื่อนักเรียน', 'คำชี้แจง']))
    if (RASTER) {
      const g = buildGeometry(s)
      const img = rasterise(out.bytes, 1)
      // nothing ran into the QR's quiet zone, the corner marks' quiet zones or off the paper
      expect(parseSheetQrPayload(readQr(img, 'a5', 0, g) ?? '')?.code).toBe(code(1))
      const quiet = qrQuietRect(g)
      expect(darkness(img, 'a5', 0, { x: quiet.x, y: quiet.y, w: g.qr.quiet - 0.3, h: quiet.h })).toBe(0)
      expect(darkness(img, 'a5', 0, { x: 0, y: 0, w: 210, h: 5.5 })).toBe(0)
      expect(darkness(img, 'a5', 0, { x: 0, y: 0, w: 5.5, h: 148 })).toBe(0)
      expect(darkness(img, 'a5', 0, { x: 204.5, y: 0, w: 5.5, h: 148 })).toBe(0)
      expect(darkness(img, 'a5', 0, { x: 0, y: 142.5, w: 210, h: 5.5 })).toBe(0)
      expect(readAnswers(img, 'a5', 0, g)).toEqual({})
    }
  })

  for (const [q, c, paper] of [[20, 4, 'a4x2'], [30, 4, 'a5'], [40, 4, 'a4x2'], [50, 5, 'a4x2'], [60, 5, 'a5'], [60, 2, 'a4x2'], [40, 3, 'a5']] as [number, number, PaperKind][]) {
    it.runIf(RASTER)(`rasterised ${q} × ${c} on ${paper}: marks, orientation bar, QR and every bubble are where the geometry says`, async () => {
      const s = spec(q, c, { setLabels: ['A', 'B', 'C'], bubbleLabels: q % 20 === 0 ? 'inside' : 'header' })
      const g = buildGeometry(s)
      expect(checkGeometry(g)).toEqual([])
      // pencil marks: a known answer for every question, two questions left blank, one double mark
      const expected: Record<number, number[]> = {}
      for (let n = 1; n <= q; n++) expected[n] = [(n * 7 + 3) % c]
      delete expected[2]
      delete expected[q]
      expected[5] = c > 2 ? [0, 2] : [0, 1]
      const sheets = [student(1, { filled: expected, filledSet: 'B' }), student(2), { code: code(77), kind: 'generic' as const }]
      const out = await render(s, sheets, paper)
      const slots = PAPERS[paper].slots.length
      const img = [rasterise(out.bytes, 1), rasterise(out.bytes, 2)]
      const at = (i: number) => ({ img: img[Math.floor(i / slots)], slot: i % slots })

      for (let i = 0; i < Math.min(sheets.length, 2 * slots); i++) {
        const { img: im, slot } = at(i)
        // corner marks: solid, and the paper just outside their quiet zone is clean
        for (const m of [g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br]) {
          expect(darkness(im, paper, slot, { x: m.x - 2.3, y: m.y - 2.3, w: 4.6, h: 4.6 })).toBeGreaterThan(0.99)
          expect(darkness(im, paper, slot, { x: m.x - 4.3, y: m.y + 2.8, w: 8.6, h: 1 })).toBeLessThan(m === g.marks.tl || m === g.marks.tr ? 0.02 : 1.01)
        }
        // orientation bar only at the top-left; the same place mirrored at the other corners is empty
        const o = g.marks.orientation
        expect(darkness(im, paper, slot, { x: o.x + 0.2, y: o.y + 0.2, w: o.w - 0.4, h: o.h - 0.4 })).toBeGreaterThan(0.99)
        expect(darkness(im, paper, slot, { x: 210 - o.x - o.w, y: 148 - o.y - o.h, w: o.w, h: o.h })).toBe(0)
        expect(darkness(im, paper, slot, { x: o.x, y: 148 - o.y - o.h, w: o.w, h: o.h })).toBe(0)
        // QR read from the pixels
        expect(parseSheetQrPayload(readQr(im, paper, slot, g) ?? '')).toEqual({ code: sheets[i].code, page: 1, preview: false })
        // every bubble has its ring exactly on the geometry radius
        for (const b of g.pages[0].bubbles) {
          let ring = 0
          for (let k = 0; k < 16; k++) {
            const a = (k * Math.PI) / 8
            ring += darkness(im, paper, slot, { x: b.x + g.bubbleRadius * Math.cos(a), y: b.y + g.bubbleRadius * Math.sin(a), r: 0.12 }) > 0.5 ? 1 : 0
          }
          expect(ring, `ring of question ${b.q} choice ${b.c}`).toBe(16)
        }
      }
      // the marked sheet reads back exactly; the unmarked sheets read empty (grey letters are not marks)
      const first = at(0)
      expect(readAnswers(first.img, paper, first.slot, g)).toEqual(expected)
      const sets = g.variant!.bubbles.filter((v) => darkness(first.img, paper, first.slot, { x: v.x, y: v.y, r: g.bubbleRadius * 0.6 }) > 0.5).map((v) => v.label)
      expect(sets).toEqual(['B'])
      const second = at(1)
      expect(readAnswers(second.img, paper, second.slot, g)).toEqual({})
    })
  }

  it.runIf(RASTER)('a printed (pre-assigned) set is a solid bubble and the two halves of an A4 do not disturb each other', async () => {
    const s = spec(40, 4, { setLabels: ['A', 'B'] })
    const g = buildGeometry(s)
    const out = await render(s, [student(1, { setLabel: 'B' }), student(2, { setLabel: 'A' })], 'a4x2')
    const img = rasterise(out.bytes, 1)
    const set = (slot: number) => g.variant!.bubbles.filter((v) => darkness(img, 'a4x2', slot, { x: v.x, y: v.y, r: g.bubbleRadius * 0.6 }) > 0.5).map((v) => v.label)
    expect(set(0)).toEqual(['B'])
    expect(set(1)).toEqual(['A'])
    // the cut line runs between the halves, outside both sheets' mark areas
    expect(darkness(img, 'a4x2', 0, { x: 0, y: 142.4, w: 210, h: 4.6 })).toBe(0)
    expect(darkness(img, 'a4x2', 1, { x: 0, y: 1, w: 210, h: 4.6 })).toBe(0)
  })
})

/**
 * OMR_SAMPLES_DIR=<folder> npx vitest run src/features/exam-studio/omr/sheet-pdf.test.ts
 * writes sample PDFs (invented data) for a printing trial, plus the expected answers of the
 * pre-marked sheet for the reader of Phase 11.5.
 */
describe.runIf(Boolean(process.env.OMR_SAMPLES_DIR))('sample PDFs', () => {
  it('writes the sample set', async () => {
    const dir = process.env.OMR_SAMPLES_DIR as string
    mkdirSync(dir, { recursive: true })
    const names = ['สมชาย ใจดีทดสอบ', 'สมหญิง รักเรียนทดสอบ', 'ทดลอง ตัวอย่างสมมติ', 'ณัฐธิดา ข้อมูลจำลอง', 'ปิยะวัฒน์ ทดลองพิมพ์']
    const room = (count: number, from = 1): SheetInstance[] => Array.from({ length: count }, (_, i) => student(from + i, { studentName: names[i % names.length], classroomName: 'ม.6/1 (ตัวอย่าง)' }))
    const t = (q: number, score: number): SheetText => ({ ...text, examTitle: 'สอบกลางภาค (ไฟล์ตัวอย่างสำหรับทดลองพิมพ์)', score: `ปรนัย ${q} ข้อ ${score} คะแนน` })
    const save = async (name: string, s: OmrSpec, sheets: SheetInstance[], paper: PaperKind, tx: SheetText) => {
      expect(checkGeometry(buildGeometry(s))).toEqual([])
      writeFileSync(join(dir, name), (await render(s, sheets, paper, tx)).bytes)
    }
    await save('01-20ข้อ-4ตัวเลือก-A4สองชุด-รายบุคคล.pdf', spec(20, 4), room(4), 'a4x2', t(20, 10))
    await save('02-30ข้อ-4ตัวเลือก-A4สองชุด-รายบุคคล.pdf', spec(30, 4), room(4), 'a4x2', t(30, 15))
    await save('03-40ข้อ-4ตัวเลือก-A4สองชุด-รายบุคคล-5คน.pdf', spec(40, 4), room(5), 'a4x2', t(40, 20))
    await save('04-50ข้อ-5ตัวเลือก-A4สองชุด-รายบุคคล.pdf', spec(50, 5), room(4), 'a4x2', t(50, 25))
    await save('05-40ข้อ-4ตัวเลือก-A5หนึ่งชุด-รายบุคคล.pdf', spec(40, 4), room(2), 'a5', t(40, 20))
    await save('06-40ข้อ-4ตัวเลือก-A4สองชุด-กระดาษเปล่า-ชุดAB.pdf', spec(40, 4, { setLabels: ['A', 'B'] }), [{ code: code(901), kind: 'generic' }, { code: code(901), kind: 'generic' }], 'a4x2', t(40, 20))
    await save('07-60ข้อ-4ตัวเลือก-A4สองชุด-กระดาษเปล่า.pdf', spec(60, 4), [{ code: code(902), kind: 'generic' }, { code: code(902), kind: 'generic' }], 'a4x2', t(60, 30))
    const marked: Record<number, number[]> = {}
    for (let n = 1; n <= 40; n++) marked[n] = [(n * 7 + 3) % 4]
    delete marked[12]
    marked[25] = [0, 2]
    delete marked[40]
    const sm = spec(40, 4, { setLabels: ['A', 'B'] })
    await save('08-40ข้อ-ฝนแล้ว-สำหรับทดสอบเครื่องอ่าน.pdf', sm, [student(1, { studentName: names[0], classroomName: 'ม.6/1 (ตัวอย่าง)', filled: marked, filledSet: 'A' }), student(2, { studentName: names[1], classroomName: 'ม.6/1 (ตัวอย่าง)', filled: Object.fromEntries(Object.entries(marked).map(([k, v]) => [k, v.map((c) => (c + 1) % 4)])), filledSet: 'B' })], 'a4x2', t(40, 20))
    const g = buildGeometry(sm)
    const letters = (m: Record<number, number[]>) => Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, (m[i + 1] ?? []).map((c) => g.choiceLabels[c])]))
    writeFileSync(join(dir, '08-expected-answers.json'), JSON.stringify({
      note: 'ข้อมูลสมมติ — ข้อ 12 และ 40 เว้นว่าง, ข้อ 25 ฝนสองคำตอบ (ต้องถูกจัดเป็น "ฝนหลายคำตอบ" ไม่ใช่คำตอบเดียว)',
      sheets: [
        { position: 'ครึ่งบน', qr: sheetQrPayload(code(1), 1), set: 'A', answers: letters(marked) },
        { position: 'ครึ่งล่าง', qr: sheetQrPayload(code(2), 1), set: 'B', answers: letters(Object.fromEntries(Object.entries(marked).map(([k, v]) => [k, v.map((c) => (c + 1) % 4)]))) },
      ],
    }, null, 2))
  })
})
