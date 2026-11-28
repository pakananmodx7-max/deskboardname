import type { Finding } from './checks/types.ts'
import { listDocxImages, type DocxImage } from './docx/images.ts'
import { inspectPart } from './docx/inspect.ts'
import { mainDocumentParts } from './docx/paragraph.ts'
import { openPackage, readPart } from './package.ts'

/**
 * Export gate for School Adaptation (Mode C). It reads the OUTPUT FILE —
 * body, tables, headers, footers, notes and pictures — not the document
 * data, and refuses export while anything of the source school is left
 * unhandled: its name, its signer, its people, a signature, a stamp, a crest.
 */

export interface SourceSchoolTraces {
  schoolVariants: string[]
  signerName?: string
  people?: string[]
  /** sha256 of pictures known to belong to the source school (signature, stamp, crest) */
  imageHashes?: string[]
}

/** what the user decided for a picture that was found in the source */
export type ImageDecision = 'removed' | 'replaced' | 'keep_confirmed'

export interface AdaptationExportCheck {
  exportable: boolean
  findings: Finding[]
  images: (DocxImage & { decision: ImageDecision | null })[]
}

const norm = (s: string) => s.replace(/[\s“”"'‘’]/g, '')

export async function checkAdaptationExport(output: Uint8Array, source: SourceSchoolTraces, decisions: Record<string, ImageDecision> = {}): Promise<AdaptationExportCheck> {
  const pkg = await openPackage(output)
  const findings: Finding[] = []
  const needles = [
    ...source.schoolVariants.map((t) => ({ t, what: 'ชื่อโรงเรียนเดิม' })),
    ...(source.signerName ? [{ t: source.signerName, what: 'ชื่อผู้ลงนามเดิม' }] : []),
    ...(source.people ?? []).map((t) => ({ t, what: 'ชื่อบุคลากรของโรงเรียนเดิม' })),
  ].filter((n) => norm(n.t).length >= 4)
  for (const part of mainDocumentParts(pkg.order)) {
    const where = /header/.test(part) ? 'หัวกระดาษ' : /footer/.test(part) ? 'ท้ายกระดาษ' : /notes/.test(part) ? 'เชิงอรรถ' : 'เนื้อความ'
    for (const p of inspectPart(readPart(pkg, part)).paragraphs) {
      for (const n of needles) {
        if (norm(p.text).includes(norm(n.t))) {
          findings.push({ rule: 'residual_school_data', severity: 'error', category: 'school_data_replacement', path: [part, p.index], message: `${where}: ยังมี${n.what} "${n.t}"`, needs: 'user' })
        }
      }
    }
  }
  const images = (await listDocxImages(pkg)).map((img) => ({ ...img, decision: decisions[img.id] ?? null }))
  const known = new Set(source.imageHashes ?? [])
  for (const img of images) {
    const where = img.inHeaderOrFooter ? 'หัว/ท้ายกระดาษ' : `ย่อหน้าที่ ${img.paragraphIndex + 1}`
    if (img.sha256 && known.has(img.sha256)) {
      // the very picture of the source school is still in the file — a decision cannot wave it through
      findings.push({ rule: 'foreign_image', severity: 'error', category: 'school_data_replacement', path: [img.id], message: `${where}: ยังมีรูปของโรงเรียนเดิม (ลายเซ็น/ตราประทับ/ตรา) อยู่ในไฟล์`, needs: 'user' })
    } else if (img.role === 'signature_or_stamp' && img.decision !== 'replaced' && img.decision !== 'keep_confirmed') {
      findings.push({ rule: 'foreign_signature', severity: 'error', category: 'school_data_replacement', path: [img.id], message: `${where}: พบรูปในตำแหน่งลงนาม (ลายเซ็นหรือตราประทับ) ที่ยังไม่ได้จัดการ — ลบออก หรือยืนยันว่าเป็นของโรงเรียนนี้`, needs: 'user' })
    } else if (img.role === 'emblem_or_logo' && img.decision === null) {
      findings.push({ rule: 'unconfirmed_logo', severity: 'error', category: 'school_data_replacement', path: [img.id], message: `${where}: พบตรา/โลโก้ที่ยังไม่ได้ยืนยัน — ระบุว่าเป็นตราครุฑ (คงไว้) หรือตราโรงเรียนเดิม (แทนด้วยตราของโรงเรียนนี้)`, needs: 'user' })
    }
  }
  return { exportable: findings.every((f) => f.severity !== 'error'), findings, images }
}
