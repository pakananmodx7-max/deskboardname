import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'

import { PDFDocument } from '@cantoo/pdf-lib'
import * as fontkitModule from 'fontkit'
import jsQR from 'jsqr'
import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'

import type { qrMatrix } from '../omr/sheet-code'
import { FACE_KEYS, faceFor, makeFontSet, type FontFiles } from './fonts'
import { insertIndexAt, layoutDoc, MARK_INSET, MARK_SIZE, QR_SIZE, wrapLines, type DocLayout, type Prim } from './layout'
import {
  checkQuestions, cloneDoc, defaultPage, duplicateBlocks, insertBlock, moveBlocks, newBlock, normalizeDoc, numberQuestions, pageSize, questionMap, removeBlocks, serializeDoc,
  starterDoc, totalScore, updateBlock, WRITTEN_SCHEMA, type Block, type ImageBlock, type QuestionBlock, type TableBlock, type TextBlock, type WrittenDoc,
} from './model'
import { renderWrittenPdf, type WrittenImage, type WrittenSheet } from './render-pdf'
import { parseWrittenQrPayload, PREVIEW_SHEET_CODE, writtenQrPayload } from './sheet-code'

/**
 * The document model, the page layout and the PDF FILE of the written-exam designer. Where
 * poppler is installed the PDF is rasterised and marks, QR codes, answer boxes and pictures are
 * measured on the pixels. All names and questions are invented.
 */
const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
const file = (p: string) => new Uint8Array(readFileSync(`src/assets/fonts/${p}`))
const files: FontFiles = {
  'sarabun-regular': file('sarabun/Sarabun-Regular.ttf'), 'sarabun-bold': file('sarabun/Sarabun-Bold.ttf'), 'sarabun-italic': file('sarabun/Sarabun-Italic.ttf'),
  'sarabun-bolditalic': file('sarabun/Sarabun-BoldItalic.ttf'), 'noto-regular': file('noto-sans-thai/NotoSansThai-Regular.ttf'), 'noto-bold': file('noto-sans-thai/NotoSansThai-Bold.ttf'),
}
const fonts = makeFontSet(fontkit, files)
const m = fonts.measurer
const qrCreate = QRCode.create as unknown as Parameters<typeof qrMatrix>[0]
const has = (tool: string) => spawnSync(tool, ['-v']).error === undefined
const RASTER = has('pdftoppm')
const DPI = 150
const CODE = 'A1B2C3D4E5F607182900'
const code = (n: number) => `${CODE.slice(0, 18)}${String(n).padStart(2, '0')}`

function q(text: string, score: number | null, over: Partial<QuestionBlock> = {}): QuestionBlock { return { ...(newBlock('question') as QuestionBlock), text, score, ...over } }
function doc(blocks: Block[], over: Partial<WrittenDoc> = {}): WrittenDoc { return { schema: WRITTEN_SCHEMA, kind: 'exam', title: 'ข้อสอบอัตนัย (ตัวอย่าง)', page: defaultPage(), startNumber: 1, blocks, ...over } }
const three = () => doc([q('อธิบายหลักอริยสัจ 4', 5), q('วิเคราะห์กรณีศึกษา', 5), q('ยกตัวอย่างการประยุกต์หลักธรรม', 10)])
const facts20 = { questionCount: 3, maxScore: 20, questionScores: null }
const prims = (l: DocLayout) => l.pages.flatMap((p) => p.blocks.flatMap((b) => b.prims.map((x) => ({ p: x, page: p }))))
const right = (p: Prim) => (p.t === 'text' ? (p.align === 'left' ? p.x + p.w : p.align === 'center' ? p.x + p.w / 2 : p.x) : p.t === 'line' ? Math.max(p.x1, p.x2) : p.t === 'field' ? p.x : p.x + ('w' in p ? p.w : p.size))
const left = (p: Prim) => (p.t === 'text' ? (p.align === 'left' ? p.x : p.align === 'center' ? p.x - p.w / 2 : p.x - p.w) : p.t === 'line' ? Math.min(p.x1, p.x2) : p.x)

function png(w: number, h: number): Uint8Array {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dark = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0; raw.fill(dark ? 40 : 235, y * (w * 3 + 1) + 1 + x * 3, y * (w * 3 + 1) + 4 + x * 3) }
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}
const IMG = '11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png'
const images: Record<string, WrittenImage> = { [IMG]: { bytes: png(240, 160), type: 'png' } }

