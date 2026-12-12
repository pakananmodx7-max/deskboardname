import type { ScanResultRow } from '@/services/exam-scan-service'

/** what each reason means, in the teacher's words */
export const PROBLEM_LABEL: Record<string, string> = {
  no_sheet: 'ไม่พบกระดาษคำตอบในภาพ',
  no_qr: 'อ่าน QR ไม่ได้',
  bad_qr: 'QR ไม่ใช่ของระบบนี้',
  unknown_sheet: 'QR ไม่ใช่ของรายการสอบนี้',
  frame: 'จับตำแหน่งกระดาษได้ไม่มั่นใจ',
  low_resolution: 'ภาพเล็กเกินไป',
  page: 'เลขหน้าของกระดาษไม่ตรงแม่แบบ',
  quality: 'ภาพมืด สว่างจ้า หรือเบลอ',
  sheet_void: 'กระดาษใบนี้ถูกยกเลิกแล้ว',
  set_unknown: 'ไม่ได้ฝนชุดข้อสอบ หรือฝนไม่ชัด',
  set_mismatch: 'ชุดข้อสอบที่ฝนไม่ตรงกับที่พิมพ์',
  no_key: 'ยังไม่ได้เผยแพร่เฉลยของชุดนี้',
  incompatible: 'เฉลยไม่เข้ากับกระดาษใบนี้',
  duplicate: 'สแกนซ้ำ (มีผลของกระดาษใบนี้อยู่แล้ว)',
  error: 'เกิดข้อผิดพลาดระหว่างอ่าน',
}
export const QR_PROBLEMS = ['no_qr', 'bad_qr', 'unknown_sheet']

/** which stage lost a no_sheet page, with what the teacher can do about it */
export const NO_SHEET_STAGE_LABEL: Record<string, string> = {
  no_marks: 'ไม่เห็นเครื่องหมายสี่เหลี่ยมที่มุมกระดาษ — ภาพอาจมืด เบลอ หรือเห็นกระดาษไม่ทั้งแผ่น',
  no_quad: 'เห็นเครื่องหมายมุมไม่ครบทั้ง 4 มุมในตำแหน่งของกระดาษ — มุมอาจถูกบัง หรือถ่ายเอียงมาก ลองถ่ายให้ตรงกระดาษมากขึ้น',
  verify: 'เห็นเครื่องหมาย 4 มุมแต่ยืนยันไม่ได้ว่าเป็นกระดาษคำตอบ — ลองถ่ายให้ตรงกระดาษและให้เห็นทั้งแผ่นชัด ๆ',
}

/** a sheet whose printed bubbles are not where the template puts them: nothing was decided, the sheet has to be photographed again */
export const geometryDetail = (maxMm: number | null): string =>
  `วงคำตอบในภาพไม่ตรงตำแหน่งแม่แบบ${maxMm === null ? '' : ` (คลาดสูงสุด ${maxMm.toFixed(1)} มม.)`} — กระดาษอาจโค้งหรืองอ ระบบจึงไม่ตัดสินคำตอบทั้งใบ วางกระดาษให้เรียบแล้วถ่ายใหม่`

/** the fuller line for a row's problem: no_sheet says which stage lost it when that was recorded */
export function problemDetail(problem: string, noSheetStage: string | null, geometry: { verdict: string; maxMm: number | null } | null = null): string {
  if (problem === 'frame' && geometry?.verdict === 'retake') return geometryDetail(geometry.maxMm)
  const base = PROBLEM_LABEL[problem] ?? problem
  if (problem !== 'no_sheet' || !noSheetStage) return base
  const why = NO_SHEET_STAGE_LABEL[noSheetStage]
  return why ? `${base} (${why})` : base
}

export interface ScanSummary { total: number; students: number; read: number; needsReview: number; unreadable: number; reviewQuestions: number; qr: number; duplicates: number; scored: number; noSheet: number }

export function summarise(rows: ScanResultRow[]): ScanSummary {
  return {
    total: rows.length,
    students: new Set(rows.flatMap((r) => (r.studentId ? [r.studentId] : []))).size,
    read: rows.filter((r) => r.status === 'read').length,
    needsReview: rows.filter((r) => r.status === 'needs_review').length,
    unreadable: rows.filter((r) => r.status === 'unreadable').length,
    reviewQuestions: rows.reduce((n, r) => n + r.reviewCount, 0),
    qr: rows.filter((r) => r.problem !== null && QR_PROBLEMS.includes(r.problem)).length,
    duplicates: rows.filter((r) => r.problem === 'duplicate').length,
    scored: rows.filter((r) => r.preliminaryScore !== null).length,
    noSheet: rows.filter((r) => r.problem === 'no_sheet').length,
  }
}
