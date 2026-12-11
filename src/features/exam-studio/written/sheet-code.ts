import { isSheetCode, PREVIEW_SHEET_CODE } from '../omr/sheet-code'

/**
 * The QR on every page of a written-exam paper: "SEW1:" + a random sheet code (20 hex characters,
 * issued by the database) + a two-digit page number. Like the objective sheets, it names nobody —
 * the code only means something to the exam's owner through the database — and all pages of one
 * student's paper carry the same code, so they stay together.
 */
export const WRITTEN_CODE_PREFIX = 'SEW1:'
export { PREVIEW_SHEET_CODE }

export function writtenQrPayload(code: string, page: number): string {
  if (!isSheetCode(code)) throw new Error('รหัสกระดาษข้อเขียนไม่ถูกต้อง')
  if (!Number.isInteger(page) || page < 1 || page > 99) throw new Error('เลขหน้ากระดาษข้อเขียนไม่ถูกต้อง')
  return `${WRITTEN_CODE_PREFIX}${code}${String(page).padStart(2, '0')}`
}

export function parseWrittenQrPayload(text: string): { code: string; page: number; preview: boolean } | null {
  const m = /^SEW1:([0-9A-F]{20})(\d{2})$/.exec(text.trim())
  if (!m || m[2] === '00') return null
  return { code: m[1], page: Number(m[2]), preview: m[1] === PREVIEW_SHEET_CODE }
}
