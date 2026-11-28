import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import * as fontkitModule from 'fontkit'
import { describe, expect, it } from 'vitest'

import { fillPdfForm, overlayPdf, type PdfFont } from './pdf/fill.ts'
import { inspectPdf } from './pdf/inspect.ts'

/** PDF: triage first, then only what that kind of PDF supports (synthetic files). */

const require = createRequire(import.meta.url)
const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
const font: PdfFont = { fontkit, bytes: readFileSync(require.resolve('@expo-google-fonts/sarabun/400Regular/Sarabun_400Regular.ttf')) }
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkqAcAAIUAgUW0RjgAAAAASUVORK5CYII='), (c) => c.charCodeAt(0))

async function formPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawText('Leave request form', { x: 60, y: 780, size: 16, font: await doc.embedFont(StandardFonts.Helvetica) })
  const form = doc.getForm()
  for (const [i, name] of ['full_name', 'position', 'academic_year'].entries()) form.createTextField(name).addToPage(page, { x: 200, y: 700 - i * 40, width: 250, height: 24 })
  form.createCheckBox('approved').addToPage(page, { x: 200, y: 560, width: 14, height: 14 })
  return doc.save()
}
async function textPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit as Parameters<PDFDocument['registerFontkit']>[0])
  const thai = await doc.embedFont(font.bytes, { subset: true })
  const page = doc.addPage([595, 842])
  page.drawText('คำสั่งโรงเรียนตัวอย่างวิทยา', { x: 200, y: 760, size: 16, font: thai })
  page.drawText('ที่ ๔๕ / ๒๕๖๘', { x: 250, y: 736, size: 16, font: thai })
  return doc.save()
}
async function scannedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  page.drawImage(await doc.embedPng(PNG), { x: 0, y: 0, width: 595, height: 842 })
  return doc.save()
}

describe('PDF triage', () => {
  it('form PDF → fields can be filled', async () => {
    const info = await inspectPdf(await formPdf())
    expect(info.kind).toBe('form')
    expect(info.fields.map((f) => f.name)).toEqual(['full_name', 'position', 'academic_year', 'approved'])
    expect(info.capabilities).toMatchObject({ fillFields: true, reflowText: false, needsOcr: false })
  })
  it('text PDF without fields → overlay only, with an explicit warning', async () => {
    const info = await inspectPdf(await textPdf())
    expect(info.kind).toBe('text')
    expect(info.fonts.join(' ')).toMatch(/Sarabun/)
    expect(info.capabilities).toMatchObject({ fillFields: false, overlayFixedAreas: true, readText: true, reflowText: false })
    expect(info.warnings.join(' ')).toMatch(/เพิ่ม\/ลดบรรทัดไม่ได้/)
  })
  it('scanned PDF → a separate case: no text, OCR needed', async () => {
    const info = await inspectPdf(await scannedPdf())
    expect(info.kind).toBe('scanned')
    expect(info.capabilities).toMatchObject({ readText: false, needsOcr: true, reflowText: false })
    expect(info.warnings.join(' ')).toMatch(/ภาพสแกน/)
  })
  it('no capability set ever claims text reflow', async () => {
    for (const make of [formPdf, textPdf, scannedPdf]) expect((await inspectPdf(await make())).capabilities.reflowText).toBe(false)
  })
})

describe('PDF form fill and fixed-area overlay', () => {
  it('fills Thai text into fields with an embedded Thai font; unknown and non-text fields are reported', async () => {
    const original = await formPdf()
    const { bytes, report } = await fillPdfForm(original, { full_name: 'นางสาวจำลอง ทดสอบกิจ', academic_year: '๒๕๖๙', approved: 'yes', nope: 'x' }, font)
    expect(report).toEqual({ filled: ['full_name', 'academic_year'], unknown: ['nope'], skipped: ['approved'], shaped: false })
    const after = await inspectPdf(bytes)
    expect(after.fields.find((f) => f.name === 'full_name')?.value).toBe('นางสาวจำลอง ทดสอบกิจ')
    expect(after.fields.find((f) => f.name === 'position')?.value).toBe('')
    expect(after.pages).toHaveLength(1)
    // the appearance stream must use the Thai font, not the Latin default ("????")
    const doc = await PDFDocument.load(bytes)
    const ap = new TextDecoder('latin1').decode(bytes)
    expect(doc.getForm().getTextField('academic_year').getText()).toBe('๒๕๖๙')
    expect(ap).toMatch(/Sarabun/)
  })
  it('flatten removes the fields but keeps the page', async () => {
    const { bytes } = await fillPdfForm(await formPdf(), { full_name: 'นายสมมติ ตัวอย่างดี' }, font, { flatten: true })
    const after = await inspectPdf(bytes)
    expect(after.fields).toEqual([])
    expect(after.pages[0]).toMatchObject({ width: 595, height: 842 })
  })
  it('overlay keeps page count/size and reports text that does not fit instead of spilling', async () => {
    const original = await textPdf()
    const fit = await overlayPdf(original, [{ page: 0, x: 248, y: 730, width: 110, height: 22, text: 'ที่ ๕๐ / ๒๕๖๙', size: 16 }], font)
    expect(fit.report).toEqual({ drawn: 1, overflow: [] })
    const info = await inspectPdf(fit.bytes)
    expect(info.pages).toHaveLength(1)
    expect(info.pages[0]).toMatchObject({ width: 595, height: 842, hasText: true })
    const long = await overlayPdf(original, [{ page: 0, x: 248, y: 730, width: 60, height: 22, text: 'ที่ ๑๒๓๔๕ / ๒๕๖๙ (ฉบับแก้ไข)', size: 16 }], font)
    expect(long.report.overflow).toHaveLength(1)
    await expect(overlayPdf(original, [{ page: 3, x: 0, y: 0, width: 10, height: 10, text: 'x', size: 10 }], font)).rejects.toThrow(/ไม่มีหน้า/)
  })
})
