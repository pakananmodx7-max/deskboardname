import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PDFDocument } from '@cantoo/pdf-lib'
import * as fontkitModule from 'fontkit'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'

import { fillPdfForm, overlayPdf } from '../pdf/fill.ts'
import { createHarfBuzzShaper } from '../pdf/shaping.ts'
import { buildDocx, para, run } from '../testing/docx-fixtures.ts'
import { rasterize, render, toolsAvailable } from './render.ts'

/**
 * Thai text quality in PDF: the same lines drawn three ways with the real
 * TH SarabunPSK — (1) pdf-lib default, (2) HarfBuzz-shaped, (3) LibreOffice.
 * LibreOffice is the reference (it shapes with HarfBuzz and is what a word
 * processor shows). Output: shaping-compare.png + shaping-report.json.
 */

const enabled = !!process.env.FIDELITY_LAB && !!process.env.FIDELITY_FONT_DIR && toolsAvailable()
const out = process.env.FIDELITY_LAB_OUT ?? join(tmpdir(), 'smart-doc-fidelity-lab')
const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule

export const THAI_SAMPLES = [
  'ผู้อำนวยการโรงเรียน ครูผู้ช่วย ผู้ที่ได้รับแต่งตั้ง',
  'น้ำ ป้ำ ก็ กี่ ปิ่น ญี่ปุ่น ฏิ ฐิ ฎุ ฏู ปู่ ย่า หญ้า',
  'ที่ ๑๒๐/๒๕๖๙ สั่ง ณ วันที่ ๑๓ กรกฎาคม พ.ศ. ๒๕๖๙',
  'นางสาวสมมติลักษณ์ ตัวอย่างพรรณ์ ตำแหน่ง ครู วิทยฐานะชำนาญการพิเศษ',
  'เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย บรรลุวัตถุประสงค์',
]

/** ink rows of a page: [top, bottom] of every text line (for comparing mark heights) */
function inkProfile(path: string): { top: number; bottom: number; ink: number }[] {
  const png = PNG.sync.read(readFileSync(path))
  const rows: number[] = []
  for (let y = 0; y < png.height; y++) {
    let n = 0
    for (let x = 0; x < png.width; x++) if (png.data[(y * png.width + x) * 4] < 140) n++
    rows.push(n)
  }
  const lines: { top: number; bottom: number; ink: number }[] = []
  let start = -1
  let ink = 0
  rows.forEach((n, y) => {
    if (n > 0 && start < 0) start = y
    if (n > 0) ink += n
    if (n === 0 && start >= 0) {
      lines.push({ top: start, bottom: y - 1, ink })
      start = -1
      ink = 0
    }
  })
  return lines
}

