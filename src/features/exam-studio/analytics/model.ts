/**
 * Smart Exam Studio — Phase 11.11: วิเคราะห์ผลสอบ. Turns what the exam's owner can already read into the
 * analysis on the page. Pure functions only; the statistics themselves live in ./stats.
 *
 * Where the numbers come from (nothing new is stored, no migration):
 *  - exam_score_center (0054, owner only): roster, status, objective, written and total per student;
 *  - exam_scan_results.reviewed_detail (0052, owner read policy): per question of the CONFIRMED scan the
 *    read choice, the teacher's correction, the key and the outcome;
 *  - exam_answer_key_versions (0050): choice count and style per version;
 *  - exam_written_gradings / exam_written_scores (0053): the written columns and the marks;
 *  - exam_publication_detail (0056): the score of the live published snapshot per student.
 *
 * Two bases, never mixed: "draft" = every student whose total is complete in the score centre
 * (confirmed or not, published or not); "published" = only the scores students can see now (the live
 * snapshot). Students without a complete (or published) score are counted apart with the reason and
 * are never treated as zero.
 */

import type { CenterStudent, ScoreCenter, ScoreStatus } from '@/features/exam-studio/score-center/model'
import { csvCell } from '@/features/exam-studio/score-center/model'
import { formatCents } from '@/features/exam-studio/written-scores/model'

import {
  CAUTION_N, MIN_N_INDICES, choiceItem, cronbachAlpha, distribution, kr20, markedItem, passFail, passMark, summarize,
  type Bin, type ChoiceItemStats, type ChoiceResponse, type ItemFlag, type ItemVerdict, type MarkedItemStats, type PassFail, type Summary,
} from './stats'

export type Basis = 'draft' | 'published'

export interface ScanQuestion { q: number; read: number | null; corrected: number | null; key: number | null; outcome: string }
export interface ScanDetail {
  resultId: string
  studentId: string
  setLabel: string
  keyVersionId: string | null
  questions: ScanQuestion[]
}
export interface KeyVersionMeta { id: string; setLabel: string; version: number; choiceCount: number; choiceStyle: 'thai' | 'latin' }
export interface WrittenInput {
  items: { key: string; label: string; max: number }[]
  rows: Map<string, { marks: Record<string, number>; attendance: 'present' | 'absent' | 'makeup' }>
}

export interface AnalyticsInput {
  center: ScoreCenter
  scans: ScanDetail[]
  keyVersions: KeyVersionMeta[]
  written: WrittenInput | null
  /** studentId → live published score (hundredths); null when publication (0056) is not installed */
  published: Map<string, number> | null
  basis: Basis
  passPercent: number
}

export type ExcludedReason =
  | 'not_published' | 'absent' | 'makeup' | 'waiting_scan' | 'scan_review' | 'waiting_written' | 'written_incomplete' | 'exception'

export interface RoomStats {
  classroomId: string
  name: string
  roster: number
  absent: number
  summary: Summary | null
  pass: PassFail
}

export interface SetStats {
  setLabel: string
  keyVersions: number[]
  choiceCount: number
  choiceStyle: 'thai' | 'latin'
  /** examinees with a confirmed scan of this set in the basis */
  n: number
  /** examinees used for KR-20 (no voided question) */
  krN: number
  kr20: number | null
  cancelled: number[]
  keyChanged: number[]
  items: ChoiceItemStats[]
}

export interface WrittenStats { n: number; alpha: number | null; items: MarkedItemStats[] }

export interface Analysis {
  basis: Basis
  roster: number
  included: number
  excluded: Partial<Record<ExcludedReason, number>>
  absent: number
  makeup: number
  maxScore: number
  objectiveMax: number | null
  writtenMax: number | null
  total: Summary | null
  objective: Summary | null
  written: Summary | null
  distribution: Bin[]
  passMark: number
  pass: PassFail
  rooms: RoomStats[]
  sets: SetStats[]
  writtenItems: WrittenStats | null
  /** students used for part means and item analysis (on the published basis: unchanged since publishing) */
  partN: number
  /** students whose live published score differs from the current complete total */
  publishedDiffers: number
  publishedInstalled: boolean
  small: boolean
}

