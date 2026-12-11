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
