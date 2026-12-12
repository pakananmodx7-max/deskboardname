import { describe, expect, it } from 'vitest'

import {
  applyFilter, buildPublishItems, countByState, examStatus, filterOverview, isPartial, isRepublish, newRequestKey, NO_FILTER, NO_OVERVIEW_FILTER,
  planByRoom, publishable, reasonText, roomStatus, roomsOf, scoreText,
  type OverviewExam, type PubRoom, type PubStudent,
} from './model'

const fp = 'a'.repeat(32)
const s = (over: Partial<PubStudent>): PubStudent => ({
  studentId: 'x', studentCode: '71001', number: 1, firstName: 'ทดลอง', lastName: 'หนึ่ง', hasAccount: true,
  classroomId: 'A', classroomName: 'ม.4/1', columnLabel: 'สอบกลางภาค',
  state: 'READY_TO_PUBLISH', reason: null, centerStatus: 'REVIEWED', reasons: [],
  totalRaw: 26, total: 2600, objective: 1800, written: 800, fingerprint: fp, cell: 2600,
  published: null, publishedVersion: null, publishedAt: null, ...over,
})
const room = (id: string): PubRoom => ({
  classroomId: id, name: `ห้อง ${id}`, isTeacher: true, columnId: `col${id}`, columnLabel: 'สอบกลางภาค', columnMax: 3000, problems: [],
  students: 0, ready: 0, pending: 0, incomplete: 0, exception: 0, already: 0, published: 0,
})

describe('only ready students can be published', () => {
  it('READY_TO_PUBLISH is the only state that may be chosen', () => {
    expect(publishable(s({}))).toBe(true)
    for (const state of ['ALREADY_PUBLISHED', 'PENDING_REVIEW', 'INCOMPLETE', 'EXCEPTION'] as const) {
      expect(publishable(s({ state }))).toBe(false)
    }
  })
  it('a ready student with an older published score is a new version', () => {
    expect(isRepublish(s({ publishedVersion: 1, published: 2400 }))).toBe(true)
    expect(isRepublish(s({}))).toBe(false)
    expect(isRepublish(s({ state: 'ALREADY_PUBLISHED', publishedVersion: 1 }))).toBe(false)
  })
})

describe('what is sent to the server', () => {
  it('sends exactly what the teacher saw: fingerprint, raw total and the live version', () => {
    const items = buildPublishItems([
      s({ studentId: 'a', totalRaw: 26 }),
      s({ studentId: 'b', totalRaw: '18.25', total: 1825, publishedVersion: 2 }),
    ])
    expect(items).toEqual([
      { student_id: 'a', fingerprint: fp, score: 26, published_version: null },
      { student_id: 'b', fingerprint: fp, score: 18.25, published_version: 2 },
    ])
  })
  it('never sends a student who is not ready, and never turns a blank into 0', () => {
    const items = buildPublishItems([
      s({ studentId: 'p', state: 'PENDING_REVIEW', totalRaw: null, total: null }),
      s({ studentId: 'i', state: 'INCOMPLETE', totalRaw: null, total: null, reason: 'absent' }),
      s({ studentId: 'r', state: 'READY_TO_PUBLISH', totalRaw: null, total: null }),
      s({ studentId: 'ok' }),
    ])
    expect(items.map((i) => i.student_id)).toEqual(['ok'])
  })
  it('a zero that was marked is a real score and is sent as 0', () => {
    expect(buildPublishItems([s({ studentId: 'z', totalRaw: 0, total: 0 })])[0].score).toBe(0)
  })
})

describe('the confirmation summary per room', () => {
  const students = [
    s({ studentId: 'a1', classroomId: 'A' }),
    s({ studentId: 'a2', classroomId: 'A', publishedVersion: 1, published: 2000 }),
    s({ studentId: 'a3', classroomId: 'A', state: 'INCOMPLETE', totalRaw: null, total: null, reason: 'absent' }),
    s({ studentId: 'a4', classroomId: 'A', state: 'ALREADY_PUBLISHED', publishedVersion: 1, published: 2600 }),
    s({ studentId: 'b1', classroomId: 'B' }),
    s({ studentId: 'b2', classroomId: 'B' }),
  ]
  it('counts chosen, republished, left out and already published students of each chosen room', () => {
    const plan = planByRoom([room('A'), room('B')], students, new Set(['a1', 'a2', 'b1', 'b2']), new Set(['A', 'B']))
    expect(plan.find((p) => p.classroomId === 'A')).toMatchObject({ chosen: 2, republish: 1, leftOut: 1, notReady: 1, already: 1, students: 4 })
    expect(plan.find((p) => p.classroomId === 'B')).toMatchObject({ chosen: 2, republish: 0, leftOut: 0, notReady: 0 })
    expect(isPartial(plan)).toBe(true)
  })
  it('a whole room with every ready student chosen is not partial', () => {
    const plan = planByRoom([room('A'), room('B')], students, new Set(['b1', 'b2']), new Set(['B']))
    expect(plan).toHaveLength(1)
    expect(isPartial(plan)).toBe(false)
  })
  it('a ready student not chosen counts as left out (individual publication)', () => {
    const plan = planByRoom([room('B')], students, new Set(['b1']), new Set(['B']))
    expect(plan[0]).toMatchObject({ chosen: 1, leftOut: 1, notReady: 0 })
    expect(isPartial(plan)).toBe(true)
  })
  it('a not-ready student who was somehow chosen is not counted as published', () => {
    const plan = planByRoom([room('A')], students, new Set(['a3']), new Set(['A']))
    expect(plan[0].chosen).toBe(0)
  })
  it('the rooms of the chosen students become the scope', () => {
    expect([...roomsOf(students, new Set(['a1', 'b2']))].sort()).toEqual(['A', 'B'])
  })
})

