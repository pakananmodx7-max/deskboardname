import { byOrder, libraryType, nextLesson, type LearningBlock, type LearningLesson, type LearningUnit, type LessonProgress, type LibraryType } from './model'

/**
 * Pure views over a student's learning overview (units, lessons, blocks and own progress the
 * database let them read) joined with their courses. Everything a student cannot read is simply
 * absent from the input, so nothing here can surface draft, hidden, archived or other-room content.
 */

export interface CourseRef {
  subjectId: string
  classroomId: string
  name: string
  subjectCode: string | null
  teacherName: string | null
}

export interface Overview {
  units: LearningUnit[]
  lessons: LearningLesson[]
  blocks: LearningBlock[]
  progress: (LessonProgress & { firstOpenedAt?: string | null })[]
}

export const lessonHref = (subjectId: string, lessonId: string, classroomId: string, blockId?: string) =>
  `/student/subjects/${subjectId}/lessons/${lessonId}?classroom=${classroomId}${blockId ? `#block-${blockId}` : ''}`

/** lessons of each subject in the teacher's order (unit order, then lesson order) */
export function orderedLessons(ov: Overview): Map<string, { lesson: LearningLesson; unit: LearningUnit; unitNo: number }[]> {
  const unitById = new Map(ov.units.map((u) => [u.id, u]))
  const unitNo = new Map<string, number>()
  const bySubjectUnits = new Map<string, LearningUnit[]>()
  for (const u of ov.units) (bySubjectUnits.get(u.subjectId) ?? bySubjectUnits.set(u.subjectId, []).get(u.subjectId)!).push(u)
  for (const list of bySubjectUnits.values()) list.sort(byOrder).forEach((u, i) => unitNo.set(u.id, i + 1))
  const out = new Map<string, { lesson: LearningLesson; unit: LearningUnit; unitNo: number }[]>()
  for (const l of ov.lessons) {
    const unit = unitById.get(l.unitId)
    if (!unit) continue // a lesson whose unit the student cannot read is not reachable
    ;(out.get(l.subjectId) ?? out.set(l.subjectId, []).get(l.subjectId)!).push({ lesson: l, unit, unitNo: unitNo.get(unit.id) ?? 0 })
  }
  for (const list of out.values()) list.sort((a, b) => a.unitNo - b.unitNo || byOrder(a.lesson, b.lesson))
  return out
}

export interface ContinueItem {
  course: CourseRef
  lesson: LearningLesson
  unit: LearningUnit
  unitNo: number
  /** null for a suggestion (never opened) */
  lastOpenedAt: string | null
  status: 'not_started' | 'in_progress' | 'completed'
  done: number
  total: number
  href: string
  kind: 'recent' | 'suggested'
}

/**
 * "เรียนต่อจากครั้งล่าสุด": the most recently opened lessons that are STILL readable (an unpublished
 * or hidden lesson is absent from the input, so it can never be offered). With no history, the
 * first not-yet-completed published lesson of each course is suggested instead.
 */
export function continueLearning(ov: Overview, courses: CourseRef[], limit = 3): ContinueItem[] {
  const ordered = orderedLessons(ov)
  const progress = new Map(ov.progress.map((p) => [`${p.lessonId}:${p.classroomId}`, p]))
  const course = (subjectId: string, classroomId?: string) => courses.find((c) => c.subjectId === subjectId && (!classroomId || c.classroomId === classroomId))
  const stats = (subjectId: string, classroomId: string) => {
    const list = ordered.get(subjectId) ?? []
    return { total: list.length, done: list.filter((x) => progress.get(`${x.lesson.id}:${classroomId}`)?.status === 'completed').length }
  }
  const lessonInfo = new Map([...ordered.values()].flat().map((x) => [x.lesson.id, x]))
  const recent: ContinueItem[] = []
  for (const p of [...ov.progress].sort((a, b) => b.lastOpenedAt.localeCompare(a.lastOpenedAt))) {
    const info = lessonInfo.get(p.lessonId)
    const c = info && course(info.lesson.subjectId, p.classroomId)
    if (!info || !c) continue
    // one card per course: its most recent lesson
    if (recent.some((r) => r.course.subjectId === c.subjectId && r.course.classroomId === c.classroomId)) continue
    recent.push({ course: c, lesson: info.lesson, unit: info.unit, unitNo: info.unitNo, lastOpenedAt: p.lastOpenedAt, status: p.status, ...stats(c.subjectId, c.classroomId), href: lessonHref(c.subjectId, info.lesson.id, c.classroomId), kind: 'recent' })
    if (recent.length >= limit) return recent
  }
  if (recent.length) return recent
  const suggested: ContinueItem[] = []
  for (const c of courses) {
    const list = ordered.get(c.subjectId) ?? []
    const mine = new Map(ov.progress.filter((p) => p.classroomId === c.classroomId).map((p) => [p.lessonId, p]))
    const next = nextLesson(list.map((x) => x.lesson), mine)
    const info = next && lessonInfo.get(next.id)
    if (!info) continue
    suggested.push({ course: c, lesson: info.lesson, unit: info.unit, unitNo: info.unitNo, lastOpenedAt: null, status: 'not_started', ...stats(c.subjectId, c.classroomId), href: lessonHref(c.subjectId, info.lesson.id, c.classroomId), kind: 'suggested' })
    if (suggested.length >= limit) break
  }
  return suggested
}

