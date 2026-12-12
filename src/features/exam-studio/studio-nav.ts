import {
  BarChart3, ClipboardCheck, FilePlus2, FileSpreadsheet, History, KeyRound, LayoutDashboard, LayoutTemplate, ListChecks, Megaphone, PenLine, ScanLine, SearchCheck,
  type LucideIcon,
} from 'lucide-react'

/**
 * The thirteen entries of Smart Exam Studio. `ready: false` marks a tool that belongs to a later
 * phase: it is listed so teachers see the whole workflow, and its page says plainly that it is not
 * available yet — nothing pretends to work.
 */
export interface StudioNavItem { key: string; label: string; to: string; icon: LucideIcon; ready: boolean; phase: string; summary: string }

export const STUDIO_BASE = '/teacher/exams'

export const studioNav: StudioNavItem[] = [
  { key: 'overview', label: 'ภาพรวม', to: STUDIO_BASE, icon: LayoutDashboard, ready: true, phase: '11.1', summary: 'สรุปรายการสอบและขั้นตอนการทำงาน' },
  { key: 'list', label: 'รายการสอบ', to: `${STUDIO_BASE}/list`, icon: ListChecks, ready: true, phase: '11.1', summary: 'รายการสอบทั้งหมดของคุณครู' },
  { key: 'new', label: 'สร้างรายการสอบ', to: `${STUDIO_BASE}/new`, icon: FilePlus2, ready: true, phase: '11.1', summary: 'กำหนดรายวิชา ห้องเรียน จำนวนข้อ และคะแนน' },
  { key: 'sheets', label: 'ออกแบบกระดาษคำตอบ', to: `${STUDIO_BASE}/sheets`, icon: LayoutTemplate, ready: true, phase: '11.2', summary: 'กระดาษคำตอบปรนัยครึ่ง A4 (สองชุดต่อแผ่น) พร้อม QR รายบุคคล และพิมพ์เป็น PDF' },
  { key: 'key', label: 'กำหนดเฉลย', to: `${STUDIO_BASE}/key`, icon: KeyRound, ready: true, phase: '11.4', summary: 'กรอกหรือวางเฉลยได้โดยไม่ต้องกรอกโจทย์ รองรับหลายชุดข้อสอบ' },
  { key: 'scan', label: 'สแกนข้อสอบ', to: `${STUDIO_BASE}/scan`, icon: ScanLine, ready: true, phase: '11.5', summary: 'อ่านรอยฝนจากกล้องมือถือ รูปภาพ หรือ PDF' },
  { key: 'written', label: 'ตรวจข้อเขียน', to: `${STUDIO_BASE}/written`, icon: PenLine, ready: true, phase: '11.7', summary: 'ครูตรวจจากกระดาษจริง แล้วกรอกคะแนนข้อเขียนรายข้อในตาราง' },
  { key: 'review', label: 'ตรวจทานผล', to: `${STUDIO_BASE}/review`, icon: SearchCheck, ready: true, phase: '11.6', summary: 'ตรวจข้อที่อ่านไม่ชัดเทียบกับภาพกระดาษจริง แล้วยืนยันผล' },
  { key: 'scores', label: 'จัดการคะแนน', to: `${STUDIO_BASE}/scores`, icon: FileSpreadsheet, ready: true, phase: '11.8', summary: 'รวมคะแนนปรนัยที่ยืนยันแล้วกับคะแนนข้อเขียนให้ครูตรวจและยืนยัน แล้วบันทึกลงสมุดคะแนนของแต่ละห้อง (ยังไม่เผยแพร่)' },
  { key: 'publication', label: 'เผยแพร่คะแนนสอบ', to: `${STUDIO_BASE}/publication`, icon: Megaphone, ready: true, phase: '11.10', summary: 'ครูเลือกเองว่าจะเปิดเผยคะแนนรายการใดให้นักเรียนเห็นเมื่อใด ถอนหรือเผยแพร่เวอร์ชันใหม่ได้' },
  { key: 'analytics', label: 'วิเคราะห์ผลสอบ', to: `${STUDIO_BASE}/analytics`, icon: BarChart3, ready: true, phase: '11.11', summary: 'ค่าเฉลี่ย S.D. การกระจายคะแนน แยกห้อง ค่าความยาก อำนาจจำแนก ตัวลวง และความเชื่อมั่นของข้อสอบ' },
  { key: 'templates', label: 'คลังแม่แบบ', to: `${STUDIO_BASE}/templates`, icon: ClipboardCheck, ready: true, phase: '11.2', summary: 'แม่แบบกระดาษคำตอบที่บันทึกไว้ใช้ซ้ำ' },
  { key: 'history', label: 'ประวัติการตรวจ', to: `${STUDIO_BASE}/history`, icon: History, ready: true, phase: '11.6', summary: 'บันทึกว่าใครแก้ไขหรือยืนยันผลสแกนอะไร เมื่อใด ด้วยเหตุผลใด' },
]

/**
 * The thirteen entries in four groups that follow the workflow (prepare → mark → scores → analyse).
 * Grouping only changes how the menu is laid out: the entries, their order and their links stay
 * exactly as in `studioNav`.
 */
export interface StudioNavGroup { key: string; label: string; items: StudioNavItem[] }
const GROUPS: { key: string; label: string; keys: string[] }[] = [
  { key: 'prepare', label: 'เตรียมข้อสอบ', keys: ['overview', 'list', 'new', 'sheets', 'key'] },
  { key: 'mark', label: 'ตรวจ', keys: ['scan', 'written', 'review'] },
  { key: 'scores', label: 'คะแนน', keys: ['scores', 'publication'] },
  { key: 'analyse', label: 'วิเคราะห์และคลัง', keys: ['analytics', 'templates', 'history'] },
]
export const studioNavGroups: StudioNavGroup[] = GROUPS.map((g) => ({
  key: g.key, label: g.label, items: g.keys.map((k) => studioNav.find((i) => i.key === k)).filter((i): i is StudioNavItem => i !== undefined),
}))

export const PENDING_KEYS = studioNav.filter((i) => !i.ready).map((i) => i.key)

/** which entry a path belongs to (the edit page counts as รายการสอบ) */
export function activeStudioKey(pathname: string): string {
  const rest = pathname.replace(/\/+$/, '').slice(STUDIO_BASE.length).replace(/^\//, '')
  if (rest === '') return 'overview'
  const first = rest.split('/')[0]
  // the written-document designer is the second kind of paper under ออกแบบกระดาษคำตอบ
  if (first === 'paper') return 'sheets'
  // reviewing a scan batch lives under the scanner's path but is the ตรวจทานผล tool
  if (first === 'scan' && /^scan\/[^/]+\/review$/.test(rest)) return 'review'
  // the score centre of one exam: <examId>/scores, and saving it to the gradebook: <examId>/gradebook
  if (/^[^/]+\/(scores|gradebook)$/.test(rest)) return 'scores'
  // publishing one exam's scores (and its history) is the เผยแพร่คะแนนสอบ tool
  if (/^[^/]+\/publication(\/history)?$/.test(rest)) return 'publication'
  // the analysis of one exam
  if (/^[^/]+\/analytics$/.test(rest)) return 'analytics'
  if (studioNav.some((i) => i.key === first)) return first
  return 'list'
}
