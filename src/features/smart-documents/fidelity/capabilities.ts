import type { FieldMapping, RepeatableBlock, SourceFormat } from '../core/index.ts'
import type { DocumentProfile } from './analysis/profile.ts'
import type { PdfKind } from './pdf/inspect.ts'

/**
 * Template Capability Registry (ADR-0018). Every template states, per
 * capability, what it supports and HOW FAR THAT HAS BEEN VERIFIED. Passing
 * automated tests on invented documents is not verification: a capability
 * is "verified" only with a passing test on the real file AND a person's
 * confirmation. Nothing here ever says "100%".
 */

export type CapabilityKey =
  | 'edit_text' | 'change_date' | 'change_year' | 'replace_staff' | 'add_remove_items' | 'edit_table' | 'edit_exam'
  | 'school_adaptation' | 'export_docx' | 'export_pdf' | 'export_xlsx'

export const CAPABILITY_LABELS: Record<CapabilityKey, string> = {
  edit_text: 'เปลี่ยนข้อความ', change_date: 'เปลี่ยนวันที่', change_year: 'เปลี่ยนปี', replace_staff: 'แทนที่บุคลากร',
  add_remove_items: 'เพิ่มและลดรายการ', edit_table: 'แก้ไขตาราง', edit_exam: 'แก้ข้อสอบ', school_adaptation: 'ปรับข้อมูลโรงเรียน',
  export_docx: 'ส่งออก Word', export_pdf: 'ส่งออก PDF', export_xlsx: 'ส่งออก Excel',
}

export type VerificationStatus = 'unverified' | 'partially_verified' | 'verified' | 'limited_support'

export const STATUS_LABELS: Record<VerificationStatus, string> = {
  unverified: 'ยังไม่ได้ตรวจสอบกับไฟล์จริง',
  partially_verified: 'ตรวจสอบบางส่วน',
  verified: 'ตรวจสอบแล้ว',
  limited_support: 'รองรับแบบจำกัด',
}

export interface VerificationEvidence {
  capability: CapabilityKey
  kind:
    /** automated test on invented documents — proves the mechanism only */
    | 'synthetic_test'
    /** automated test on this template's real source file */
    | 'real_file_test'
    /** before/after images of a render compared pixel by pixel */
    | 'visual_regression'
    /** compared with what Microsoft Word produces from the same file */
    | 'word_comparison'
    /** a person of the school opened/printed the result and confirmed it */
    | 'human_review'
  result: 'pass' | 'fail'
  /** ISO date */
  at: string
  /** test case id, reviewer, or note — no personal data */
  ref: string
}

export interface CapabilityEntry {
  key: CapabilityKey
  support: 'yes' | 'limited' | 'no'
  /** why it is limited or not available, in the user's language */
  reason?: string
  status: VerificationStatus | 'not_applicable'
  evidence: VerificationEvidence[]
}

export interface TemplateCapabilities {
  entries: CapabilityEntry[]
  /** Fidelity Verification Status of the template as a whole */
  fidelity: VerificationStatus
  /** what is still waiting for a real file or a person */
  pending: string[]
}

export interface TemplateFacts {
  sourceFormat: SourceFormat | 'native'
  pdfKind?: PdfKind
  profile?: DocumentProfile
  mappings: Pick<FieldMapping, 'fieldKey' | 'formatter' | 'targetKind'>[]
  repeatableBlocks: Pick<RepeatableBlock, 'key' | 'path'>[]
  /** fonts the source names that the rendering environment does not have */
  missingFonts?: string[]
  /** another school's form (Mode C applies) */
  foreignSchool?: boolean
}

const DATE_FORMATTERS = new Set(['date-long', 'date-official', 'date-short'])
const PERSON_KEY = /(member|staff|person|teacher|signer|name)/i

