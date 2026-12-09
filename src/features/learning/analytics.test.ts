import { describe, expect, it } from 'vitest'

import { analyticsCsv, csvCell, learningAnalytics, type AFilter, type ALesson, type AProgress, type AStudent } from './analytics'

const st = (id: string, n: number): AStudent => ({ id, name: `นักเรียน ${id}`, number: n, code: `S${n}` })
const ls = (id: string, unitId: string, unitNo: number, order: number): ALesson => ({ id, title: id, unitId, unitTitle: unitId, unitNo, order })
const pr = (studentId: string, lessonId: string, status: AProgress['status'], at: string, classroomId = 'A'): AProgress => ({ studentId, lessonId, classroomId, status, firstOpenedAt: at, lastOpenedAt: at, completedAt: status === 'completed' ? at : null })
const all: AFilter = { unitId: 'all', lessonId: 'all', status: 'all', from: null, to: null }
const students = [st('a', 1), st('b', 2), st('c', 3)]
const lessons = [ls('l2', 'u1', 1, 2), ls('l1', 'u1', 1, 1), ls('m1', 'u2', 2, 1)]
const progress = [
  pr('a', 'l1', 'completed', '2026-01-02T03:00:00Z'), pr('a', 'l2', 'completed', '2026-01-03T03:00:00Z'), pr('a', 'm1', 'completed', '2026-01-05T03:00:00Z'),
  pr('b', 'l1', 'in_progress', '2026-01-04T03:00:00Z'),
  pr('x', 'l1', 'completed', '2026-01-04T03:00:00Z'), // not on this roster
  pr('c', 'l1', 'completed', '2026-01-04T03:00:00Z', 'B'), // another classroom
]

describe('learningAnalytics', () => {
  it('counts eligible, started, marked and completed-all for the classroom only', () => {
    const a = learningAnalytics(students, lessons, progress, 'A', all)
    expect([a.eligible, a.started, a.markedAny, a.completedAll]).toEqual([3, 2, 1, 1])
    expect(a.lessons.map((l) => [l.lesson.id, l.opened, l.completed])).toEqual([['l1', 2, 1], ['l2', 1, 1], ['m1', 1, 1]])
    expect(a.units.map((u) => [u.unitId, u.lessons, u.opened, u.completed])).toEqual([['u1', 2, 3, 2], ['u2', 1, 1, 1]])
    expect(a.students.map((s) => [s.student.id, s.state, s.opened, s.completed])).toEqual([['a', 'completed', 3, 3], ['b', 'in_progress', 1, 0], ['c', 'not_started', 0, 0]])
  })
  it('filters by unit, status and the date of the latest activity', () => {
    expect(learningAnalytics(students, lessons, progress, 'A', { ...all, unitId: 'u1', status: 'completed' }).students.map((s) => s.student.id)).toEqual(['a'])
    expect(learningAnalytics(students, lessons, progress, 'A', { ...all, from: '2026-01-04', to: '2026-01-04' }).students.map((s) => s.student.id)).toEqual(['b'])
  })
})

describe('CSV export', () => {
  it('quotes cells and neutralises formula-looking values', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell(null)).toBe('""')
    const csv = analyticsCsv(learningAnalytics(students, lessons, progress, 'A', all).students, (iso) => iso.slice(0, 10))
    expect(csv.startsWith('\uFEFF"เลขที่"')).toBe(true)
    expect(csv).toContain('"1","S1","นักเรียน a","3","3","3","2026-01-05"')
  })
})