interface Gray { width: number; height: number; data: Uint8Array }
function rasterise(bytes: Uint8Array, page: number): Gray {
  const dir = mkdtempSync(join(tmpdir(), 'written-'))
  writeFileSync(join(dir, 'in.pdf'), bytes)
  execFileSync('pdftoppm', ['-r', String(DPI), '-gray', '-f', String(page), '-l', String(page), '-singlefile', join(dir, 'in.pdf'), join(dir, 'out')])
  const buf = readFileSync(join(dir, 'out.pgm'))
  const head = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(buf.subarray(0, 40).toString('latin1'))
  if (!head) throw new Error('unexpected PGM header')
  return { width: Number(head[1]), height: Number(head[2]), data: new Uint8Array(buf.subarray(head[0].length)) }
}
const px = (mmv: number) => (mmv / 25.4) * DPI
function dark(img: Gray, x: number, y: number, w: number, h: number): number {
  let n = 0; let all = 0
  for (let yy = Math.round(px(y)); yy < Math.round(px(y + h)); yy++) for (let xx = Math.round(px(x)); xx < Math.round(px(x + w)); xx++) { all++; if (img.data[yy * img.width + xx] < 128) n++ }
  return all ? n / all : 0
}
function readQr(img: Gray, x: number, y: number, size: number) {
  const pad = 2
  const x0 = Math.round(px(x - pad)); const y0 = Math.round(px(y - pad)); const w = Math.round(px(size + pad * 2))
  const rgba = new Uint8ClampedArray(w * w * 4)
  for (let yy = 0; yy < w; yy++) for (let xx = 0; xx < w; xx++) { const v = img.data[(y0 + yy) * img.width + x0 + xx]; rgba.set([v, v, v, 255], (yy * w + xx) * 4) }
  const hit = jsQR(rgba, w, w)
  return hit ? parseWrittenQrPayload(hit.data) : null
}
const pdfInfo = (bytes: Uint8Array) => { const dir = mkdtempSync(join(tmpdir(), 'written-')); writeFileSync(join(dir, 'a.pdf'), bytes); const o = execFileSync('pdfinfo', [join(dir, 'a.pdf')]).toString(); return { pages: Number(/Pages:\s+(\d+)/.exec(o)?.[1]), size: /Page size:\s+([\d.]+) x ([\d.]+)/.exec(o)!.slice(1).map(Number), file: join(dir, 'a.pdf') } }
const render = (d: WrittenDoc, sheets: WrittenSheet[]) => { const layout = layoutDoc(d, m); return renderWrittenPdf({ layout, fonts, fontkit, qrCreate, sheets, images, title: d.title }).then((r) => ({ ...r, layout })) }
const student = (n: number): WrittenSheet => ({ code: code(n), studentName: `เด็กหญิงทดสอบ ตัวอย่างที่${n}`, studentCode: `9${String(n).padStart(4, '0')}`, classroomName: 'ม.6/1 ทดสอบ', number: n })

