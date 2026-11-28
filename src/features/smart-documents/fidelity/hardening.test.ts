import { describe, expect, it } from 'vitest'

import { buildCapabilityRegistry, describeFidelity, type TemplateFacts, type VerificationEvidence } from './capabilities.ts'
import { detectFontFallback, evaluateFontPolicy, type InstalledFont } from './fonts/policy.ts'
import { preflightDocxLayout } from './layout/preflight.ts'
import { checkColumnAlignment, checkPageBounds, checkPageCount, checkSignatureBlock, overlayOverflowFindings } from './layout/render-checks.ts'
import type { FontMeasurer, PageLine } from './layout/types.ts'
import { chooseRenderer, RENDERERS } from './rendering/contract.ts'
import { buildDocx, buildOrderDocx, MOCK_GROUPS, para, table } from './testing/docx-fixtures.ts'

/** Final hardening: overflow detection, font policy, capability registry, renderer choice (invented data). */

// a deterministic stand-in for real font metrics: Thai text ≈ 0.30 em per character, bold 5% wider
const fake: FontMeasurer = (text, f) => (f.family === 'TH SarabunPSK' ? [...text].filter((c) => !/[ัิ-ฺ็-๎]/.test(c)).length * f.sizePt * 0.30 * (f.bold ? 1.05 : 1) : null)

describe('layout preflight — before rendering, report only', () => {
  it('rows that fit their columns produce no finding', async () => {
    const r = await preflightDocxLayout(await buildOrderDocx(), { measure: fake })
    expect(r.rowsChecked).toBe(5)
    expect(r.findings).toEqual([])
  })
  it('a name wider than its column is reported with what the user may choose — nothing is changed', async () => {
    const groups = structuredClone(MOCK_GROUPS)
    groups[0].members[1] = { name: 'ว่าที่ร้อยตรีหญิงสมมติกาญจน์ธนพรรณ', surname: 'จำลองวงศ์ตระกูลยาวเป็นพิเศษ', position: 'ครู', role: 'กรรมการ' }
    const bytes = await buildOrderDocx({ groups })
    const r = await preflightDocxLayout(bytes, { measure: fake })
    expect(r.findings).toHaveLength(1)
    expect(r.findings[0]).toMatchObject({ rule: 'column_overflow', severity: 'warning', category: 'layout_fidelity' })
    expect(r.findings[0].message).toMatch(/กว้างเกินคอลัมน์/)
    expect(r.findings[0].options).toEqual(expect.arrayContaining(['abbreviate_prefix', 'widen_column_in_template', 'allow_smaller_font']))
    expect(r.findings[0].measured!.needed).toBeGreaterThan(r.findings[0].measured!.available)
  })
  it('a row wider than the line: the last column will drop to the next line', async () => {
    const groups = structuredClone(MOCK_GROUPS)
    groups[1].members[0] = { name: 'นายตัวอย่าง', surname: 'ไม่มีจริง', position: 'รองผู้อำนวยการโรงเรียน วิทยฐานะชำนาญการพิเศษ', role: 'ประธานกรรมการและผู้ประสานงานฝ่ายต่าง ๆ ทั้งหมด' }
    const r = await preflightDocxLayout(await buildOrderDocx({ groups }), { measure: fake })
    expect(r.findings.map((f) => f.rule)).toEqual(['column_overflow', 'row_wraps'])
    expect(r.findings[1].message).toMatch(/จะตกไปบรรทัดถัดไป/)
  })
  it('a table wider than the page', async () => {
    const r = await preflightDocxLayout(await buildDocx(table([['ก', 'ข', 'ค']], [4000, 4000, 4000])), { measure: fake })
    expect(r.findings.map((f) => f.rule)).toEqual(['table_wider_than_page'])
  })
  it('a font the system does not have cannot be measured — said so, not guessed', async () => {
    const row = para('<w:r><w:rPr><w:rFonts w:ascii="Angsana New" w:cs="Angsana New"/><w:sz w:val="32"/></w:rPr><w:t>นายสมมติ</w:t><w:tab/><w:t>ครู</w:t></w:r>', { tabs: [3000] })
    const r = await preflightDocxLayout(await buildDocx(row), { measure: fake })
    expect(r.unmeasurableFonts).toEqual(['Angsana New'])
    expect(r.findings[0]).toMatchObject({ rule: 'cannot_measure', severity: 'info' })
  })
})