const excludedReason = (s: CenterStudent): ExcludedReason => {
  if (s.attendance === 'absent' || s.reasons.includes('absent')) return 'absent'
  if (s.attendance === 'makeup' || s.reasons.includes('makeup')) return 'makeup'
  const map: Partial<Record<ScoreStatus, ExcludedReason>> = {
    WAITING_FOR_SCAN: 'waiting_scan', SCAN_NEEDS_REVIEW: 'scan_review', WAITING_FOR_WRITTEN: 'waiting_written', WRITTEN_INCOMPLETE: 'written_incomplete',
  }
  return map[s.status] ?? 'exception'
}

const VOID_OUTCOMES = new Set(['void_full', 'void_drop', 'open', 'missing'])

const mostCommon = (xs: (number | null)[]): number | null => {
  const counts = new Map<number, number>()
  for (const x of xs) if (x !== null) counts.set(x, (counts.get(x) ?? 0) + 1)
  let best: number | null = null
  let n = 0
  for (const [k, c] of counts) if (c > n || (c === n && best !== null && k < best)) { best = k; n = c }
  return best
}

function setStats(setLabel: string, scans: ScanDetail[], versions: KeyVersionMeta[]): SetStats {
  const vById = new Map(versions.map((v) => [v.id, v]))
  const used = [...new Set(scans.map((s) => s.keyVersionId).filter((x): x is string => !!x))].map((id) => vById.get(id)).filter((v): v is KeyVersionMeta => !!v)
  const cancelled = new Set<number>()
  const qs = new Set<number>()
  let observedMax = 0
  for (const s of scans) for (const q of s.questions) {
    qs.add(q.q)
    if (q.outcome === 'cancelled') cancelled.add(q.q)
    const c = q.corrected ?? q.read
    if (c !== null && c > observedMax) observedMax = c
  }
  // without a key version the count is only what was seen, so no "dead distractor" is claimed (keyKnown)
  const keyMax = Math.max(0, ...scans.flatMap((s) => s.questions.map((q) => q.key ?? 0)))
  const choiceCount = used.length ? Math.max(...used.map((v) => v.choiceCount)) : Math.max(observedMax, keyMax, 2)
  const choiceStyle = used[0]?.choiceStyle ?? 'thai'
  const questions = [...qs].filter((q) => !cancelled.has(q)).sort((a, b) => a - b)

  // per student: response per question, number correct over the questions they have
  const per = scans.map((s) => {
    const byQ = new Map<number, ScanQuestion>()
    for (const q of s.questions) byQ.set(q.q, q)
    const rows = new Map<number, { choice: number; correct: boolean }>()
    for (const q of questions) {
      const x = byQ.get(q)
      if (!x || VOID_OUTCOMES.has(x.outcome) || x.outcome === 'cancelled') continue
      rows.set(q, { choice: x.corrected ?? x.read ?? 0, correct: x.outcome === 'correct' })
    }
    let correct = 0
    for (const r of rows.values()) if (r.correct) correct += 1
    return { id: s.studentId, byQ, rows, correct }
  })

  // Ranking score = proportion correct over the questions the student has, so a question the teacher
  // voided for one student (full or dropped) does not push that student down; rest = the same without
  // the item itself.
  const keyChanged: number[] = []
  const items = questions.map((q) => {
    const answered = per.filter((p) => p.rows.has(q))
    const responses: ChoiceResponse[] = answered.map((p) => ({ key: p.id, ...p.rows.get(q)! }))
    const keys = per.map((p) => p.byQ.get(q)?.key ?? null)
    const changed = new Set(keys.filter((k) => k !== null)).size > 1
    if (changed) keyChanged.push(q)
    const rank = answered.map((p) => p.correct / p.rows.size)
    const rest = answered.map((p) => (p.rows.size > 1 ? (p.correct - (p.rows.get(q)!.correct ? 1 : 0)) / (p.rows.size - 1) : 0))
    return choiceItem(q, mostCommon(keys), choiceCount, responses, rank, { rest, keyChanged: changed, keyKnown: used.length > 0 })
  })

  const complete = per.filter((p) => p.rows.size === questions.length)
  const kr = complete.length >= MIN_N_INDICES ? kr20(complete.map((p) => questions.map((q) => (p.rows.get(q)!.correct ? 1 : 0)))) : null
  return {
    setLabel, keyVersions: used.map((v) => v.version).sort((a, b) => a - b), choiceCount, choiceStyle,
    n: scans.length, krN: complete.length, kr20: kr, cancelled: [...cancelled].sort((a, b) => a - b), keyChanged, items,
  }
}