describe('written document model', () => {
  it('keeps only what it understands when reading stored or pasted JSON', () => {
    const d = normalizeDoc({ kind: 'weird', title: 5, page: { size: 'a3', margin: { top: 1, left: 500 }, fontSize: 99, script: '<script>' }, blocks: [
      { type: 'script', text: 'x' }, { type: 'text', text: 'ok\u0000\u0007', color: 'red;background:url(x)', size: 500, onload: 'x' },
      { type: 'image', path: '../../etc/passwd' }, { type: 'image', path: IMG }, { type: 'question', qid: 'q_same1234', score: -5, answer: 'bomb', subs: [{ text: 'a', score: 'x' }] }, { type: 'question', qid: 'q_same1234' }, null, 7,
    ] })
    expect(d.kind).toBe('exam')
    expect(d.page.size).toBe('a4')
    expect(d.page.margin.top).toBe(10)
    expect(d.page.margin.left).toBe(40)
    expect(d.page.fontSize).toBe(22)
    expect(d.blocks.map((b) => b.type)).toEqual(['text', 'image', 'image', 'question', 'question'])
    const t = d.blocks[0] as TextBlock
    expect(t.text).toBe('ok')
    expect(t.color).toBe('#000000')
    expect(t.size).toBe(48)
    expect('onload' in t).toBe(false)
    expect((d.blocks[1] as ImageBlock).path).toBe('')
    expect((d.blocks[2] as ImageBlock).path).toBe(IMG)
    const q1 = d.blocks[3] as QuestionBlock
    expect(q1.score).toBe(0)
    expect(q1.answer).toBe('lines')
    expect(q1.subs[0].score).toBe(0)
    expect((d.blocks[4] as QuestionBlock).qid).not.toBe(q1.qid)
    expect(JSON.stringify(d)).not.toContain('script')
    expect(normalizeDoc(JSON.parse(serializeDoc(d)))).toEqual(d)
  })

  it('numbers questions in order, from a chosen start, with an optional fixed number', () => {
    const d = three()
    expect(numberQuestions(d).map((x) => x.number)).toEqual([1, 2, 3])
    expect(numberQuestions({ ...d, startNumber: 41 }).map((x) => x.number)).toEqual([41, 42, 43])
    ;(d.blocks[1] as QuestionBlock).number = 10
    expect(numberQuestions(d).map((x) => x.number)).toEqual([1, 10, 11])
  })

  it('accepts the 5 + 5 + 10 = 20 example and explains every kind of mismatch', () => {
    expect(checkQuestions(three(), facts20)).toEqual([])
    expect(totalScore(three())).toBe(20)
    const msgs = (d: WrittenDoc, f: typeof facts20 | { questionCount: number; maxScore: number; questionScores: number[] } | null = facts20) => checkQuestions(d, f).map((p) => p.message).join(' | ')
    const d1 = three(); (d1.blocks[2] as QuestionBlock).score = null
    expect(msgs(d1)).toContain('ข้อ 3 ยังไม่ได้กำหนดคะแนน')
    const d2 = three(); (d2.blocks[2] as QuestionBlock).score = 8
    expect(msgs(d2)).toContain('คะแนนรวมของเอกสาร 18 คะแนน ไม่เท่ากับคะแนนเต็มอัตนัยของรายการสอบ (20 คะแนน)')
    expect(msgs(removeBlocks(three(), [three().blocks[0].id]))).toBe('')
    const d3 = three(); expect(msgs(removeBlocks(d3, [d3.blocks[0].id]))).toContain('รายการสอบกำหนดข้อเขียน 3 ข้อ แต่เอกสารมี 2 ข้อ')
    const d4 = three(); (d4.blocks[1] as QuestionBlock).number = 1
    expect(msgs(d4)).toContain('เลขข้อ 1 ซ้ำกัน 2 ข้อ')
    const d5 = three(); (d5.blocks[0] as QuestionBlock).number = 5; (d5.blocks[1] as QuestionBlock).number = 2
    expect(msgs(d5)).toContain('เลขข้อไม่เรียงลำดับ')
    expect(msgs(three(), { questionCount: 3, maxScore: 20, questionScores: [5, 10, 5] })).toContain('ข้อ 2: คะแนน 5 ไม่ตรงกับที่รายการสอบกำหนด (10)')
    const d6 = three(); (d6.blocks[2] as QuestionBlock).subs = [{ id: 's_aaaa1111', text: 'ก', score: 4 }, { id: 's_bbbb2222', text: 'ข', score: 4 }]
    expect(msgs(d6)).toContain('คะแนนข้อย่อยรวมได้ 8 ไม่เท่ากับคะแนนของข้อ (10)')
    expect(checkQuestions(doc([]), null)[0].level).toBe('warning')
    expect(checkQuestions(three(), null)).toEqual([])
  })

  it('edits without losing question identity: move, insert, duplicate, clone', () => {
    const d = three()
    const ids = d.blocks.map((b) => b.id)
    const qids = questionMap(d).map((x) => x.qid)
    const moved = moveBlocks(d, [ids[2]], 0)
    expect(moved.blocks.map((b) => b.id)).toEqual([ids[2], ids[0], ids[1]])
    expect(questionMap(moved).map((x) => [x.qid, x.number, x.maxScore])).toEqual([[qids[2], 1, 10], [qids[0], 2, 5], [qids[1], 3, 5]])
    const resized = updateBlock(d, ids[0], { w: 90, x: 20, answerHeight: 70 } as Partial<Block>)
    expect(questionMap(resized)).toEqual(questionMap(d))
    expect(insertBlock(d, newBlock('divider'), 1).blocks[1].type).toBe('divider')
    const dup = duplicateBlocks(d, [ids[0]])
    expect(dup.doc.blocks).toHaveLength(4)
    expect((dup.doc.blocks[1] as QuestionBlock).qid).not.toBe(qids[0])
    expect(dup.newIds).toEqual([dup.doc.blocks[1].id])
    const copy = cloneDoc(d)
    expect(copy.blocks.map((b) => (b as QuestionBlock).text)).toEqual(d.blocks.map((b) => (b as QuestionBlock).text))
    expect(questionMap(copy).some((x) => qids.includes(x.qid))).toBe(false)
    const s = starterDoc('exam', { title: 'สอบกลางภาค', subject: 'สังคมศึกษา', term: '2/2569', questionCount: 2, maxScore: 10, questionScores: null })
    expect(checkQuestions(s, { questionCount: 2, maxScore: 10, questionScores: null })).toEqual([])
  })
})

