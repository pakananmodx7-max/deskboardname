import type { CourseLearningStats } from '@/services/learning-content-service'
import type { MyCourse } from '@/services/student-learning-service'
import type { MyAssignment, MyAttendanceRecord } from '@/types/student-portal'

import { attendanceStats, percent, scoreOverview, workState } from './derive'

/**
 * One course card's numbers, all from data the teacher already recorded (assignments, scores,
 * attendance) and, when 0043 is installed, the published units/lessons and this student's progress.
 * Same formulas as the rest of the portal: score = existing rule (sum ÷ full marks of every
 * assignment of the course); attendance = present ÷ recorded sessions of this subject in this room.
 */
export interface CourseStats {
  earned: number
  possibleAll: number
  /** percent of the existing total, null when the course has no assignments */
  scorePercent: number | null
  attendanceRate: number | null
  attendanceRecorded: number
  pending: number
  units: number
  lessons: number
  completed: number
  /** completed ÷ published lessons, null when nothing is published */
  progress: number | null
}

export function courseStats(course: Pick<MyCourse, 'subjectId' | 'classroomId'>, assignments: MyAssignment[], attendance: MyAttendanceRecord[], learning: CourseLearningStats | undefined): CourseStats {
  const mine = assignments.filter((a) => a.subjectId === course.subjectId && a.classroomId === course.classroomId)
  const score = scoreOverview(mine)
  const att = attendanceStats(attendance.filter((r) => r.subjectId === course.subjectId && r.classroomId === course.classroomId))
  const lessons = learning?.lessons ?? 0
  const completed = Math.min(learning?.completed ?? 0, lessons)
  return {
    earned: score.earned,
    possibleAll: score.possibleAll,
    scorePercent: percent(score.earned, score.possibleAll),
    attendanceRate: att.rate,
    attendanceRecorded: att.total,
    pending: mine.filter((a) => workState(a) === 'not_turned_in').length,
    units: learning?.units ?? 0,
    lessons,
    completed,
    progress: percent(completed, lessons),
  }
}

/** "2569 / 2" style term key and label for filters; null parts are kept out */
export const termKey = (c: Pick<MyCourse, 'academicYear' | 'semester'>) => `${c.academicYear ?? '-'}|${c.semester ?? '-'}`
export const termLabel = (c: Pick<MyCourse, 'academicYear' | 'semester'>) =>
  [c.semester ? `ภาคเรียนที่ ${c.semester}` : null, c.academicYear ? `ปีการศึกษา ${c.academicYear}` : null].filter(Boolean).join(' · ') || 'ไม่ระบุภาคเรียน'
