import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { STUDENT_SUBJECT_TABS } from '@/pages/student/subjects/student-subject-detail-page'

function readSourceRelativeToThisFile(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf-8')
}

describe('/student/subjects/:subjectId tabs', () => {
  it('is exactly ภาพรวม/บทเรียน/งาน/คะแนน/การเข้าเรียน/ประกาศ, in that order — no student roster/classmates tab (Portal V2 Phase 2)', () => {
    expect(STUDENT_SUBJECT_TABS.map((tab) => tab.key)).toEqual(['overview', 'lessons', 'assignments', 'grades', 'attendance', 'announcements'])
    expect(STUDENT_SUBJECT_TABS.map((tab) => tab.label)).toEqual(['ภาพรวม', 'บทเรียน', 'งาน', 'คะแนน', 'การเข้าเรียน', 'ประกาศ'])
  })

  it('has no "students"/roster tab of any kind', () => {
    expect(STUDENT_SUBJECT_TABS.some((tab) => (tab.key as string) === 'students')).toBe(false)
  })
})

/**
 * PAGE ERROR ISOLATION (Part 10) regression guards — no jsdom in this
 * project, so asserted at the source-text level, same pattern used
 * throughout this project for behavior only observable by rendering.
 */
describe('StudentSubjectDetailPage — independent per-section loading, source-level guards', () => {
  const source = readSourceRelativeToThisFile('./student-subject-detail-page.tsx')

  it('gives subject identity, lessons, assignments, and attendance each their own independent loading + error state', () => {
    expect(source).toContain('subjectLoading')
    expect(source).toContain('subjectError')
    expect(source).toContain('lessonsLoading')
    expect(source).toContain('lessonsError')
    expect(source).toContain('assignmentsLoading')
    expect(source).toContain('assignmentsError')
    expect(source).toContain('attendanceLoading')
    expect(source).toContain('attendanceError')
  })

  it('lessons are read via getLessons() — RLS-scoped to published, own-classroom rows only, no client-side re-filtering needed', () => {
    expect(source).toContain('getLessons(subjectId, classroomId)')
  })

  it('never bundles assignments and attendance into one shared Promise.all with one shared error', () => {
    expect(source).not.toMatch(/Promise\.all\(\[\s*getMyAssignments/)
    expect(source).not.toContain('const [error, setError]')
  })

  it('a resource-count lookup failure always falls back to an empty map, never bubbling into assignmentsError', () => {
    expect(source).toContain('getResourceCounts(rows.map((a) => a.id)).catch(() => ({}))')
  })

  it('never renders a fabricated attendance percentage instead of the real attendanceError', () => {
    expect(source).toMatch(/attendanceError\s*\?\s*'ผิดพลาด'/)
  })

  it('never queries profiles itself — the teacher name comes from the course read (0012 grant), and is optional', () => {
    expect(source).not.toMatch(/from\(['"]profiles['"]\)/)
    expect(source).toContain('course.teacherName ?')
  })

  it('never imports demo data/context — real mode has no demo fallback', () => {
    expect(source).not.toMatch(/from ['"]@\/demo\//)
  })
})

describe('AssignmentResourcesDisclosure button labels match the exact spec text', () => {
  const source = readSourceRelativeToThisFile('../../../features/student-portal/assignment-resources-disclosure.tsx')

  it('uses "เปิดใบงาน" for a file resource', () => {
    expect(source).toContain('เปิดใบงาน')
  })

  it('uses "เปิดงานออนไลน์" for a link resource', () => {
    expect(source).toContain('เปิดงานออนไลน์')
  })
})

describe('งานของฉัน (Student Portal V2) — one list of every assignment, opening the same assignment page', () => {
  it('student-nav-items.ts has the /student/assignments entry', () => {
    const source = readSourceRelativeToThisFile('../../../components/layout/student-nav-items.ts')
    expect(source).toMatch(/to: '\/student\/assignments'/)
  })

  it('the old flat assignments page file no longer exists (the V2 list is a new page)', () => {
    expect(() => readSourceRelativeToThisFile('../assignments/student-assignments-page.tsx')).toThrow()
  })

  it('router.tsx renders the V2 work list at /student/assignments, and each row opens the subject\'s assignment page', () => {
    const source = readSourceRelativeToThisFile('../../../app/router.tsx')
    expect(source).toMatch(/path: 'assignments', element: <StudentWorkPage \/> /)
    const page = readSourceRelativeToThisFile('../assignments/student-work-page.tsx')
    expect(page).toContain('to={`/student/subjects/${a.subjectId}/assignments/${a.id}`}')
  })
})

describe('งาน tab — the whole assignment row/card is clickable, not just the title text (audit requirement 2)', () => {
  const source = readSourceRelativeToThisFile('./student-subject-detail-page.tsx')

  it('wraps the entire title/due-date/score/badge block in one Link, not just the title', () => {
    const tabBlock = source.slice(source.indexOf("tab === 'assignments'"), source.indexOf("tab === 'grades'"))
    expect(tabBlock).toMatch(/<Link\s+to=\{buildStudentAssignmentDetailPath\(a\.subjectId, a\.id\)\}[\s\S]*?<\/Link>/)
  })

  it('the resource disclosure toggle stays OUTSIDE the Link — clicking it must never trigger navigation', () => {
    const tabBlock = source.slice(source.indexOf("tab === 'assignments'"), source.indexOf("tab === 'grades'"))
    const linkEnd = tabBlock.indexOf('</Link>')
    const afterLink = tabBlock.slice(linkEnd)
    expect(afterLink).toContain('<AssignmentResourcesDisclosure')
  })

  it('the status badge is derived via the shared Portal V2 workState (0 points ≠ not marked), never a locally re-implemented ternary', () => {
    expect(source).toContain('const state = workState(a)')
    expect(source).toContain('WORK_STATE_LABEL[state]')
    expect(source).not.toContain("a.status === 'submitted' ? 'success'")
  })
})