describe('written document layout', () => {
  it('uses the real paper sizes', () => {
    expect(pageSize({ size: 'a4', orientation: 'portrait' })).toEqual({ w: 210, h: 297 })
    expect(pageSize({ size: 'a4', orientation: 'landscape' })).toEqual({ w: 297, h: 210 })
    expect(pageSize({ size: 'a5', orientation: 'portrait' })).toEqual({ w: 148, h: 210 })
    expect(pageSize({ size: 'a5', orientation: 'landscape' })).toEqual({ w: 210, h: 148 })
  })

  it('has every font face, with Thai and Latin glyphs', () => {
    for (const k of FACE_KEYS) expect(fonts.measurer.width('ก', k.startsWith('noto') ? 'noto' : 'sarabun', 'regular', 14)).toBeGreaterThan(1)
    expect(faceFor('noto', 'italic')).toEqual({ key: 'noto-regular', slant: true })
    expect(faceFor('sarabun', 'bolditalic')).toEqual({ key: 'sarabun-bolditalic', slant: false })
    for (const fam of ['sarabun', 'noto'] as const) expect(m.width('Aa1(…)', fam, 'regular', 14)).toBeGreaterThan(8)
  })

  it('wraps long Thai text between words and never lets a line pass the width', () => {
    const long = 'นักเรียนจงอธิบายความสัมพันธ์ระหว่างหลักอริยสัจสี่กับการแก้ปัญหาในชีวิตประจำวัน พร้อมทั้งยกตัวอย่างสถานการณ์ที่เกิดขึ้นจริงในโรงเรียนหรือชุมชนของนักเรียนอย่างน้อยสองสถานการณ์ และวิเคราะห์สาเหตุของปัญหานั้นอย่างเป็นขั้นตอน '.repeat(3)
    const lines = wrapLines(m, long, 'sarabun', 'regular', 14, 120)
    expect(lines.length).toBeGreaterThan(5)
    for (const ln of lines) expect(m.width(ln, 'sarabun', 'regular', 14)).toBeLessThanOrEqual(120.01)
    expect(lines.join('').replace(/\s/g, '')).toBe(long.replace(/\s/g, ''))
    // no line starts with a vowel or tone mark that belongs to the previous consonant
    for (const ln of lines) expect(/^[ัิ-ฺ็-๎]/.test(ln)).toBe(false)
    const glued = wrapLines(m, 'ก'.repeat(200), 'sarabun', 'regular', 14, 50)
    for (const ln of glued) expect(m.width(ln, 'sarabun', 'regular', 14)).toBeLessThanOrEqual(50.01)
  })

  for (const [size, orientation] of [['a4', 'portrait'], ['a4', 'landscape'], ['a5', 'portrait'], ['a5', 'landscape']] as const) {
    it(`keeps everything inside the margins and nothing overlapping — ${size} ${orientation}`, () => {
      const t = newBlock('table') as TableBlock
      t.cells = [['หัวข้อ', 'รายละเอียด', 'คะแนน'], ['ความถูกต้องของเนื้อหาและการอธิบายอย่างเป็นเหตุเป็นผลตามหลักวิชา', 'ครบถ้วน', '5'], ['', '', '']]
      const d = doc([newBlock('heading'), newBlock('instructions'), { ...(newBlock('text') as TextBlock), text: 'ย่อหน้าแรก\nย่อหน้าที่สอง ที่ยาวกว่าเดิมพอสมควรเพื่อให้ตัดบรรทัดในกระดาษขนาดเล็ก', border: true, pad: 2 },
        ...three().blocks, q('ข้อที่มีข้อย่อย', 6, { subs: [{ id: 's_aaaa1111', text: 'ข้อย่อยแรก', score: 3 }, { id: 's_bbbb2222', text: 'ข้อย่อยที่สอง', score: 3 }], answerHeight: 24 }),
        t, { ...(newBlock('image') as ImageBlock), path: IMG }, newBlock('map'), { ...newBlock('drawing'), grid: true } as Block, newBlock('lines'), newBlock('box'), newBlock('divider'), newBlock('score'), newBlock('signature')],
      { page: { ...defaultPage(), size, orientation, header: 'โรงเรียนสักงามวิทยา · สอบกลางภาค', footer: 'ห้ามนำข้อสอบออกจากห้องสอบ' } })
      const l = layoutDoc(d, m)
      expect(l.problems.filter((p) => p.level === 'error')).toEqual([])
      expect(l.pages.length).toBeGreaterThan(1)
      const c = l.pages[0].content
      for (const { p } of prims(l)) {
        expect(left(p)).toBeGreaterThanOrEqual(c.x - 0.05)
        expect(right(p)).toBeLessThanOrEqual(c.x + c.w + 0.05)
      }
      for (const page of l.pages) {
        expect(page.w).toBe(pageSize(d.page).w)
        let last = c.y
        for (const b of page.blocks) {
          expect(b.y).toBeGreaterThanOrEqual(last - 0.01)
          expect(b.y + b.h).toBeLessThanOrEqual(c.y + c.h + 0.01)
          last = b.y + b.h
        }
        expect(page.furniture.filter((f) => f.t === 'qr')).toHaveLength(1)
        expect(page.furniture.filter((f) => f.t === 'mark')).toHaveLength(4)
      }
      // every block is placed exactly once (ruled lines may continue)
      const placed = l.pages.flatMap((p) => p.blocks).filter((b) => !b.continued).map((b) => b.id)
      expect(placed).toEqual(d.blocks.map((b) => b.id))
    })
  }

  it('breaks pages: on request, when a page is full, and inside ruled lines', () => {
    const a = three()
    const withBreak = insertBlock(a, newBlock('break'), 1)
    const l1 = layoutDoc(withBreak, m)
    expect(l1.pages).toHaveLength(2)
    expect(l1.pages[0].blocks.map((b) => b.type)).toEqual(['question', 'break'])
    const many = doc(Array.from({ length: 9 }, (_, i) => q(`ข้อ ${i + 1}`, 2, { answerHeight: 60 })))
    const l2 = layoutDoc(many, m)
    expect(l2.pages.length).toBeGreaterThanOrEqual(3)
    expect(l2.pages.at(-1)!.furniture.some((f) => f.t === 'text' && f.text === `หน้า ${l2.pages.length}/${l2.pages.length}`)).toBe(true)
    const ruled = doc([{ ...newBlock('lines'), lines: 50, lineGap: 8 } as Block])
    const l3 = layoutDoc(ruled, m)
    expect(l3.pages.length).toBe(2)
    expect(l3.pages.flatMap((p) => p.blocks.flatMap((b) => b.prims)).filter((p) => p.t === 'line')).toHaveLength(50)
    expect(l3.pages[1].blocks[0].continued).toBe(true)
    const tall = layoutDoc(doc([q('สูงเกิน', 5, { answer: 'box', answerHeight: 270 })], { page: { ...defaultPage(), size: 'a5', orientation: 'landscape' } }), m)
    expect(tall.problems.some((p) => p.level === 'error' && p.message.includes('สูงเกินหนึ่งหน้ากระดาษ'))).toBe(true)
    expect(layoutDoc(doc([...a.blocks, newBlock('break')]), m).pages).toHaveLength(1)
  })

  it('maps every question to its answer area and score cell, whatever the layout', () => {
    const d = three()
    ;(d.blocks[2] as QuestionBlock).subs = [{ id: 's_aaaa1111', text: 'ก', score: 5 }, { id: 's_bbbb2222', text: 'ข', score: 5 }]
    const l = layoutDoc(d, m)
    const qids = questionMap(d).map((x) => x.qid)
    expect(l.regions.filter((r) => r.role === 'score').map((r) => r.qid)).toEqual(qids)
    expect(l.regions.filter((r) => r.role === 'answer').map((r) => [r.qid, r.subId])).toEqual([[qids[0], null], [qids[1], null], [qids[2], 's_aaaa1111'], [qids[2], 's_bbbb2222']])
    for (const r of l.regions) {
      const block = l.pages[r.page].blocks.find((b) => d.blocks.find((x) => x.id === b.id && (x as QuestionBlock).qid === r.qid))!
      expect(r.y).toBeGreaterThanOrEqual(block.y - 0.01)
      expect(r.y + r.h).toBeLessThanOrEqual(block.y + block.h + 0.01)
    }
    const moved = layoutDoc(moveBlocks(updateBlock(d, d.blocks[0].id, { x: 30, w: 100 } as Partial<Block>), [d.blocks[2].id], 0), m)
    expect(new Set(moved.regions.map((r) => r.qid))).toEqual(new Set(qids))
    expect(moved.regions.find((r) => r.qid === qids[0] && r.role === 'answer')!.w).toBe(100)
  })

  it('an answer-only paper prints the answer spaces without the questions', () => {
    const d = three()
    const texts = (l: DocLayout) => prims(l).filter((x) => x.p.t === 'text').map((x) => (x.p as { text: string }).text).join(' ')
    expect(texts(layoutDoc(d, m))).toContain('อริยสัจ')
    const ans = layoutDoc({ ...d, kind: 'answer' }, m)
    expect(texts(ans)).not.toContain('อริยสัจ')
    expect(texts(ans)).toContain('ข้อ 3')
    expect(texts(ans)).toContain('(10 คะแนน)')
    expect(ans.regions.filter((r) => r.role === 'answer')).toHaveLength(3)
  })

  it('finds where a dropped block goes', () => {
    const d = three()
    const l = layoutDoc(d, m)
    const b = l.pages[0].blocks
    expect(insertIndexAt(d, l, 0, 0)).toBe(0)
    expect(insertIndexAt(d, l, 0, b[1].y + b[1].h / 2 + 1)).toBe(2)
    expect(insertIndexAt(d, l, 0, 290)).toBe(3)
    expect(insertIndexAt(d, l, 3, 10)).toBe(3)
  })
})