function writtenStats(input: WrittenInput, ids: string[]): WrittenStats {
  const rows = ids
    .map((id) => ({ id, row: input.rows.get(id) }))
    .filter((x) => x.row && x.row.attendance === 'present' && input.items.every((i) => x.row!.marks[i.key] !== undefined))
    .map((x) => ({ id: x.id, marks: input.items.map((i) => x.row!.marks[i.key]) }))
  const totals = rows.map((r) => r.marks.reduce((s, m) => s + m, 0))
  const items = input.items.map((it, j) => markedItem(it.key, it.label, it.max, rows.map((r) => r.marks[j]), totals, rows.map((r) => r.id)))
  const alpha = rows.length >= MIN_N_INDICES ? cronbachAlpha(rows.map((r) => r.marks)) : null
  return { n: rows.length, alpha, items }
}

export function analyze(input: AnalyticsInput): Analysis {
  const { center, basis } = input
  const students = center.students
  const scoreOf = (s: CenterStudent): number | null =>
    basis === 'published' ? (input.published?.get(s.studentId) ?? null) : s.total
  const included = students.filter((s) => scoreOf(s) !== null)
  const excluded: Partial<Record<ExcludedReason, number>> = {}
  for (const s of students) {
    if (scoreOf(s) !== null) continue
    const r: ExcludedReason = basis === 'published' && s.total !== null ? 'not_published' : excludedReason(s)
    excluded[r] = (excluded[r] ?? 0) + 1
  }
  const totals = included.map((s) => scoreOf(s)!)
  // Parts and items come from the current marking. On the published basis only students whose current
  // total still equals what was published are used for them, so parts never mix two versions.
  const partStudents = basis === 'published' ? included.filter((s) => s.total !== null && s.total === scoreOf(s)) : included
  const objective = partStudents.map((s) => s.objective).filter((x): x is number => x !== null)
  const written = partStudents.map((s) => s.written).filter((x): x is number => x !== null)
  const mark = passMark(center.maxScore, input.passPercent)

  const rooms: RoomStats[] = center.rooms.map((room) => {
    const inRoom = students.filter((s) => s.classroomId === room.classroomId)
    const scores = inRoom.map(scoreOf).filter((x): x is number => x !== null)
    return {
      classroomId: room.classroomId, name: room.name, roster: inRoom.length,
      absent: inRoom.filter((s) => excludedReason(s) === 'absent' && scoreOf(s) === null).length,
      summary: summarize(scores), pass: passFail(scores, mark),
    }
  })

  const includedIds = new Set(partStudents.map((s) => s.studentId))
  const confirmed = new Set(partStudents.map((s) => s.scanResultId).filter((x): x is string => !!x))
  const scans = input.scans.filter((s) => confirmed.has(s.resultId) && includedIds.has(s.studentId))
  const bySet = new Map<string, ScanDetail[]>()
  for (const s of scans) bySet.set(s.setLabel, [...(bySet.get(s.setLabel) ?? []), s])
  const sets = [...bySet.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([label, list]) => setStats(label, list, input.keyVersions.filter((v) => v.setLabel === label)))

  const publishedDiffers = input.published
    ? students.filter((s) => input.published!.has(s.studentId) && input.published!.get(s.studentId) !== s.total).length
    : 0

  return {
    basis, roster: students.length, included: included.length, excluded,
    absent: students.filter((s) => excludedReason(s) === 'absent' && scoreOf(s) === null).length,
    makeup: students.filter((s) => excludedReason(s) === 'makeup' && scoreOf(s) === null).length,
    maxScore: center.maxScore, objectiveMax: center.objectiveMax, writtenMax: center.writtenMax,
    total: summarize(totals), objective: summarize(objective), written: summarize(written),
    distribution: distribution(totals, center.maxScore), passMark: mark, pass: passFail(totals, mark),
    rooms, sets,
    writtenItems: input.written && input.written.items.length > 0 ? writtenStats(input.written, partStudents.map((s) => s.studentId)) : null,
    partN: partStudents.length,
    publishedDiffers, publishedInstalled: input.published !== null,
    small: included.length < CAUTION_N,
  }
}

// ---------------------------------------------------------------------------------------------
// Labels and formatting
// ---------------------------------------------------------------------------------------------

