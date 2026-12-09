import { describe, expect, it } from 'vitest'

import type { LearningBlock, LearningLesson, LearningUnit } from './model'
import { continueLearning, learningHistory, libraryItems, paginate, sortLibrary, type CourseRef, type Overview } from './overview'

const t = (d: number) => new Date(Date.UTC(2026, 0, d)).toISOString()
const unit = (id: string, subjectId: string, sortOrder: number): LearningUnit => ({ id, subjectId, title: `หน่วย ${id}`, description: null, objectives: [], coverPath: null, sortOrder, status: 'published', publishedAt: t(1), updatedAt: t(1), createdAt: t(1) })
const lesson = (id: string, unitId: string, subjectId: string, sortOrder: number): LearningLesson => ({ id, unitId, subjectId, title: `บท ${id}`, summary: null, sortOrder, status: 'published', publishedAt: t(1), updatedAt: t(1), createdAt: t(1) })
const block = (id: string, lessonId: string, kind: LearningBlock['kind'], day: number): LearningBlock => ({ id, lessonId, kind, title: id, body: null, url: null, filePath: null, fileName: null, mimeType: null, fileSize: null, assignmentId: null, sortOrder: 0, updatedAt: t(day) })
const math: CourseRef = { subjectId: 'm', classroomId: 'A', name: 'คณิต', subjectCode: 'ค1', teacherName: null }
const sci: CourseRef = { subjectId: 's', classroomId: 'A', name: 'วิทย์', subjectCode: 'ว1', teacherName: null }
const ov: Overview = {
  units: [unit('u2', 'm', 2), unit('u1', 'm', 1), unit('v1', 's', 1)],
  lessons: [lesson('l1', 'u1', 'm', 1), lesson('l2', 'u1', 'm', 2), lesson('l3', 'u2', 'm', 1), lesson('k1', 'v1', 's', 1), lesson('orphan', 'gone', 'm', 1)],
  blocks: [block('b1', 'l1', 'youtube', 3), block('b2', 'l3', 'pdf', 5), block('b3', 'l1', 'assignment', 9), block('b4', 'orphan', 'pdf', 9)],
  progress: [
    { lessonId: 'l2', classroomId: 'A', status: 'completed', lastOpenedAt: t(4), completedAt: t(4), firstOpenedAt: t(2) },
    { lessonId: 'l1', classroomId: 'A', status: 'in_progress', lastOpenedAt: t(6), completedAt: null, firstOpenedAt: t(6) },
    { lessonId: 'hidden', classroomId: 'A', status: 'in_progress', lastOpenedAt: t(9), completedAt: null },
  ],
}

describe('continueLearning', () => {
  it('offers the most recent STILL-readable lesson per course (a hidden lesson is skipped)', () => {
    const items = continueLearning(ov, [math, sci])
    expect(items.map((i) => i.lesson.id)).toEqual(['l1'])
    expect(items[0]).toMatchObject({ kind: 'recent', done: 1, total: 3, unitNo: 1, href: '/student/subjects/m/lessons/l1?classroom=A' })
  })
  it('suggests the first not-completed lesson of each course when there is no history', () => {
    const items = continueLearning({ ...ov, progress: [] }, [math, sci])
    expect(items.map((i) => [i.kind, i.lesson.id])).toEqual([['suggested', 'l1'], ['suggested', 'k1']])
  })
})

describe('libraryItems', () => {
  it('lists readable materials only — no assignment links, nothing from an unreadable unit', () => {
    const items = libraryItems(ov, [math, sci])
    expect(items.map((i) => i.id).sort()).toEqual(['b1', 'b2'])
    expect(items.find((i) => i.id === 'b2')).toMatchObject({ type: 'document', unitNo: 2, href: '/student/subjects/m/lessons/l3?classroom=A#block-b2' })
  })
  it('sorts by latest or by the course outline, and paginates', () => {
    const items = libraryItems(ov, [math, sci])
    expect(sortLibrary(items, 'latest').map((i) => i.id)).toEqual(['b2', 'b1'])
    expect(sortLibrary(items, 'course').map((i) => i.id)).toEqual(['b1', 'b2'])
    expect(paginate([1, 2, 3, 4, 5], 9, 2)).toEqual({ items: [5], page: 3, pages: 3 })
  })
})

describe('learningHistory', () => {
  it('counts opened / completed / not started per course in the teacher\'s order', () => {
    const [m] = learningHistory(ov, [math])
    expect(m).toMatchObject({ total: 3, opened: 2, completed: 1, lastOpenedAt: t(6) })
    expect(m.lessons.map((l) => [l.lesson.id, l.status])).toEqual([['l1', 'in_progress'], ['l2', 'completed'], ['l3', 'not_started']])
  })
})