describe.skipIf(!enabled)('Fidelity Lab — Thai shaping in PDF: pdf-lib vs HarfBuzz vs LibreOffice', () => {
  mkdirSync(out, { recursive: true })

  it('draws the samples three ways and measures them against LibreOffice', async () => {
    const hb = await import('harfbuzzjs')
    const bytes = new Uint8Array(readFileSync(join(process.env.FIDELITY_FONT_DIR!, 'THSarabun.ttf')))
    const base = { fontkit, bytes }
    const blank = async () => {
      const doc = await PDFDocument.create()
      doc.addPage([595, 842])
      return doc.save()
    }
    const items = THAI_SAMPLES.map((text, i) => ({ page: 0, x: 72, y: 760 - i * 40, width: 460, height: 24, text, size: 16, baseline: 766 - i * 40, cover: false }))
    const plain = await overlayPdf(await blank(), items, base)
    const shaped = await overlayPdf(await blank(), items, { ...base, shaper: createHarfBuzzShaper(hb) })
    writeFileSync(join(out, 'shape-pdflib.pdf'), plain.bytes)
    writeFileSync(join(out, 'shape-harfbuzz.pdf'), shaped.bytes)
    const a = rasterize(join(out, 'shape-pdflib.pdf'), out, 200)
    const b = rasterize(join(out, 'shape-harfbuzz.pdf'), out, 200)
    // reference: the same lines in a DOCX rendered by LibreOffice
    const docx = await buildDocx(THAI_SAMPLES.map((t) => para(run(t), { spacingAfter: 240 })).join(''))
    const c = render(docx, 'shape-libreoffice.docx', out, 200)

    const [pa, pb, pc] = [a, b, c].map((r) => inkProfile(r.pages[0]).filter((l) => l.bottom - l.top > 12).slice(0, THAI_SAMPLES.length))
    const heights = (p: typeof pa) => p.map((l) => l.bottom - l.top + 1)
    const report = {
      font: 'TH SarabunPSK 16 pt (v1.000)',
      lineInkHeightPx: { pdfLib: heights(pa), harfBuzz: heights(pb), libreOffice: heights(pc) },
      // a floating tone mark makes the line's ink taller than the reference
      extraHeightVsLibreOffice: { pdfLib: heights(pa).map((h, i) => h - heights(pc)[i]), harfBuzz: heights(pb).map((h, i) => h - heights(pc)[i]) },
      inkPixels: { pdfLib: pa.map((l) => l.ink), harfBuzz: pb.map((l) => l.ink), libreOffice: pc.map((l) => l.ink) },
      fonts: { pdfLib: a.fonts, harfBuzz: b.fonts, libreOffice: c.fonts },
      textExtractable: { harfBuzz: b.lines.map((l) => l.text).join(' ').includes('ผู้อำนวยการ') },
      sizeBytes: { pdfLib: plain.bytes.length, harfBuzz: shaped.bytes.length },
    }
    writeFileSync(join(out, 'shaping-report.json'), JSON.stringify(report, null, 2))
    expect(pb).toHaveLength(THAI_SAMPLES.length)
    // Finding: with TH SarabunPSK both ways match the LibreOffice reference line by line (≤ 1 px at 200 dpi).
    // The font moves its marks with glyph SUBSTITUTION (GSUB), which pdf-lib's fontkit layout applies.
    expect(Math.max(...report.extraHeightVsLibreOffice.harfBuzz.map(Math.abs))).toBeLessThanOrEqual(1)
    expect(Math.max(...report.extraHeightVsLibreOffice.pdfLib.map(Math.abs))).toBeLessThanOrEqual(1)

    // Fonts that place marks with POSITIONING (GPOS) — e.g. Google's Sarabun, used by documents exported
    // from Google Docs — are different: pdf-lib drops the offsets, HarfBuzz keeps them.
    const google = new Uint8Array(readFileSync(new URL('../../../../../node_modules/@expo-google-fonts/sarabun/400Regular/Sarabun_400Regular.ttf', import.meta.url)))
    const shaper = createHarfBuzzShaper(hb)
    const offsets = THAI_SAMPLES.reduce((n, t) => n + shaper(t, google).glyphs.filter((g) => g.xOffset !== 0 || g.yOffset !== 0).length, 0)
    const offsetsPsk = THAI_SAMPLES.reduce((n, t) => n + shaper(t, bytes).glyphs.filter((g) => g.xOffset !== 0 || g.yOffset !== 0).length, 0)
    const g1 = await overlayPdf(await blank(), items, { fontkit, bytes: google })
    const g2 = await overlayPdf(await blank(), items, { fontkit, bytes: google, shaper })
    writeFileSync(join(out, 'shape-google-pdflib.pdf'), g1.bytes)
    writeFileSync(join(out, 'shape-google-harfbuzz.pdf'), g2.bytes)
    const ga = inkProfile(rasterize(join(out, 'shape-google-pdflib.pdf'), out, 200).pages[0]).filter((l) => l.bottom - l.top > 12)
    const gb = inkProfile(rasterize(join(out, 'shape-google-harfbuzz.pdf'), out, 200).pages[0]).filter((l) => l.bottom - l.top > 12)
    Object.assign(report, { glyphsNeedingPositioning: { thSarabunPSK: offsetsPsk, googleSarabun: offsets }, googleSarabunLineInkHeightPx: { pdfLib: heights(ga), harfBuzz: heights(gb) } })
    writeFileSync(join(out, 'shaping-report.json'), JSON.stringify(report, null, 2))
    expect(offsetsPsk).toBe(0)
    expect(offsets).toBeGreaterThan(0)
    expect(JSON.stringify(heights(ga))).not.toBe(JSON.stringify(heights(gb)))
  }, 300_000)

  it('form fields: an interactive field is redrawn by the viewer without shaping; flattened output is correct', async () => {
    const hb = await import('harfbuzzjs')
    const bytes = new Uint8Array(readFileSync(join(process.env.FIDELITY_FONT_DIR!, 'THSarabun.ttf')))
    const doc = await PDFDocument.create()
    const page = doc.addPage([595, 200])
    doc.getForm().createTextField('full_name').addToPage(page, { x: 60, y: 120, width: 400, height: 28 })
    doc.getForm().createTextField('note').addToPage(page, { x: 60, y: 70, width: 400, height: 28 })
    const { bytes: pdf, report } = await fillPdfForm(await doc.save(), { full_name: 'ผู้อำนวยการโรงเรียน ครูผู้ช่วย', note: 'น้ำ ปิ่น กี่ ผู้ ญี่ปุ่น ฏิ ฐิ' }, { fontkit, bytes, shaper: createHarfBuzzShaper(hb) }, { flatten: true })
    writeFileSync(join(out, 'shape-form-flattened.pdf'), pdf)
    const r = rasterize(join(out, 'shape-form-flattened.pdf'), out, 200)
    expect(report).toMatchObject({ shaped: true, filled: ['full_name', 'note'] })
    expect(r.fonts.join(' ')).toMatch(/SarabunPSK/i)
    // the same values left as interactive fields (what the first report showed with floating marks)
    const interactive = await fillPdfForm(await doc.save(), { full_name: 'ผู้อำนวยการโรงเรียน ครูผู้ช่วย', note: 'น้ำ ปิ่น กี่ ผู้ ญี่ปุ่น ฏิ ฐิ' }, { fontkit, bytes })
    writeFileSync(join(out, 'shape-form-interactive.pdf'), interactive.bytes)
    const i = rasterize(join(out, 'shape-form-interactive.pdf'), out, 200)
    const tall = (path: string) => inkProfile(path).filter((l) => l.bottom - l.top > 12 && l.ink > 400).map((l) => l.bottom - l.top + 1)
    writeFileSync(join(out, 'shaping-form-report.json'), JSON.stringify({ flattenedInkHeights: tall(r.pages[0]), interactiveInkHeights: tall(i.pages[0]) }, null, 2))
  }, 120_000)
})
