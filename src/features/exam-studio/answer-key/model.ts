/**
 * Smart Exam Studio (Phase 11.4) — the answer key of the objective part: the draft a teacher types,
 * the checks before it is published, reading a pasted run of answers, what changed since the
 * published version, and the marking rule itself. No question text exists anywhere: a key is one
 * choice number per question. The same rules are enforced again in the database (migration 0050).
 */
import { CHOICE_LETTERS, formatScore, parseScore, sameScore, sumScores, type ChoiceStyle } from '../model'

export type ScoreMode = 'equal' | 'custom'
export type CancelPolicy = 'full_marks' | 'drop'
export type BlankRule = 'zero' | 'review'

export const CANCEL_POLICY_LABEL: Record<CancelPolicy, string> = {
  full_marks: 'ให้คะแนนเต็มข้อนั้นแก่นักเรียนทุกคน',
  drop: 'ตัดข้อนั้นออกจากคะแนนเต็มและคำนวณใหม่',
}
export const BLANK_RULE_LABEL: Record<BlankRule, string> = { zero: 'ไม่ได้คะแนนข้อนั้น', review: 'ส่งให้ครูตรวจทาน' }

/** what the key takes from the exam's configuration */
export interface KeyFacts {
  questionCount: number
  choiceCount: number
  choiceStyle: ChoiceStyle
  /** full marks of the objective part */
  sectionMax: number
  /** marks per question set on the exam, if the teacher set them there */
  defaultScores: number[] | null
}

export interface KeyDraft {
  /** one per question: 0 = not set, 1 = first choice */
  answers: number[]
  scoreMode: ScoreMode
  /** custom mode only: one per question, as typed */
  scores: string[] | null
  /** cancelled questions, 1-based, ascending */
  cancelled: number[]
  cancelPolicy: CancelPolicy | null
  blankRule: BlankRule
}

export const KEY_SCHEMA = 'classn-key/1'
/** how a paper set is named on screen ('' = the exam has one set) */
export const setName = (label: string) => (label ? `ชุด ${label}` : 'ชุดเดียว')

export const lettersOf = (f: Pick<KeyFacts, 'choiceCount' | 'choiceStyle'>) => CHOICE_LETTERS[f.choiceStyle].slice(0, f.choiceCount)
export const letterOf = (f: Pick<KeyFacts, 'choiceCount' | 'choiceStyle'>, choice: number | null) => (choice && choice >= 1 && choice <= f.choiceCount ? CHOICE_LETTERS[f.choiceStyle][choice - 1] : '')

export function emptyKeyDraft(f: KeyFacts): KeyDraft {
  return {
    answers: Array.from({ length: f.questionCount }, () => 0),
    scoreMode: f.defaultScores ? 'custom' : 'equal',
    scores: f.defaultScores ? f.defaultScores.map(formatScore) : null,
    cancelled: [], cancelPolicy: null, blankRule: 'zero',
  }
}

/** Marks of one question when every question carries the same (not rounded). */
export const equalScore = (f: KeyFacts) => f.sectionMax / f.questionCount

/** Stored or pasted JSON → a draft that fits the exam; anything it does not understand is dropped. */
export function normalizeKeyDraft(raw: unknown, f: KeyFacts): KeyDraft {
  const d = emptyKeyDraft(f)
  if (!raw || typeof raw !== 'object') return d
  const o = raw as Record<string, unknown>
  if (Array.isArray(o.answers)) d.answers = d.answers.map((_, i) => { const v = Number((o.answers as unknown[])[i]); return Number.isInteger(v) && v >= 1 && v <= f.choiceCount ? v : 0 })
  const mode = o.score_mode ?? o.scoreMode
  if (mode === 'custom' && Array.isArray(o.scores)) {
    d.scoreMode = 'custom'
    d.scores = Array.from({ length: f.questionCount }, (_, i) => { const v = (o.scores as unknown[])[i]; return v === null || v === undefined || v === '' ? '' : typeof v === 'number' ? formatScore(v) : String(v) })
  } else if (mode === 'equal') { d.scoreMode = 'equal'; d.scores = null }
  if (Array.isArray(o.cancelled)) d.cancelled = [...new Set((o.cancelled as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= f.questionCount))].sort((a, b) => a - b)
  const policy = o.cancel_policy ?? o.cancelPolicy
  d.cancelPolicy = policy === 'full_marks' || policy === 'drop' ? policy : null
  const blank = o.blank_rule ?? o.blankRule
  d.blankRule = blank === 'review' ? 'review' : 'zero'
  return d
}

