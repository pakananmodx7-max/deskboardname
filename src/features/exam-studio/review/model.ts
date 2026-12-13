/**
 * Smart Exam Studio — reviewing scan results (Phase 11.6): names, counts, filters and the
 * per-question view. Pure functions: nothing here decides a score. The server (migration 0052)
 * marks the sheet; this module only shows what it decided and why a sheet still needs a person.
 */
import { CHOICE_LETTERS, type ChoiceStyle } from '../model'

export type ReviewState = 'pending' | 'confirmed' | 'set_aside'
export type Issue =
  | 'unreadable' | 'identity' | 'reread' | 'set' | 'no_key' | 'incompatible' | 'answers' | 'missing' | 'student' | 'duplicate'
  | 'multipage' | 'quality' | 'key_outdated'

/** issues a teacher may accept with a stated reason; every other issue has to be resolved first */
export const SOFT_ISSUES: Issue[] = ['quality', 'key_outdated']
export const isBlocking = (i: string) => !SOFT_ISSUES.includes(i as Issue)

export const ISSUE_LABEL: Record<Issue, string> = {
  unreadable: 'อ่านกระดาษใบนี้ไม่ได้',
  identity: 'อ่าน QR ไม่ได้ ยังไม่รู้ว่าเป็นกระดาษของใคร',
  reread: 'ระบุตัวแล้ว รออ่านคำตอบจากภาพอีกครั้ง',
  set: 'ยังไม่รู้ชุดข้อสอบ',
  no_key: 'ยังไม่มีเฉลยที่ใช้ตรวจ',
  incompatible: 'เฉลยไม่เข้ากับกระดาษใบนี้',
  answers: 'มีข้อที่ต้องตัดสินจากภาพ',
  missing: 'คำตอบไม่ครบทุกข้อ',
  student: 'ยังไม่ได้ระบุนักเรียน',
  duplicate: 'นักเรียนคนนี้มีผลสแกนมากกว่าหนึ่งใบ',
  // migration 0053: a page of a multi-page sheet holds only part of the questions
  multipage: 'กระดาษคำตอบหลายหน้า ระบบยังรวมคะแนนข้ามหน้าไม่ได้ จึงยืนยันผลนี้ไม่ได้',
  quality: 'ภาพมืด สว่างจ้า หรือเบลอ',
  key_outdated: 'ตรวจด้วยเฉลยเวอร์ชันเก่ากว่าที่ใช้อยู่',
}
export const issueLabel = (i: string) => ISSUE_LABEL[i as Issue] ?? i

/** corrected values that are not a choice */
export const BLANK = 0
export const VOID_FULL = -3
export const VOID_DROP = -4

export const lettersFor = (style: ChoiceStyle, count: number) => CHOICE_LETTERS[style].slice(0, count)

/** a mark (machine or teacher) in the teacher's words */
export function markLabel(value: number | null | undefined, letters: string[]): string {
  if (value === null || value === undefined) return '–'
  if (value >= 1) return letters[value - 1] ?? String(value)
  if (value === BLANK) return 'เว้นว่าง'
  if (value === -1) return 'ฝนมากกว่าหนึ่งวง'
  if (value === -2) return 'ไม่ชัด'
  if (value === VOID_FULL) return 'ให้คะแนนเต็มข้อนี้'
  if (value === VOID_DROP) return 'ไม่นับข้อนี้'
  return String(value)
}

export type Outcome = 'correct' | 'wrong' | 'blank' | 'open' | 'missing' | 'cancelled' | 'void_full' | 'void_drop'
/** one question as the server marked it (reviewed_detail.questions) */
export interface MarkedQuestion { q: number; read: number | null; corrected: number | null; key: number | null; outcome: Outcome }
/** one question as the reader measured it (raw.questions) */
export interface RawQuestion { q: number; fill: number[]; cls: string; detected: number | null; conf: number; level: string; region: [number, number, number, number]; /** printed bubbles of this row off the template (geometry gate) */ geo?: { mm: number | null; off: boolean } }

