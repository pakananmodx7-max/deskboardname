import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PDFDocument } from '@cantoo/pdf-lib'
import * as fontkitModule from 'fontkit'
import { describe, expect, it } from 'vitest'

import { fillDocx } from '../docx/fill.ts'
import { instrumentDocx } from '../docx/instrument.ts'
import { createFontMeasurer } from '../layout/measure.ts'
import { preflightDocxLayout } from '../layout/preflight.ts'
import { checkPageBounds, checkSignatureBlock } from '../layout/render-checks.ts'
import { fillPdfForm } from '../pdf/fill.ts'
import { createHarfBuzzShaper } from '../pdf/shaping.ts'
import { buildOrderDocx, MOCK_GROUPS } from '../testing/docx-fixtures.ts'
import { ORDER_ANCHORS, ORDER_MANIFEST, orderData } from '../testing/fixture-templates.ts'
import { buildScoreXlsx } from '../testing/xlsx-fixtures.ts'
import { patchXlsx } from '../xlsx/patch.ts'
import { compareLayout, pixelDiff, rasterize, render, toolsAvailable, type PageLine } from './render.ts'

/**
 * Layout-quality, export and Excel checks rendered with the real fonts.
 * Run with FIDELITY_LAB=1 (needs TH SarabunPSK installed: FIDELITY_FONT_DIR).
 */

const enabled = !!process.env.FIDELITY_LAB && !!process.env.FIDELITY_FONT_DIR && toolsAvailable()
const out = process.env.FIDELITY_LAB_OUT ?? join(tmpdir(), 'smart-doc-fidelity-lab')
const report: Record<string, unknown> = {}
const ROLE = /^(ประธานกรรมการ|รองประธานกรรมการ|กรรมการ|กรรมการและเลขานุการ)$/

/**
 * Layout quality of name lists: a member row is "aligned" when its role sits
 * in the role column (the x most roles share) on the same baseline as its
 * numbered name. Everything else — a role pushed right or down by a name
 * wider than its column — counts as misaligned.
 */
function misalignedRoles(lines: PageLine[], members: number): number {
  const roles = lines.filter((l) => ROLE.test(l.text))
  const xs = new Map<number, number>()
  for (const r of roles) xs.set(Math.round(r.x), (xs.get(Math.round(r.x)) ?? 0) + 1)
  const column = [...xs].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  const aligned = roles.filter((role) => Math.abs(role.x - column) <= 1.5 && lines.some((l) => l.page === role.page && Math.abs(l.y - role.y) < 2 && l.x < role.x && /^[0-9๐-๙]+\.[0-9๐-๙]+ /.test(l.text)))
  return members - aligned.length
}
const count = (groups: typeof MOCK_GROUPS) => groups.reduce((n, g) => n + g.members.length, 0)

