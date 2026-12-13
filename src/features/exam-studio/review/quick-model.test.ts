import { describe, expect, it } from 'vitest'

import { questionRows, type MarkedQuestion, type RawQuestion, type ReviewRow } from './model'
import { batchSummary, categoryOf, nextOpen, positionInSheet, quickQueue, stopKey, stopsOf, uncertainQuestions, whyUncertain, type Stop } from './quick-model'

const row = (over: Partial<ReviewRow>): ReviewRow => ({
  id: 'r1', batchId: 'b1', sourceName: 'a.pdf', sourcePage: 1, imagePath: 'p', imageRemoved: false, status: 'read', problem: null,
  reviewState: 'pending', issues: [], openCount: 0, studentId: 's1', studentName: 'นักเรียน ทดสอบ', studentNumber: 1, studentCode: '10001',
  classroomId: 'c1', classroomName: 'ห้องทดสอบ', setLabel: '', sheetCode: 'AAAA', manualIdentity: false, preliminaryScore: 10, reviewedScore: 10,
  sectionMax: 20, corrections: 0, rereadOf: null, setAsideReason: null, createdAt: '2026-01-01T00:00:00Z', geometryVerdict: 'ok', ...over,
})

describe('quick review — which workflow a sheet goes to', () => {
  it('a clean sheet is auto-read and never shown again', () => {
    expect(categoryOf(row({}))).toBe('auto_read')
  })
  it('only open answers with QR and geometry fine are answer_uncertain', () => {
    expect(categoryOf(row({ status: 'needs_review', issues: ['answers'], openCount: 2 }))).toBe('answer_uncertain')
    // a soft note (quality / older key) does not keep it out
    expect(categoryOf(row({ status: 'needs_review', issues: ['answers', 'quality'], openCount: 1, problem: 'quality' }))).toBe('answer_uncertain')
  })
  it('geometry that did not pass is never offered for answer choices', () => {
    expect(categoryOf(row({ status: 'unreadable', problem: 'frame', issues: ['unreadable'], geometryVerdict: 'retake' }))).toBe('geometry_failed')
    expect(categoryOf(row({ status: 'needs_review', issues: ['answers'], openCount: 3, geometryVerdict: 'review' }))).toBe('geometry_failed')
    expect(categoryOf(row({ status: 'unreadable', problem: 'low_resolution', issues: ['unreadable'] }))).toBe('geometry_failed')
  })
  it('QR problems, duplicates and unreadable pages have their own workflows', () => {
    expect(categoryOf(row({ status: 'unreadable', problem: 'no_qr', issues: ['identity'], studentId: null }))).toBe('qr_unresolved')
    expect(categoryOf(row({ status: 'read', issues: ['student'], studentId: null }))).toBe('qr_unresolved')
    expect(categoryOf(row({ status: 'needs_review', problem: 'duplicate', issues: ['answers', 'duplicate'], openCount: 2 }))).toBe('duplicate_scan')
    expect(categoryOf(row({ status: 'unreadable', problem: 'no_sheet', issues: ['unreadable'], geometryVerdict: null }))).toBe('unreadable')
  })
  it('another blocking issue keeps it out of the quick pass', () => {
    expect(categoryOf(row({ status: 'needs_review', issues: ['answers', 'missing'], openCount: 1 }))).toBe('other')
    expect(categoryOf(row({ status: 'read', issues: ['no_key'] }))).toBe('other')
  })
  it('confirmed and set-aside results are not part of the pass', () => {
    expect(categoryOf(row({ reviewState: 'confirmed', issues: ['answers'], openCount: 1 }))).toBe('done')
    expect(categoryOf(row({ reviewState: 'set_aside' }))).toBe('done')
  })
  it('readings made before the geometry gate are treated as passed', () => {
    expect(categoryOf(row({ status: 'needs_review', issues: ['answers'], openCount: 1, geometryVerdict: null }))).toBe('answer_uncertain')
  })
})