/** what a template CAN do, from its own structure — before any evidence */
export function deriveCapabilities(t: TemplateFacts): Omit<CapabilityEntry, 'status' | 'evidence'>[] {
  const docx = t.sourceFormat === 'docx'
  const xlsx = t.sourceFormat === 'xlsx'
  const pdf = t.sourceFormat === 'pdf'
  const native = t.sourceFormat === 'native'
  const has = (test: (m: TemplateFacts['mappings'][number]) => boolean) => t.mappings.some(test)
  const mapped = t.mappings.length > 0
  const blocks = t.repeatableBlocks.length > 0
  const pdfNote = 'ต้นฉบับเป็น PDF: แก้ได้เฉพาะพื้นที่คงที่ ข้อความต้องยาวไม่เกินช่องเดิม เพิ่ม/ลดบรรทัดไม่ได้'
  const limitedPdf = (ok: boolean): Pick<CapabilityEntry, 'support' | 'reason'> =>
    !ok ? { support: 'no', reason: 'แม่แบบยังไม่ได้กำหนดช่องข้อมูลประเภทนี้' } : pdf ? (t.pdfKind === 'scanned' ? { support: 'limited', reason: 'ต้นฉบับเป็นภาพสแกน: วางข้อความทับตามพิกัดเท่านั้น' } : { support: 'limited', reason: pdfNote }) : { support: 'yes' }
  const missing = t.missingFonts?.length ? `เอกสารใช้ฟอนต์ที่ระบบแปลงไฟล์ไม่มี (${t.missingFonts.join(', ')})` : null
  return [
    { key: 'edit_text', ...limitedPdf(mapped) },
    { key: 'change_date', ...limitedPdf(has((m) => DATE_FORMATTERS.has(m.formatter ?? ''))) },
    { key: 'change_year', ...limitedPdf(has((m) => m.formatter === 'buddhist-year' || /year/i.test(m.fieldKey))) },
    { key: 'replace_staff', ...limitedPdf(has((m) => PERSON_KEY.test(m.fieldKey))) },
    { key: 'add_remove_items', ...(blocks ? (pdf ? { support: 'no' as const, reason: 'PDF ไม่มีการไหลของข้อความ — ต้องใช้ไฟล์ Word ต้นฉบับ' } : { support: 'yes' as const }) : { support: 'no' as const, reason: 'แม่แบบไม่มีส่วนที่เพิ่ม/ลดได้' }) },
    { key: 'edit_table', ...(xlsx ? { support: 'yes' as const } : limitedPdf(mapped)) },
    { key: 'edit_exam', ...(t.profile === 'exam' ? limitedPdf(blocks) : { support: 'no' as const, reason: 'ไม่ใช่แม่แบบข้อสอบ' }) },
    { key: 'school_adaptation', ...(docx ? { support: 'yes' as const } : pdf ? { support: 'no' as const, reason: 'ลบลายเซ็น/ตราและแทนรายชื่อใน PDF ไม่ได้ — ต้องใช้ไฟล์ Word ต้นฉบับ' } : { support: 'limited' as const, reason: 'รองรับการแทนข้อความ; ยังไม่รองรับรูปในไฟล์ประเภทนี้' }) },
    // a template built in the system has no source file, but the native
    // exporter writes a real .docx from its schema
    { key: 'export_docx', ...(docx || native ? { support: 'yes' as const } : { support: 'no' as const, reason: 'ต้นฉบับไม่ใช่ไฟล์ Word' }) },
    { key: 'export_pdf', ...(pdf ? { support: 'yes' as const } : missing ? { support: 'limited' as const, reason: `${missing} — ส่งออก Word แล้วให้ Microsoft Word สร้าง PDF` } : { support: 'limited' as const, reason: 'PDF จากระบบเป็น "ตัวอย่าง" จนกว่าจะเทียบกับ Microsoft Word; ส่งออก Word ได้เสมอ' }) },
    { key: 'export_xlsx', ...(xlsx ? { support: 'yes' as const } : { support: 'no' as const, reason: 'ต้นฉบับไม่ใช่ไฟล์ Excel' }) },
  ]
}

function statusOf(entry: Omit<CapabilityEntry, 'status' | 'evidence'>, evidence: VerificationEvidence[]): CapabilityEntry['status'] {
  if (entry.support === 'no') return 'not_applicable'
  const pass = (kind: VerificationEvidence['kind']) => evidence.some((e) => e.kind === kind && e.result === 'pass')
  const failed = evidence.some((e) => e.kind !== 'synthetic_test' && e.result === 'fail')
  if (entry.support === 'limited') return 'limited_support'
  if (failed || !pass('real_file_test')) return 'unverified'
  return pass('human_review') ? 'verified' : 'partially_verified'
}

export function buildCapabilityRegistry(facts: TemplateFacts, evidence: VerificationEvidence[] = []): TemplateCapabilities {
  const entries: CapabilityEntry[] = deriveCapabilities(facts).map((e) => {
    const own = evidence.filter((x) => x.capability === e.key)
    return { ...e, status: statusOf(e, own), evidence: own }
  })
  const active = entries.filter((e) => e.status !== 'not_applicable')
  const all = (s: VerificationStatus) => active.length > 0 && active.every((e) => e.status === s)
  const any = (s: VerificationStatus) => active.some((e) => e.status === s)
  const fidelity: VerificationStatus = all('verified')
    ? 'verified'
    : any('verified') || any('partially_verified')
      ? 'partially_verified'
      : facts.sourceFormat === 'pdf' || all('limited_support')
        ? 'limited_support'
        : 'unverified'
  const pending: string[] = []
  for (const e of active) {
    if (e.status === 'unverified') pending.push(`${CAPABILITY_LABELS[e.key]}: รอทดสอบกับไฟล์จริง`)
    else if (e.status === 'partially_verified') pending.push(`${CAPABILITY_LABELS[e.key]}: รอผู้ใช้ของโรงเรียนตรวจผลลัพธ์`)
  }
  return { entries, fidelity, pending }
}

/** one line for the template card — never a percentage */
export function describeFidelity(c: TemplateCapabilities): string {
  const n = (s: CapabilityEntry['status']) => c.entries.filter((e) => e.status === s).length
  return `${STATUS_LABELS[c.fidelity]} — ตรวจสอบแล้ว ${n('verified')} · ตรวจบางส่วน ${n('partially_verified')} · ยังไม่ตรวจ ${n('unverified')} · จำกัด ${n('limited_support')} ความสามารถ`
}
