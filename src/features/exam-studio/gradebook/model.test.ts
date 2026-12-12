import { describe, expect, it } from 'vitest'

import {
  applyFilter, buildItems, countByState, decisionFor, newRequestKey, NO_FILTER, pendingText, planByRoom, reasonText, resultByRoom, selectable,
  type GradebookRoom, type GradebookStudent,
} from './model'

const s = (over: Partial<GradebookStudent>): GradebookStudent => ({
  studentId: 'x', studentCode: '71001', number: 1, firstName: 'ทดลอง', lastName: 'หนึ่ง',
  classroomId: 'A', classroomName: 'ม.4/1', columnId: 'colA', centerStatus: 'REVIEWED', reasons: [],
  total: 2500, fingerprint: 'f'.repeat(32), state: 'READY', pendingReason: null,
  cellRaw: null, cell: null, cellManual: false, cellUpdatedAt: null, same: false, editedAfterSync: false,
  itemState: null, itemScore: null, itemReason: null, itemAt: null, itemBy: null, ...over,
})
const room = (id: string, label: string | null): GradebookRoom => ({
  classroomId: id, name: `ห้อง ${id}`, columnId: label ? `col${id}` : null, columnLabel: label, columnMax: 3000, problems: [], candidates: [],
  students: 0, ready: 0, pending: 0, conflict: 0, synced: 0, skipped: 0, failed: 0, existing: 0,
})

describe('who may be chosen', () => {
  it('ready, conflict, failed and skipped students can be chosen; pending and saved ones cannot', () => {
    expect(selectable(s({ state: 'READY' }))).toBe(true)
    expect(selectable(s({ state: 'CONFLICT' }))).toBe(true)
    expect(selectable(s({ state: 'FAILED' }))).toBe(true)
    expect(selectable(s({ state: 'SKIPPED' }))).toBe(true)
    expect(selectable(s({ state: 'PENDING', total: null }))).toBe(false)
    expect(selectable(s({ state: 'SYNCED' }))).toBe(false)
  })
})

describe('an existing value is never overwritten unless the teacher chose so', () => {
  it('an empty cell is written', () => {
    expect(decisionFor(s({ cell: null }), new Set())).toBe('write')
  })
  it('a cell with the same value is "written" (the server answers unchanged and writes nothing)', () => {
    expect(decisionFor(s({ cell: 2500, cellRaw: 25 }), new Set())).toBe('write')
  })
  it('a different value is skipped by default and overwritten only when chosen', () => {
    const c = s({ studentId: 'c', state: 'CONFLICT', cell: 700, cellRaw: 7 })
    expect(decisionFor(c, new Set())).toBe('skip')
    expect(decisionFor(c, new Set(['c']))).toBe('overwrite')
  })
})

describe('the request', () => {
  it('sends the fingerprint seen and the gradebook value seen, unchanged; pending students are left out', () => {
    const items = buildItems([
      s({ studentId: 'a' }),
      s({ studentId: 'b', state: 'CONFLICT', cell: 733, cellRaw: '7.333' }),
      s({ studentId: 'p', state: 'PENDING', total: null, fingerprint: null }),
    ], new Set(['b']))
    expect(items).toEqual([
      { student_id: 'a', fingerprint: 'f'.repeat(32), action: 'write', expected: null },
      { student_id: 'b', fingerprint: 'f'.repeat(32), action: 'overwrite', expected: 7.333 },
    ])
  })
  it('each confirmation gets its own request key (a UUID)', () => {
    const a = newRequestKey()
    const b = newRequestKey()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(a).not.toBe(b)
  })
})

describe('the confirmation, per room', () => {
  it('counts writes, overwrites and skips per room, rooms with nothing chosen are left out', () => {
    const chosen = [
      s({ studentId: '1', classroomId: 'A' }),
      s({ studentId: '2', classroomId: 'A', state: 'CONFLICT', cell: 100, cellRaw: 1 }),
      s({ studentId: '3', classroomId: 'B', state: 'CONFLICT', cell: 100, cellRaw: 1 }),
    ]
    expect(planByRoom([room('A', 'สอบกลางภาค'), room('B', 'สอบกลางภาค'), room('C', null)], chosen, new Set(['3']))).toEqual([
      { classroomId: 'A', name: 'ห้อง A', columnLabel: 'สอบกลางภาค', write: 1, overwrite: 0, skip: 1 },
      { classroomId: 'B', name: 'ห้อง B', columnLabel: 'สอบกลางภาค', write: 0, overwrite: 1, skip: 0 },
    ])
  })
})

describe('results', () => {
  it('per room: done, skipped, conflict, failed', () => {
    expect(resultByRoom([
      { studentId: '1', classroomId: 'A', outcome: 'written', previous: null, score: 2500, reason: null },
      { studentId: '2', classroomId: 'A', outcome: 'unchanged', previous: 2500, score: 2500, reason: null },
      { studentId: '3', classroomId: 'A', outcome: 'changed', previous: 900, score: null, reason: 'x' },
      { studentId: '4', classroomId: 'B', outcome: 'failed', previous: null, score: null, reason: 'stale' },
      { studentId: '5', classroomId: 'B', outcome: 'skipped', previous: null, score: null, reason: null },
    ])).toEqual([
      { classroomId: 'A', done: 2, skipped: 0, conflict: 1, failed: 0 },
      { classroomId: 'B', done: 0, skipped: 1, conflict: 0, failed: 1 },
    ])
  })
  it('reasons are said in Thai', () => {
    expect(reasonText('failed', 'stale')).toContain('คะแนนต้นทางเปลี่ยน')
    expect(reasonText('failed', 'not_reviewed:ready_to_review')).toContain('ยังไม่ได้ยืนยัน')
    expect(reasonText('mapping', 'max_mismatch,formula')).toContain('คะแนนเต็ม')
    expect(pendingText({ pendingReason: 'exception', reasons: ['absent'] })).toContain('ไม่บันทึกเป็น 0')
    expect(pendingText({ pendingReason: 'written_incomplete', reasons: [] })).toContain('ยังไม่ครบ')
  })
})

describe('filters', () => {
  const rows = [s({ studentId: '1', classroomId: 'A', state: 'READY' }), s({ studentId: '2', classroomId: 'B', state: 'CONFLICT', studentCode: '72001', firstName: 'สมใจ' }), s({ studentId: '3', classroomId: 'B', state: 'PENDING' })]
  it('by room, state and search', () => {
    expect(applyFilter(rows, { ...NO_FILTER, room: 'B' }).map((r) => r.studentId)).toEqual(['2', '3'])
    expect(applyFilter(rows, { ...NO_FILTER, state: 'CONFLICT' }).map((r) => r.studentId)).toEqual(['2'])
    expect(applyFilter(rows, { ...NO_FILTER, query: '72001' }).map((r) => r.studentId)).toEqual(['2'])
    expect(applyFilter(rows, { ...NO_FILTER, query: 'สมใจ' }).map((r) => r.studentId)).toEqual(['2'])
    expect(countByState(rows)).toEqual({ READY: 1, PENDING: 1, CONFLICT: 1, SYNCED: 0, SKIPPED: 0, FAILED: 0 })
  })
})
