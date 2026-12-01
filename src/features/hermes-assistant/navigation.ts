import type { UiAction, UiTarget } from './ui-actions'

/**
 * "เปิดคำสั่งวันพ่อ" · "เปิดแผนการสอนล่าสุด" · "พาไปหน้าทะเบียนบุคลากร" — understood here, by program
 * logic, and answered with a UI Action: no job, no model call, no token. Documents are looked up among
 * the teacher's own (the list the Studio itself reads, under Row Level Security). One match opens at
 * once; several are offered as buttons; none is said plainly. Anything this does not recognise goes to
 * เมนเนม as before.
 */

export type NavigationIntent =
  | { kind: 'page'; target: UiTarget }
  | { kind: 'document'; category: string | null; words: string[]; latest: boolean }
  | { kind: 'current' }

const OPEN = /^(?:ช่วย)?(?:พา(?:ฉัน|ผม|ครู)?ไป(?:ที่|ยัง)?|ไป(?:ที่|ยัง)|เปิด(?:ดู)?)\s*/
const PAGES: [RegExp, UiTarget][] = [
  [/^(?:หน้า)?ทะเบียนบุคลากร$/, 'staff_directory'],
  [/^(?:หน้า)?(?:ระบบเอกสาร|คลังเอกสาร|document studio|studio)$/i, 'documents'],
  [/^(?:หน้า)?(?:หลัก|แรก|ภาพรวม|แดชบอร์ด|dashboard)$/i, 'dashboard'],
  [/^(?:หน้า)?รายวิชา$/, 'subjects'],
  [/^(?:หน้า)?(?:นักเรียน|รายชื่อนักเรียน)$/, 'students'],
  [/^(?:หน้า)?รายงาน$/, 'reports'],
  [/^(?:หน้า)?ปฏิทิน$/, 'calendar'],
  [/^(?:หน้า)?(?:งานของฉัน|รายการงาน)$/, 'tasks'],
  [/^(?:หน้า)?พื้นที่ทำงาน$/, 'workspace'],
  [/^(?:หน้า)?ตั้งค่า$/, 'settings'],
]
const CATEGORIES: [RegExp, string][] = [
  [/คำสั่ง(?:แต่งตั้ง(?:คณะ)?(?:กรรมการ)?)?/, 'official_order'],
  [/บันทึกข้อความ/, 'memo'],
  [/หนังสือ(?:ราชการ|เชิญ)?/, 'official_letter'],
  [/(?:ข้อสอบ|แบบทดสอบ)/, 'exam'],
  [/แผน(?:การสอน|การจัดการเรียนรู้)/, 'lesson_plan'],
]
const FILLER = /(?:เอกสาร|ฉบับร่าง|ฉบับ|ไฟล์|เรื่อง|ของ|ที่|ให้|หน่อย|ด้วย|ครับ|ค่ะ|คะ|นะ|ที|อัน)/g

export function matchNavigation(prompt: string, hasOpenDocument: boolean): NavigationIntent | null {
  const text = prompt.replace(/\s+/g, ' ').trim()
  // an address is never navigation of this app; long text is a request for เมนเนม
  if (!text || text.length > 60 || /https?:|www\.|\/\/|[<>{}]/i.test(text) || !OPEN.test(text)) return null
  const rest = text.replace(OPEN, '').replace(/(?:ให้)?(?:หน่อย|ด้วย|ที)?(?:ครับ|ค่ะ|คะ|นะ)*$/, '').trim()
  if (!rest) return null
  for (const [pattern, target] of PAGES) if (pattern.test(rest)) return { kind: 'page', target }
  if (/^เอกสาร(?:นี้|ที่เปิดอยู่)$/.test(rest)) return hasOpenDocument ? { kind: 'current' } : { kind: 'document', category: null, words: [], latest: true }
  let remaining = rest
  let category: string | null = null
  for (const [pattern, key] of CATEGORIES) {
    if (pattern.test(remaining)) {
      category = key
      remaining = remaining.replace(pattern, ' ')
      break
    }
  }
  const mentionsDocument = /เอกสาร|ฉบับร่าง/.test(rest)
  if (!category && !mentionsDocument) return null
  const latest = /ล่าสุด|อันล่าสุด|ฉบับล่าสุด/.test(remaining)
  const words = remaining.replace(/ล่าสุด/g, ' ').replace(FILLER, ' ').split(/\s+/).map((w) => w.trim()).filter((w) => w.length >= 2)
  return { kind: 'document', category, words, latest }
}

export interface DocumentRow { id: string; title: string; categoryKey: string; status: string; updatedAt: string }
export interface NavigationAnswer {
  text: string
  actions: UiAction[]
  /** the actions are a suggestion (a button), not what the teacher asked for: never opened by themselves */
  offerOnly?: boolean
}

const STATUS: Record<string, string> = { draft: 'ฉบับร่าง', final: 'ฉบับจริง', cancelled: 'ยกเลิก' }
const squeeze = (s: string) => s.replace(/\s+/g, '').toLowerCase()

/** The answer for an intent, from the teacher's own documents (newest first). Pure: no network here. */
export function answerNavigation(intent: NavigationIntent, documents: DocumentRow[]): NavigationAnswer {
  if (intent.kind === 'page') return { text: 'เปิดให้แล้วครับ', actions: [{ type: 'open', target: intent.target }] }
  if (intent.kind === 'current') return { text: 'เอกสารนี้เปิดอยู่แล้วครับ บอกได้เลยว่าจะให้ทำอะไรกับเอกสารนี้', actions: [] }
  const sorted = [...documents].filter((d) => d.status !== 'cancelled').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const matches = sorted.filter((d) => (!intent.category || d.categoryKey === intent.category) && intent.words.every((w) => squeeze(d.title).includes(squeeze(w))))
  const open = (d: DocumentRow): UiAction => ({ type: 'open', target: 'document', documentId: d.id, label: `${d.title} (${STATUS[d.status] ?? d.status})` })
  if (matches.length === 0) return { text: sorted.length === 0 ? 'ยังไม่มีเอกสารในระบบครับ บอกได้เลยว่าอยากให้จัดทำเอกสารอะไร' : 'ไม่พบเอกสารที่ตรงกับที่บอกครับ ลองบอกชื่อเรื่องอีกนิด หรือเปิดคลังเอกสารเพื่อเลือกเอง', actions: sorted.length ? [{ type: 'open', target: 'documents', label: 'เปิดคลังเอกสาร' }] : [], offerOnly: true }
  if (matches.length === 1 || intent.latest) return { text: `เปิด “${matches[0].title}” ให้แล้วครับ`, actions: [open(matches[0])] }
  const shown = matches.slice(0, 6)
  return { text: `พบ ${matches.length} ฉบับที่ตรงกันครับ เลือกฉบับที่ต้องการได้เลย${matches.length > shown.length ? ` (แสดง ${shown.length} ฉบับล่าสุด)` : ''}`, actions: shown.map(open) }
}