/** The JSON save_exam_answer_key_draft() expects. A score not typed yet travels as null. */
export function toKeyPayload(d: KeyDraft) {
  return {
    schema: KEY_SCHEMA,
    answers: d.answers,
    score_mode: d.scoreMode,
    scores: d.scoreMode === 'custom' && d.scores ? d.scores.map((s) => parseScore(s)) : null,
    cancelled: d.cancelled,
    cancel_policy: d.cancelPolicy,
    blank_rule: d.blankRule,
  }
}
export const serializeKeyDraft = (d: KeyDraft) => JSON.stringify(toKeyPayload(d))

// ── editing ──────────────────────────────────────────────────────────────────────────────────────
export const setAnswer = (d: KeyDraft, q: number, choice: number): KeyDraft => (d.answers[q - 1] === choice ? d : { ...d, answers: d.answers.map((a, i) => (i === q - 1 ? choice : a)) })
export function toggleCancelled(d: KeyDraft, q: number): KeyDraft {
  const cancelled = d.cancelled.includes(q) ? d.cancelled.filter((c) => c !== q) : [...d.cancelled, q].sort((a, b) => a - b)
  return { ...d, cancelled, cancelPolicy: cancelled.length ? d.cancelPolicy : null }
}
export function setScoreMode(d: KeyDraft, mode: ScoreMode, f: KeyFacts): KeyDraft {
  if (mode === d.scoreMode) return d
  if (mode === 'equal') return { ...d, scoreMode: 'equal', scores: null }
  const each = equalScore(f)
  // start from equal marks when they are a clean two-decimal number; otherwise leave the boxes empty
  const clean = Math.abs(each * 100 - Math.round(each * 100)) < 1e-9
  return { ...d, scoreMode: 'custom', scores: Array.from({ length: f.questionCount }, () => (clean ? formatScore(each) : '')) }
}
export const setScore = (d: KeyDraft, q: number, text: string): KeyDraft => (d.scores ? { ...d, scores: d.scores.map((s, i) => (i === q - 1 ? text : s)) } : d)

// ── checks ───────────────────────────────────────────────────────────────────────────────────────
export interface KeyProblem { at: 'answers' | 'scores' | 'cancel' | 'exam'; message: string; questions?: number[] }
export interface KeyCheck {
  problems: KeyProblem[]
  warnings: KeyProblem[]
  setCount: number
  unset: number[]
  cancelledCount: number
  /** custom mode: sum of the marks typed; equal mode: the section's full marks */
  scoreTotal: number
}

const listQuestions = (qs: number[], limit = 12) => (qs.length <= limit ? qs.join(', ') : `${qs.slice(0, limit).join(', ')} … (รวม ${qs.length} ข้อ)`)

