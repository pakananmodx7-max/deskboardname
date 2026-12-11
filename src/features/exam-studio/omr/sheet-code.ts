import { QR_MODULES } from './geometry'

/**
 * What the QR code of an answer sheet says. It is an opaque reference: "SES1:" + a random sheet
 * code (20 hex characters, issued by the database) + the page number. No name, student code,
 * classroom or answer is in it; the server looks the code up and checks who is asking.
 */
export const SHEET_CODE_PREFIX = 'SES1:'
/** used only by on-screen and watermarked previews; the database never issues it */
export const PREVIEW_SHEET_CODE = '00000000000000000000'

export const isSheetCode = (code: string) => /^[0-9A-F]{20}$/.test(code)

export function sheetQrPayload(code: string, page: number): string {
  if (!isSheetCode(code)) throw new Error('รหัสกระดาษคำตอบไม่ถูกต้อง')
  if (!Number.isInteger(page) || page < 1 || page > 9) throw new Error('เลขหน้ากระดาษคำตอบไม่ถูกต้อง')
  return `${SHEET_CODE_PREFIX}${code}${page}`
}

export function parseSheetQrPayload(text: string): { code: string; page: number; preview: boolean } | null {
  const m = /^SES1:([0-9A-F]{20})([1-9])$/.exec(text.trim())
  return m ? { code: m[1], page: Number(m[2]), preview: m[1] === PREVIEW_SHEET_CODE } : null
}

/** the code as printed under the QR for a human: groups of four */
export const formatSheetCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

type QrCreate = (text: string, options: { errorCorrectionLevel: 'Q'; version: number }) => { modules: { size: number; data: Uint8Array | boolean[] } }

/**
 * The dark/light modules of the QR (version 2, error correction Q — a quarter of the code may be
 * damaged and it still reads). Returned as rows of booleans, true = dark.
 */
export function qrMatrix(create: QrCreate, payload: string): boolean[][] {
  const { modules } = create(payload, { errorCorrectionLevel: 'Q', version: 2 })
  if (modules.size !== QR_MODULES) throw new Error('ขนาด QR ไม่ตรงกับแม่แบบ')
  return Array.from({ length: modules.size }, (_, r) => Array.from({ length: modules.size }, (_, c) => Boolean(modules.data[r * modules.size + c])))
}