describe.skipIf(!enabled)('Fidelity Lab — layout quality, export, Excel (real fonts)', () => {
  mkdirSync(out, { recursive: true })

  it('L1 long names and positions: columns hold up to the tab stop; beyond it the overflow is detected, not hidden', async () => {
    const original = await buildOrderDocx()
    const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
    const base = render(original, 'q-order-original.docx', out)
    expect(misalignedRoles(base.lines, count(MOCK_GROUPS))).toBe(0)

    const longer = structuredClone(MOCK_GROUPS)
    longer[0].members[1] = { name: 'นางสาวสมมติกาญจน์', surname: 'จำลอง', position: 'ครู ชำนาญการพิเศษ', role: 'กรรมการ' }
    const longerBytes = (await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups: longer }))).bytes
    const a = render(longerBytes, 'q-order-long-name.docx', out)
    const tooLong = structuredClone(MOCK_GROUPS)
    tooLong[0].members[1] = { name: 'ว่าที่ร้อยตรีหญิงสมมติกาญจน์ธนพรรณ', surname: 'จำลองวงศ์ตระกูลยาวเป็นพิเศษมาก', position: 'รองผู้อำนวยการโรงเรียน ชำนาญการพิเศษ', role: 'กรรมการและเลขานุการ' }
    const tooLongBytes = (await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups: tooLong }))).bytes
    const b = render(tooLongBytes, 'q-order-too-long.docx', out)
    // PREFLIGHT (no renderer): real font metrics through HarfBuzz must predict what LibreOffice then shows
    const font = (f: string) => new Uint8Array(readFileSync(join(process.env.FIDELITY_FONT_DIR!, f)))
    const measure = createFontMeasurer(createHarfBuzzShaper(await import('harfbuzzjs')), { 'TH SarabunPSK': { regular: font('THSarabun.ttf'), bold: font('THSarabun Bold.ttf'), italic: font('THSarabun Italic.ttf'), boldItalic: font('THSarabun BoldItalic.ttf') } })
    const predicted = { original: (await preflightDocxLayout(original, { measure })).findings, within: (await preflightDocxLayout(longerBytes, { measure })).findings, beyond: (await preflightDocxLayout(tooLongBytes, { measure })).findings }
    report.preflight = { original: predicted.original.length, withinColumn: predicted.within.length, beyondColumn: predicted.beyond.map((f) => ({ rule: f.rule, measured: f.measured })) }
    expect(predicted.original).toEqual([])
    expect(predicted.within).toEqual([])
    expect(predicted.beyond.map((f) => f.rule)).toContain('column_overflow')
    report.longNames = {
      withinColumn: { misalignedRoles: misalignedRoles(a.lines, count(longer)), formatDifferent: compareLayout(base.lines, a.lines).formatDifferent.length },
      beyondColumn: { misalignedRoles: misalignedRoles(b.lines, count(tooLong)), formatDifferent: compareLayout(base.lines, b.lines).formatDifferent.length },
    }
    expect(misalignedRoles(a.lines, count(longer))).toBe(0)
    // a name wider than its column pushes the row out of line — the same thing Word does. The lab must
    // SEE it (it becomes a Layout Quality warning for the user), never report such a page as fine.
    expect(misalignedRoles(b.lines, count(tooLong))).toBe(1)
  }, 300_000)

  it('L2 page breaks and the signature block: 60 members → more pages, signer name and position stay together', async () => {
    const original = await buildOrderDocx()
    const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
    const rows: Record<string, unknown> = {}
    for (const n of [10, 25, 26, 27, 28, 60]) {
      const groups = structuredClone(MOCK_GROUPS)
      for (let i = 0; i < n; i++) groups[1].members.push({ name: `นางสาวรายที่${i + 1}`, surname: 'ทดสอบ', position: 'ครู', role: 'กรรมการ' })
      const r = render((await fillDocx(instrumented, ORDER_MANIFEST, orderData({ groups }))).bytes, `q-order-${n}.docx`, out)
      const signer = r.lines.find((l) => l.text.startsWith('(นายสมมติ'))
      const position = r.lines.filter((l) => l.text === 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา').pop()
      const date = r.lines.find((l) => l.text.startsWith('สั่ง ณ วันที่'))
      const signing = checkSignatureBlock(r.lines)
      const bounds = checkPageBounds(r.lines, r.pages.map(() => ({ width: 595.3, height: 841.9 })))
      expect(bounds).toEqual([])
      rows[n] = { signatureFindings: signing.map((f) => f.rule), pages: r.pages.length, datePage: date?.page, signerPage: signer?.page, positionPage: position?.page, misalignedRoles: misalignedRoles(r.lines, count(groups)) }
      expect(misalignedRoles(r.lines, count(groups))).toBe(0)
      expect(signer?.page).toBe(position?.page)
    }
    report.pageBreaks = rows
    expect((rows[60] as { pages: number }).pages).toBeGreaterThan(1)
  }, 600_000)

  it('L3 Thai font fidelity of the export: only TH SarabunPSK faces, embedded; bold and Thai digits present', async () => {
    const r = render(await buildOrderDocx(), 'q-font.docx', out)
    const table = (await import('node:child_process')).execFileSync('pdffonts', [r.pdf], { encoding: 'utf8' })
    const rows = table.split('\n').slice(2).filter(Boolean).map((l) => ({ name: l.slice(0, 36).trim().replace(/^[A-Z]{6}\+/, ''), embedded: / yes (yes|no) +(yes|no)/.test(l.slice(54)) || /\byes\b/.test(l.slice(54, 62)) }))
    report.fonts = rows
    expect(rows.map((x) => x.name).sort()).toEqual(['THSarabunPSK', 'THSarabunPSK-Bold'])
    expect(rows.every((x) => x.embedded)).toBe(true)
    const text = r.lines.map((l) => l.text).join('\n')
    expect(text).toContain('ที่ ๔๕ / ๒๕๖๘')
    expect(text).toContain('ผู้อำนวยการโรงเรียน')
    expect(text).toContain('แก้ไขปัญหาอุปสรรคให้การดำเนินงานเป็นไปด้วยความเรียบร้อย')
  }, 120_000)

  it('X1 Excel: LibreOffice recalculates the kept formulas; the sheet looks the same apart from the edited cells', async () => {
    const original = await buildScoreXlsx()
    const { bytes } = await patchXlsx(original, [{ cell: 'C4', value: 20 }, { cell: 'D4', value: 30 }, { name: 'academic_year', value: 2569 }])
    const a = render(original, 'q-score-original.xlsx', out)
    const b = render(bytes, 'q-score-patched.xlsx', out)
    const text = b.lines.map((l) => l.text).join(' | ')
    report.xlsx = { pages: [a.pages.length, b.pages.length], patchedText: text.slice(0, 400), layout: { ...compareLayout(a.lines, b.lines), linesOnlyBefore: undefined, linesOnlyAfter: undefined } }
    expect(b.pages.length).toBe(a.pages.length)
    expect(text).toContain('2569')
    expect(text).toMatch(/\b50\b/) // E4 = C4 + D4 recalculated from the formula (was 43)
    expect(text).toContain('100.0%') // F4 = E4/50 with its number format
    expect(compareLayout(a.lines, b.lines).formatDifferent).toEqual([])
  }, 300_000)

  it('P1 PDF form: Thai text shows as Thai (no "????") with TH SarabunPSK embedded', async () => {
    const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
    const doc = await PDFDocument.create()
    const page = doc.addPage([595, 300])
    const form = doc.getForm()
    form.createTextField('full_name').addToPage(page, { x: 60, y: 200, width: 320, height: 28 })
    form.createTextField('note').addToPage(page, { x: 60, y: 150, width: 320, height: 28 })
    const font = { fontkit, bytes: new Uint8Array(readFileSync(join(process.env.FIDELITY_FONT_DIR!, 'THSarabun.ttf'))) }
    const { bytes } = await fillPdfForm(await doc.save(), { full_name: 'นางสาวจำลอง ทดสอบกิจ ครูชำนาญการพิเศษ', note: 'ที่ ๑๒๐/๒๕๖๙ น้ำ ปิ่น กี่ ผู้ ญี่ปุ่น ฏิ ฐิ' }, font)
    const pdf = join(out, 'q-form-filled.pdf')
    writeFileSync(pdf, bytes)
    const r = rasterize(pdf, out, 150)
    const blank = join(out, 'q-form-blank.pdf')
    writeFileSync(blank, await doc.save())
    const diff = pixelDiff(rasterize(blank, out, 150).pages[0], r.pages[0])
    report.pdfForm = { fonts: r.fonts, inkPixels: diff.different, text: r.lines.map((l) => l.text) }
    expect(r.fonts.join(' ')).toMatch(/SarabunPSK/i)
    expect(r.lines.map((l) => l.text).join(' ')).toContain('นางสาวจำลอง')
    expect(r.lines.map((l) => l.text).join(' ')).not.toContain('????')
  }, 120_000)

  it('writes the report', () => {
    writeFileSync(join(out, 'quality-report.json'), JSON.stringify(report, null, 2))
    expect(Object.keys(report).length).toBeGreaterThanOrEqual(5)
  })
})