const L = (page: number, y: number, x: number, text: string, w = text.length * 6): PageLine => ({ page, x, y, w, h: 16, text })

describe('layout checks after rendering', () => {
  it('signing block: kept together = fine; split or alone on a page = reported', () => {
    const ok = [L(1, 600, 72, 'เนื้อความ'), L(1, 640, 200, 'สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๙'), L(1, 700, 260, '(นายสมมติ ตัวอย่างดี)'), L(1, 720, 240, 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')]
    expect(checkSignatureBlock(ok)).toEqual([])
    const split = [L(1, 740, 200, 'สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๙'), L(2, 72, 260, '(นายสมมติ ตัวอย่างดี)'), L(2, 92, 240, 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')]
    expect(checkSignatureBlock(split).map((f) => f.rule)).toEqual(['signature_split', 'signature_alone'])
    const alone = [L(1, 700, 72, 'เนื้อความ'), L(2, 72, 200, 'สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๙'), L(2, 130, 260, '(นายสมมติ ตัวอย่างดี)'), L(2, 150, 240, 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา')]
    expect(checkSignatureBlock(alone).map((f) => f.rule)).toEqual(['signature_alone'])
    expect(checkSignatureBlock(alone)[0].options).toContain('keep_together')
  })
  it('content beyond the paper edge (a table that is too wide)', () => {
    const f = checkPageBounds([L(1, 100, 72, 'ปกติ'), L(1, 200, 500, 'คอลัมน์สุดท้ายของตารางที่ล้น', 160)], [{ width: 595, height: 842 }])
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ rule: 'content_outside_page', severity: 'error' })
  })
  it('a role that left its column or its row', () => {
    const rows = [L(1, 100, 110, '1.1 นายสมมติ ตัวอย่างดี'), L(1, 100, 400, 'ประธานกรรมการ'), L(1, 120, 110, '1.2 นางสาวจำลอง ทดสอบกิจ ยาวมาก'), L(1, 140, 110, 'กรรมการ'), L(1, 160, 110, '1.3 นายทดลอง สมมุติ'), L(1, 160, 400, 'กรรมการ')]
    const f = checkColumnAlignment(rows, { isLastColumn: (t) => /^(ประธานกรรมการ|กรรมการ)$/.test(t), isRowStart: (t) => /^\d+\.\d+ /.test(t), expectedRows: 3 })
    expect(f).toHaveLength(1)
    expect(f[0].message).toMatch(/ตกไปอยู่คนละบรรทัดกับชื่อ/)
  })
  it('page count changes are shown; PDF text that does not fit is an error, never shrunk silently', () => {
    expect(checkPageCount(1, 1)).toEqual([])
    expect(checkPageCount(1, 3, 2).map((f) => f.rule)).toEqual(['page_count_changed', 'exceeds_page_limit'])
    const f = overlayOverflowFindings([{ index: 0, text: 'ที่ ๑๒๓๔๕ / ๒๕๖๙ (ฉบับแก้ไข)', needed: 140, available: 60 }])
    expect(f[0]).toMatchObject({ rule: 'pdf_area_overflow', severity: 'error', options: ['shorten_text', 'allow_smaller_font'] })
  })
})

describe('font policy', () => {
  const PSK: InstalledFont = { family: 'TH SarabunPSK', styles: ['regular', 'bold', 'italic', 'bold-italic'], version: '1.000', license: 'dip-sipa-free' }
  it('everything installed → the service may render faithfully', () => {
    const r = evaluateFontPolicy(['TH SarabunPSK'], [PSK])
    expect(r).toMatchObject({ canRenderFaithfully: true, canExportDocx: true, warnings: [] })
  })
  it('Times New Roman / Angsana New / Cordia New missing: warn, offer keep / replace / Word renders; never fetched', () => {
    const r = evaluateFontPolicy(['TH SarabunPSK', 'Times New Roman', 'Angsana New', 'Cordia New'], [PSK])
    expect(r.canRenderFaithfully).toBe(false)
    expect(r.canExportDocx).toBe(true)
    const missing = r.requirements.filter((x) => x.status === 'missing')
    expect(missing.map((m) => m.family)).toEqual(['Angsana New', 'Cordia New', 'Times New Roman'])
    for (const m of missing) {
      expect(m.proprietary).toBe(true)
      expect(m.choices).toEqual(['keep_original_export_docx', 'replace_with_school_standard', 'owner_installs_licensed_font'])
      expect(m.message).toMatch(/ไม่ดาวน์โหลดหรือแจกจ่าย/)
    }
    expect(r.warnings[0]).toMatch(/ไม่ถือเป็นผลที่รับรอง/)
  })
  it('a family with a missing weight is "incomplete", not available', () => {
    const r = evaluateFontPolicy(['TH SarabunPSK'], [{ ...PSK, styles: ['regular', 'bold'] }])
    expect(r.requirements[0]).toMatchObject({ status: 'incomplete', missingStyles: ['italic', 'bold-italic'] })
    expect(r.canRenderFaithfully).toBe(false)
  })
  it('fallback = a font in the PDF the document never named', () => {
    expect(detectFontFallback(['TH SarabunPSK', 'Times New Roman'], ['BAAAAA+Loma', 'CAAAAA+Inter-Regular', 'DAAAAA+THSarabunPSK-Bold', 'EAAAAA+THSarabunPSK'])).toEqual(['Loma', 'Inter-Regular'])
    expect(detectFontFallback(['TH SarabunPSK'], ['EAAAAA+THSarabunPSK', 'DAAAAA+THSarabunPSK-Bold'])).toEqual([])
  })
})

describe('template capability registry', () => {
  const docx: TemplateFacts = {
    sourceFormat: 'docx', profile: 'exam',
    mappings: [{ fieldKey: 'academicYear', formatter: 'buddhist-year', targetKind: 'docx_bookmark' }, { fieldKey: 'examDate', formatter: 'date-official', targetKind: 'docx_bookmark' }, { fieldKey: 'questions[].text', formatter: null, targetKind: 'docx_bookmark' }],
    repeatableBlocks: [{ key: 'questions', path: 'questions' }],
  }
  const ev = (capability: VerificationEvidence['capability'], kind: VerificationEvidence['kind'], result: 'pass' | 'fail' = 'pass'): VerificationEvidence => ({ capability, kind, result, at: '2026-11-28', ref: 'case' })

  it('a new template is Unverified however many synthetic tests pass', () => {
    const c = buildCapabilityRegistry(docx, [ev('change_year', 'synthetic_test'), ev('add_remove_items', 'synthetic_test')])
    expect(c.fidelity).toBe('unverified')
    expect(c.entries.find((e) => e.key === 'change_year')).toMatchObject({ support: 'yes', status: 'unverified' })
    expect(c.entries.find((e) => e.key === 'replace_staff')).toMatchObject({ support: 'no', status: 'not_applicable' })
    expect(c.pending).toContain('เปลี่ยนปี: รอทดสอบกับไฟล์จริง')
  })
  it('real-file tests give Partially Verified; Verified needs a person as well — for every capability', () => {
    const real = (['edit_text', 'change_date', 'change_year', 'add_remove_items', 'edit_table', 'edit_exam', 'school_adaptation', 'export_docx'] as const).map((k) => ev(k, 'real_file_test'))
    const partial = buildCapabilityRegistry(docx, real)
    expect(partial.fidelity).toBe('partially_verified')
    expect(partial.pending).toContain('ส่งออก Word: รอผู้ใช้ของโรงเรียนตรวจผลลัพธ์')
    const reviewed = buildCapabilityRegistry(docx, [...real, ev('change_year', 'human_review')])
    expect(reviewed.entries.find((e) => e.key === 'change_year')!.status).toBe('verified')
    expect(reviewed.fidelity).toBe('partially_verified') // PDF export is still "limited", others not reviewed
    expect(describeFidelity(reviewed)).not.toMatch(/100|%/)
  })
  it('a failed real-file test or review keeps a capability Unverified', () => {
    const c = buildCapabilityRegistry(docx, [ev('change_year', 'real_file_test'), ev('change_year', 'human_review', 'fail')])
    expect(c.entries.find((e) => e.key === 'change_year')!.status).toBe('unverified')
  })
  it('a PDF-only template is Limited Support: fixed areas only, no items, no adaptation', () => {
    const c = buildCapabilityRegistry({ sourceFormat: 'pdf', pdfKind: 'text', profile: 'appointment_order', mappings: [{ fieldKey: 'academicYear', formatter: 'buddhist-year', targetKind: 'pdf_coordinates' }], repeatableBlocks: [{ key: 'members', path: 'members' }] })
    expect(c.fidelity).toBe('limited_support')
    expect(c.entries.find((e) => e.key === 'change_year')).toMatchObject({ support: 'limited', status: 'limited_support' })
    expect(c.entries.find((e) => e.key === 'add_remove_items')).toMatchObject({ support: 'no' })
    expect(c.entries.find((e) => e.key === 'school_adaptation')!.reason).toMatch(/ต้องใช้ไฟล์ Word/)
  })
  it('missing fonts limit PDF export but never DOCX export', () => {
    const c = buildCapabilityRegistry({ ...docx, missingFonts: ['Times New Roman'] })
    expect(c.entries.find((e) => e.key === 'export_pdf')).toMatchObject({ support: 'limited' })
    expect(c.entries.find((e) => e.key === 'export_pdf')!.reason).toMatch(/Microsoft Word สร้าง PDF/)
    expect(c.entries.find((e) => e.key === 'export_docx')!.support).toBe('yes')
  })
})

describe('renderer can be replaced', () => {
  it('falls back to the user\'s Word when no rendering service exists', () => {
    const today = RENDERERS.filter((r) => r.id !== 'libreoffice-service')
    expect(chooseRenderer(today, { format: 'docx', output: 'pdf' }).id).toBe('user-word')
    expect(chooseRenderer(RENDERERS, { format: 'docx', output: 'pdf' }).id).toBe('libreoffice-service')
    expect(chooseRenderer(today, { format: 'pdf', output: 'pdf' }).id).toBe('pdf-direct')
    expect(RENDERERS.find((r) => r.id === 'libreoffice-service')!.authoritative).toBe(false)
  })
})

describe('no automatic font shrinking', () => {
  it('PDF overlay keeps the size unless shrinkToFit was explicitly allowed', async () => {
    const { PDFDocument } = await import('@cantoo/pdf-lib')
    const fontkitModule = await import('fontkit')
    const { readFileSync } = await import('node:fs')
    const { createRequire } = await import('node:module')
    const { overlayPdf } = await import('./pdf/fill.ts')
    const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
    const bytes = readFileSync(createRequire(import.meta.url).resolve('@expo-google-fonts/sarabun/400Regular/Sarabun_400Regular.ttf'))
    const doc = await PDFDocument.create()
    doc.addPage([300, 200])
    const item = { page: 0, x: 20, y: 100, width: 40, height: 20, text: 'ข้อความที่ยาวเกินช่อง', size: 16 }
    const strict = await overlayPdf(await doc.save(), [item], { fontkit, bytes })
    expect(strict.report.overflow).toHaveLength(1) // reported, drawn at 16 pt
    const allowed = await overlayPdf(await doc.save(), [{ ...item, width: 110, shrinkToFit: true }], { fontkit, bytes })
    expect(allowed.report.overflow).toHaveLength(0)
  })
})
