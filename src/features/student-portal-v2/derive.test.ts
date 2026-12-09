import { describe, expect, it } from 'vitest'

import type { MyAssignment, MyAttendanceRecord } from '@/types/student-portal'

import { attendanceByDay, attendanceBySubject, attendanceStats, dueLabel, formatPercent, scoreOverview, summarizeWork, thaiDate, workState } from './derive'

const A = (o: Partial<MyAssignment>): MyAssignment => ({
  id: o.id ?? Math.random().toString(36).slice(2), subjectId: 's1', subjectName: 'คณิตศาสตร์', classroomId: 'c1', classroomName: 'ม.1/1',
  title: o.title ?? 'งาน', description: null, maxScore: 10, dueDate: null, status: 'not_submitted', score: null, reviewedAt: null, ...o,
})
const R = (o: Partial<MyAttendanceRecord>): MyAttendanceRecord => ({
  sessionId: Math.random().toString(36).slice(2), classroomId: 'c1', classroomName: 'ม.1/1', subjectId: 's1', subjectName: 'คณิตศาสตร์', periodNumber: 1, attendanceDate: '2026-12-01', status: 'present', ...o,
})

describe('work states: a 0 is a score, "no score" is never 0', () => {
  it('reads the state from the stored status and score', () => {
    expect(workState(A({ score: 0, status: 'submitted' }))).toBe('scored')
    expect(workState(A({ score: 0, status: 'not_submitted' }))).toBe('scored')
    expect(workState(A({ status: 'submitted' }))).toBe('awaiting')
    expect(workState(A({ status: 'late' }))).toBe('awaiting')
    expect(workState(A({ status: 'excused' }))).toBe('excused')
    expect(workState(A({ status: 'missing' }))).toBe('not_turned_in')
    expect(workState(A({ status: 'not_submitted' }))).toBe('not_turned_in')
  })

  it('work to do: not turned in only (excused is not owed), overdue split from upcoming, soonest first', () => {
    const w = summarizeWork([
      A({ id: 'a', dueDate: '2026-12-05' }),
      A({ id: 'b', dueDate: '2026-12-20' }),
      A({ id: 'c', dueDate: '2026-12-10' }),
      A({ id: 'd' }),
      A({ id: 'e', status: 'excused', dueDate: '2026-12-01' }),
      A({ id: 'f', status: 'submitted' }),
      A({ id: 'g', score: 7 }),
    ], '2026-12-09')
    expect(w.overdue.map((a) => a.id)).toEqual(['a'])
    expect(w.upcoming.map((a) => a.id)).toEqual(['c', 'b', 'd'])
    expect([w.awaiting, w.scored, w.total]).toEqual([1, 1, 7])
  })
})

describe('scores: the system’s total is kept, and the marked-only figure is separate', () => {
  it('groups by subject; earned counts 0; possibleAll counts every assignment; possibleScored only the marked ones', () => {
    const o = scoreOverview([
      A({ score: 8, reviewedAt: '2026-12-02T10:00:00Z' }),
      A({ score: 0, reviewedAt: '2026-12-03T10:00:00Z' }),
      A({ status: 'submitted' }),
      A({ status: 'not_submitted' }),
      A({ status: 'excused' }),
      A({ subjectId: 's2', subjectName: 'ภาษาไทย', score: 5, maxScore: 5 }),
    ])
    const math = o.subjects.find((s) => s.subjectId === 's1')!
    expect([math.earned, math.possibleAll, math.possibleScored]).toEqual([8, 50, 20])
    expect([math.scoredCount, math.awaitingCount, math.notTurnedInCount, math.excusedCount]).toEqual([2, 1, 1, 1])
    expect(math.lastScoredAt).toBe('2026-12-03T10:00:00Z')
    expect([o.earned, o.possibleAll, o.possibleScored, o.scoredCount, o.total]).toEqual([13, 55, 25, 3, 6])
    expect(o.subjects.map((s) => s.subjectName)).toEqual(['คณิตศาสตร์', 'ภาษาไทย'])
  })
})

describe('attendance: the system’s one rule', () => {
  it('rate = present ÷ recorded sessions; nothing recorded → no rate (never 0%)', () => {
    expect(attendanceStats([R({}), R({ status: 'late' }), R({ status: 'absent' }), R({ status: 'leave' })])).toEqual({ present: 1, late: 1, leave: 1, absent: 1, total: 4, rate: 25 })
    expect(attendanceStats([]).rate).toBeNull()
  })

  it('per subject (homeroom sessions first), and one status per day — the most serious', () => {
    const list = [R({}), R({ subjectId: null, subjectName: null }), R({ subjectId: 's2', subjectName: 'ภาษาไทย', status: 'absent' }), R({ status: 'late', attendanceDate: '2026-12-01' })]
    expect(attendanceBySubject(list).map((s) => [s.label, s.total])).toEqual([['เช็กชื่อประจำห้อง ม.1/1', 1], ['คณิตศาสตร์', 2], ['ภาษาไทย', 1]])
    expect(attendanceByDay(list).get('2026-12-01')!.status).toBe('absent')
  })
})

describe('formatting', () => {
  it('Thai dates, due labels and percentages', () => {
    expect(thaiDate('2026-12-09')).toBe('9 ธ.ค. 69')
    expect(thaiDate('2026-12-09', { full: true })).toBe('9 ธันวาคม 2569')
    expect(dueLabel('2026-12-08', '2026-12-09')).toBe('เลยกำหนด 1 วัน')
    expect(dueLabel('2026-12-09', '2026-12-09')).toBe('ครบกำหนดวันนี้')
    expect(dueLabel('2026-12-12', '2026-12-09')).toBe('อีก 3 วัน · 12 ธ.ค. 69')
    expect(formatPercent(null)).toBe('-')
    expect(formatPercent(87.5)).toBe('87.5%')
    expect(formatPercent(100)).toBe('100%')
  })
})
