import { describe, expect, it } from 'vitest'

import type { PubDetail, PubStudent } from './model'
import {
  NEW_COLUMN, buildQuickPlan, choices, failedRooms, groupOf, planChannel, resolveRequests, roomOutcomes,
  type ChannelColumn, type ChannelRoom, type Channels,
} from './quick-publish'

const colm = (over: Partial<ChannelColumn>): ChannelColumn => ({ id: 'c', label: 'สอบกลางภาค', maxScore: 1000, linked: false, named: false, problems: [], ...over })
const room = (over: Partial<ChannelRoom>): ChannelRoom => ({
  classroomId: 'A', name: 'ม.3/1', currentColumnId: null, currentLabel: null, currentProblems: null, roomProblems: [], columns: [],
  proposal: 'create', proposedColumnId: null, newLabel: 'สอบกลางภาค', ...over,
})
const st = (over: Partial<PubStudent>): PubStudent => ({
  studentId: 'x', studentCode: '91001', number: 1, firstName: 'ทดลอง', lastName: 'หนึ่ง', hasAccount: true,
  classroomId: 'A', classroomName: 'ม.3/1', columnLabel: null, state: 'PENDING_REVIEW', reason: 'mapping', centerStatus: 'REVIEWED', reasons: [],
  totalRaw: 8, total: 800, objective: null, written: 800, fingerprint: 'f'.repeat(32), cell: null, published: null, publishedVersion: null, publishedAt: null, ...over,
})
const detail = (students: PubStudent[]): PubDetail => ({
  examId: 'e', title: 'สอบกลางภาค', examType: 'midterm', status: 'ready', maxScore: 1000, academicYear: '2569', semester: '2', examDate: null,
  subject: null, noticeText: '', rooms: [], students, versions: [], notices: { pending: 0, sent: 0, failed: 0, cancelled: 0 },
})
const channels = (rooms: ChannelRoom[]): Channels => ({ examId: 'e', title: 'สอบกลางภาค', status: 'ready', maxScore: 1000, academicYear: '2569', semester: '2', subject: null, rooms })

describe('the column of a room', () => {
  it('keep: the room already points at a usable column — nothing is sent', () => {
    const p = planChannel(room({ proposal: 'keep', currentColumnId: 'c', currentLabel: 'สอบกลางภาค', currentProblems: [], columns: [colm({})] }), 1000)
    expect(p).toMatchObject({ tone: 'ok', title: 'ใช้ช่องคะแนนเดิม', request: null, needsChoice: false })
  })
  it('reuse: the one matching column is used, by id', () => {
    const p = planChannel(room({ proposal: 'reuse', proposedColumnId: 'c1', columns: [colm({ id: 'c1', named: true })] }), 1000)
    expect(p.request).toEqual({ classroom_id: 'A', action: 'use', column_id: 'c1' })
    expect(p.detail).toContain('ชื่อตรงกับรายการสอบ')
  })
  it('create: a new column named after the exam with the exam full marks', () => {
    const p = planChannel(room({ proposal: 'create', newLabel: 'สอบกลางภาค (เต็ม 10)' }), 1000)
    expect(p).toMatchObject({ tone: 'new', title: 'สร้างช่องคะแนนใหม่', request: { classroom_id: 'A', action: 'create' } })
    expect(p.detail).toContain('สอบกลางภาค (เต็ม 10)')
    expect(p.detail).toContain('10')
  })
  it('choose: several matching columns — nothing is picked until the teacher chooses', () => {
    const r = room({ proposal: 'choose', columns: [colm({ id: 'c1', named: true }), colm({ id: 'c2', named: true, label: 'สอบ กลางภาค' }), colm({ id: 'c3', label: 'งานกลุ่ม' })] })
    const waiting = planChannel(r, 1000)
    expect(waiting).toMatchObject({ tone: 'ask', title: 'พบช่องซ้ำ เลือกช่องที่จะใช้', request: null, needsChoice: true })
    expect(planChannel(r, 1000, 'c2').request).toEqual({ classroom_id: 'A', action: 'use', column_id: 'c2' })
    expect(planChannel(r, 1000, NEW_COLUMN).request).toEqual({ classroom_id: 'A', action: 'create' })
    expect(planChannel(r, 1000, 'not-offered').needsChoice).toBe(true)
  })
  it('choices: usable matching columns first, then the other usable ones; unusable ones never offered', () => {
    const r = room({ columns: [colm({ id: 'other' }), colm({ id: 'm', named: true }), colm({ id: 'bad', named: true, problems: ['max_mismatch'] }), colm({ id: 'l', linked: true })] })
    expect(choices(r).map((c) => c.id)).toEqual(['m', 'l', 'other'])
  })
  it('blocked: the room problem is shown and nothing is sent', () => {
    const p = planChannel(room({ proposal: 'blocked', roomProblems: ['not_room_teacher'] }), 1000)
    expect(p).toMatchObject({ tone: 'blocked', request: null })
    expect(p.detail).toContain('ไม่ใช่ครูเจ้าของสมุดคะแนน')
  })
  it('a current column with other full marks is reported as not matching the exam', () => {
    const p = planChannel(room({ proposal: 'create', currentColumnId: 'old', currentLabel: 'สอบกลางภาค', currentProblems: ['max_mismatch'] }), 1000)
    expect(p.mismatch).toContain('ช่องคะแนนไม่ตรงกับรายการสอบ')
    expect(p.mismatch).toContain('คะแนนเต็มของช่องไม่เท่ากับ')
  })
})

