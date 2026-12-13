/**
 * Quick Review — the uncertain answers of a scan batch, one sheet and one question at a time,
 * inside the scan page. Pure functions: which sheets belong in which workflow, the order they are
 * walked, and the batch summary. Nothing here decides an answer or a score: every choice is the
 * teacher's, saved through the existing correction function (migration 0052), which checks it,
 * keeps the machine's reading untouched, recomputes the score on the server and logs who did what.
 */
import { isBlocking, QR_PROBLEMS, type QuestionRow, type ReviewRow } from './model'

/** where a scan result goes after a batch is read */
export type QuickCategory =
  | 'auto_read' // every question decided by rule: never shown again
  | 'answer_uncertain' // QR and geometry fine, some questions need the teacher: the only kind Quick Review shows
  | 'geometry_failed' // the sheet's position or bubbles are off: photograph again, never choose answers from it
  | 'qr_unresolved' // whose sheet it is is not known: the existing identify step
  | 'duplicate_scan' // the same sheet or student scanned more than once: the existing duplicate step
  | 'unreadable' // nothing could be read
  | 'other' // something else blocks it (no key, set unknown, missing pages): the review page
  | 'done' // confirmed or set aside earlier: not part of this pass

export const CATEGORY_LABEL: Record<QuickCategory, string> = {
  auto_read: 'อ่านอัตโนมัติสำเร็จ',
  answer_uncertain: 'มีข้อที่ต้องตรวจ',
  geometry_failed: 'ต้องถ่ายใหม่',
  qr_unresolved: 'QR ไม่ผ่าน',
  duplicate_scan: 'กระดาษซ้ำ',
  unreadable: 'อ่านไม่ได้',
  other: 'ปัญหาอื่น',
  done: 'ยืนยันหรือไม่ใช้แล้ว',
}

const GEOMETRY_PROBLEMS = ['frame', 'page', 'low_resolution']
const QR_ISSUES = ['identity', 'reread', 'student']
/** issues that do not stop a sheet from being reviewed question by question */
const ANSWER_ONLY = ['answers']

export function categoryOf(r: Pick<ReviewRow, 'status' | 'problem' | 'reviewState' | 'issues' | 'openCount'> & { geometryVerdict?: string | null }): QuickCategory {
  if (r.reviewState !== 'pending') return 'done'
  // the printed bubbles are not where the template puts them (whole sheet, or some rows): no answer may be chosen from this picture
  if ((r.problem !== null && GEOMETRY_PROBLEMS.includes(r.problem)) || r.geometryVerdict === 'retake' || r.geometryVerdict === 'review') return 'geometry_failed'
  if ((r.problem !== null && QR_PROBLEMS.includes(r.problem)) || r.issues.some((i) => QR_ISSUES.includes(i))) return 'qr_unresolved'
  if (r.status === 'unreadable') return 'unreadable'
  if (r.problem === 'duplicate' || r.issues.includes('duplicate')) return 'duplicate_scan'
  const blocking = r.issues.filter(isBlocking)
  if (r.openCount > 0 && blocking.every((i) => ANSWER_ONLY.includes(i))) return 'answer_uncertain'
  if (blocking.length > 0) return 'other'
  return 'auto_read'
}

/** the sheets Quick Review walks, in the order they were scanned */
export function quickQueue<T extends ReviewRow & { geometryVerdict?: string | null }>(rows: T[]): T[] {
  return rows.filter((r) => categoryOf(r) === 'answer_uncertain').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.sourceName.localeCompare(b.sourceName) || a.sourcePage - b.sourcePage || a.id.localeCompare(b.id))
}

/**
 * The questions of one sheet that Quick Review asks about: those still open, in question order.
 * A question whose printed bubbles were off the template is never offered (the sheet would not be
 * in the queue then, but a re-read could carry such a row): the review page handles it.
 */
export function uncertainQuestions(rows: QuestionRow[], geoOff: Set<number>): number[] {
  return rows.filter((r) => r.open && r.region !== null && !geoOff.has(r.q)).map((r) => r.q).sort((a, b) => a - b)
}

/** one stop of the walk: a sheet and one of its questions */
export interface Stop { sheet: number; q: number }

/** the walk over every sheet's questions, in order; sheets whose questions are not known yet stand in as one stop (q = -1) */
export function stopsOf(questions: (number[] | null)[]): Stop[] {
  return questions.flatMap((qs, sheet) => (qs === null ? [{ sheet, q: -1 }] : qs.map((q) => ({ sheet, q }))))
}

