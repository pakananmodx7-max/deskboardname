import type { JsonValue, NumeralStyle } from './types.ts'

/**
 * Thai/Arabic numerals and Thai dates (ADR-0010). Data is stored in a
 * neutral form (Arabic digits, ISO Gregorian dates, Buddhist-era years as
 * numbers); these functions only change how it is shown.
 */

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'

export function toThaiDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => THAI_DIGITS[Number(d)])
}

export function toArabicDigits(text: string): string {
  return text.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
}

export function withNumerals(text: string, style: NumeralStyle): string {
  if (style === 'thai') return toThaiDigits(text)
  if (style === 'arabic') return toArabicDigits(text)
  return text
}

export const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]
export const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.']

export function toBuddhistYear(gregorian: number): number {
  return gregorian + 543
}

function parseIso(iso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

export type FormatterKey = 'text' | 'number' | 'date-long' | 'date-official' | 'date-short' | 'buddhist-year' | 'document-number'

export const FORMATTERS: { key: FormatterKey; label: string; example: string }[] = [
  { key: 'text', label: 'ข้อความ', example: 'ตามที่กรอก' },
  { key: 'number', label: 'ตัวเลข', example: '๑๒' },
  { key: 'date-long', label: 'วันที่เต็ม', example: '๑ ธันวาคม ๒๕๖๙' },
  { key: 'date-official', label: 'วันที่หนังสือราชการ', example: '๑ ธันวาคม พ.ศ. ๒๕๖๙' },
  { key: 'date-short', label: 'วันที่ย่อ', example: '๑ ธ.ค. ๖๙' },
  { key: 'buddhist-year', label: 'ปี พ.ศ.', example: '๒๕๖๙' },
  { key: 'document-number', label: 'เลขที่เอกสาร', example: '๑๒๓/๒๕๖๙' },
]

/** Formats one stored value for display/rendering. Unknown formatters fall back to text. */
export function formatValue(value: JsonValue | undefined, formatter: string | null | undefined, style: NumeralStyle): string {
  if (value === undefined || value === null) return ''
  let text: string
  switch (formatter) {
    case 'date-long':
    case 'date-official':
    case 'date-short': {
      const parts = typeof value === 'string' ? parseIso(value) : null
      if (!parts) {
        text = String(value)
        break
      }
      const [y, m, d] = parts
      const be = toBuddhistYear(y)
      text =
        formatter === 'date-long'
          ? `${d} ${THAI_MONTHS[m - 1]} ${be}`
          : formatter === 'date-official'
            ? `${d} ${THAI_MONTHS[m - 1]} พ.ศ. ${be}`
            : `${d} ${THAI_MONTHS_SHORT[m - 1]} ${String(be).slice(-2)}`
      break
    }
    case 'buddhist-year':
    case 'number':
    case 'document-number':
      text = typeof value === 'object' ? JSON.stringify(value) : String(value)
      break
    case 'text':
    default:
      // Free text keeps its digits as typed (ADR-0010 §4); bare numbers follow the style.
      if (typeof value === 'number') {
        text = String(value)
        break
      }
      return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
  return withNumerals(text, style)
}
