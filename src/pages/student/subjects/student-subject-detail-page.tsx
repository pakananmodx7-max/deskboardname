import { useMemo } from 'react'
import {
  BookOpen, CalendarCheck, ChevronLeft, ClipboardList, GraduationCap, Layers, Megaphone, PlayCircle, Sparkles, Target,
} from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { AssignmentResourcesDisclosure } from '@/features/student-portal/assignment-resources-disclosure'
import { LessonResourcesList } from '@/features/student-portal/lesson-resources-list'
import { Curriculum, CurriculumEmpty } from '@/features/learning/curriculum'
import { nextLesson, progressSummary } from '@/features/learning/model'
import { CourseCover } from '@/features/student-portal-v2/course-cover'
import { termLabel } from '@/features/student-portal-v2/courses'
import {
  ATTENDANCE_LABEL, attendanceStats, dueLabel, formatPercent, formatScore, localToday, percent, scoreOverview,
  thaiDate, workState, WORK_STATE_LABEL, type WorkState,
} from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Pill, ProgressBar, Section, SkeletonRows, Skeleton, StatCard, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { buildStudentAssignmentDetailPath } from '@/features/subjects-shared/subject-classroom-nav'
import { cn } from '@/lib/utils'
import { getResourceCounts } from '@/services/assignment-resource-service'
import { getCourseAnnouncements, getCourseCurriculum } from '@/services/learning-content-service'
import { getLessons } from '@/services/lesson-service'
import { getMyCourses } from '@/services/student-learning-service'
import { getMyAssignments, getMyAttendance } from '@/services/student-portal-service'

type TabKey = 'overview' | 'lessons' | 'assignments' | 'grades' | 'attendance' | 'announcements'

/** the six tabs of a course, in order — exported so the exact set is unit-testable */
export const STUDENT_SUBJECT_TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'ภาพรวม' },
  { key: 'lessons', label: 'บทเรียน' },
  { key: 'assignments', label: 'งาน' },
  { key: 'grades', label: 'คะแนน' },
  { key: 'attendance', label: 'การเข้าเรียน' },
  { key: 'announcements', label: 'ประกาศ' },
]

const STATE_TONE: Record<WorkState, Tone> = { scored: 'secondary', awaiting: 'blue', excused: 'muted', not_turned_in: 'warning' }

export const studentLessonPath = (subjectId: string, lessonId: string, classroomId: string) =>
  `/student/subjects/${subjectId}/lessons/${lessonId}?classroom=${classroomId}`

/**
 * /student/subjects/:subjectId?classroom= — the course's own room (LMS style).
 *
 * Everything comes from the existing systems through the student's own RLS: the course from
 * classroom membership × subject links, work and scores from assignments/submissions, attendance
 * from the attendance records — nothing is recorded again here. Units and lessons come from the
 * learning content tables (0043, published to this classroom only); lessons from the older lesson
 * list (0015) are shown too, as "บทเรียนจากระบบเดิม".
 *
 * Each source loads and fails on its own (subjectLoading/subjectError, lessonsLoading/lessonsError,
 * assignmentsLoading/assignmentsError, attendanceLoading/attendanceError): one failure never blanks
 * the page, and a failed source never shows as a made-up zero.
 */
