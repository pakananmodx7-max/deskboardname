import { describe, expect, it } from 'vitest'

import type { MyAssignment, MyAttendanceRecord } from '@/types/student-portal'

import { courseStats, termLabel } from './courses'

const a = (p: Partial<MyAssignment>): MyAssignment => ({ id: 'x', subjectId: 's', subjectName: 'S', classroomId: 'c', classroomName: 'C', title: 't', description: null, maxScore: 10, dueDate: null, status: 'not_submitted', score: null, reviewedAt: null, ...p })
const r = (p: Partial<MyAttendanceRecord>): MyAttendanceRecord => ({ sessionId: 'x', classroomId: 'c', classroomName: 'C', subjectId: 's', subjectName: 'S', periodNumber: 1, attendanceDate: '2026-12-01', status: 'present', ...p })

describe('courseStats', () => {
  it('uses only this course\'s rows and the existing formulas', () => {
    const stats = courseStats(
      { subjectId: 's', classroomId: 'c' },
      [a({ status: 'submitted', score: 8 }), a({ status: 'submitted', score: 0 }), a({}), a({ subjectId: 'other', score: 10, status: 'submitted' })],
      [r({}), r({ status: 'absent' }), r({ subjectId: null }), r({ subjectId: 'other' })],
      { units: 2, lessons: 4, completed: 1, started: 2, lastOpened: null },
    )
    expect(stats).toMatchObject({ earned: 8, possibleAll: 30, pending: 1, attendanceRate: 50, attendanceRecorded: 2, units: 2, lessons: 4, completed: 1, progress: 25 })
    expect(stats.scorePercent).toBeCloseTo(26.67, 1)
  })

  it('has no percentages when nothing exists yet (never a fake 0%)', () => {
    const stats = courseStats({ subjectId: 's', classroomId: 'c' }, [], [], undefined)
    expect(stats.scorePercent).toBeNull()
    expect(stats.attendanceRate).toBeNull()
    expect(stats.progress).toBeNull()
  })

  it('labels a term', () => {
    expect(termLabel({ academicYear: '2569', semester: '2' })).toBe('ภาคเรียนที่ 2 · ปีการศึกษา 2569')
    expect(termLabel({ academicYear: null, semester: null })).toBe('ไม่ระบุภาคเรียน')
  })
})