export interface LibraryItem {
  id: string
  title: string
  type: LibraryType
  course: CourseRef
  unitId: string
  unitTitle: string
  unitNo: number
  lessonId: string
  lessonTitle: string
  updatedAt: string
  /** for ordering by the course outline */
  order: [string, number, number, number]
  href: string
  block: LearningBlock
}

/** Materials (not assignment links) of every lesson the student can read, mapped to their course. */
export function libraryItems(ov: Overview, courses: CourseRef[]): LibraryItem[] {
  const ordered = orderedLessons(ov)
  const info = new Map([...ordered.values()].flat().map((x, i) => [x.lesson.id, { ...x, i }]))
  const out: LibraryItem[] = []
  for (const b of ov.blocks) {
    const type = libraryType(b.kind)
    const x = info.get(b.lessonId)
    if (!type || !x) continue
    const c = courses.find((k) => k.subjectId === x.lesson.subjectId)
    if (!c) continue
    out.push({
      id: b.id,
      title: b.title || b.fileName || x.lesson.title,
      type,
      course: c,
      unitId: x.unit.id,
      unitTitle: x.unit.title,
      unitNo: x.unitNo,
      lessonId: x.lesson.id,
      lessonTitle: x.lesson.title,
      updatedAt: b.updatedAt,
      order: [c.name, x.unitNo, x.lesson.sortOrder, b.sortOrder],
      href: lessonHref(c.subjectId, x.lesson.id, c.classroomId, b.id),
      block: b,
    })
  }
  return out
}

export function sortLibrary<T extends { updatedAt: string; order: [string, number, number, number] }>(items: T[], by: 'latest' | 'course'): T[] {
  return items.slice().sort(by === 'latest'
    ? (a, b) => b.updatedAt.localeCompare(a.updatedAt)
    : (a, b) => a.order[0].localeCompare(b.order[0], 'th') || a.order[1] - b.order[1] || a.order[2] - b.order[2] || a.order[3] - b.order[3])
}

export function paginate<T>(items: T[], page: number, size: number): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size))
  const p = Math.min(Math.max(1, page), pages)
  return { items: items.slice((p - 1) * size, p * size), page: p, pages }
}

export interface HistoryCourse {
  course: CourseRef
  total: number
  opened: number
  completed: number
  lastOpenedAt: string | null
  lessons: { lesson: LearningLesson; unitTitle: string; unitNo: number; status: 'not_started' | 'in_progress' | 'completed'; firstOpenedAt: string | null; lastOpenedAt: string | null; completedAt: string | null; href: string }[]
}

/**
 * The student's own learning history per course. Learning progress only — it is not attendance:
 * opening a lesson or a video never counts as being present in class.
 */
export function learningHistory(ov: Overview, courses: CourseRef[]): HistoryCourse[] {
  const ordered = orderedLessons(ov)
  return courses.map((c) => {
    const mine = new Map(ov.progress.filter((p) => p.classroomId === c.classroomId).map((p) => [p.lessonId, p]))
    const lessons = (ordered.get(c.subjectId) ?? []).map((x) => {
      const p = mine.get(x.lesson.id)
      return {
        lesson: x.lesson, unitTitle: x.unit.title, unitNo: x.unitNo,
        status: (p?.status ?? 'not_started') as 'not_started' | 'in_progress' | 'completed',
        firstOpenedAt: p?.firstOpenedAt ?? null, lastOpenedAt: p?.lastOpenedAt ?? null, completedAt: p?.completedAt ?? null,
        href: lessonHref(c.subjectId, x.lesson.id, c.classroomId),
      }
    })
    const last = lessons.map((l) => l.lastOpenedAt).filter((x): x is string => !!x).sort().pop() ?? null
    return { course: c, total: lessons.length, opened: lessons.filter((l) => l.status !== 'not_started').length, completed: lessons.filter((l) => l.status === 'completed').length, lastOpenedAt: last, lessons }
  }).filter((h) => h.total > 0)
}