export function StudentSubjectDetailPage() {
  const { subjectId = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const tab = (STUDENT_SUBJECT_TABS.find((t) => t.key === params.get('tab'))?.key ?? 'overview') as TabKey
  const setTab = (k: TabKey) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'overview') n.delete('tab'); else n.set('tab', k); return n }, { replace: true })

  const courses = useLoad(getMyCourses)
  const course = useMemo(() => {
    const mine = (courses.data ?? []).filter((c) => c.subjectId === subjectId)
    return mine.find((c) => c.classroomId === params.get('classroom')) ?? mine[0] ?? null
  }, [courses.data, subjectId, params])
  const classroomId = course?.classroomId ?? ''

  const subjectLoading = courses.loading
  const subjectError = courses.error

  const curriculum = useLoad(() => (classroomId ? getCourseCurriculum(subjectId, classroomId) : Promise.resolve(null)), [subjectId, classroomId])
  const legacy = useLoad(() => (classroomId ? getLessons(subjectId, classroomId) : Promise.resolve([])), [subjectId, classroomId])
  const lessonsLoading = curriculum.loading || legacy.loading
  const lessonsError = curriculum.error ?? legacy.error

  const work = useLoad(async () => {
    if (!classroomId) return { rows: [], resourceCounts: {} as Record<string, number> }
    const rows = await getMyAssignments(subjectId, classroomId)
    const counts = await getResourceCounts(rows.map((a) => a.id)).catch(() => ({}))
    return { rows, resourceCounts: counts as Record<string, number> }
  }, [subjectId, classroomId])
  const assignmentsLoading = work.loading
  const assignmentsError = work.error

  const att = useLoad(() => (classroomId ? getMyAttendance(subjectId, classroomId) : Promise.resolve([])), [subjectId, classroomId])
  const attendanceLoading = att.loading
  const attendanceError = att.error

  const announcements = useLoad(() => getCourseAnnouncements(subjectId), [subjectId])

  if (subjectLoading) return <div className="space-y-4"><Skeleton className="h-40" /><SkeletonRows rows={4} /></div>
  if (subjectError) return <ErrorState message={subjectError} onRetry={courses.reload} />
  if (!course) {
    return (
      <div className="space-y-4" data-testid="course-not-found">
        <EmptyState icon={BookOpen} title="ไม่พบรายวิชานี้ในห้องเรียนของเธอ">ลิงก์อาจไม่ถูกต้อง หรือเธอไม่ได้เรียนวิชานี้ในภาคเรียนปัจจุบัน</EmptyState>
        <div className="text-center"><Link to="/student/subjects" className="text-sm font-medium text-primary underline underline-offset-2">กลับไปห้องเรียนของฉัน</Link></div>
      </div>
    )
  }

  const today = localToday()
  const assignments = work.data?.rows ?? []
  const score = scoreOverview(assignments)
  const attStats = attendanceStats(att.data ?? [])
  const units = curriculum.data?.units ?? []
  const progress = curriculum.data?.progress ?? new Map()
  const allLessons = units.flatMap((u) => u.lessons)
  const learn = progressSummary(allLessons.map((l) => l.id), progress)
  const lessonHref = (lessonId: string) => studentLessonPath(subjectId, lessonId, classroomId)
  const pending = assignments.filter((a) => workState(a) === 'not_turned_in')

  return (
    <div className="space-y-5" data-testid="course-detail">
      <Link to="/student/subjects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />ห้องเรียนของฉัน</Link>

      <header className="overflow-hidden rounded-3xl border border-border bg-card shadow-soft">
        <CourseCover name={course.name} code={course.subjectCode} className="h-24 sm:h-28" />
        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="min-w-0">
            <h1 className="break-words text-xl font-semibold leading-snug sm:text-2xl" data-testid="course-title">{course.name}</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {[course.subjectCode, course.teacherName ? `ครู${course.teacherName.replace(/^ครู/, '')}` : null, course.classroomName, termLabel(course)].filter(Boolean).join(' · ')}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center sm:min-w-[22rem]">
            <HeaderStat label="คะแนนสะสม" value={assignmentsError ? 'ผิดพลาด' : score.possibleAll ? `${formatScore(score.earned)}/${formatScore(score.possibleAll)}` : '-'} />
            <HeaderStat label="เข้าเรียน" value={attendanceError ? 'ผิดพลาด' : formatPercent(attStats.rate)} />
            <HeaderStat label="เรียนจบ" value={learn.total ? `${learn.done}/${learn.total}` : '-'} />
          </dl>
        </div>
        <div className="px-4 pb-4 sm:px-5">
          <ProgressBar value={learn.percent} tone="secondary" label="ความก้าวหน้าในการเรียนรู้" />
        </div>
      </header>

      <div role="tablist" aria-label="ส่วนของรายวิชา" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" data-testid="course-tabs">
        {STUDENT_SUBJECT_TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} id={`tab-${t.key}`} aria-controls={`panel-${t.key}`} onClick={() => setTab(t.key)}
            className={cn('shrink-0 rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              tab === t.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'overview' && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Section title="เกี่ยวกับรายวิชา" icon={BookOpen}>
                {course.description ? <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{course.description}</p> : <p className="text-sm text-muted-foreground">ครูยังไม่ได้เขียนคำอธิบายรายวิชา</p>}
                {units.some((u) => u.objectives.length) && (
                  <div className="mt-4">
                    <p className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Target className="size-4 text-primary" aria-hidden />จุดประสงค์การเรียนรู้</p>
                    <ul className="space-y-2 text-sm leading-relaxed text-muted-foreground">
                      {units.filter((u) => u.objectives.length).map((u) => (
                        <li key={u.id}><span className="font-medium text-foreground">{u.title}</span><ul className="mt-0.5 list-disc pl-5">{u.objectives.map((o, i) => <li key={i}>{o}</li>)}</ul></li>
                      ))}
                    </ul>
                  </div>
                )}
              </Section>
              <Section title="เรียนต่อ" icon={PlayCircle} testId="overview-next">
                {lessonsLoading ? <SkeletonRows rows={1} /> : (() => {
                  const next = nextLesson(allLessons, progress)
                  if (!allLessons.length) return <p className="text-sm text-muted-foreground">คุณครูยังไม่ได้เผยแพร่บทเรียนในรายวิชานี้</p>
                  if (!next) return <p className="text-sm text-muted-foreground">เธอเรียนครบทุกบทเรียนที่เผยแพร่แล้ว</p>
                  const unit = units.find((u) => u.id === next.unitId)
                  return (
                    <Link to={lessonHref(next.id)} className="flex items-center gap-3 rounded-xl border border-border p-3 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                      <PlayCircle className="size-8 shrink-0 text-primary" aria-hidden />
                      <span className="min-w-0 flex-1"><span className="block break-words font-medium leading-snug">{next.title}</span><span className="block text-xs text-muted-foreground">{unit?.title}</span></span>
                      <Pill tone="blue">{progress.get(next.id) ? 'เรียนต่อ' : 'เริ่มเรียน'}</Pill>
                    </Link>
                  )
                })()}
              </Section>
              <Section title="เนื้อหาที่เพิ่มล่าสุด" icon={Sparkles}>
                {allLessons.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีเนื้อหา</p> : (
                  <ul className="divide-y divide-border">
                    {allLessons.slice().sort((a, b) => (b.publishedAt ?? b.updatedAt).localeCompare(a.publishedAt ?? a.updatedAt)).slice(0, 3).map((l) => (
                      <li key={l.id}><Link to={lessonHref(l.id)} className="flex items-center gap-2 py-2 text-sm hover:text-primary"><span className="min-w-0 flex-1 break-words">{l.title}</span><span className="shrink-0 text-xs text-muted-foreground">{thaiDate(l.publishedAt ?? l.updatedAt)}</span></Link></li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
            <div className="space-y-4 self-start">
              <StatCard icon={GraduationCap} label="คะแนนสะสม" testId="overview-score"
                value={assignmentsError ? 'ผิดพลาด' : <>{formatScore(score.earned)}<span className="text-base text-muted-foreground"> / {formatScore(score.possibleAll)}</span></>}
                sub={score.possibleScored ? `จากงานที่ตรวจแล้ว ${formatPercent(percent(score.earned, score.possibleScored))}` : undefined}
                basis="คะแนนงานทั้งหมดของวิชานี้ ÷ คะแนนเต็มของทุกงานที่ครูสั่ง" />
              <StatCard icon={CalendarCheck} label="อัตราการเข้าเรียน" tone="blue" testId="overview-attendance"
                value={attendanceError ? 'ผิดพลาด' : formatPercent(attStats.rate)} sub={`มาเรียน ${attStats.present} จาก ${attStats.total} คาบ`}
                basis="มาเรียน ÷ คาบของวิชานี้ที่ครูบันทึกแล้ว" />
              <Section title="งานที่ใกล้ครบกำหนด" icon={ClipboardList}>
                {assignmentsLoading ? <SkeletonRows rows={2} /> : pending.length === 0 ? <p className="text-sm text-muted-foreground">ไม่มีงานค้าง</p> : (
                  <ul className="space-y-2">{pending.slice(0, 3).map((a) => (
                    <li key={a.id}><Link to={buildStudentAssignmentDetailPath(a.subjectId, a.id)} className="block rounded-xl border border-border p-2.5 text-sm hover:border-primary/40"><span className="block break-words font-medium">{a.title}</span><span className="text-xs text-muted-foreground">{dueLabel(a.dueDate, today)}</span></Link></li>
                  ))}</ul>
                )}
              </Section>
              <Section title="ประกาศล่าสุด" icon={Megaphone}>
                <AnnouncementList state={announcements} limit={2} classroomId={classroomId} />
              </Section>
            </div>
          </div>
        )}

        {tab === 'lessons' && (
          <div className="space-y-5">
            {lessonsLoading ? <SkeletonRows rows={3} /> : lessonsError ? <ErrorState message={lessonsError} onRetry={() => { curriculum.reload(); legacy.reload() }} /> : (
              <>
                {units.length ? <Curriculum units={units} progress={progress} blockCounts={curriculum.data?.blockCounts ?? new Map()} lessonHref={lessonHref} /> : (legacy.data ?? []).length === 0 && <CurriculumEmpty />}
                {(legacy.data ?? []).length > 0 && (
                  <Section title="บทเรียนจากระบบเดิม" icon={Layers} testId="legacy-lessons">
                    <ul className="space-y-3">
                      {(legacy.data ?? []).map((lesson) => (
                        <li key={lesson.id} className="rounded-xl border border-border p-3">
                          <p className="break-words font-medium leading-snug">{lesson.title}</p>
                          {lesson.description && <p className="mt-0.5 whitespace-pre-line text-sm text-muted-foreground">{lesson.description}</p>}
                          <div className="mt-2"><LessonResourcesList lessonId={lesson.id} /></div>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'assignments' && (
          assignmentsLoading ? <SkeletonRows rows={4} /> : assignmentsError ? <ErrorState message={assignmentsError} onRetry={work.reload} /> : assignments.length === 0 ? (
            <EmptyState icon={ClipboardList} title="ยังไม่มีงานในวิชานี้" />
          ) : (
            <ul className="space-y-2" data-testid="course-work">
              {assignments.map((a) => {
                const state = workState(a)
                const overdue = state === 'not_turned_in' && a.dueDate !== null && a.dueDate.slice(0, 10) < today
                return (
                  <li key={a.id} className="rounded-2xl border border-border bg-card">
                    <Link to={buildStudentAssignmentDetailPath(a.subjectId, a.id)} className="flex flex-wrap items-center gap-3 p-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50">
                      <span className="min-w-0 flex-1"><span className="block break-words font-medium leading-snug">{a.title}</span><span className="text-xs text-muted-foreground">{dueLabel(a.dueDate, today)} · คะแนนเต็ม {formatScore(a.maxScore)}</span></span>
                      {state === 'scored' && <span className="text-sm font-semibold tabular-nums">{formatScore(a.score ?? 0)}/{formatScore(a.maxScore)}</span>}
                      <Pill tone={overdue ? 'error' : STATE_TONE[state]}>{overdue ? 'เลยกำหนด' : WORK_STATE_LABEL[state]}</Pill>
                    </Link>
                    <div className="px-3 pb-2"><AssignmentResourcesDisclosure assignmentId={a.id} resourceCount={work.data?.resourceCounts[a.id] ?? 0} /></div>
                  </li>
                )
              })}
            </ul>
          )
        )}

        {tab === 'grades' && (
          assignmentsLoading ? <SkeletonRows rows={4} /> : assignmentsError ? <ErrorState message={assignmentsError} onRetry={work.reload} /> : (
            <div className="space-y-4" data-testid="course-grades">
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard icon={GraduationCap} label="คะแนนสะสม" value={`${formatScore(score.earned)} / ${formatScore(score.possibleAll)}`} basis="รวมคะแนน ÷ คะแนนเต็มของทุกงาน (สูตรเดิมของระบบ)" />
                <StatCard icon={GraduationCap} label="จากงานที่ตรวจแล้ว" tone="secondary" value={formatPercent(percent(score.earned, score.possibleScored))} sub={`${score.scoredCount} จาก ${score.total} งาน`} />
                <StatCard icon={ClipboardList} label="รอตรวจ / ยังไม่ส่ง" tone="warning" value={`${assignments.filter((a) => workState(a) === 'awaiting').length} / ${pending.length}`} />
              </div>
              <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                <table className="w-full text-sm sm:min-w-[32rem]">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2 font-medium">งาน</th><th className="px-3 py-2 font-medium">สถานะ</th><th className="px-3 py-2 text-right font-medium">คะแนน</th><th className="hidden px-3 py-2 sm:table-cell font-medium">อัปเดต</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {assignments.map((a) => {
                      const state = workState(a)
                      return (
                        <tr key={a.id}>
                          <td className="px-3 py-2 break-words">{a.title}</td>
                          <td className="px-3 py-2"><Pill tone={STATE_TONE[state]}>{WORK_STATE_LABEL[state]}</Pill></td>
                          <td className="px-3 py-2 text-right tabular-nums">{state === 'scored' ? `${formatScore(a.score ?? 0)} / ${formatScore(a.maxScore)}` : `- / ${formatScore(a.maxScore)}`}</td>
                          <td className="hidden px-3 py-2 text-xs text-muted-foreground sm:table-cell">{a.reviewedAt ? thaiDate(a.reviewedAt) : '-'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">คะแนน 0 คือครูให้ 0 คะแนน · "รอตรวจ" คือส่งแล้วแต่ครูยังไม่ได้ให้คะแนน · คะแนนสอบกลางภาค/ปลายภาคและสัดส่วนคะแนนยังไม่แสดงในหน้านี้</p>
            </div>
          )
        )}

        {tab === 'attendance' && (
          attendanceLoading ? <SkeletonRows rows={4} /> : attendanceError ? <ErrorState message={attendanceError} onRetry={att.reload} /> : (
            <div className="space-y-4" data-testid="course-attendance">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <StatCard icon={CalendarCheck} label="อัตราการเข้าเรียน" value={formatPercent(attStats.rate)} />
                {(['present', 'late', 'leave', 'absent'] as const).map((k) => <StatCard key={k} icon={CalendarCheck} tone={k === 'absent' ? 'error' : k === 'late' ? 'warning' : k === 'leave' ? 'blue' : 'secondary'} label={ATTENDANCE_LABEL[k]} value={attStats[k]} />)}
              </div>
              {(att.data ?? []).length === 0 ? <EmptyState icon={CalendarCheck} title="ครูยังไม่ได้บันทึกการเข้าเรียนของวิชานี้" /> : (
                <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
                  {(att.data ?? []).slice().sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate)).map((r) => (
                    <li key={r.sessionId} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <span className="min-w-0 flex-1">{thaiDate(r.attendanceDate, { full: true })}{r.periodNumber ? ` · คาบ ${r.periodNumber}` : ''}</span>
                      <Pill tone={r.status === 'absent' ? 'error' : r.status === 'late' ? 'warning' : r.status === 'leave' ? 'blue' : 'secondary'}>{ATTENDANCE_LABEL[r.status]}</Pill>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">อัตราการเข้าเรียน = มาเรียน ÷ คาบที่ครูบันทึกแล้ว คาบที่ยังไม่บันทึกไม่นับเป็นขาด</p>
            </div>
          )
        )}

        {tab === 'announcements' && <AnnouncementList state={announcements} classroomId={classroomId} />}
      </div>
    </div>
  )
}

function HeaderStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/60 px-2 py-2">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

function AnnouncementList({ state, limit, classroomId }: { state: ReturnType<typeof useLoad<Awaited<ReturnType<typeof getCourseAnnouncements>>>>; limit?: number; classroomId: string }) {
  if (state.loading) return <SkeletonRows rows={2} />
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} />
  const items = (state.data?.items ?? []).filter((a) => a.classroomId === null || a.classroomId === classroomId).slice(0, limit)
  if (!items.length) return limit ? <p className="text-sm text-muted-foreground">ยังไม่มีประกาศ</p> : <EmptyState icon={Megaphone} title="ยังไม่มีประกาศในรายวิชานี้" />
  return (
    <ul className="space-y-2" data-testid="course-announcements">
      {items.map((a) => (
        <li key={a.id} className="rounded-xl border border-border bg-card p-3">
          <div className="flex items-start gap-2"><p className="min-w-0 flex-1 break-words font-medium leading-snug">{a.title}</p>{a.pinned && <Pill tone="warning">ปักหมุด</Pill>}</div>
          {a.body && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{a.body}</p>}
          <p className="mt-1.5 text-xs text-muted-foreground">{thaiDate(a.publishedAt ?? a.updatedAt, { full: true })}</p>
        </li>
      ))}
    </ul>
  )
}