export const BASIS_LABEL: Record<Basis, string> = {
  draft: 'คะแนนที่ตรวจครบแล้ว (ฉบับร่างของครู)',
  published: 'คะแนนที่เผยแพร่ให้นักเรียนแล้ว',
}

export const EXCLUDED_LABEL: Record<ExcludedReason, string> = {
  not_published: 'ตรวจครบแล้วแต่ยังไม่เผยแพร่',
  absent: 'ขาดสอบ',
  makeup: 'รอสอบเพิ่มเติม',
  waiting_scan: 'รอสแกน',
  scan_review: 'ผลสแกนรอตรวจทาน',
  waiting_written: 'รอกรอกคะแนนข้อเขียน',
  written_incomplete: 'ข้อเขียนยังไม่ครบ',
  exception: 'ต้องแก้ไข',
}

export const FLAG_LABEL: Record<ItemFlag, string> = {
  very_hard: 'ยากมาก (P < 0.20)',
  very_easy: 'ง่ายมาก (P > 0.80)',
  low_disc: 'จำแนกต่ำ (D < 0.20)',
  negative_disc: 'จำแนกกลับ (D < 0) ควรตรวจเฉลย',
  dead_distractor: 'มีตัวลวงที่แทบไม่มีคนเลือก (< 5%)',
  attractive_distractor: 'กลุ่มสูงเลือกตัวลวงมากกว่ากลุ่มต่ำ',
  often_blank: 'เว้นว่างหรือฝนหลายช่องมาก (≥ 20%)',
  key_changed: 'เฉลยข้อนี้ต่างกันระหว่างฉบับที่ใช้ตรวจ จึงไม่คำนวณดัชนี',
}

export const VERDICT_LABEL: Record<ItemVerdict, string> = {
  good: 'ใช้ได้',
  review: 'ควรพิจารณา',
  improve: 'ควรปรับปรุง',
  insufficient: 'ข้อมูลไม่พอ',
}

const THAI = ['ก', 'ข', 'ค', 'ง', 'จ']
const LATIN = ['A', 'B', 'C', 'D', 'E']
export const choiceLabel = (c: number, style: 'thai' | 'latin') => (c >= 1 && c <= 5 ? (style === 'latin' ? LATIN : THAI)[c - 1] : '—')