export function checkKey(d: KeyDraft, f: KeyFacts): KeyCheck {
  const problems: KeyProblem[] = []
  const warnings: KeyProblem[] = []
  if (d.answers.length !== f.questionCount) problems.push({ at: 'exam', message: `เฉลยมี ${d.answers.length} ข้อ แต่รายการสอบกำหนดไว้ ${f.questionCount} ข้อ` })
  const outside = d.answers.map((a, i) => (a < 0 || a > f.choiceCount || !Number.isInteger(a) ? i + 1 : 0)).filter(Boolean)
  if (outside.length) problems.push({ at: 'answers', message: `คำตอบอยู่นอกตัวเลือกของข้อสอบ (${f.choiceCount} ตัวเลือก): ข้อ ${listQuestions(outside)}`, questions: outside })
  const unset = d.answers.map((a, i) => (a === 0 && !d.cancelled.includes(i + 1) ? i + 1 : 0)).filter(Boolean)
  if (unset.length) problems.push({ at: 'answers', message: `ยังไม่ได้กำหนดเฉลย ${unset.length} ข้อ: ข้อ ${listQuestions(unset)}`, questions: unset })

  let scoreTotal = f.sectionMax
  if (d.scoreMode === 'custom') {
    const each = (d.scores ?? []).map(parseScore)
    const blank = each.map((v, i) => (v === null ? i + 1 : 0)).filter(Boolean)
    scoreTotal = sumScores(each)
    if ((d.scores ?? []).length !== f.questionCount) problems.push({ at: 'scores', message: `คะแนนรายข้อต้องมีครบ ${f.questionCount} ข้อ` })
    else if (blank.length) problems.push({ at: 'scores', message: `ยังไม่ได้กรอกคะแนน หรือกรอกไม่ถูกรูปแบบ: ข้อ ${listQuestions(blank)}`, questions: blank })
    else if (!sameScore(scoreTotal, f.sectionMax)) problems.push({ at: 'scores', message: `คะแนนรายข้อรวมได้ ${formatScore(scoreTotal)} แต่คะแนนเต็มส่วนปรนัยคือ ${formatScore(f.sectionMax)}` })
    else if (d.cancelPolicy === 'drop' && sumScores(each.filter((_, i) => !d.cancelled.includes(i + 1))) <= 0) problems.push({ at: 'cancel', message: 'ข้อที่เหลือหลังตัดข้อที่ยกเลิกต้องมีคะแนนมากกว่า 0' })
    const zero = each.map((v, i) => (v === 0 && !d.cancelled.includes(i + 1) ? i + 1 : 0)).filter(Boolean)
    if (zero.length) warnings.push({ at: 'scores', message: `ข้อที่กำหนดคะแนนเป็น 0: ข้อ ${listQuestions(zero)}`, questions: zero })
  }
  if (d.cancelled.length >= f.questionCount && f.questionCount > 0) problems.push({ at: 'cancel', message: 'ยกเลิกทุกข้อไม่ได้' })
  else if (d.cancelled.length && !d.cancelPolicy) problems.push({ at: 'cancel', message: `มีข้อที่ยกเลิก ${d.cancelled.length} ข้อ (ข้อ ${listQuestions(d.cancelled)}) เลือกนโยบายการให้คะแนนก่อน`, questions: d.cancelled })
  return { problems, warnings, setCount: d.answers.filter((a, i) => a > 0 && !d.cancelled.includes(i + 1)).length, unset, cancelledCount: d.cancelled.length, scoreTotal }
}

// ── pasted answers ───────────────────────────────────────────────────────────────────────────────
const THAI = CHOICE_LETTERS.thai
const LATIN = CHOICE_LETTERS.latin
/** a letter of either alphabet → choice number (ก or A = 1); 0 when it is not a choice letter */
export function choiceOfLetter(ch: string): number {
  const t = THAI.indexOf(ch)
  if (t >= 0) return t + 1
  const l = LATIN.indexOf(ch.toUpperCase())
  return l >= 0 ? l + 1 : 0
}

export interface PasteEntry { question: number; choice: number; raw: string }
export interface PasteResult {
  /** 'numbered' when the text gives question numbers ("1.ก 2.ข"), otherwise answers in order */
  mode: 'sequence' | 'numbered'
  entries: PasteEntry[]
  /** stop the import */
  errors: string[]
  /** worth knowing; the import may go ahead */
  warnings: string[]
  missing: number[]
}

const NUMBERED = /(\d{1,3})\s*[.):=-]?\s*([กขคงจA-Ea-e])(?![ก-๙A-Za-z])/gu