export type QuestionStatus = 'correct' | 'incorrect' | 'blank' | 'multiple' | 'partial' | 'ambiguous' | 'unreadable' | 'corrected' | 'cancelled' | 'read'
export const QUESTION_STATUS_LABEL: Record<QuestionStatus, string> = {
  correct: 'ถูก', incorrect: 'ผิด', blank: 'เว้นว่าง', multiple: 'ฝนหลายวง', partial: 'ฝนไม่เต็มวง', ambiguous: 'ไม่ชัดเจน',
  unreadable: 'อ่านไม่ได้', corrected: 'ครูแก้ไขแล้ว', cancelled: 'ข้อยกเลิก', read: 'อ่านได้ (ยังไม่มีเฉลย)',
}

export interface QuestionRow {
  q: number
  /** what the machine handed to the key: 1–5, 0 blank, -1 several marks, -2 unclear, null = not on this page */
  read: number | null
  cls: string | null
  detected: number | null
  conf: number | null
  fill: number[]
  region: [number, number, number, number] | null
  corrected: number | null
  key: number | null
  outcome: Outcome | null
  status: QuestionStatus
  /** still waiting for the teacher */
  open: boolean
}

/** the reading of a question that is still open, in the words of the specification */
function openStatus(cls: string | null, read: number | null): QuestionStatus {
  if (cls === 'multiple' || read === -1) return 'multiple'
  if (cls === 'partial') return 'partial'
  if (cls === 'blank' || read === 0) return 'blank'
  return 'ambiguous'
}

/**
 * Per-question rows of a sheet. `marked` is the server's marking (present when a key applies);
 * without it the rows come from the reading alone and nothing is called right or wrong.
 */
export function questionRows(raw: RawQuestion[], answers: Record<string, number>, corrected: Record<string, number> | null, marked: MarkedQuestion[] | null): QuestionRow[] {
  const byRaw = new Map(raw.map((r) => [r.q, r]))
  const numbers = marked ? marked.map((m) => m.q) : [...new Set([...raw.map((r) => r.q), ...Object.keys(answers).map(Number)])].sort((a, b) => a - b)
  const byMarked = new Map((marked ?? []).map((m) => [m.q, m]))
  return numbers.map((q): QuestionRow => {
    const r = byRaw.get(q) ?? null
    const m = byMarked.get(q) ?? null
    const read = answers[String(q)] ?? null
    const fix = corrected?.[String(q)] ?? null
    const outcome = m?.outcome ?? null
    const undecided = fix === null && (read === null ? false : read < 0)
    const open = outcome ? outcome === 'open' : undecided
    let status: QuestionStatus
    if (outcome === 'cancelled') status = 'cancelled'
    else if (fix !== null) status = 'corrected'
    else if (outcome === 'missing' || read === null) status = 'unreadable'
    else if (open) status = openStatus(r?.cls ?? null, read)
    else if (outcome === 'correct') status = 'correct'
    else if (outcome === 'wrong') status = 'incorrect'
    else if (outcome === 'blank' || read === 0) status = 'blank'
    // without a key nothing is right or wrong: a clear answer is shown as read
    else status = 'read'
    return { q, read, cls: r?.cls ?? null, detected: r?.detected ?? null, conf: r?.conf ?? null, fill: r?.fill ?? [], region: r?.region ?? null, corrected: fix, key: m?.key ?? null, outcome, status, open }
  })
}

export interface ReviewRow {
  id: string; batchId: string; sourceName: string; sourcePage: number; imagePath: string | null; imageRemoved: boolean
  status: 'read' | 'needs_review' | 'unreadable'; problem: string | null
  reviewState: ReviewState; issues: string[]; openCount: number
  studentId: string | null; studentName: string | null; studentNumber: number | null; studentCode: string | null
  classroomId: string | null; classroomName: string | null
  setLabel: string | null; sheetCode: string | null; manualIdentity: boolean
  preliminaryScore: number | null; reviewedScore: number | null; sectionMax: number | null
  corrections: number; rereadOf: string | null; setAsideReason: string | null; createdAt: string
  /** the geometry gate's verdict stored with the reading ('ok' | 'review' | 'retake'), null for readings made before the gate */
  geometryVerdict?: string | null
}

export type ListState = 'all' | 'todo' | 'clean' | 'confirmed' | 'set_aside'
export type QueueMode = 'all' | 'answers' | 'qr' | 'duplicate'
export const QR_PROBLEMS = ['no_qr', 'bad_qr', 'unknown_sheet', 'sheet_void']

