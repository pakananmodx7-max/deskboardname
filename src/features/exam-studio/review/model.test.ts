import { describe, expect, it } from 'vitest'

import {
  changedCorrections, confidenceOf, describeLog, filterReview, formatBytes, isBlocking, markLabel, neighbours, NO_FILTER, questionRows, queueOf, stateLabel, summariseReview,
  type MarkedQuestion, type RawQuestion, type ReviewRow,
} from './model'

const THAI = ['ก', 'ข', 'ค', 'ง']
const raw = (q: number, cls: string, detected: number | null, conf = 1): RawQuestion => ({ q, fill: [0, 0, 0, 0], cls, detected, conf, level: conf >= 0.5 ? 'high' : 'review', region: [0, 0, 10, 10] })
const row = (over: Partial<ReviewRow>): ReviewRow => ({
  id: 'r1', batchId: 'b1', sourceName: 'a.pdf', sourcePage: 1, imagePath: 'p', imageRemoved: false, status: 'read', problem: null,
  reviewState: 'pending', issues: [], openCount: 0, studentId: 's1', studentName: 'สมชาย ใจดี', studentNumber: 1, studentCode: '10001',
  classroomId: 'c1', classroomName: 'ม.1/1', setLabel: '', sheetCode: 'AAAA', manualIdentity: false, preliminaryScore: 10, reviewedScore: 10,
  sectionMax: 20, corrections: 0, rereadOf: null, setAsideReason: null, createdAt: '2026-01-01T00:00:00Z', ...over,
})