describe('written sheet code', () => {
  it('is opaque and carries a two-digit page', () => {
    expect(writtenQrPayload(CODE, 3)).toBe(`SEW1:${CODE}03`)
    expect(parseWrittenQrPayload(`SEW1:${CODE}12`)).toEqual({ code: CODE, page: 12, preview: false })
    expect(parseWrittenQrPayload(`SEW1:${PREVIEW_SHEET_CODE}01`)?.preview).toBe(true)
    expect(parseWrittenQrPayload(`SES1:${CODE}1`)).toBeNull()
    expect(parseWrittenQrPayload(`SEW1:${CODE}00`)).toBeNull()
    expect(() => writtenQrPayload('นักเรียน', 1)).toThrow()
    expect(() => writtenQrPayload(CODE, 100)).toThrow()
  })
})

describe('written exam PDF file', () => {
  it('has the right page size and one set of pages per student', async () => {
    for (const [size, orientation, w, h] of [['a4', 'portrait', 595.276, 841.89], ['a4', 'landscape', 841.89, 595.276], ['a5', 'portrait', 419.528, 595.276], ['a5', 'landscape', 595.276, 419.528]] as const) {
      const out = await render(doc(three().blocks, { page: { ...defaultPage(), size, orientation } }), [student(1), student(2)])
      // Read back with the PDF library itself, so this runs where poppler is not installed.
      const pages = (await PDFDocument.load(out.bytes)).getPages()
      expect(pages).toHaveLength(out.layout.pages.length * 2)
      for (const page of pages) {
        expect(Math.abs(page.getWidth() - w)).toBeLessThan(0.01)
        expect(Math.abs(page.getHeight() - h)).toBeLessThan(0.01)
      }
      if (has('pdfinfo')) {
        const info = pdfInfo(out.bytes)
        expect(info.pages).toBe(pages.length)
        expect(Math.abs(info.size[0] - w)).toBeLessThan(0.01)
        expect(Math.abs(info.size[1] - h)).toBeLessThan(0.01)
      }
    }
  })

  it('embeds only the fonts it uses, and the Thai text is in the file', async () => {
    const d = three()
    const plain = await render(d, [student(1)])
    expect(plain.fontsUsed.sort()).toEqual(['sarabun-bold', 'sarabun-regular'])
    const fancy = await render(doc([{ ...(newBlock('text') as TextBlock), text: 'ตัวเอียงและตัวหนา', italic: true, bold: true }, { ...(newBlock('text') as TextBlock), text: 'โนโต ตัวเอียง', font: 'noto', italic: true, underline: true, color: '#1d4ed8' }], { page: { ...defaultPage(), studentStrip: false, qr: false, pageNumbers: false } }), [{ code: PREVIEW_SHEET_CODE }])
    expect(fancy.fontsUsed.sort()).toEqual(['noto-regular', 'sarabun-bolditalic'])
    if (!has('pdffonts')) return
    const info = pdfInfo(plain.bytes)
    const listed = execFileSync('pdffonts', [info.file]).toString()
    expect(listed.match(/Sarabun/g)).toHaveLength(2)
    expect(listed).not.toMatch(/Sarabun.*\bno\b\s+(yes|no)\s+(yes|no)\s/)
    const words = execFileSync('pdftotext', ['-layout', info.file, '-']).toString().normalize('NFC')
    expect(words).toContain('อธิบายหลักอริยสัจ 4')
    expect(words).toContain('เด็กหญิงทดสอบ')
    expect(words).toContain('(10 คะแนน)')
  })

  it.runIf(RASTER)('rasterised: every page carries a readable QR for the right student and page, and the corner marks', async () => {
    const d = doc(Array.from({ length: 6 }, (_, i) => q(`อธิบายหัวข้อที่ ${i + 1} ให้ครบถ้วน`, 5, { answerHeight: 70 })))
    const out = await render(d, [student(1), student(2)])
    const n = out.layout.pages.length
    expect(n).toBeGreaterThanOrEqual(2)
    for (const s of [0, 1]) for (let p = 0; p < n; p++) {
      const img = rasterise(out.bytes, s * n + p + 1)
      const page = out.layout.pages[p]
      const qr = page.furniture.find((f) => f.t === 'qr') as Extract<Prim, { t: 'qr' }>
      expect(readQr(img, qr.x, qr.y, QR_SIZE)).toEqual({ code: code(s + 1), page: p + 1, preview: false })
      for (const mk of page.furniture.filter((f) => f.t === 'mark') as Extract<Prim, { t: 'mark' }>[]) expect(dark(img, mk.x + 0.4, mk.y + 0.4, MARK_SIZE - 0.8, MARK_SIZE - 0.8)).toBeGreaterThan(0.98)
      expect(dark(img, MARK_INSET + MARK_SIZE + 1, MARK_INSET, 3, MARK_SIZE)).toBe(0)
    }
  })

  it.runIf(RASTER)('rasterised: answer boxes, ruled lines and pictures are where the layout says; writing space is empty', async () => {
    const d = doc([q('ข้อกรอบ', 5, { answer: 'box', answerHeight: 50 }), q('ข้อเส้น', 5, { answer: 'lines', answerHeight: 40, lineGap: 8 }), { ...(newBlock('image') as ImageBlock), path: IMG, w: 90, h: 60, ratio: 1.5 }])
    const out = await render(d, [student(1)])
    const img = rasterise(out.bytes, 1)
    const [box, ruled] = out.layout.regions.filter((r) => r.role === 'answer')
    expect(dark(img, box.x + 5, box.y - 0.3, box.w - 10, 0.6)).toBeGreaterThan(0.3)
    expect(dark(img, box.x + 5, box.y + box.h - 0.3, box.w - 10, 0.6)).toBeGreaterThan(0.3)
    expect(dark(img, box.x + 2, box.y + 2, box.w - 4, box.h - 4)).toBe(0)
    for (let i = 1; i <= 5; i++) expect(dark(img, ruled.x + 5, ruled.y + i * 8 - 0.4, ruled.w - 10, 0.8)).toBeGreaterThan(0.1)
    expect(dark(img, ruled.x + 5, ruled.y + 1.5, ruled.w - 10, 5)).toBe(0)
    const pic = out.layout.pages[0].blocks[2].prims.find((p) => p.t === 'image') as Extract<Prim, { t: 'image' }>
    expect(pic.w).toBe(90)
    expect(pic.h).toBe(60)
    const share = dark(img, pic.x + 1, pic.y + 1, pic.w - 2, pic.h - 2)
    expect(share).toBeGreaterThan(0.4)
    expect(share).toBeLessThan(0.6)
    expect(dark(img, pic.x - 6, pic.y + 5, 4, pic.h - 10)).toBe(0)
    const cell = out.layout.regions.find((r) => r.role === 'score')!
    expect(dark(img, cell.x + 1, cell.y + 1, cell.w - 8, cell.h - 3)).toBe(0)
  })

  it.runIf(RASTER)('rasterised: a long Thai name is shortened inside the name field, not printed over the next field', async () => {
    const d = three()
    const out = await render(d, [{ ...student(1), studentName: 'เด็กหญิงกัลยาณมิตรพิสุทธิ์ศักดิ์ ตัวอย่างนามสกุลยาวมากเป็นพิเศษเพื่อการทดสอบระบบ', classroomName: 'มัธยมศึกษาปีที่ 6/12 ห้องเรียนพิเศษ' }])
    expect(out.shortened.sort()).toEqual(['name', 'room'])
    const img = rasterise(out.bytes, 1)
    const strip = out.layout.pages[0].furniture.filter((f) => f.t === 'field') as Extract<Prim, { t: 'field' }>[]
    const name = strip.find((f) => f.field === 'name')!
    expect(dark(img, name.x + name.maxW + 0.3, name.y - 4, 1.2, 3)).toBe(0)
  })

  it('a blank paper and a preview carry no student data', async () => {
    const out = await render(three(), [{ code: PREVIEW_SHEET_CODE }])
    if (!has('pdftotext')) return
    const words = execFileSync('pdftotext', ['-layout', pdfInfo(out.bytes).file, '-']).toString().normalize('NFC')
    expect(words).toContain('ตัวอย่าง')
    expect(words).not.toContain('เด็กหญิง')
  })

  it.runIf(Boolean(process.env.WRITTEN_SAMPLES_DIR))('writes the sample set for a print trial', async () => {
    const dir = process.env.WRITTEN_SAMPLES_DIR as string
    mkdirSync(dir, { recursive: true })
    const head = (title: string, sub: string): Block[] => [{ ...newBlock('heading'), text: title, level: 1, align: 'center' } as Block, { ...(newBlock('text') as TextBlock), text: sub, align: 'center', gap: 1 }, newBlock('instructions')]
    const page = { ...defaultPage(), header: 'โรงเรียนสักงามวิทยา · ไฟล์ตัวอย่างสำหรับทดลองพิมพ์', footer: 'ข้อมูลสมมติทั้งหมด' }
    const people = [1, 2, 3].map((n) => ({ ...student(n), studentName: ['สมชาย ใจดีทดสอบ', 'สมหญิง รักเรียนทดสอบ', 'ทดลอง ตัวอย่างสมมติ'][n - 1], classroomName: 'ม.6/1 (ตัวอย่าง)' }))
    const sub = 'สังคมศึกษา (ส33101) · ภาคเรียนที่ 2 ปีการศึกษา 2569'
    const two = doc([...head('ข้อสอบอัตนัย กลางภาค', sub), q('อธิบายหลักอริยสัจ 4 พร้อมยกตัวอย่างการนำไปใช้ในชีวิตประจำวัน', 5, { answerHeight: 72 }), q('วิเคราะห์กรณีศึกษา: นักเรียนคนหนึ่งมีปัญหาการเรียนเพราะใช้เวลากับโทรศัพท์มากเกินไป จงเสนอแนวทางแก้ไขตามหลักธรรม', 5, { answerHeight: 72 }), newBlock('score'), newBlock('signature')], { page })
    const five = doc([...head('ข้อสอบอัตนัย ปลายภาค', sub), ...['อธิบายความหมายของพลเมืองดี', 'ยกตัวอย่างสิทธิและหน้าที่ของนักเรียน 3 ประการ', 'เปรียบเทียบการปกครองระบอบประชาธิปไตยกับระบอบอื่น', 'อธิบายความสำคัญของรัฐธรรมนูญ', 'เสนอแนวทางการมีส่วนร่วมในชุมชนของนักเรียน'].map((t) => q(t, 4, { answerHeight: 40 })), newBlock('score')], { page })
    const ruled = doc([...head('กระดาษคำตอบอัตนัย (แบบมีเส้น)', sub), ...[5, 5, 10].map((s, i) => q(`คำตอบข้อ ${i + 1}`, s, { answerHeight: i === 2 ? 96 : 56 })), newBlock('score')], { kind: 'answer', page })
    const open = doc([...head('กระดาษคำตอบอัตนัย (แบบพื้นที่ว่าง)', sub), q('', 10, { answer: 'box', answerHeight: 85 }), q('', 10, { answer: 'box', answerHeight: 85 })], { kind: 'answer', page })
    const multi = doc([...head('ข้อสอบอัตนัย (หลายหน้า)', sub), ...Array.from({ length: 6 }, (_, i) => q(`จงอธิบายและวิเคราะห์ประเด็นที่ ${i + 1} โดยอ้างอิงเนื้อหาที่ได้เรียนในหน่วยการเรียนรู้นี้อย่างเป็นเหตุเป็นผล`, 5, { answerHeight: 80, subs: i === 5 ? [{ id: 's_aaaa1111', text: 'สาเหตุของปัญหา', score: 2 }, { id: 's_bbbb2222', text: 'แนวทางแก้ไข', score: 3 }] : [], ...(i === 5 ? { answerHeight: 40 } : {}) })), newBlock('break'), { ...newBlock('heading'), text: 'กระดาษทดเพิ่มเติม', level: 2 } as Block, { ...newBlock('lines'), lines: 28 } as Block], { page })
    const table = newBlock('table') as TableBlock
    table.rows = 4
    table.cells = [['หลักธรรม', 'ความหมาย', 'ตัวอย่างการนำไปใช้'], ['ทุกข์', '', ''], ['สมุทัย', '', ''], ['นิโรธ / มรรค', '', '']]
    table.rowHeight = 14
    const rich = doc([...head('ข้อสอบอัตนัย (มีตารางและภาพประกอบ)', sub), q('จากแผนที่ด้านล่าง จงระบุทิศทางการเดินทางจากโรงเรียนไปยังวัดที่ใกล้ที่สุด และอธิบายเหตุผล', 6, { answerHeight: 32 }), { ...(newBlock('map') as ImageBlock), path: IMG, h: 55, w: 85, ratio: 1.5, caption: 'ภาพที่ 1 แผนที่สมมติ (ตารางหมากรุกแทนภาพจริง)' }, q('เติมตารางให้สมบูรณ์', 8, { answer: 'none' }), table, q('วาดแผนผังความคิดสรุปเนื้อหา', 6, { answer: 'none' }), { ...newBlock('drawing'), h: 50, grid: true } as Block, newBlock('score')], { page })
    const out: [string, WrittenDoc, WrittenSheet[]][] = [
      ['01-ข้อเขียน-2ข้อ-A4-รายบุคคล.pdf', two, people], ['02-ข้อเขียน-5ข้อ-A4-รายบุคคล.pdf', five, people.slice(0, 2)], ['03-กระดาษคำตอบ-มีเส้น-A4.pdf', ruled, people.slice(0, 1)],
      ['04-กระดาษคำตอบ-พื้นที่ว่าง-A5แนวตั้ง.pdf', { ...open, page: { ...page, size: 'a5', orientation: 'portrait', margin: { top: 12, right: 12, bottom: 12, left: 12 }, fontSize: 12 }, blocks: open.blocks.map((b) => (b.type === 'question' ? { ...b, answerHeight: 48 } : b)) }, people.slice(0, 1)],
      ['05-เอกสารหลายหน้า-A4.pdf', multi, people.slice(0, 2)], ['06-ตารางและภาพประกอบ-A4.pdf', rich, people.slice(0, 1)],
      ['07-ข้อเขียน-2ข้อ-A4แนวนอน-ฟอนต์Noto.pdf', { ...two, page: { ...page, orientation: 'landscape', font: 'noto', fontSize: 12 }, blocks: two.blocks.map((b) => (b.type === 'question' ? { ...b, answerHeight: 36 } : b)) }, people.slice(0, 1)],
    ]
    for (const [name, d, sheets] of out) {
      const r = await render(d, sheets)
      expect(r.layout.problems.filter((p) => p.level === 'error')).toEqual([])
      writeFileSync(join(dir, name), r.bytes)
    }
    writeFileSync(join(dir, 'template-example.json'), JSON.stringify(normalizeDoc(two), null, 2))
  })
})
