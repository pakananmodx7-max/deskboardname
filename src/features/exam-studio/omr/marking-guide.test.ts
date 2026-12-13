import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import * as fontkitModule from 'fontkit'
import QRCode from 'qrcode'
import { beforeAll, describe, expect, it } from 'vitest'

import { markOf, readPage, type CV, type RgbaImage } from '../scan/engine'
import { nodeCv } from '../scan/node-cv'
import { profileFor } from '../scan/profiles'
import { buildGeometry, checkGeometry, serializeGeometry, type SheetGeometry } from './geometry'
import { emphasisPieces, GUIDE_EMPHASIS, GUIDE_W, guideCollisions, markingGuideFor } from './marking-guide'
import type { qrMatrix } from './sheet-code'
import { defaultSpec, renderSheetsPdf, type OmrSpec, type SheetInstance } from './sheet-pdf'
import { layoutInputOf, normalizeSpec, PREVIOUS_INSTRUCTIONS } from './spec'
import { mmToPx } from './units'

/**
 * The "ตัวอย่างการฝน" box is an instruction only. These tests check that it never touches anything
 * the reader uses (on every layout a teacher can choose), that it leaves the template geometry exactly
 * as it was, and — on the rasterised PDF — that the reader finds the same corners, QR and answers with
 * and without it. All names are invented.
 */

const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
const fonts = { fontkit, regular: new Uint8Array(readFileSync('src/assets/fonts/sarabun/Sarabun-Regular.ttf')), bold: new Uint8Array(readFileSync('src/assets/fonts/sarabun/Sarabun-Bold.ttf')) }
const qrCreate = QRCode.create as unknown as Parameters<typeof qrMatrix>[0]
const RASTER = spawnSync('pdftoppm', ['-v']).error === undefined
const text = { school: 'โรงเรียนสักงามวิทยา', examTitle: 'สอบย่อย (ชุดตัวอย่าง)', subject: 'วิทยาศาสตร์ (ว23101)', term: 'ภาคเรียนที่ 2/2569', score: 'ปรนัย 20 ข้อ 20 คะแนน' }
const specOf = (q: number, c: number, sets: string[] = [], extra: Partial<OmrSpec> = {}): OmrSpec => ({ ...defaultSpec({ questionCount: q, choiceCount: c, choiceStyle: 'thai', setLabels: sets }), ...extra })

describe('placement on every layout', () => {
  const layouts: [number, number, string[]][] = []
  for (const c of [2, 3, 4, 5]) for (let q = 1; q <= 120; q += q < 30 ? 1 : 5) for (const sets of [[], ['A', 'B'], ['A', 'B', 'C', 'D']]) layouts.push([q, c, sets])

  it(`${layouts.length} layouts: the box, when printed, touches no bubble, number, choice letter, QR, corner mark or header box`, () => {
    let placed = 0
    const bad: string[] = []
    for (const [q, c, sets] of layouts) {
      const g = buildGeometry(layoutInputOf(specOf(q, c, sets)))
      for (const p of g.pages) {
        const guide = markingGuideFor(g, p)
        if (!guide) continue
        placed++
        const hits = guideCollisions(g, p, guide.box)
        if (hits.length) bad.push(`${q}×${c}${sets.join('')} p${p.page}: ${hits.join(',')}`)
        // every drawn part stays inside the box
        for (const row of guide.rows) for (const k of row.circles) if (k.x - k.r < guide.box.x || k.x + k.r > guide.box.x + guide.box.w || k.y - k.r < guide.box.y || k.y + k.r > guide.box.y + guide.box.h) bad.push(`${q}×${c}: a sample bubble leaves the box`)
      }
    }
    expect(bad).toEqual([])
    expect(placed).toBeGreaterThan(layouts.length / 3)
  })

  it('the full box is 20 % of the sheet width (inside the 18–22 % asked) and only ever made smaller', () => {
    const g = buildGeometry(layoutInputOf(specOf(20, 4)))
    const guide = markingGuideFor(g, g.pages[0])!
    expect(guide.layout).toBe('full')
    expect(guide.box.w / g.sheet.width).toBeGreaterThanOrEqual(0.18)
    expect(guide.box.w / g.sheet.width).toBeLessThanOrEqual(0.22)
    expect(guide.box.w).toBe(GUIDE_W)
    // right of the answers, below the QR area
    expect(guide.box.x).toBeGreaterThan(Math.max(...g.pages[0].bubbles.map((b) => b.x)))
    expect(guide.box.y).toBeGreaterThan(g.qr.y + g.qr.size + g.qr.quiet)
  })

  it('a narrower box beside three columns, a 2 × 2 box under four columns, none when the grid fills the sheet', () => {
    const at = (q: number) => { const g = buildGeometry(layoutInputOf(specOf(q, 4))); return markingGuideFor(g, g.pages[0])?.layout ?? null }
    expect(at(30)).toBe('compact')
    expect(at(40)).toBe('grid')
    expect(at(80)).toBeNull()
  })

  it('the template geometry (and its stored text) is the same with or without the box', () => {
    for (const [q, c] of [[20, 4], [30, 4], [40, 4], [60, 5]]) {
      const on = specOf(q, c)
      const off = specOf(q, c, [], { show: { ...on.show, markingGuide: false } })
      expect(serializeGeometry(buildGeometry(layoutInputOf(on)))).toBe(serializeGeometry(buildGeometry(layoutInputOf(off))))
      expect(checkGeometry(buildGeometry(layoutInputOf(on)))).toEqual([])
    }
  })
})