describe('review model', () => {
  it('names every kind of mark in plain Thai', () => {
    expect(markLabel(2, THAI)).toBe('ข')
    expect(markLabel(0, THAI)).toBe('เว้นว่าง')
    expect(markLabel(-1, THAI)).toBe('ฝนมากกว่าหนึ่งวง')
    expect(markLabel(-2, THAI)).toBe('ไม่ชัด')
    expect(markLabel(-3, THAI)).toBe('ให้คะแนนเต็มข้อนี้')
    expect(markLabel(-4, THAI)).toBe('ไม่นับข้อนี้')
    expect(markLabel(null, THAI)).toBe('–')
  })

  it('shows each question with the status the specification names', () => {
    const marked: MarkedQuestion[] = [
      { q: 1, read: 1, corrected: null, key: 1, outcome: 'correct' },
      { q: 2, read: 2, corrected: null, key: 3, outcome: 'wrong' },
      { q: 3, read: 0, corrected: null, key: 1, outcome: 'blank' },
      { q: 4, read: -1, corrected: null, key: 1, outcome: 'open' },
      { q: 5, read: -2, corrected: null, key: 1, outcome: 'open' },
      { q: 6, read: -2, corrected: null, key: 1, outcome: 'open' },
      { q: 7, read: -2, corrected: 1, key: 1, outcome: 'correct' },
      { q: 8, read: null, corrected: null, key: 1, outcome: 'missing' },
      { q: 9, read: 2, corrected: null, key: null, outcome: 'cancelled' },
    ]
    const rows = questionRows(
      [raw(1, 'single', 1), raw(2, 'single', 2), raw(3, 'blank', null), raw(4, 'multiple', null, 0.4), raw(5, 'partial', 2, 0), raw(6, 'ambiguous', 1, 0), raw(7, 'ambiguous', 1, 0), raw(9, 'single', 2)],
      { 1: 1, 2: 2, 3: 0, 4: -1, 5: -2, 6: -2, 7: -2, 9: 2 }, { 7: 1 }, marked)
    expect(rows.map((r) => r.status)).toEqual(['correct', 'incorrect', 'blank', 'multiple', 'partial', 'ambiguous', 'corrected', 'unreadable', 'cancelled'])
    expect(rows.filter((r) => r.open).map((r) => r.q)).toEqual([4, 5, 6])
  })

  it('never calls an unsure reading an answer: it stays open until the teacher decides', () => {
    const rows = questionRows([raw(1, 'ambiguous', 3, 0)], { 1: -2 }, null, [{ q: 1, read: -2, corrected: null, key: 3, outcome: 'open' }])
    expect(rows[0].open).toBe(true)
    expect(rows[0].status).toBe('ambiguous')
    // the machine's best guess happens to be the key: still not counted
    expect(rows[0].detected).toBe(3)
    expect(rows[0].outcome).toBe('open')
  })

  it('without a key shows the reading only (nothing is right or wrong)', () => {
    const rows = questionRows([raw(1, 'single', 2), raw(2, 'multiple', null, 0)], { 1: 2, 2: -1 }, null, null)
    expect(rows.map((r) => [r.q, r.open, r.key, r.status])).toEqual([[1, false, null, 'read'], [2, true, null, 'multiple']])
  })

  it('counts the dashboard numbers', () => {
    const rows = [
      row({ id: 'a' }),
      row({ id: 'b', status: 'needs_review', issues: ['answers'], openCount: 3, reviewedScore: null }),
      row({ id: 'c', status: 'unreadable', problem: 'no_qr', issues: ['identity'], reviewedScore: null, studentId: null }),
      row({ id: 'd', status: 'needs_review', problem: 'duplicate', issues: ['duplicate'] }),
      row({ id: 'e', reviewState: 'confirmed', reviewedScore: 14 }),
      row({ id: 'f', reviewState: 'set_aside', status: 'unreadable', problem: 'no_sheet', reviewedScore: null }),
      row({ id: 'g', status: 'unreadable', problem: 'no_sheet', issues: ['unreadable'], reviewedScore: null }),
    ]
    const s = summariseReview(rows)
    expect(s).toMatchObject({ total: 7, read: 2, todo: 4, qr: 1, duplicates: 1, unreadable: 3, scored: 3, confirmed: 1, setAside: 1, clean: 1, reviewed: 2, openQuestions: 3, noSheet: 1 })
    expect(s.average).toBeCloseTo((10 + 10 + 14) / 3, 2)
  })

  it('filters by room, student, state, set and number of open questions', () => {
    const rows = [
      row({ id: 'a' }),
      row({ id: 'b', classroomId: 'c2', classroomName: 'ม.1/2', studentName: 'สมหญิง รักเรียน', studentCode: '10002', issues: ['answers'], openCount: 4, setLabel: 'B' }),
      row({ id: 'c', reviewState: 'confirmed' }),
      row({ id: 'd', reviewState: 'set_aside' }),
    ]
    expect(filterReview(rows, NO_FILTER)).toHaveLength(4)
    expect(filterReview(rows, { ...NO_FILTER, classroomId: 'c2' }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, text: '10002' }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, text: 'สมหญิง' }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, state: 'todo' }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, state: 'clean' }).map((r) => r.id)).toEqual(['a'])
    expect(filterReview(rows, { ...NO_FILTER, state: 'confirmed' }).map((r) => r.id)).toEqual(['c'])
    expect(filterReview(rows, { ...NO_FILTER, state: 'set_aside' }).map((r) => r.id)).toEqual(['d'])
    expect(filterReview(rows, { ...NO_FILTER, set: 'B' }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, minProblems: 3 }).map((r) => r.id)).toEqual(['b'])
    expect(filterReview(rows, { ...NO_FILTER, minProblems: 5 })).toHaveLength(0)
  })

  it('walks a review pass in a steady order and knows the neighbours', () => {
    const rows = [
      row({ id: 'z', studentNumber: 3, issues: ['answers'], openCount: 1 }),
      row({ id: 'y', studentNumber: 1, issues: ['duplicate'] }),
      row({ id: 'x', studentNumber: 2, problem: 'no_qr', status: 'unreadable', issues: ['identity'] }),
      row({ id: 'w', studentNumber: 4, reviewState: 'set_aside' }),
    ]
    expect(queueOf(rows, 'all').map((r) => r.id)).toEqual(['y', 'x', 'z'])
    expect(queueOf(rows, 'answers').map((r) => r.id)).toEqual(['z'])
    expect(queueOf(rows, 'qr').map((r) => r.id)).toEqual(['x'])
    expect(queueOf(rows, 'duplicate').map((r) => r.id)).toEqual(['y'])
    const n = neighbours(queueOf(rows, 'all'), 'x')
    expect([n.index, n.previous?.id, n.next?.id]).toEqual([1, 'y', 'z'])
    expect(neighbours(queueOf(rows, 'all'), 'nope').index).toBe(-1)
  })

  it('tells blocking issues from remarks, and labels the state', () => {
    expect(isBlocking('answers')).toBe(true)
    expect(isBlocking('duplicate')).toBe(true)
    expect(isBlocking('quality')).toBe(false)
    expect(isBlocking('key_outdated')).toBe(false)
    expect(stateLabel({ reviewState: 'pending', issues: [] }).label).toBe('อ่านครบ รอยืนยัน')
    expect(stateLabel({ reviewState: 'pending', issues: ['quality'] }).label).toBe('มีข้อสังเกต')
    expect(stateLabel({ reviewState: 'pending', issues: ['quality', 'answers'] }).label).toBe('ต้องตรวจทาน')
    expect(stateLabel({ reviewState: 'confirmed', issues: ['duplicate'] }).label).toBe('ยืนยันแล้ว')
    expect(stateLabel({ reviewState: 'set_aside', issues: [] }).label).toBe('ไม่ใช้ผลนี้')
  })

  it('sends only real changes to the server', () => {
    const rows = questionRows([raw(1, 'single', 2), raw(2, 'ambiguous', 1, 0), raw(3, 'single', 4)], { 1: 2, 2: -2, 3: 4 }, { 3: 1 }, null)
    // q1: same as the clear reading (dropped) · q2: decided · q3: correction taken back
    expect(changedCorrections({ 1: 2, 2: 1, 3: null }, rows)).toEqual({ 2: 1, 3: null })
    expect(changedCorrections({ 3: 1 }, rows)).toEqual({})
    expect(changedCorrections({ 1: 3 }, rows)).toEqual({ 1: 3 })
  })

  it('describes a history line in the teacher\'s words', () => {
    const none = { question: null, original: null, previous: null, value: null }
    expect(describeLog({ action: 'confirm', ...none }, THAI)).toBe('ยืนยันกระดาษ')
    expect(describeLog({ action: 'something_new', ...none }, THAI)).toBe('something_new')
    // a first decision: from what the machine read
    expect(describeLog({ action: 'answer', question: 3, original: { mark: -1 }, previous: null, value: 3 }, THAI)).toBe('แก้คำตอบข้อ 3: ฝนมากกว่าหนึ่งวง (เครื่องอ่าน) → ค')
    // a later change, and taking the correction back
    expect(describeLog({ action: 'answer', question: 3, original: { mark: -1 }, previous: 3, value: 0 }, THAI)).toBe('แก้คำตอบข้อ 3: ค → เว้นว่าง')
    expect(describeLog({ action: 'answer', question: 3, original: { mark: -1 }, previous: 3, value: null }, THAI)).toBe('แก้คำตอบข้อ 3: ค → ฝนมากกว่าหนึ่งวง (คืนค่าเครื่อง)')
  })

  it('summarises how sure the reader was', () => {
    const rows = questionRows([raw(1, 'single', 2, 0.98), raw(2, 'ambiguous', 1, 0.3), raw(3, 'single', 4, 0.9)], { 1: 2, 2: -2, 3: 4 }, null, null)
    const c = confidenceOf(rows)!
    expect(c.lowest).toBe(0.3)
    expect(c.lowestQ).toBe(2)
    expect(c.mean).toBeCloseTo((0.98 + 0.3 + 0.9) / 3, 6)
    expect(confidenceOf([])).toBeNull()
  })

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(204800)).toBe('200 KB')
    expect(formatBytes(5 * 1048576)).toBe('5.0 MB')
  })
})