describe('students: who is saved and published, who is only listed', () => {
  const none = new Set<string>()
  it('ready, or confirmed and only waiting for a gradebook column → saved and published', () => {
    expect(groupOf(st({ state: 'READY_TO_PUBLISH', reason: null }), none)).toBe('publish')
    expect(groupOf(st({ reason: 'mapping' }), none)).toBe('publish')
    expect(groupOf(st({ reason: 'not_in_gradebook' }), none)).toBe('publish')
    expect(groupOf(st({ state: 'READY_TO_PUBLISH', reason: 'changed_since_published', publishedVersion: 1 }), none)).toBe('republish')
  })
  it('never 0 for absent or make-up, never an overwrite of a different gradebook value, never an unconfirmed total', () => {
    expect(groupOf(st({ state: 'INCOMPLETE', reason: 'absent', centerStatus: 'ABSENT', total: null }), none)).toBe('absent')
    expect(groupOf(st({ state: 'INCOMPLETE', reason: 'makeup', centerStatus: 'MAKEUP', total: null }), none)).toBe('absent')
    expect(groupOf(st({ state: 'EXCEPTION', reason: 'gradebook_differs' }), none)).toBe('gradebook_differs')
    expect(groupOf(st({ state: 'PENDING_REVIEW', reason: 'ready_to_review', centerStatus: 'READY_TO_REVIEW' }), none)).toBe('not_confirmed')
    expect(groupOf(st({ state: 'INCOMPLETE', reason: 'waiting_for_written', centerStatus: 'INCOMPLETE' }), none)).toBe('not_confirmed')
    // "mapping" alone is not enough: the total must be confirmed
    expect(groupOf(st({ state: 'PENDING_REVIEW', reason: 'mapping', centerStatus: 'READY_TO_REVIEW' }), none)).toBe('not_confirmed')
  })
  it('a student of a blocked room is listed apart; already published stays as it is', () => {
    expect(groupOf(st({ state: 'READY_TO_PUBLISH', reason: null }), new Set(['A']))).toBe('blocked_room')
    expect(groupOf(st({ state: 'ALREADY_PUBLISHED', reason: null }), new Set(['A']))).toBe('already')
  })
})

describe('the plan of the popup', () => {
  const rooms = [
    room({ classroomId: 'A', name: 'ม.3/1', proposal: 'create' }),
    room({ classroomId: 'B', name: 'ม.3/2', proposal: 'choose', columns: [colm({ id: 'b1', named: true }), colm({ id: 'b2', named: true })] }),
    room({ classroomId: 'C', name: 'ม.3/3', proposal: 'blocked', roomProblems: ['term_mismatch'] }),
    room({ classroomId: 'D', name: 'ม.3/4', proposal: 'keep', currentColumnId: 'd1', currentProblems: [], columns: [colm({ id: 'd1' })] }),
  ]
  const students = [
    st({ studentId: 'a1', classroomId: 'A' }), st({ studentId: 'a2', classroomId: 'A', state: 'INCOMPLETE', reason: 'absent', centerStatus: 'ABSENT' }),
    st({ studentId: 'b1', classroomId: 'B' }), st({ studentId: 'c1', classroomId: 'C' }),
    st({ studentId: 'd1', classroomId: 'D', state: 'READY_TO_PUBLISH', reason: null }), st({ studentId: 'd2', classroomId: 'D', state: 'ALREADY_PUBLISHED', reason: null }),
  ]
  it('waits for the choice; counts only the rooms that can go now', () => {
    const p = buildQuickPlan(channels(rooms), detail(students), {})
    expect(p.waiting).toBe(true)
    expect(p.activeRooms).toEqual(['A', 'D'])
    expect(p.expected).toBe(2) // a1 + d1 (b1 waits for the choice, c1 is in a blocked room)
    expect(p.groups.absent.map((s) => s.studentId)).toEqual(['a2'])
    expect(p.groups.blocked_room.map((s) => s.studentId)).toEqual(['c1'])
    expect(resolveRequests(p)).toEqual([{ classroom_id: 'A', action: 'create' }])
  })
  it('after the choice: three active rooms, one request per room that needs one', () => {
    const p = buildQuickPlan(channels(rooms), detail(students), { B: 'b2' })
    expect(p.waiting).toBe(false)
    expect(p.expected).toBe(3)
    expect(resolveRequests(p)).toEqual([{ classroom_id: 'A', action: 'create' }, { classroom_id: 'B', action: 'use', column_id: 'b2' }])
  })
  it('nothing to do when every room is blocked', () => {
    expect(buildQuickPlan(channels([rooms[2]]), detail([]), {}).nothingToDo).toBe(true)
  })
  it('the result per room, and which rooms to send again', () => {
    const p = buildQuickPlan(channels(rooms), detail(students), { B: 'b1' })
    const resolved = [
      { classroomId: 'A', outcome: 'created' as const, columnId: 'n', label: 'สอบกลางภาค', message: null },
      { classroomId: 'B', outcome: 'failed' as const, columnId: null, label: null, message: 'จำลองความขัดข้อง' },
    ]
    const out = roomOutcomes(p, resolved, [{ classroomId: 'A', outcome: 'written' }, { classroomId: 'D', outcome: 'conflict' }], new Set(['a1']), students)
    expect(out.find((o) => o.classroomId === 'A')).toMatchObject({ column: 'created', saved: 1, published: 1 })
    expect(out.find((o) => o.classroomId === 'B')).toMatchObject({ column: 'failed', message: 'จำลองความขัดข้อง', saved: 0 })
    expect(out.find((o) => o.classroomId === 'C')).toMatchObject({ column: 'none' })
    expect(out.find((o) => o.classroomId === 'D')).toMatchObject({ column: 'kept', conflicts: 1 })
    expect(failedRooms(resolved)).toEqual(['B'])
  })
})