describe('versions and instruction text', () => {
  it('a new sheet has the guide and the new instruction; a version saved before keeps its look (no guide, its own text)', () => {
    const fresh = specOf(20, 4)
    expect(fresh.show.markingGuide).toBe(true)
    expect(fresh.instructions).toBe('ใช้ดินสอ 2B ฝนวงกลมให้เต็มวงและทึบ เลือกเพียง 1 คำตอบ')
    const old = normalizeSpec({ questionCount: 20, choiceCount: 4, choiceStyle: 'thai', instructions: PREVIOUS_INSTRUCTIONS, show: { school: true, subject: true, term: true, score: true, studentCode: true, instructions: true } as OmrSpec['show'] })
    expect(old.show.markingGuide).toBe(false)
    expect(old.instructions).toBe(PREVIOUS_INSTRUCTIONS)
    const saved = normalizeSpec({ ...fresh })
    expect(saved.show.markingGuide).toBe(true)
  })

  it('only the guide\'s phrase is set in bold', () => {
    expect(emphasisPieces('ใช้ดินสอ 2B ฝนวงกลมให้เต็มวงและทึบ เลือกเพียง 1 คำตอบ')).toEqual([
      { text: 'ใช้ดินสอ 2B ฝนวงกลมให้', bold: false }, { text: GUIDE_EMPHASIS, bold: true }, { text: ' เลือกเพียง 1 คำตอบ', bold: false },
    ])
    expect(emphasisPieces(PREVIOUS_INSTRUCTIONS)).toEqual([{ text: PREVIOUS_INSTRUCTIONS, bold: false }])
  })

  it('the PDF says when there was no room for the box (nothing is shrunk to make room)', async () => {
    const s = specOf(80, 4)
    const out = await renderSheetsPdf({ geometry: buildGeometry(layoutInputOf(s)), spec: s, text, paper: 'a5', fonts, qrCreate, sheets: [{ code: 'A1B2C3D4E5F6071829AB', kind: 'generic' }] })
    expect(out.shortened.some((x) => x.startsWith('ตัวอย่างการฝน'))).toBe(true)
  })
})

describe.runIf(RASTER)('rasterised PDF: the reader sees the same sheet with and without the box', () => {
  let cv: CV
  beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)
  const DPI = 200
  const raster = (bytes: Uint8Array): RgbaImage => {
    const dir = mkdtempSync(join(tmpdir(), 'guide-'))
    writeFileSync(join(dir, 'in.pdf'), bytes)
    execFileSync('pdftoppm', ['-r', String(DPI), '-gray', '-singlefile', join(dir, 'in.pdf'), join(dir, 'out')])
    const buf = readFileSync(join(dir, 'out.pgm'))
    const head = /^P5\s+(\d+)\s+(\d+)\s+(\d+)\s/.exec(buf.subarray(0, 40).toString('latin1'))!
    const width = Number(head[1]); const height = Number(head[2]); const px = buf.subarray(head[0].length)
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < width * height; i++) data.set([px[i], px[i], px[i], 255], i * 4)
    return { width, height, data }
  }

  for (const [q, c] of [[20, 4], [30, 4], [40, 4]] as const) {
    it(`${q} questions × ${c}: same corners, QR and answers; the only changed pixels are inside the box`, async () => {
      const on = specOf(q, c)
      const off = { ...on, show: { ...on.show, markingGuide: false } }
      const g: SheetGeometry = buildGeometry(layoutInputOf(on))
      const filled: Record<number, number[]> = {}
      for (let i = 1; i <= q; i++) filled[i] = i % 7 === 0 ? [] : [(i * 3) % c]
      const sheet: SheetInstance = { code: 'A1B2C3D4E5F6071829AB', kind: 'personalized', studentName: 'เด็กหญิงทดสอบ ตัวอย่าง', studentCode: '90001', classroomName: 'ม.3/1 ทดสอบ', number: 1, filled }
      const pdf = async (s: OmrSpec) => (await renderSheetsPdf({ geometry: g, spec: s, text, paper: 'a5', fonts, qrCreate, sheets: [sheet] })).bytes
      const [a, b] = [raster(await pdf(on)), raster(await pdf(off))]
      const guide = markingGuideFor(g, g.pages[0])!
      // pixels that differ lie inside the box (plus half a millimetre for anti-aliasing)
      const px = (mm: number) => mmToPx(mm, DPI)
      let outside = 0; let inside = 0
      for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
        const i = (y * a.width + x) * 4
        if (Math.abs(a.data[i] - b.data[i]) < 24) continue
        const inBox = x >= px(guide.box.x - 0.5) && x <= px(guide.box.x + guide.box.w + 0.5) && y >= px(guide.box.y - 0.5) && y <= px(guide.box.y + guide.box.h + 0.5)
        if (inBox) inside++; else outside++
      }
      expect(outside).toBe(0)
      expect(inside).toBeGreaterThan(500)
      const lookup = (code: string) => (code === sheet.code ? g : null)
      const profile = profileFor('pencil', 'scanner')
      const [ra, rb] = [readPage(cv, a, lookup, profile), readPage(cv, b, lookup, profile)]
      expect(ra.sheets).toHaveLength(1)
      expect(rb.sheets).toHaveLength(1)
      const [sa, sb] = [ra.sheets[0], rb.sheets[0]]
      expect(sa.problem).toBeNull()
      expect(sa.code).toBe(sheet.code)
      expect(sb.code).toBe(sheet.code)
      sa.corners.forEach((p, i) => { expect(Math.abs(p.x - sb.corners[i].x)).toBeLessThan(1); expect(Math.abs(p.y - sb.corners[i].y)).toBeLessThan(1) })
      const marks = (s: typeof sa) => s.questions.map((x) => markOf(x))
      expect(marks(sa)).toEqual(marks(sb))
      expect(marks(sa)).toEqual(Array.from({ length: q }, (_, i) => (filled[i + 1].length ? filled[i + 1][0] + 1 : 'blank')))
    }, 120000)
  }
})
