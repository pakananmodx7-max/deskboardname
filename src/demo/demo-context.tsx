import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

import { buildInitialActivity } from '@/demo/activity'
import { buildInitialAssignments } from '@/demo/assignments'
import { buildInitialAttendance } from '@/demo/attendance'
import { ALL_CLASSROOM_STUDENTS, buildInitialClassrooms } from '@/demo/classrooms'
import { buildInitialGrades } from '@/demo/grades'
import {
  computeAtRiskStudents,
  computeAttendanceSummary,
  computeGradeStats,
  computeMissingCountByStudent,
  countStudentsWithMissingWork,
} from '@/demo/selectors'
import { DEMO_CLASSROOM_NAME, DEMO_STUDENTS } from '@/demo/students'
import { getStudentIdsForClassrooms } from '@/demo/subject-selectors'
import { buildInitialLessons, buildInitialSubjectAssignments, buildInitialSubjects, buildInitialTopics } from '@/demo/subjects'
import type {
  DemoAssignment,
  DemoAttendanceStatus,
  DemoClassroomInfo,
  DemoGradeScores,
  DemoLesson,
  DemoStudent,
  DemoSubject,
  DemoSubjectAssignment,
  DemoSubjectAttendance,
  DemoSubjectAttendanceEntry,
  DemoSubjectAttendanceNotes,
  DemoSubmission,
  DemoTopic,
  SubjectAssignmentType,
  SubmissionStatus,
} from '@/demo/types'

export interface NewStudentInput {
  firstName: string
  lastName: string
  nickname?: string
  studentCode?: string
  number?: number
}

export interface NewSubjectInput {
  name: string
  code: string
  academicYear: string
  semester: string
  description: string
  classroomIds: string[]
}

export interface NewTopicInput {
  title: string
  description: string
  order: number
  taughtDate: string
}

export interface NewSubjectAssignmentInput {
  topicId: string | null
  title: string
  type: SubjectAssignmentType
  maxScore: number
  dueDate: string
  description: string
}

export interface NewLessonInput {
  title: string
  description: string
}

interface DemoClassroomState {
  classroomName: string
  students: DemoStudent[]
  attendance: Record<string, DemoAttendanceStatus>
  assignments: DemoAssignment[]
  grades: Record<string, DemoGradeScores>
  activity: { id: string; timeLabel: string; message: string }[]

  classrooms: DemoClassroomInfo[]
  allStudents: DemoStudent[]
  subjects: DemoSubject[]
  topics: DemoTopic[]
  subjectAssignments: DemoSubjectAssignment[]
  subjectAttendance: DemoSubjectAttendance
  subjectAttendanceNotes: DemoSubjectAttendanceNotes
  lessons: DemoLesson[]
}

function buildInitialState(): DemoClassroomState {
  const classrooms = buildInitialClassrooms()
  const studentIdsForClassrooms = (classroomIds: string[]) =>
    getStudentIdsForClassrooms(classroomIds, classrooms)

  return {
    classroomName: DEMO_CLASSROOM_NAME,
    students: DEMO_STUDENTS,
    attendance: buildInitialAttendance(),
    assignments: buildInitialAssignments(),
    grades: buildInitialGrades(),
    activity: buildInitialActivity(),

    classrooms,
    allStudents: ALL_CLASSROOM_STUDENTS,
    subjects: buildInitialSubjects(),
    topics: buildInitialTopics(),
    subjectAssignments: buildInitialSubjectAssignments(studentIdsForClassrooms),
    subjectAttendance: {},
    subjectAttendanceNotes: {},
    lessons: buildInitialLessons(),
  }
}

function nowLabel(): string {
  return new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
}

interface DemoClassroomContextValue extends DemoClassroomState {
  missingByStudent: Record<string, number>
  studentsWithMissingWork: number
  attendanceSummary: ReturnType<typeof computeAttendanceSummary>
  atRiskStudents: ReturnType<typeof computeAtRiskStudents>
  gradeStats: ReturnType<typeof computeGradeStats>