/** a mean or S.D. in hundredths as points with two decimals ("12.35") */
export const fmtPoints = (c: number | null | undefined) => (c === null || c === undefined ? '—' : (c / 100).toFixed(2))
/** an index (P, D, r, KR-20) with two decimals */
export const fmtIndex = (x: number | null | undefined) => (x === null || x === undefined ? '—' : x.toFixed(2))
export const fmtShare = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${(x * 100).toFixed(1)}%`)

export function reliabilityLabel(x: number | null): string {
  if (x === null) return 'ข้อมูลไม่พอ'
  if (x >= 0.8) return 'สูง'
  if (x >= 0.7) return 'ยอมรับได้'
  if (x >= 0.5) return 'ปานกลาง'
  return 'ต่ำ'
}

// ---------------------------------------------------------------------------------------------
// Export (aggregates only: no student name, code or individual score)
// ---------------------------------------------------------------------------------------------

const cell = (v: string | number | null | undefined) => (typeof v === 'number' ? (Number.isFinite(v) ? String(v) : '') : csvCell(v))
const r2 = (x: number | null | undefined) => (x === null || x === undefined ? '' : Math.round(x * 100) / 100)
const r4 = (x: number | null | undefined) => (x === null || x === undefined ? '' : Math.round(x * 10000) / 10000)
const pts = (c: number | null | undefined) => (c === null || c === undefined ? '' : Math.round(c) / 100)

export interface AnalyticsCsvMeta { title: string; exportedAt: string; passPercent: number }

export function buildAnalyticsCsv(a: Analysis, meta: AnalyticsCsvMeta): string {
  const rows: (string | number | null | undefined)[][] = []
  const sum = (label: string, s: Summary | null, max: number | null) =>
    rows.push([label, s?.n ?? 0, pts(s?.mean), pts(s?.sd), pts(s?.median), pts(s?.min), pts(s?.max), max === null ? '' : formatCents(max)])
  rows.push(['รายงานวิเคราะห์ผลสอบ', meta.title])
  rows.push(['ข้อมูลที่ใช้', BASIS_LABEL[a.basis]])
  rows.push(['ส่งออกเมื่อ', meta.exportedAt])
  rows.push(['รายชื่อทั้งหมด', a.roster, 'นำมาคำนวณ', a.included])
  for (const [k, n] of Object.entries(a.excluded)) rows.push(['ไม่นำมาคำนวณ', EXCLUDED_LABEL[k as ExcludedReason], n])
  if (a.small) rows.push(['หมายเหตุ', `กลุ่มตัวอย่างน้อยกว่า ${CAUTION_N} คน ควรตีความด้วยความระมัดระวัง`])
  rows.push([])
  rows.push(['ส่วน', 'จำนวน', 'ค่าเฉลี่ย', 'S.D.', 'มัธยฐาน', 'ต่ำสุด', 'สูงสุด', 'คะแนนเต็ม'])
  sum('คะแนนรวม', a.total, a.maxScore)
  if (a.objectiveMax !== null) sum('ปรนัย', a.objective, a.objectiveMax)
  if (a.writtenMax !== null) sum('อัตนัย', a.written, a.writtenMax)
  rows.push([])
  rows.push([`ผ่านเกณฑ์ ${meta.passPercent}% (≥ ${formatCents(a.passMark)} คะแนน)`, a.pass.pass, 'ไม่ผ่าน', a.pass.fail, 'ร้อยละผ่าน', r2(a.pass.passShare === null ? null : a.pass.passShare * 100)])
  rows.push([])
  rows.push(['ช่วงคะแนน (% ของคะแนนเต็ม)', 'จำนวน'])
  for (const b of a.distribution) rows.push([`${b.fromPct}–${b.toPct}%`, b.count])
  rows.push([])
  rows.push(['ห้อง', 'รายชื่อ', 'นำมาคำนวณ', 'ขาดสอบ', 'ค่าเฉลี่ย', 'S.D.', 'ต่ำสุด', 'สูงสุด', 'ผ่าน', 'ร้อยละผ่าน'])
  for (const r of a.rooms) rows.push([r.name, r.roster, r.summary?.n ?? 0, r.absent, pts(r.summary?.mean), pts(r.summary?.sd), pts(r.summary?.min), pts(r.summary?.max), r.pass.pass, r2(r.pass.passShare === null ? null : r.pass.passShare * 100)])
  for (const s of a.sets) {
    rows.push([])
    rows.push([`ข้อปรนัย ${s.setLabel ? `ชุด ${s.setLabel}` : ''}`.trim(), `ผู้สอบ ${s.n}`, 'KR-20', r4(s.kr20), `จาก ${s.krN} คน`, s.cancelled.length ? `ข้อที่ยกเลิก ${s.cancelled.join(' ')}` : ''])
    const head = ['ข้อ', 'เฉลย', 'จำนวน', 'ตอบถูก', 'P', 'D', 'r', 'เว้นว่าง', 'ฝนหลายช่อง']
    for (let c = 1; c <= s.choiceCount; c++) head.push(`เลือก ${choiceLabel(c, s.choiceStyle)}`)
    head.push('ผลการพิจารณา', 'ข้อสังเกต')
    rows.push(head)
    for (const it of s.items) {
      rows.push([
        it.question, it.correctChoice === null ? '' : choiceLabel(it.correctChoice, s.choiceStyle), it.n, it.correct, r4(it.p), r4(it.d), r4(it.r), it.blank, it.multiple,
        ...it.choices.map((c) => c.count), VERDICT_LABEL[it.verdict], it.flags.map((f) => FLAG_LABEL[f]).join('; '),
      ])
    }
  }
  if (a.writtenItems) {
    rows.push([])
    rows.push(['ข้ออัตนัย', `ผู้สอบ ${a.writtenItems.n}`, "Cronbach's alpha", r4(a.writtenItems.alpha)])
    rows.push(['ข้อ', 'คะแนนเต็ม', 'จำนวน', 'ค่าเฉลี่ย', 'S.D.', 'P', 'D', 'r', 'ผลการพิจารณา', 'ข้อสังเกต'])
    for (const it of a.writtenItems.items) {
      rows.push([it.label, formatCents(it.max), it.n, pts(it.mean), pts(it.sd), r4(it.p), r4(it.d), r4(it.r), VERDICT_LABEL[it.verdict], it.flags.map((f) => FLAG_LABEL[f]).join('; ')])
    }
  }
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