export const needsWork = (r: ReviewRow) => r.reviewState === 'pending' && r.issues.length > 0
export const isClean = (r: ReviewRow) => r.reviewState === 'pending' && r.issues.length === 0

export interface ReviewSummary {
  total: number; read: number; todo: number; qr: number; duplicates: number; unreadable: number
  scored: number; average: number | null; confirmed: number; setAside: number; clean: number; reviewed: number
  openQuestions: number; noSheet: number; keyOutdated: number
}

export function summariseReview(rows: ReviewRow[]): ReviewSummary {
  const live = rows.filter((r) => r.reviewState !== 'set_aside')
  const scores = live.flatMap((r) => (r.reviewedScore === null ? [] : [r.reviewedScore]))
  const confirmed = rows.filter((r) => r.reviewState === 'confirmed').length
  const setAside = rows.length - live.length
  return {
    total: rows.length,
    read: rows.filter((r) => r.status === 'read').length,
    todo: rows.filter(needsWork).length,
    qr: rows.filter((r) => r.problem !== null && QR_PROBLEMS.includes(r.problem)).length,
    duplicates: live.filter((r) => r.issues.includes('duplicate')).length,
    unreadable: rows.filter((r) => r.status === 'unreadable').length,
    scored: scores.length,
    average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : null,
    confirmed, setAside, clean: rows.filter(isClean).length, reviewed: confirmed + setAside,
    openQuestions: live.reduce((n, r) => n + r.openCount, 0),
    noSheet: rows.filter((r) => r.problem === 'no_sheet' && r.reviewState === 'pending').length,
    keyOutdated: rows.filter((r) => r.reviewState === 'pending' && r.issues.includes('key_outdated')).length,
  }
}

export interface ReviewFilter { state: ListState; classroomId: string; set: string; text: string; minProblems: number }
export const NO_FILTER: ReviewFilter = { state: 'all', classroomId: '', set: '', text: '', minProblems: 0 }

export function filterReview(rows: ReviewRow[], f: ReviewFilter): ReviewRow[] {
  const text = f.text.trim().toLocaleLowerCase('th')
  return rows.filter((r) => {
    if (f.state === 'todo' && !needsWork(r)) return false
    if (f.state === 'clean' && !isClean(r)) return false
    if (f.state === 'confirmed' && r.reviewState !== 'confirmed') return false
    if (f.state === 'set_aside' && r.reviewState !== 'set_aside') return false
    if (f.classroomId && r.classroomId !== f.classroomId) return false
    if (f.set && (r.setLabel ?? '') !== f.set) return false
    if (f.minProblems > 0 && r.openCount < f.minProblems) return false
    if (text) {
      const hay = `${r.studentName ?? ''} ${r.studentCode ?? ''} ${r.studentNumber ?? ''} ${r.sourceName}`.toLocaleLowerCase('th')
      if (!hay.includes(text)) return false
    }
    return true
  })
}