/**
 * Read answers pasted from a document or a spreadsheet.
 *   in order:  "ก ข ค ง ก"  "A,B,C,D"  "กขคงก"  one per line, tab separated …
 *   numbered:  "1.ก 2.ข 3.ค"  "1) A"  "1 ก"
 * `startAt` is the question the first answer of an in-order paste belongs to.
 */
export function parseAnswerPaste(text: string, f: KeyFacts, startAt = 1): PasteResult {
  const errors: string[] = []
  const warnings: string[] = []
  const entries: PasteEntry[] = []
  const clean = text.normalize('NFC').replace(/[\u200b\ufeff]/g, '').trim()
  if (!clean) return { mode: 'sequence', entries, errors: ['ยังไม่ได้วางเฉลย'], warnings, missing: [] }
  const letters = lettersOf(f).join(' ')

  const numbered = /\d/.test(clean)
  if (numbered) {
    const seen = new Map<number, number>()
    const dup: number[] = []
    const beyond: number[] = []
    const outside: string[] = []
    let rest = clean
    for (const m of clean.matchAll(NUMBERED)) {
      const q = Number(m[1]); const choice = choiceOfLetter(m[2])
      rest = rest.replace(m[0], ' ')
      if (q < 1 || q > f.questionCount) { beyond.push(q); continue }
      if (choice > f.choiceCount) { outside.push(`ข้อ ${q}: ${m[2]}`); continue }
      if (seen.has(q)) { dup.push(q); continue }
      seen.set(q, choice)
      entries.push({ question: q, choice, raw: m[2] })
    }
    const junk = rest.replace(/[\s,;|/]+/g, ' ').trim()
    if (junk) errors.push(`อ่านไม่ได้: "${junk.slice(0, 60)}${junk.length > 60 ? '…' : ''}" (รูปแบบที่ใช้ได้เช่น 1.ก 2.ข 3.ค)`)
    if (outside.length) errors.push(`คำตอบอยู่นอกตัวเลือกของข้อสอบ (ใช้ได้: ${letters}) — ${outside.slice(0, 8).join(', ')}${outside.length > 8 ? ' …' : ''}`)
    if (dup.length) errors.push(`เลขข้อซ้ำ: ข้อ ${listQuestions([...new Set(dup)])}`)
    if (beyond.length) errors.push(`เลขข้อเกินจำนวนข้อของข้อสอบ (${f.questionCount} ข้อ): ข้อ ${listQuestions([...new Set(beyond)])}`)
    if (!entries.length && !errors.length) errors.push('ไม่พบเฉลยในข้อความที่วาง')
    entries.sort((a, b) => a.question - b.question)
    const missing = Array.from({ length: f.questionCount }, (_, i) => i + 1).filter((q) => !seen.has(q))
    if (missing.length && entries.length) warnings.push(`ไม่มีเฉลยของข้อ ${listQuestions(missing)} — ข้อเหล่านี้จะไม่ถูกแก้ไข`)
    return { mode: 'numbered', entries, errors, warnings, missing }
  }

  const bad: string[] = []
  const outside: string[] = []
  const found: { choice: number; raw: string }[] = []
  for (const token of clean.split(/[\s,;|/]+/u).filter(Boolean)) {
    // "กขคง" pasted without spaces is four answers
    for (const ch of [...token]) {
      const choice = choiceOfLetter(ch)
      if (!choice) { bad.push(ch); continue }
      if (choice > f.choiceCount) outside.push(`ตำแหน่งที่ ${found.length + 1}: ${ch}`)
      found.push({ choice, raw: ch })
    }
  }
  if (bad.length) errors.push(`มีอักขระที่ไม่ใช่ตัวเลือก: ${[...new Set(bad)].slice(0, 10).map((c) => `"${c}"`).join(' ')} (ใช้ได้: ${letters})`)
  if (outside.length) errors.push(`คำตอบอยู่นอกตัวเลือกของข้อสอบ (ใช้ได้: ${letters}) — ${outside.slice(0, 8).join(', ')}${outside.length > 8 ? ' …' : ''}`)
  const room = f.questionCount - startAt + 1
  if (startAt < 1 || startAt > f.questionCount) errors.push(`ข้อเริ่มต้นต้องอยู่ระหว่าง 1–${f.questionCount}`)
  else if (found.length > room) errors.push(`วางมา ${found.length} ข้อ เกินจำนวนข้อที่เหลือ (${room} ข้อ ตั้งแต่ข้อ ${startAt} ถึง ${f.questionCount})`)
  found.forEach((x, i) => { if (startAt + i <= f.questionCount && startAt + i >= 1 && x.choice <= f.choiceCount) entries.push({ question: startAt + i, choice: x.choice, raw: x.raw }) })
  const covered = new Set(entries.map((e) => e.question))
  const missing = Array.from({ length: f.questionCount }, (_, i) => i + 1).filter((q) => !covered.has(q))
  if (!errors.length && found.length < f.questionCount) warnings.push(`วางมา ${found.length} ข้อ จาก ${f.questionCount} ข้อ — จะกำหนดเฉพาะข้อ ${startAt}–${startAt + found.length - 1} ข้อที่เหลือจะไม่ถูกแก้ไข`)
  return { mode: 'sequence', entries, errors, warnings, missing }
}

