import type { SourceFormat } from '../core/index.ts'
import { detectDocumentProfile, type DocumentProfile } from './analysis/profile.ts'
import { buildCapabilityRegistry, type TemplateCapabilities } from './capabilities.ts'
import { compareDocx } from './docx/compare.ts'
import { listDocxImages, type DocxImage } from './docx/images.ts'
import { inspectDocx } from './docx/inspect.ts'
import { applyImportOptions, detectFormatDeviations, paperName, SAKNGAM_STANDARD, type FormatDeviations, type ImportOptions } from './docx/standardize.ts'
import { evaluateFontPolicy, type FontPolicyResult, type InstalledFont } from './fonts/policy.ts'
import { sha256Hex } from './package.ts'
import { inspectPdf, type PdfInspection } from './pdf/inspect.ts'
import { inspectXlsx, type XlsxInspection } from './xlsx/inspect.ts'

/**
 * One call for the Template Import screen: what the uploaded file is, what
 * differs from the school standard, which fonts are needed, and what a
 * template made from it would be able to do. Read-only — the file itself is
 * never changed here (Import Options are applied on request, to a copy).
 */

export interface ImportAnalysis {
  fileName: string
  format: SourceFormat
  sha256: string
  sizeBytes: number
  profile: { profile: DocumentProfile; reason: string }
  /** paragraphs (DOCX) in document order — what the mapping step works on */
  paragraphs: { index: number; text: string; inTable: boolean }[]
  pageSize: string | null
  fonts: string[]
  fontPolicy: FontPolicyResult
  deviations: FormatDeviations | null
  images: DocxImage[]
  pdf: PdfInspection | null
  xlsx: XlsxInspection | null
  capabilities: TemplateCapabilities
  /** plain-language limits of this file type, shown before the user edits anything */
  limits: string[]
}

const PROFILE_LABEL: Record<DocumentProfile, string> = {
  appointment_order: 'คำสั่งแต่งตั้ง', memo: 'บันทึกข้อความ', exam: 'ข้อสอบ/แบบทดสอบ', lesson_plan: 'แผนการจัดการเรียนรู้', official_letter: 'หนังสือราชการ', unknown: 'ไม่ทราบประเภท',
}
export const profileLabel = (profile: DocumentProfile) => PROFILE_LABEL[profile]

export function formatOf(fileName: string, mime: string): SourceFormat | null {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.docx') || mime.includes('wordprocessingml')) return 'docx'
  if (lower.endsWith('.xlsx') || mime.includes('spreadsheetml')) return 'xlsx'
  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf'
  return null
}

export async function analyzeImport(
  file: { name: string; bytes: Uint8Array; mime: string },
  installedFonts: InstalledFont[],
): Promise<ImportAnalysis> {
  const format = formatOf(file.name, file.mime)
  if (!format) throw new Error('รองรับเฉพาะไฟล์ .docx .xlsx และ .pdf')
  const sha256 = await sha256Hex(file.bytes)
  const base = { fileName: file.name, format, sha256, sizeBytes: file.bytes.length }
  const limits: string[] = []

  if (format === 'docx') {
    const info = await inspectDocx(file.bytes)
    const deviations = await detectFormatDeviations(file.bytes)
    const images = await listDocxImages(file.bytes)
    const paragraphs = info.paragraphs.map((p) => ({ index: p.index, text: p.text, inTable: p.inTable }))
    const fontPolicy = evaluateFontPolicy(info.fonts, installedFonts)
    const profile = detectDocumentProfile(paragraphs.map((p) => p.text))
    const capabilities = buildCapabilityRegistry({ sourceFormat: 'docx', profile: profile.profile, mappings: [], repeatableBlocks: [], missingFonts: fontPolicy.requirements.filter((r) => r.status !== 'available').map((r) => r.family) })
    limits.push('ไฟล์ Word รองรับได้ครบ: เปลี่ยนข้อความ เพิ่ม/ลดรายการ และรักษารูปแบบเดิมทั้งหมด')
    if (deviations.notes.length) limits.push(...deviations.notes)
    return { ...base, profile, paragraphs, pageSize: info.page ? paperName(info.page.widthTwips ?? 0, info.page.heightTwips ?? 0) : null, fonts: info.fonts, fontPolicy, deviations, images, pdf: null, xlsx: null, capabilities, limits }
  }

  if (format === 'pdf') {
    const pdf = await inspectPdf(file.bytes)
    const fontPolicy = evaluateFontPolicy(pdf.fonts, installedFonts)
    const profile = { profile: 'unknown' as DocumentProfile, reason: 'PDF: ระบบอ่านโครงสร้างจากตำแหน่งข้อความได้บางส่วน' }
    const capabilities = buildCapabilityRegistry({ sourceFormat: 'pdf', pdfKind: pdf.kind, mappings: [], repeatableBlocks: [], missingFonts: fontPolicy.requirements.filter((r) => r.status !== 'available').map((r) => r.family) })
    limits.push(...pdf.warnings)
    limits.push('PDF ไม่มีการไหลของข้อความ: เพิ่ม/ลดรายชื่อหรือข้อสอบไม่ได้ และจัดหน้าใหม่ไม่ได้ — ขอไฟล์ Word ต้นฉบับจะได้ความสามารถครบ')
    return { ...base, profile, paragraphs: [], pageSize: pdf.pages[0] ? `${Math.round(pdf.pages[0].width)}×${Math.round(pdf.pages[0].height)} pt` : null, fonts: pdf.fonts, fontPolicy, deviations: null, images: [], pdf, xlsx: null, capabilities, limits }
  }

  const xlsx = await inspectXlsx(file.bytes)
  const fontPolicy = evaluateFontPolicy([SAKNGAM_STANDARD.font], installedFonts)
  const capabilities = buildCapabilityRegistry({ sourceFormat: 'xlsx', mappings: [], repeatableBlocks: [] })
  limits.push('ไฟล์ Excel: เขียนค่าลงเซลล์ได้โดยรักษาสูตร สี และการจัดหน้า — ยังไม่รองรับการแทรกหรือลบแถว')
  return { ...base, profile: { profile: 'unknown', reason: 'ไฟล์ Excel' }, paragraphs: [], pageSize: null, fonts: [], fontPolicy, deviations: null, images: [], pdf: null, xlsx, capabilities, limits }
}

/** Applies the Import Options the user ticked, to a copy, and reports what changed. */
export async function applyOptions(bytes: Uint8Array, options: ImportOptions): Promise<{ bytes: Uint8Array; summary: string[] }> {
  const result = await applyImportOptions(bytes, options)
  const summary: string[] = []
  if (result.report.fontsReplaced.length) summary.push(`เปลี่ยนฟอนต์ ${result.report.fontsReplaced.join(', ')} เป็น ${SAKNGAM_STANDARD.font} (${result.report.fontRecordsChanged} จุด)`)
  if (result.report.sectionsResized) summary.push(`เปลี่ยนขนาดกระดาษเป็น ${SAKNGAM_STANDARD.paper} (${result.report.sectionsResized} ส่วน)`)
  if (!summary.length) summary.push('ไม่ได้เปลี่ยนรูปแบบใด ๆ — เก็บต้นฉบับไว้ทั้งหมด')
  return { bytes: result.bytes, summary }
}

/** Text that changed between the uploaded file and the copy with the options applied. */
export async function compareAfterOptions(original: Uint8Array, changed: Uint8Array) {
  return compareDocx(original, changed)
}
