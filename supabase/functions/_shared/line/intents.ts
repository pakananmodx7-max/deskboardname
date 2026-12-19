// What a student's LINE message asks for. Deterministic keyword rules: ClassN data questions are
// answered from the database by the bridge, never by the AI. Only a linked student's general question
// (no ClassN topic at all) may go to the AI.

export type Intent =
  | 'menu'
  | 'help'
  | 'pending'
  | 'due'
  | 'status'
  | 'scores'
  | 'exam_scores'
  | 'announcements'
  | 'unlink'
  | 'ask_ai'
  | 'classn_other'
  | 'general'

const strip = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase()

const RULES: [Intent, RegExp][] = [
  ['unlink', /^ยกเลิกการเชื่อมต่อ(บัญชี)?$/],
  ['ask_ai', /^(ถาม)?ai$|^ถามเอไอ$|^ถามai$/],
  ['help', /^(ช่วยเหลือ|help|วิธีใช้|ใช้ยังไง)$/],
  ['menu', /^(เมนู|menu|สวัสดี(ครับ|ค่ะ|คะ|จ้า)?|หวัดดี|hi|hello|เริ่ม|start)$/],
  ['exam_scores', /(คะแนนสอบ|ผลสอบ|ผลการสอบ|สอบได้กี่)/],
  ['scores', /(คะแนน|เกรด|score)/],
  ['due', /(กำหนดส่ง|ส่งเมื่อไร|ส่งวันไหน|deadline|ใกล้ถึงกำหนด)/],
  ['status', /(สถานะงาน|งานทั้งหมด|ส่งงานแล้ว|รอตรวจ|ตรวจแล้ว)/],
  ['pending', /(งานค้าง|ค้างงาน|ยังไม่(ได้)?ส่ง|งานที่ต้องส่ง|การบ้าน)/],
  ['announcements', /(ประกาศ|ข่าวสาร|ข่าว)/],
]

/** Words that mean "this is about my ClassN data": such text never goes to the AI. */
const CLASSN_TOPIC = /(คะแนน|เกรด|งาน|การบ้าน|ส่ง|สอบ|ประกาศ|เช็คชื่อ|เช็กชื่อ|ขาดเรียน|เข้าเรียน|มาเรียน|รหัสนักเรียน|classn)/

export function detectIntent(text: string): Intent {
  const t = strip(text)
  if (!t) return 'menu'
  for (const [intent, re] of RULES) if (re.test(t)) return intent
  return CLASSN_TOPIC.test(t) ? 'classn_other' : 'general'
}

/** A message from a not-yet-linked user that could be a student code (digits/letters, no Thai). */
export function looksLikeStudentCode(text: string): boolean {
  return /^[A-Za-z0-9-]{1,32}$/.test(text.replace(/\s+/g, ''))
}