export function applyPaste(d: KeyDraft, entries: PasteEntry[]): KeyDraft {
  const answers = [...d.answers]
  for (const e of entries) answers[e.question - 1] = e.choice
  return { ...d, answers }
}

// ── a published key, and marking ─────────────────────────────────────────────────────────────────
export interface KeyItem { question: number; correct: number | null; maxScore: number; rule: 'single' | 'cancelled' }
export interface PublishedKey {
  questionCount: number
  choiceCount: number
  sectionMax: number
  scoreMode: ScoreMode
  cancelPolicy: CancelPolicy | null
  blankRule: BlankRule
  items: KeyItem[]
}

/** The key a draft would become when published. Call only when checkKey() found no problems. */
export function draftAsKey(d: KeyDraft, f: KeyFacts): PublishedKey {
  const each = d.scoreMode === 'custom' ? (d.scores ?? []).map((s) => parseScore(s) ?? 0) : null
  return {
    questionCount: f.questionCount, choiceCount: f.choiceCount, sectionMax: f.sectionMax, scoreMode: d.scoreMode,
    cancelPolicy: d.cancelled.length ? d.cancelPolicy : null, blankRule: d.blankRule,
    items: d.answers.map((a, i) => ({
      question: i + 1, correct: a || null, maxScore: each ? each[i] : Math.round(equalScore(f) * 10000) / 10000,
      rule: d.cancelled.includes(i + 1) ? 'cancelled' as const : 'single' as const,
    })),
  }
}

/** what the reader saw on one question: a choice number, or why there is none */
export type Mark = number | 'blank' | 'multiple' | 'unclear'
export interface Marked {
  /** marks of the objective part, two decimals; null while a question still waits for review */
  score: number | null
  /** what the score would be if every question under review counted as wrong */
  provisional: number
  correct: number[]
  wrong: number[]
  blank: number[]
  /** never guessed: a person decides these */
  review: number[]
  earned: number
  available: number
}

/**
 * Marks one sheet. Weight of a question = 1 (equal marks) or its marks in hundredths (custom).
 * Cancelled questions: full_marks → counted as earned for everyone; drop → left out of both sides.
 * score = sectionMax × earned ÷ available, rounded to two decimals.
 */
export function markSheet(key: PublishedKey, marks: Mark[]): Marked {
  const out: Marked = { score: null, provisional: 0, correct: [], wrong: [], blank: [], review: [], earned: 0, available: 0 }
  for (const item of key.items) {
    const w = key.scoreMode === 'custom' ? Math.round(item.maxScore * 100) : 1
    const m = marks[item.question - 1] ?? 'blank'
    if (item.rule === 'cancelled') {
      if (key.cancelPolicy === 'full_marks') { out.available += w; out.earned += w }
      continue
    }
    out.available += w
    if (m === 'multiple' || m === 'unclear' || (m === 'blank' && key.blankRule === 'review')) { out.review.push(item.question); continue }
    if (m === 'blank') { out.blank.push(item.question); continue }
    if (m === item.correct) { out.correct.push(item.question); out.earned += w } else out.wrong.push(item.question)
  }
  out.provisional = out.available > 0 ? Math.round((key.sectionMax * out.earned * 100) / out.available) / 100 : 0
  out.score = out.review.length ? null : out.provisional
  return out
}