describe('quick review — order and walk', () => {
  it('walks the uncertain sheets in scan order only', () => {
    const rows = [
      row({ id: 'c', createdAt: '2026-01-01T00:00:03Z', status: 'needs_review', issues: ['answers'], openCount: 1 }),
      row({ id: 'a', createdAt: '2026-01-01T00:00:01Z', status: 'needs_review', issues: ['answers'], openCount: 2 }),
      row({ id: 'clean', createdAt: '2026-01-01T00:00:00Z' }),
      row({ id: 'qr', createdAt: '2026-01-01T00:00:02Z', status: 'unreadable', problem: 'no_qr', issues: ['identity'] }),
    ]
    expect(quickQueue(rows).map((r) => r.id)).toEqual(['a', 'c'])
  })

  it('asks only about open questions with a picture region, never a row off the template', () => {
    const raw: RawQuestion[] = [1, 2, 3, 4].map((q) => ({ q, fill: [0, 0, 0, 0], cls: q === 1 ? 'single' : 'ambiguous', detected: q === 1 ? 1 : null, conf: q === 1 ? 1 : 0.1, level: q === 1 ? 'high' : 'review', region: [0, 0, 10, 10] }))
    const marked: MarkedQuestion[] = [
      { q: 1, read: 1, corrected: null, key: 1, outcome: 'correct' },
      { q: 2, read: -2, corrected: null, key: 1, outcome: 'open' },
      { q: 3, read: -2, corrected: 2, key: 1, outcome: 'wrong' },
      { q: 4, read: -2, corrected: null, key: 1, outcome: 'open' },
    ]
    const rows = questionRows(raw, { 1: 1, 2: -2, 3: -2, 4: -2 }, { 3: 2 }, marked)
    expect(uncertainQuestions(rows, new Set())).toEqual([2, 4])
    expect(uncertainQuestions(rows, new Set([4]))).toEqual([2])
  })

  it('goes question by question, then to the next sheet, and keeps skipped ones open', () => {
    const stops = stopsOf([[2, 5], [7], [1, 3]])
    const decided = new Set<string>(); const skipped = new Set<string>()
    let at: Stop | null = nextOpen(stops, null, decided, skipped)
    const seen: string[] = []
    while (at) {
      seen.push(stopKey(at))
      if (at.sheet === 1) skipped.add(stopKey(at)); else decided.add(stopKey(at))
      at = nextOpen(stops, at, decided, skipped)
    }
    expect(seen).toEqual(['0:2', '0:5', '1:7', '2:1', '2:3'])
    // skipping is not reviewing: the skipped question comes back on the return pass
    expect(nextOpen(stops, null, decided, skipped)).toBeNull()
    expect(nextOpen(stops, null, decided, skipped, true)).toEqual({ sheet: 1, q: 7 })
  })

  it('comes back to an earlier question skipped past', () => {
    const stops = stopsOf([[1, 2, 3]])
    const decided = new Set(['0:2', '0:3']); const skipped = new Set<string>()
    expect(nextOpen(stops, { sheet: 0, q: 3 }, decided, skipped)).toEqual({ sheet: 0, q: 1 })
  })

  it('a sheet still loading stands in as one stop', () => {
    expect(stopsOf([[4], null])).toEqual([{ sheet: 0, q: 4 }, { sheet: 1, q: -1 }])
  })

  it('says which question of the sheet this is', () => {
    const stops = stopsOf([[2, 5, 9], [1]])
    expect(positionInSheet(stops, { sheet: 0, q: 5 })).toEqual({ index: 2, count: 3 })
    expect(positionInSheet(stops, { sheet: 1, q: 1 })).toEqual({ index: 1, count: 1 })
  })

  it('explains why the reader did not decide', () => {
    expect(whyUncertain({ cls: 'multiple', read: -1 })).toContain('มากกว่าหนึ่งวง')
    expect(whyUncertain({ cls: 'partial', read: -2 })).toContain('จาง')
    expect(whyUncertain({ cls: 'ambiguous', read: -2 })).toContain('ไม่ตัดสินเอง')
  })
})

describe('quick review — batch summary', () => {
  it('counts every kind and says when the quick pass is complete', () => {
    const rows = [
      row({ id: 'auto' }),
      row({ id: 'fixed' }), // was uncertain, now has no open question
      row({ id: 'open', status: 'needs_review', issues: ['answers'], openCount: 1 }),
      row({ id: 'geo', status: 'unreadable', problem: 'frame', issues: ['unreadable'], geometryVerdict: 'retake' }),
      row({ id: 'qr', status: 'unreadable', problem: 'no_qr', issues: ['identity'] }),
      row({ id: 'dup', problem: 'duplicate', issues: ['duplicate'] }),
      row({ id: 'none', status: 'unreadable', problem: 'no_sheet', issues: ['unreadable'], geometryVerdict: null }),
    ]
    const s = batchSummary(rows, new Set(['fixed', 'open']))
    expect(s).toMatchObject({ total: 7, autoRead: 1, reviewedByHand: 1, stillOpen: 1, retake: 1, qr: 1, duplicate: 1, unreadable: 1, reviewComplete: false })
    const after = batchSummary(rows.filter((r) => r.id !== 'open'), new Set(['fixed']))
    expect(after.reviewComplete).toBe(true)
  })
})
