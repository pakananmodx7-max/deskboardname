/** Small Thai-text helpers shared by the checks (pure, no dictionary). */

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'
export const toArabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))
export const hasThaiDigits = (s: string) => /[๐-๙]/.test(s)
export const hasArabicDigits = (s: string) => /[0-9]/.test(s)

/** longest first, so "นางสาว" wins over "นาง" */
export const PERSON_PREFIXES = [
  'ว่าที่ร้อยตรีหญิง', 'ว่าที่ร้อยตรี', 'ว่าที่ ร.ต.หญิง', 'ว่าที่ ร.ต.', 'ว่าที่ร้อยโท', 'ว่าที่ร้อยเอก', 'จ่าสิบเอก', 'จ่าสิบโท', 'จ่าสิบตรี', 'สิบเอก', 'สิบโท', 'สิบตรี',
  'ดาบตำรวจ', 'พันเอก', 'พันโท', 'พันตรี', 'ร้อยเอก', 'ร้อยโท', 'ร้อยตรี', 'ผู้ช่วยศาสตราจารย์', 'รองศาสตราจารย์', 'ศาสตราจารย์', 'ดร.', 'พระครู', 'พระมหา', 'พระ',
  'เด็กชาย', 'เด็กหญิง', 'นางสาว', 'นาง', 'นาย', 'น.ส.', 'ด.ช.', 'ด.ญ.',
]

export interface PersonName { prefix: string; first: string; last: string }

export function splitPersonName(full: string): PersonName {
  const text = full.replace(/\s+/g, ' ').trim()
  const prefix = PERSON_PREFIXES.find((p) => text.startsWith(p)) ?? ''
  const rest = text.slice(prefix.length).trim()
  const sp = rest.indexOf(' ')
  return sp < 0 ? { prefix, first: rest, last: '' } : { prefix, first: rest.slice(0, sp), last: rest.slice(sp + 1).trim() }
}

export const nameKey = (first: string, last: string) => `${first}${last}`.replace(/\s+/g, '').toLowerCase()

/** entries of a member list that are groups of people, not one person */
export const GROUP_ENTRY = /^(นักเรียน|ครูที่ปรึกษา|ครูประจำชั้น|ลูกจ้าง|คณะครู|บุคลากร|นักการ|สภานักเรียน|คณะกรรมการ)/

const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์']
const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']

export interface ThaiDateMention { text: string; weekday: string | null; day: number; month: number; yearBE: number | null; actualWeekday: string | null }

/** dates written in running text: "วันพุธ ที่ ๓ มิถุนายน ๒๕๖๙", "๑๒ สิงหาคม พ.ศ. ๒๕๖๙" */
export function findThaiDates(text: string): ThaiDateMention[] {
  const out: ThaiDateMention[] = []
  const re = new RegExp(`(?:วัน(${WEEKDAYS.join('|')})\\s*(?:ที่)?\\s*)?([๐-๙0-9]{1,2})\\s*(?:เดือน\\s*)?(${MONTHS.join('|')})\\s*(?:พ\\.ศ\\.|พุทธศักราช)?\\s*([๐-๙0-9]{4})?`, 'g')
  for (const m of text.matchAll(re)) {
    const day = Number(toArabic(m[2]))
    const month = MONTHS.indexOf(m[3]) + 1
    const yearBE = m[4] ? Number(toArabic(m[4])) : null
    let actualWeekday: string | null = null
    if (yearBE && yearBE > 2400) {
      const d = new Date(Date.UTC(yearBE - 543, month - 1, day))
      if (d.getUTCMonth() === month - 1) actualWeekday = WEEKDAYS[d.getUTCDay()]
    }
    out.push({ text: m[0].trim(), weekday: m[1] ?? null, day, month, yearBE, actualWeekday })
  }
  return out
}

/**
 * Text extracted from some PDFs (older Word + TH Sarabun fonts) has a broken
 * SARA AM: "กำหนด" comes out as "ก ำหนด" or "ก าหนด", and in the same files
 * a plain "า" may come out as "ำ" ("วำงแผน"). This restores the spelling
 * for ANALYSIS only — it never touches a file. DOCX sources do not have
 * this problem.
 */
export function normalizeThaiPdfText(text: string): string {
  let out = text.replace(/\u0E4D\u0E32/g, 'ำ')
  // when the file shows the detached form, an attached "ำ" is really "า"
  if (/[ก-ฮ][\u0E48-\u0E4B]? ำ/.test(out)) out = out.replace(/([ก-ฮ][\u0E48-\u0E4B]?)ำ/g, '$1า')
  return out.replace(/([ก-ฮ][\u0E48-\u0E4B]?) ำ/g, '$1ำ').replace(/([ก-ฮ][\u0E48-\u0E4B]?) า/g, '$1ำ')
}