// ── what a new version changes ───────────────────────────────────────────────────────────────────
export interface KeyChange { question: number; kind: 'answer' | 'score' | 'cancelled' | 'restored'; from: string; to: string }
export interface KeyDiff { changes: KeyChange[]; policy: { from: CancelPolicy | null; to: CancelPolicy | null } | null; blankRule: { from: BlankRule; to: BlankRule } | null; scoreMode: { from: ScoreMode; to: ScoreMode } | null }

export function diffKeys(before: PublishedKey, after: PublishedKey, f: Pick<KeyFacts, 'choiceCount' | 'choiceStyle'>): KeyDiff {
  const changes: KeyChange[] = []
  const old = new Map(before.items.map((i) => [i.question, i]))
  for (const b of after.items) {
    const a = old.get(b.question)
    if (!a) { changes.push({ question: b.question, kind: 'answer', from: '—', to: letterOf(f, b.correct) || '—' }); continue }
    if (a.rule !== b.rule) changes.push({ question: b.question, kind: b.rule === 'cancelled' ? 'cancelled' : 'restored', from: a.rule === 'cancelled' ? 'ยกเลิก' : letterOf(f, a.correct), to: b.rule === 'cancelled' ? 'ยกเลิก' : letterOf(f, b.correct) })
    else if (a.correct !== b.correct && b.rule !== 'cancelled') changes.push({ question: b.question, kind: 'answer', from: letterOf(f, a.correct) || '—', to: letterOf(f, b.correct) || '—' })
    if (Math.round(a.maxScore * 10000) !== Math.round(b.maxScore * 10000)) changes.push({ question: b.question, kind: 'score', from: formatScore(a.maxScore), to: formatScore(b.maxScore) })
  }
  return {
    changes,
    policy: before.cancelPolicy !== after.cancelPolicy ? { from: before.cancelPolicy, to: after.cancelPolicy } : null,
    blankRule: before.blankRule !== after.blankRule ? { from: before.blankRule, to: after.blankRule } : null,
    scoreMode: before.scoreMode !== after.scoreMode ? { from: before.scoreMode, to: after.scoreMode } : null,
  }
}
export const diffIsEmpty = (d: KeyDiff) => d.changes.length === 0 && !d.policy && !d.blankRule && !d.scoreMode

/** one result already read from paper; `locked` = the teacher confirmed it or it was published */
export interface ReadSheet { id: string; marks: Mark[]; locked: boolean }
export interface RegradeRow { id: string; before: number | null; after: number | null; delta: number | null; locked: boolean }
export interface RegradePreview { rows: RegradeRow[]; changed: number; up: number; down: number; lockedChanged: number }

/**
 * What a new key would do to results already read — a preview only. Nothing is written, and a
 * locked result is reported, never changed: the teacher decides about each of those.
 */
export function regradePreview(before: PublishedKey, after: PublishedKey, sheets: ReadSheet[]): RegradePreview {
  const rows = sheets.map((s) => {
    const a = markSheet(before, s.marks).score
    const b = markSheet(after, s.marks).score
    return { id: s.id, before: a, after: b, delta: a !== null && b !== null ? Math.round((b - a) * 100) / 100 : null, locked: s.locked }
  })
  const moved = rows.filter((r) => r.before !== r.after)
  return { rows, changed: moved.length, up: moved.filter((r) => (r.delta ?? 0) > 0).length, down: moved.filter((r) => (r.delta ?? 0) < 0).length, lockedChanged: moved.filter((r) => r.locked).length }
}