  setAttendanceStatus: (studentId: string, status: DemoAttendanceStatus) => void
  saveAttendance: () => void
  addStudent: (input: NewStudentInput) => DemoStudent
  updateStudent: (studentId: string, patch: Partial<Omit<DemoStudent, 'id'>>) => void
  importStudents: (rows: NewStudentInput[]) => number
  addAssignment: (title: string, dueDate: string) => void
  setSubmission: (assignmentId: string, studentId: string, submitted: boolean) => void
  updateGradeScore: (studentId: string, key: keyof DemoGradeScores, value: number) => void
  logActivity: (message: string) => void
  resetDemo: () => void

  addSubject: (input: NewSubjectInput) => DemoSubject
  addTopic: (subjectId: string, input: NewTopicInput) => void
  updateTopic: (topicId: string, patch: Partial<Omit<DemoTopic, 'id' | 'subjectId'>>) => void
  deleteTopic: (topicId: string) => void
  addSubjectAssignment: (subjectId: string, classroomId: string, input: NewSubjectAssignmentInput) => DemoSubjectAssignment
  updateSubjectAssignment: (
    assignmentId: string,
    patch: Partial<Omit<DemoSubjectAssignment, 'id' | 'subjectId' | 'classroomId' | 'submissions'>>,
  ) => void
  archiveSubjectAssignment: (assignmentId: string) => void
  setSubmissionStatus: (assignmentId: string, studentId: string, status: SubmissionStatus) => void
  bulkSetSubmissionStatus: (assignmentId: string, studentIds: string[], status: SubmissionStatus) => void
  setSubmissionScore: (assignmentId: string, studentId: string, score: number | null) => void
  setSubmissionNote: (assignmentId: string, studentId: string, note: string) => void
  addLesson: (subjectId: string, classroomId: string, input: NewLessonInput) => DemoLesson
  updateLesson: (lessonId: string, patch: Partial<Pick<DemoLesson, 'title' | 'description'>>) => void
  setLessonPublished: (lessonId: string, isPublished: boolean) => void
  archiveLesson: (lessonId: string) => void
  reorderLessonsDemo: (subjectId: string, classroomId: string, orderedIds: string[]) => void
  setSubjectAttendanceStatus: (
    subjectId: string,
    classroomId: string,
    date: string,
    studentId: string,
    status: DemoAttendanceStatus,
  ) => void
  saveSubjectAttendance: (subjectId: string, classroomId: string, date: string) => void
  /** Writes several students' status + note for one subject/classroom/date
   * in one update (only the entries passed; others are left as they are). */
  saveSubjectAttendanceEntries: (subjectId: string, classroomId: string, date: string, entries: DemoSubjectAttendanceEntry[], clearIds?: string[]) => void
  /** Whether this subject+classroom has ever recorded attendance —
   * mirrors the real hasSubjectClassroomAttendance safeguard check
   * (subject-service.ts) for the demo EditSubjectDialog's unlink warning. */
  hasSubjectClassroomAttendanceDemo: (subjectId: string, classroomId: string) => boolean
  updateSubjectClassroomIdsDemo: (subjectId: string, classroomIds: string[]) => void

  // ---- Classroom management (per-classroom student actions) ----
  // These operate on `allStudents`/`classrooms` (the multi-classroom
  // roster added for the Subject Workspace demo), NOT the legacy
  // `students`/`classroomName` slice the original standalone Students
  // page and Dashboard/Attendance/Grades still use — those stay exactly
  // as they were, out of scope here.
  updateStudentInfoDemo: (
    studentId: string,
    patch: Partial<Pick<DemoStudent, 'number' | 'studentCode' | 'firstName' | 'lastName' | 'nickname' | 'status'>>,
  ) => void
  removeStudentFromClassroomDemo: (studentId: string, classroomId: string) => void
  moveStudentToClassroomDemo: (studentId: string, fromClassroomId: string, toClassroomId: string) => void
  archiveStudentDemo: (studentId: string) => void
  bulkRemoveStudentsFromClassroomDemo: (studentIds: string[], classroomId: string) => void
  bulkSetStudentsStatusDemo: (studentIds: string[], status: DemoStudent['status']) => void
}