/** the sheets a review pass walks through, in a steady order (room, seat number, then scan time) */
export function queueOf(rows: ReviewRow[], mode: QueueMode): ReviewRow[] {
  const pick = rows.filter((r) => {
    if (r.reviewState === 'set_aside') return false
    if (mode === 'answers') return r.reviewState === 'pending' && r.openCount > 0
    if (mode === 'qr') return r.reviewState === 'pending' && r.problem !== null && QR_PROBLEMS.includes(r.problem)
    if (mode === 'duplicate') return r.issues.includes('duplicate')
    return true
  })
  return [...pick].sort((a, b) => (a.classroomName ?? '￿').localeCompare(b.classroomName ?? '￿', 'th')
    || (a.studentNumber ?? 1e9) - (b.studentNumber ?? 1e9) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export const neighbours = (queue: ReviewRow[], id: string) => {
  const i = queue.findIndex((r) => r.id === id)
  return { index: i, previous: i > 0 ? queue[i - 1] : null, next: i >= 0 && i < queue.length - 1 ? queue[i + 1] : null }
}

export function stateLabel(r: Pick<ReviewRow, 'reviewState' | 'issues'>): { label: string; tone: 'secondary' | 'warning' | 'muted' | 'primary' | 'error' } {
  if (r.reviewState === 'set_aside') return { label: 'ไม่ใช้ผลนี้', tone: 'muted' }
  if (r.reviewState === 'confirmed') return { label: 'ยืนยันแล้ว', tone: 'secondary' }
  if (r.issues.length === 0) return { label: 'อ่านครบ รอยืนยัน', tone: 'primary' }
  return r.issues.some(isBlocking) ? { label: 'ต้องตรวจทาน', tone: 'warning' } : { label: 'มีข้อสังเกต', tone: 'warning' }
}

/** ready-made reasons, so a correction takes one tap; the teacher can always type another */
export const ANSWER_REASONS = ['ดูจากภาพแล้วตั้งใจตอบข้อนี้', 'รอยลบไม่สะอาด', 'ฝนไม่เต็มวง', 'ฝนสองวงจริง ถือว่าไม่ตอบ', 'เครื่องอ่านผิด']
export const SET_ASIDE_REASONS = ['สแกนซ้ำ', 'ไม่ใช่กระดาษคำตอบ', 'ภาพใช้ไม่ได้ จะสแกนใหม่', 'กระดาษของรายการสอบอื่น']
export const DUPLICATE_REASONS = ['สแกนซ้ำ ใช้ใบที่ชัดกว่า', 'สแกนซ้ำ ใช้ใบที่สแกนล่าสุด', 'นักเรียนทำใหม่ ใช้ใบล่าสุด']

/** the staged changes that differ from what is stored, as the server expects them */
export function changedCorrections(staged: Record<number, number | null>, rows: QuestionRow[]): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const row of rows) {
    if (!(row.q in staged)) continue
    const v = staged[row.q]
    if (v === row.corrected) continue
    // choosing the answer the machine read clearly is not a correction
    if (v !== null && row.corrected === null && row.read !== null && row.read >= 1 && v === row.read) continue
    out[String(row.q)] = v
  }
  return out
}

export const formatBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)

export const LOG_LABEL: Record<string, string> = {
  answer: 'แก้คำตอบ', identify: 'ระบุตัวนักเรียนด้วยมือ', set: 'เลือกชุดข้อสอบ', rekey: 'ตรวจใหม่ด้วยเฉลยเวอร์ชันล่าสุด', use: 'เลือกใช้ผลของกระดาษใบนี้',
  set_aside: 'ไม่ใช้ผลนี้', restore: 'นำผลกลับมาใช้', confirm: 'ยืนยันกระดาษ', reopen: 'เปิดตรวจทานใหม่', reread: 'อ่านคำตอบจากภาพอีกครั้ง', image_released: 'ปล่อยภาพให้ลบได้',
}

/** one line of the review history, in the teacher's words */
export function describeLog(e: { action: string; question: number | null; original: unknown; previous: unknown; value: unknown }, letters: string[]): string {
  const label = LOG_LABEL[e.action] ?? e.action
  if (e.action !== 'answer' || e.question === null) return label
  const machine = (e.original as { mark?: number | null } | null)?.mark
  const from = typeof e.previous === 'number' ? markLabel(e.previous, letters) : `${markLabel(machine ?? null, letters)} (เครื่องอ่าน)`
  const to = typeof e.value === 'number' ? markLabel(e.value, letters) : `${markLabel(machine ?? null, letters)} (คืนค่าเครื่อง)`
  return `${label}ข้อ ${e.question}: ${from} → ${to}`
}

/** how sure the reader was about a sheet: the mean, and the question it was least sure of */
export function confidenceOf(rows: QuestionRow[]): { mean: number; lowest: number; lowestQ: number } | null {
  const known = rows.filter((r) => r.conf !== null)
  if (!known.length) return null
  const low = known.reduce((a, b) => (b.conf! < a.conf! ? b : a))
  return { mean: known.reduce((n, r) => n + r.conf!, 0) / known.length, lowest: low.conf!, lowestQ: low.q }
}

/** what is drawn over the sheet picture in the review workspace */
export interface ViewerLayers { answers: boolean; bubbles: boolean; marks: boolean; qr: boolean }
export const DEFAULT_LAYERS: ViewerLayers = { answers: true, bubbles: false, marks: false, qr: false }