const key = (s: Stop) => `${s.sheet}:${s.q}`

/**
 * Where to go after the current stop is saved or skipped: the next stop that is neither decided
 * nor skipped. With `includeSkipped` the skipped ones come back (the "return to skipped" pass).
 * Returns null when nothing is left.
 */
export function nextOpen(stops: Stop[], from: Stop | null, decided: Set<string>, skipped: Set<string>, includeSkipped = false): Stop | null {
  const start = from ? stops.findIndex((s) => key(s) === key(from)) : -1
  const free = (s: Stop) => !decided.has(key(s)) && (includeSkipped || !skipped.has(key(s)))
  for (let i = start + 1; i < stops.length; i++) if (free(stops[i])) return stops[i]
  // wrap around: something earlier may have been skipped past
  for (let i = 0; i <= start && i < stops.length; i++) if (free(stops[i]) && i !== start) return stops[i]
  return null
}

export const stopKey = key

/** position inside the current sheet: question x of y */
export function positionInSheet(stops: Stop[], at: Stop): { index: number; count: number } {
  const mine = stops.filter((s) => s.sheet === at.sheet)
  return { index: mine.findIndex((s) => s.q === at.q) + 1, count: mine.length }
}

/** the reasons a teacher picks from; the server needs at least 3 characters */
export const QUICK_REASONS = ['ตรวจจากภาพต้นฉบับ', 'รอยฝนจาง', 'มีการลบหรือแก้คำตอบ', 'ตรวจสอบจากภาพขยาย'] as const
export const OTHER_REASON = 'อื่น ๆ'
export const UNDO_REASON = 'ยกเลิกการแก้ไขล่าสุด (Undo)'

/** why the reader did not decide this question, in the teacher's words */
export function whyUncertain(row: Pick<QuestionRow, 'cls' | 'read'>): string {
  if (row.cls === 'multiple' || row.read === -1) return 'พบรอยฝนมากกว่าหนึ่งวง'
  if (row.cls === 'partial') return 'รอยฝนไม่เต็มวงหรือจาง'
  if (row.cls === 'blank' || row.read === 0) return 'ไม่แน่ใจว่าเว้นว่างจริง (มีรอยจาง ๆ)'
  return 'ค่าความเข้มของวงใกล้เกณฑ์ ระบบไม่ตัดสินเอง'
}

export interface BatchSummary {
  total: number; autoRead: number; reviewedByHand: number; stillOpen: number; retake: number; qr: number; duplicate: number; unreadable: number; other: number; done: number
  /** the review is complete for every sheet Quick Review can handle */
  reviewComplete: boolean
}

/**
 * The batch at the end of a pass. `reviewed` = the sheets that were in the queue when the pass
 * started: those now without open questions count as reviewed by hand.
 */
export function batchSummary(rows: (ReviewRow & { geometryVerdict?: string | null })[], reviewed: Set<string>): BatchSummary {
  const out: BatchSummary = { total: rows.length, autoRead: 0, reviewedByHand: 0, stillOpen: 0, retake: 0, qr: 0, duplicate: 0, unreadable: 0, other: 0, done: 0, reviewComplete: true }
  for (const r of rows) {
    const c = categoryOf(r)
    if (c === 'answer_uncertain') { out.stillOpen++; continue }
    if (reviewed.has(r.id) && (c === 'auto_read' || c === 'done')) { out.reviewedByHand++; continue }
    if (c === 'auto_read') out.autoRead++
    else if (c === 'geometry_failed') out.retake++
    else if (c === 'qr_unresolved') out.qr++
    else if (c === 'duplicate_scan') out.duplicate++
    else if (c === 'unreadable') out.unreadable++
    else if (c === 'other') out.other++
    else out.done++
  }
  out.reviewComplete = out.stillOpen === 0
  return out
}

/** how many results of a batch went to each workflow, and how many questions wait for the teacher */
export function countsOf(rows: ReviewRow[]): Record<QuickCategory, number> & { questions: number } {
  const out = { auto_read: 0, answer_uncertain: 0, geometry_failed: 0, qr_unresolved: 0, duplicate_scan: 0, unreadable: 0, other: 0, done: 0, questions: 0 }
  for (const r of rows) { const c = categoryOf(r); out[c]++; if (c === 'answer_uncertain') out.questions += r.openCount }
  return out
}