const DemoClassroomContext = createContext<DemoClassroomContextValue | null>(null)

export function DemoClassroomProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoClassroomState>(buildInitialState)

  function logActivity(message: string) {
    setState((prev) => ({
      ...prev,
      activity: [{ id: `activity-${Date.now()}-${Math.random()}`, timeLabel: nowLabel(), message }, ...prev.activity],
    }))
  }

  function setAttendanceStatus(studentId: string, status: DemoAttendanceStatus) {
    setState((prev) => ({ ...prev, attendance: { ...prev.attendance, [studentId]: status } }))
  }

  function saveAttendance() {
    logActivity('บันทึกการเช็คชื่อประจำวันแล้ว')
  }

  function addStudent(input: NewStudentInput): DemoStudent {
    const student: DemoStudent = {
      id: `demo-student-${Date.now()}`,
      number: input.number ?? state.students.length + 1,
      studentCode: input.studentCode || `NEW${state.students.length + 1}`,
      firstName: input.firstName,
      lastName: input.lastName,
      nickname: input.nickname || '',
      classroom: state.classroomName,
      status: 'active',
    }
    setState((prev) => ({ ...prev, students: [...prev.students, student] }))
    logActivity(`เพิ่มนักเรียนใหม่: ${student.firstName} ${student.lastName}`)
    return student
  }

  function updateStudent(studentId: string, patch: Partial<Omit<DemoStudent, 'id'>>) {
    setState((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === studentId ? { ...s, ...patch } : s)),
    }))
  }

  function importStudents(rows: NewStudentInput[]): number {
    const startNumber = state.students.length + 1
    const newStudents: DemoStudent[] = rows.map((row, index) => ({
      id: `demo-student-import-${Date.now()}-${index}`,
      number: row.number ?? startNumber + index,
      studentCode: row.studentCode || `IMP${startNumber + index}`,
      firstName: row.firstName,
      lastName: row.lastName,
      nickname: row.nickname || '',
      classroom: state.classroomName,
      status: 'active',
    }))
    setState((prev) => ({ ...prev, students: [...prev.students, ...newStudents] }))
    logActivity(`นำเข้านักเรียนใหม่ ${newStudents.length} คนจากไฟล์ตัวอย่าง`)
    return newStudents.length
  }

  function addAssignment(title: string, dueDate: string) {
    const assignment: DemoAssignment = {
      id: `demo-assignment-${Date.now()}`,
      title,
      dueDate,
      submissions: Object.fromEntries(state.students.map((s) => [s.id, false])),
    }
    setState((prev) => ({ ...prev, assignments: [...prev.assignments, assignment] }))
    logActivity(`สร้างงานใหม่: ${title}`)
  }

  function setSubmission(assignmentId: string, studentId: string, submitted: boolean) {
    setState((prev) => ({
      ...prev,
      assignments: prev.assignments.map((a) =>
        a.id === assignmentId ? { ...a, submissions: { ...a.submissions, [studentId]: submitted } } : a,
      ),
    }))
  }

  function updateGradeScore(studentId: string, key: keyof DemoGradeScores, value: number) {
    setState((prev) => ({
      ...prev,
      grades: { ...prev.grades, [studentId]: { ...prev.grades[studentId], [key]: value } },
    }))
  }

  function resetDemo() {
    setState(buildInitialState())
  }

  // ---- Subject workspace actions ----

  function addSubject(input: NewSubjectInput): DemoSubject {
    const subject: DemoSubject = {
      id: `demo-subject-${Date.now()}`,
      name: input.name,
      code: input.code,
      academicYear: input.academicYear,
      semester: input.semester,
      description: input.description,
      classroomIds: input.classroomIds,
    }
    setState((prev) => ({ ...prev, subjects: [...prev.subjects, subject] }))
    logActivity(`สร้างรายวิชาใหม่: ${subject.name}`)
    return subject
  }

  function addTopic(subjectId: string, input: NewTopicInput) {
    const topic: DemoTopic = {
      id: `demo-topic-${Date.now()}`,
      subjectId,
      title: input.title,
      description: input.description,
      order: input.order,
      taughtDate: input.taughtDate,
    }
    setState((prev) => ({ ...prev, topics: [...prev.topics, topic] }))
    logActivity(`เพิ่มหัวข้อใหม่: ${topic.title}`)
  }

  function updateTopic(topicId: string, patch: Partial<Omit<DemoTopic, 'id' | 'subjectId'>>) {
    setState((prev) => ({
      ...prev,
      topics: prev.topics.map((t) => (t.id === topicId ? { ...t, ...patch } : t)),
    }))
  }

  function deleteTopic(topicId: string) {
    setState((prev) => ({
      ...prev,
      topics: prev.topics.filter((t) => t.id !== topicId),
      subjectAssignments: prev.subjectAssignments.map((a) =>
        a.topicId === topicId ? { ...a, topicId: null } : a,
      ),
    }))
  }

  function addSubjectAssignment(
    subjectId: string,
    classroomId: string,
    input: NewSubjectAssignmentInput,
  ): DemoSubjectAssignment {
    // Seeded only from THIS classroom's roster — never the subject's
    // other linked classrooms — so a fresh assignment's submissions map
    // never includes a student who isn't actually in this classroom.
    const studentIds = getStudentIdsForClassrooms([classroomId], state.classrooms)

    const submissions: Record<string, DemoSubmission> = Object.fromEntries(
      studentIds.map((id) => [id, { status: 'not_submitted' as SubmissionStatus, score: null, note: '' }]),
    )

    const assignment: DemoSubjectAssignment = {
      // A random suffix (not just Date.now()) — this is called once per
      // TARGET classroom when a teacher creates one assignment across
      // several classrooms at once (see AssignmentDialog's "ห้องที่ใช้"),
      // and two calls in the same tick would otherwise collide on the
      // same millisecond and produce two rows sharing one id.
      id: `demo-subject-assignment-${Date.now()}-${crypto.randomUUID()}`,
      subjectId,
      classroomId,
      topicId: input.topicId,
      title: input.title,
      type: input.type,
      maxScore: input.maxScore,
      dueDate: input.dueDate,
      description: input.description,
      isArchived: false,
      submissions,
    }

    setState((prev) => ({ ...prev, subjectAssignments: [...prev.subjectAssignments, assignment] }))
    logActivity(`สร้างงานใหม่ในรายวิชา: ${assignment.title}`)
    return assignment
  }

  function updateSubjectAssignment(
    assignmentId: string,
    patch: Partial<Omit<DemoSubjectAssignment, 'id' | 'subjectId' | 'classroomId' | 'submissions'>>,
  ) {
    setState((prev) => ({
      ...prev,
      subjectAssignments: prev.subjectAssignments.map((a) =>
        a.id === assignmentId ? { ...a, ...patch } : a,
      ),
    }))
  }

  function archiveSubjectAssignment(assignmentId: string) {
    updateSubjectAssignment(assignmentId, { isArchived: true })
  }

  function addLesson(subjectId: string, classroomId: string, input: NewLessonInput): DemoLesson {
    const siblingCount = state.lessons.filter((l) => l.subjectId === subjectId && l.classroomId === classroomId).length
    const lesson: DemoLesson = {
      // A random suffix (not just Date.now()) — this is called once per
      // TARGET classroom when a teacher uses one lesson across several
      // classrooms at once ("เผยแพร่ไปยังห้อง"), and two calls in the same
      // tick would otherwise collide on the same millisecond.
      id: `demo-lesson-${Date.now()}-${crypto.randomUUID()}`,
      subjectId,
      classroomId,
      title: input.title,
      description: input.description,
      order: siblingCount,
      isPublished: false,
      isArchived: false,
    }
    setState((prev) => ({ ...prev, lessons: [...prev.lessons, lesson] }))
    logActivity(`สร้างบทเรียนใหม่: ${lesson.title}`)
    return lesson
  }

  function updateLesson(lessonId: string, patch: Partial<Pick<DemoLesson, 'title' | 'description'>>) {
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) => (l.id === lessonId ? { ...l, ...patch } : l)),
    }))
  }

  function setLessonPublished(lessonId: string, isPublished: boolean) {
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) => (l.id === lessonId ? { ...l, isPublished } : l)),
    }))
  }

  function archiveLesson(lessonId: string) {
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) => (l.id === lessonId ? { ...l, isArchived: true } : l)),
    }))
  }

  /** Re-numbers `order` for one subject+classroom's lessons to match
   * `orderedIds` exactly — lessons belonging to any other subject/
   * classroom pair are left completely untouched. */
  function reorderLessonsDemo(subjectId: string, classroomId: string, orderedIds: string[]) {
    const orderById = new Map(orderedIds.map((id, index) => [id, index]))
    setState((prev) => ({
      ...prev,
      lessons: prev.lessons.map((l) =>
        l.subjectId === subjectId && l.classroomId === classroomId && orderById.has(l.id)
          ? { ...l, order: orderById.get(l.id)! }
          : l,
      ),
    }))
  }

  function setSubmissionStatus(assignmentId: string, studentId: string, status: SubmissionStatus) {
    setState((prev) => ({
      ...prev,
      subjectAssignments: prev.subjectAssignments.map((a) => {
        if (a.id !== assignmentId) return a
        const existing = a.submissions[studentId] ?? { status: 'not_submitted', score: null, note: '' }
        return { ...a, submissions: { ...a.submissions, [studentId]: { ...existing, status } } }
      }),
    }))
  }

  function bulkSetSubmissionStatus(assignmentId: string, studentIds: string[], status: SubmissionStatus) {
    const idSet = new Set(studentIds)
    setState((prev) => ({
      ...prev,
      subjectAssignments: prev.subjectAssignments.map((a) => {
        if (a.id !== assignmentId) return a
        const submissions = { ...a.submissions }
        for (const studentId of idSet) {
          const existing = submissions[studentId] ?? { status: 'not_submitted', score: null, note: '' }
          submissions[studentId] = { ...existing, status }
        }
        return { ...a, submissions }
      }),
    }))
  }

  function setSubmissionScore(assignmentId: string, studentId: string, score: number | null) {
    setState((prev) => ({
      ...prev,
      subjectAssignments: prev.subjectAssignments.map((a) => {
        if (a.id !== assignmentId) return a
        const existing = a.submissions[studentId] ?? { status: 'not_submitted', score: null, note: '' }
        const clamped = score === null ? null : Math.max(0, Math.min(a.maxScore, score))
        // Mirrors assignment-service.ts's nextStatusAfterScore: entering a
        // real score promotes an untouched 'not_submitted' row to
        // 'submitted', without overwriting an explicit 'late'/'missing' call.
        const status = clamped !== null && existing.status === 'not_submitted' ? 'submitted' : existing.status
        return { ...a, submissions: { ...a.submissions, [studentId]: { ...existing, score: clamped, status } } }
      }),
    }))
  }

  function setSubmissionNote(assignmentId: string, studentId: string, note: string) {
    setState((prev) => ({
      ...prev,
      subjectAssignments: prev.subjectAssignments.map((a) => {
        if (a.id !== assignmentId) return a
        const existing = a.submissions[studentId] ?? { status: 'not_submitted', score: null, note: '' }
        return { ...a, submissions: { ...a.submissions, [studentId]: { ...existing, note } } }
      }),
    }))
  }

  function setSubjectAttendanceStatus(
    subjectId: string,
    classroomId: string,
    date: string,
    studentId: string,
    status: DemoAttendanceStatus,
  ) {
    setState((prev) => {
      const bySubject = prev.subjectAttendance[subjectId] ?? {}
      const byClassroom = bySubject[classroomId] ?? {}
      const byDate = byClassroom[date] ?? {}
      return {
        ...prev,
        subjectAttendance: {
          ...prev.subjectAttendance,
          [subjectId]: {
            ...bySubject,
            [classroomId]: { ...byClassroom, [date]: { ...byDate, [studentId]: status } },
          },
        },
      }
    })
  }

  function saveSubjectAttendance(subjectId: string, classroomId: string, date: string) {
    const subject = state.subjects.find((s) => s.id === subjectId)
    const classroom = state.classrooms.find((c) => c.id === classroomId)
    logActivity(
      `บันทึกการเช็คชื่อวิชา${subject ? ` ${subject.name}` : ''}${classroom ? ` ห้อง ${classroom.name}` : ''} วันที่ ${date} แล้ว`,
    )
  }

  function saveSubjectAttendanceEntries(subjectId: string, classroomId: string, date: string, entries: DemoSubjectAttendanceEntry[], clearIds: string[] = []) {
    setState((prev) => {
      const statusBySubject = prev.subjectAttendance[subjectId] ?? {}
      const statusByClassroom = statusBySubject[classroomId] ?? {}
      const statuses = { ...(statusByClassroom[date] ?? {}) }
      const noteBySubject = prev.subjectAttendanceNotes[subjectId] ?? {}
      const noteByClassroom = noteBySubject[classroomId] ?? {}
      const notes = { ...(noteByClassroom[date] ?? {}) }
      for (const entry of entries) {
        statuses[entry.studentId] = entry.status
        if (entry.note) notes[entry.studentId] = entry.note
        else delete notes[entry.studentId]
      }
      // ยกเลิกการเช็คชื่อ: back to "not checked" (no status, no note).
      for (const id of clearIds) {
        delete statuses[id]
        delete notes[id]
      }
      return {
        ...prev,
        subjectAttendance: { ...prev.subjectAttendance, [subjectId]: { ...statusBySubject, [classroomId]: { ...statusByClassroom, [date]: statuses } } },
        subjectAttendanceNotes: { ...prev.subjectAttendanceNotes, [subjectId]: { ...noteBySubject, [classroomId]: { ...noteByClassroom, [date]: notes } } },
      }
    })
    saveSubjectAttendance(subjectId, classroomId, date)
  }

  function hasSubjectClassroomAttendanceDemo(subjectId: string, classroomId: string): boolean {
    const byClassroom = state.subjectAttendance[subjectId]?.[classroomId]
    return Boolean(byClassroom && Object.keys(byClassroom).length > 0)
  }

  function updateSubjectClassroomIdsDemo(subjectId: string, classroomIds: string[]) {
    setState((prev) => ({
      ...prev,
      subjects: prev.subjects.map((s) => (s.id === subjectId ? { ...s, classroomIds } : s)),
    }))
  }

  // ---- Classroom management (per-classroom student actions) ----

  function updateStudentInfoDemo(
    studentId: string,
    patch: Partial<Pick<DemoStudent, 'number' | 'studentCode' | 'firstName' | 'lastName' | 'nickname' | 'status'>>,
  ) {
    setState((prev) => ({
      ...prev,
      allStudents: prev.allStudents.map((s) => (s.id === studentId ? { ...s, ...patch } : s)),
    }))
  }

  function removeStudentFromClassroomDemo(studentId: string, classroomId: string) {
    setState((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === classroomId ? { ...c, studentIds: c.studentIds.filter((id) => id !== studentId) } : c,
      ),
    }))
  }

  // Mirrors student-service.ts's moveStudentToClassroom: add to the target
  // classroom, then remove from the source — so a mid-operation failure
  // (not really reachable in-memory, but kept consistent with the real
  // implementation's safety reasoning) never leaves the student in zero
  // classrooms. Also keeps the legacy display field `classroom` (a name
  // string, not an id) in sync so the older Students/Dashboard/Attendance
  // surfaces that still read it don't show a stale classroom name.
  function moveStudentToClassroomDemo(studentId: string, fromClassroomId: string, toClassroomId: string) {
    if (fromClassroomId === toClassroomId) return

    setState((prev) => {
      const toClassroom = prev.classrooms.find((c) => c.id === toClassroomId)
      const classrooms = prev.classrooms.map((c) => {
        if (c.id === toClassroomId) {
          return c.studentIds.includes(studentId) ? c : { ...c, studentIds: [...c.studentIds, studentId] }
        }
        if (c.id === fromClassroomId) {
          return { ...c, studentIds: c.studentIds.filter((id) => id !== studentId) }
        }
        return c
      })

      const allStudents = toClassroom
        ? prev.allStudents.map((s) => (s.id === studentId ? { ...s, classroom: toClassroom.name } : s))
        : prev.allStudents

      return { ...prev, classrooms, allStudents }
    })
  }

  // "ลบนักเรียน" archives rather than removes — see
  // student-confirm-messages.ts / docs/DATABASE.md for why the real
  // service does the same (no DELETE RLS policy on students by design).
  // Classroom memberships are deliberately left untouched, same as the
  // real archiveStudent(): archiving never cascades into removing a
  // student from their classrooms.
  function archiveStudentDemo(studentId: string) {
    setState((prev) => ({
      ...prev,
      allStudents: prev.allStudents.map((s) => (s.id === studentId ? { ...s, status: 'inactive' } : s)),
    }))
  }

  function bulkRemoveStudentsFromClassroomDemo(studentIds: string[], classroomId: string) {
    const idSet = new Set(studentIds)
    setState((prev) => ({
      ...prev,
      classrooms: prev.classrooms.map((c) =>
        c.id === classroomId ? { ...c, studentIds: c.studentIds.filter((id) => !idSet.has(id)) } : c,
      ),
    }))
  }

  function bulkSetStudentsStatusDemo(studentIds: string[], status: DemoStudent['status']) {
    const idSet = new Set(studentIds)
    setState((prev) => ({
      ...prev,
      allStudents: prev.allStudents.map((s) => (idSet.has(s.id) ? { ...s, status } : s)),
    }))
  }

  const missingByStudent = useMemo(
    () => computeMissingCountByStudent(state.assignments),
    [state.assignments],
  )
  const studentsWithMissingWork = useMemo(
    () => countStudentsWithMissingWork(missingByStudent),
    [missingByStudent],
  )
  const attendanceSummary = useMemo(() => computeAttendanceSummary(state.attendance), [state.attendance])
  const atRiskStudents = useMemo(
    () => computeAtRiskStudents(state.students, missingByStudent, state.grades, state.attendance),
    [state.students, missingByStudent, state.grades, state.attendance],
  )
  const gradeStats = useMemo(() => computeGradeStats(state.students, state.grades), [state.students, state.grades])

  const value: DemoClassroomContextValue = {
    ...state,
    missingByStudent,
    studentsWithMissingWork,
    attendanceSummary,
    atRiskStudents,
    gradeStats,
    setAttendanceStatus,
    saveAttendance,
    addStudent,
    updateStudent,
    importStudents,
    addAssignment,
    setSubmission,
    updateGradeScore,
    logActivity,
    resetDemo,
    addSubject,
    addTopic,
    updateTopic,
    deleteTopic,
    addSubjectAssignment,
    updateSubjectAssignment,
    archiveSubjectAssignment,
    setSubmissionStatus,
    bulkSetSubmissionStatus,
    setSubmissionScore,
    setSubmissionNote,
    addLesson,
    updateLesson,
    setLessonPublished,
    archiveLesson,
    reorderLessonsDemo,
    setSubjectAttendanceStatus,
    saveSubjectAttendance,
    saveSubjectAttendanceEntries,
    hasSubjectClassroomAttendanceDemo,
    updateSubjectClassroomIdsDemo,
    updateStudentInfoDemo,
    removeStudentFromClassroomDemo,
    moveStudentToClassroomDemo,
    archiveStudentDemo,
    bulkRemoveStudentsFromClassroomDemo,
    bulkSetStudentsStatusDemo,
  }

  return <DemoClassroomContext.Provider value={value}>{children}</DemoClassroomContext.Provider>
}

export function useDemoClassroom(): DemoClassroomContextValue {
  const ctx = useContext(DemoClassroomContext)
  if (!ctx) throw new Error('useDemoClassroom must be used within DemoClassroomProvider')
  return ctx
}