describe('filters and counts', () => {
  const rows = [
    s({ studentId: '1', firstName: 'สมชาย', studentCode: '70001', classroomId: 'A' }),
    s({ studentId: '2', firstName: 'สมหญิง', studentCode: '70002', classroomId: 'B', state: 'PENDING_REVIEW' }),
    s({ studentId: '3', firstName: 'มานะ', studentCode: '70003', classroomId: 'B', state: 'ALREADY_PUBLISHED', publishedVersion: 1 }),
  ]
  it('filters by room, state, live score and search', () => {
    expect(applyFilter(rows, NO_FILTER)).toHaveLength(3)
    expect(applyFilter(rows, { ...NO_FILTER, room: 'B' }).map((r) => r.studentId)).toEqual(['2', '3'])
    expect(applyFilter(rows, { ...NO_FILTER, state: 'PENDING_REVIEW' }).map((r) => r.studentId)).toEqual(['2'])
    expect(applyFilter(rows, { ...NO_FILTER, state: 'live' }).map((r) => r.studentId)).toEqual(['3'])
    expect(applyFilter(rows, { ...NO_FILTER, query: 'สม' })).toHaveLength(2)
    expect(applyFilter(rows, { ...NO_FILTER, query: '70003' }).map((r) => r.studentId)).toEqual(['3'])
  })
  it('counts every state', () => {
    expect(countByState(rows)).toEqual({ READY_TO_PUBLISH: 1, ALREADY_PUBLISHED: 1, PENDING_REVIEW: 1, INCOMPLETE: 0, EXCEPTION: 0 })
  })
})

describe('overview status', () => {
  it('room status', () => {
    expect(roomStatus({ students: 3, published: 3, ready: 0 })).toBe('all')
    expect(roomStatus({ students: 3, published: 1, ready: 1 })).toBe('partial')
    expect(roomStatus({ students: 3, published: 0, ready: 2 })).toBe('none')
    expect(roomStatus({ students: 3, published: 0, ready: 0 })).toBe('nothing_ready')
  })
  it('exam status: a score that changed after publishing comes first', () => {
    expect(examStatus({ students: 3, ready: 1, published: 3, outdated: 1 })).toBe('outdated')
    expect(examStatus({ students: 3, ready: 0, published: 3, outdated: 0 })).toBe('published')
    expect(examStatus({ students: 3, ready: 1, published: 1, outdated: 0 })).toBe('partial')
    expect(examStatus({ students: 3, ready: 2, published: 0, outdated: 0 })).toBe('ready')
    expect(examStatus({ students: 3, ready: 0, published: 0, outdated: 0 })).toBe('waiting')
  })
  const exam = (over: Partial<OverviewExam>): OverviewExam => ({
    examId: 'e', title: 'สอบกลางภาค', examType: 'midterm', status: 'ready', academicYear: '2569', semester: '1', examDate: null, maxScore: 3000,
    subject: { id: 's1', name: 'สังคมศึกษา', code: 'ส31101' }, students: 2, ready: 2, pending: 0, incomplete: 0, exception: 0, published: 0, outdated: 0,
    lastPublishedAt: null, rooms: [{ classroomId: 'A', name: 'ม.4/1', students: 2, ready: 2, published: 0, notReady: 0 }], ...over,
  })
  it('filters exams by subject, room, type, term, year, status and search', () => {
    const rows = [exam({ examId: '1' }), exam({ examId: '2', examType: 'final', semester: '2', subject: { id: 's2', name: 'คณิตศาสตร์', code: null }, published: 2, ready: 0, rooms: [{ classroomId: 'B', name: 'ม.4/2', students: 2, ready: 0, published: 2, notReady: 0 }] })]
    expect(filterOverview(rows, NO_OVERVIEW_FILTER)).toHaveLength(2)
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, subject: 's2' }).map((e) => e.examId)).toEqual(['2'])
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, room: 'A' }).map((e) => e.examId)).toEqual(['1'])
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, type: 'final' }).map((e) => e.examId)).toEqual(['2'])
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, semester: '1' }).map((e) => e.examId)).toEqual(['1'])
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, year: '2568' })).toHaveLength(0)
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, status: 'published' }).map((e) => e.examId)).toEqual(['2'])
    expect(filterOverview(rows, { ...NO_OVERVIEW_FILTER, query: 'ส31101' }).map((e) => e.examId)).toEqual(['1'])
  })
})

describe('labels', () => {
  it('absent and make-up say they are not 0', () => {
    expect(reasonText('absent')).toContain('ไม่ใช่ 0')
    expect(reasonText('makeup')).toContain('ไม่ใช่ 0')
    expect(reasonText(null)).toBe('')
    expect(reasonText('something_new')).toBe('something_new')
  })
  it('a blank score shows a dash, never 0', () => {
    expect(scoreText(null)).toBe('–')
    expect(scoreText(0)).toBe('0')
    expect(scoreText(2625)).toBe('26.25')
  })
  it('request keys are uuids and differ', () => {
    const a = newRequestKey(); const b = newRequestKey()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(a).not.toBe(b)
  })
})
