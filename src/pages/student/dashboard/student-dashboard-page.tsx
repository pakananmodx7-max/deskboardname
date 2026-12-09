import { Bell, BookOpen, CalendarCheck, ClipboardList, FileText, GraduationCap, Library, PlayCircle, Presentation, Link2, Megaphone, Sparkles, Video } from 'lucide-react'
import { Link, useOutletContext } from 'react-router-dom'

import { StudentAvatar } from '@/components/layout/student-avatar'
import { CourseCover } from '@/features/student-portal-v2/course-cover'
import { attendanceStats, dueLabel, formatPercent, formatScore, localToday, percent, scoreOverview, summarizeWork, thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Pill, ProgressBar, Section, Skeleton, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import type { StudentShellContext } from '@/layouts/student-layout'
import { useStudentNotificationsContext } from '@/lib/student-notifications-context'
import { getMyRecentLessons } from '@/services/learning-content-service'
import { getMyCourses, getMyMaterials, type MyMaterial } from '@/services/student-learning-service'
import { getMyAssignments, getMyAttendance } from '@/services/student-portal-service'

/**
 * Student Portal V2 — หน้าหลัก. Every figure comes from what teachers recorded (classes, work,
 * scores, attendance, lessons, messages) through the existing RLS; nothing is estimated.
 *
 * Each source loads on its own (courses, assignments, attendance, materials; messages come from the
 * shell's notification provider) — one failed source shows its own error and retry, and never
 * blanks the rest of the page. Nothing here imports demo data.
 */

const MATERIAL_ICON = { video: Video, document: FileText, slide: Presentation, link: Link2 } as const

function greeting(now = new Date()): string {
  const h = now.getHours()
  return h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น'
}

export function StudentDashboardPage() {
  const { profile, classroom } = useOutletContext<StudentShellContext>()
  const today = localToday()
  const courses = useLoad(getMyCourses)
  const assignments = useLoad(() => getMyAssignments())
  const attendance = useLoad(() => getMyAttendance())
  const materials = useLoad(() => getMyMaterials(6))
  const recent = useLoad(() => getMyRecentLessons(3))
  const { notifications, loading: messagesLoading } = useStudentNotificationsContext()

  const work = assignments.data ? summarizeWork(assignments.data, today) : null
  const scores = assignments.data ? scoreOverview(assignments.data) : null
  const att = attendance.data ? attendanceStats(attendance.data) : null
  const activeCourses = courses.data?.filter((c) => c.active) ?? []
  const term = [classroom?.semester ? `ภาคเรียนที่ ${classroom.semester}` : null, classroom?.academicYear ? `ปีการศึกษา ${classroom.academicYear}` : null].filter(Boolean).join(' · ')
  const courseName = new Map((courses.data ?? []).map((c) => [`${c.subjectId}:${c.classroomId}`, c.name]))
  const submittedFor = (subjectId: string, classroomId: string) => {
    const mine = (assignments.data ?? []).filter((a) => a.subjectId === subjectId && a.classroomId === classroomId)
    return { done: mine.filter((a) => a.status === 'submitted' || a.status === 'late' || a.score !== null || a.status === 'excused').length, total: mine.length }
  }

  return (
    <div className="space-y-6" data-testid="student-dashboard">
      {/* ── welcome ── */}
      <section className="relative overflow-hidden rounded-3xl bg-primary p-5 text-primary-foreground shadow-soft sm:p-6" aria-label="ยินดีต้อนรับ" data-testid="welcome">
        <Sparkles className="absolute -right-6 -top-6 size-36 opacity-10" aria-hidden="true" />
        <div className="relative flex flex-wrap items-center gap-4">
          <StudentAvatar avatarPath={profile.avatarPath} firstName={profile.firstName} className="size-14 border-2 border-white/40 text-base" />
          <div className="min-w-0 flex-1">
            <p className="text-sm opacity-85">{greeting()}</p>
            <h1 className="text-xl font-semibold leading-snug sm:text-2xl">{profile.firstName} {profile.lastName}{profile.nickname ? ` (${profile.nickname})` : ''}</h1>
            <p className="mt-1 text-sm leading-relaxed opacity-90">
              {[classroom ? `ชั้น ${classroom.gradeLevel ?? ''} ห้อง ${classroom.name}`.replace('ชั้น  ห้อง', 'ห้อง') : null, profile.studentCode ? `รหัส ${profile.studentCode}` : null, profile.number ? `เลขที่ ${profile.number}` : null].filter(Boolean).join(' · ')}
            </p>
            {term && <p className="mt-1 inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium">{term}</p>}
          </div>
        </div>
        <p className="relative mt-4 text-sm leading-relaxed opacity-90">
          {work && work.overdue.length > 0 ? `มีงานเลยกำหนด ${work.overdue.length} ชิ้น ลองเริ่มจากงานนั้นก่อนนะ` : work && work.upcoming.length > 0 ? `วันนี้มีงานที่ต้องส่ง ${work.upcoming.length} ชิ้น ค่อย ๆ ทำทีละชิ้น` : 'ขอให้วันนี้เป็นวันที่ดีของการเรียนรู้'}
        </p>
      </section>

      {/* ── overview ── */}
      <section aria-label="ภาพรวม" className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="overview">
        {assignments.loading ? <Skeleton className="h-40" /> : assignments.error ? <ErrorState message={assignments.error} onRetry={assignments.reload} /> : (
          <StatCard icon={GraduationCap} label="คะแนนสะสม" tone="primary" to="/student/grades" testId="stat-score"
            value={scores && scores.possibleAll > 0 ? <>{formatScore(scores.earned)}<span className="text-base font-normal text-muted-foreground"> / {formatScore(scores.possibleAll)}</span></> : '-'}
            sub={scores && scores.scoredCount > 0 ? `จากงานที่ตรวจแล้ว ${formatPercent(percent(scores.earned, scores.possibleScored))}` : 'ยังไม่มีงานที่ได้คะแนน'}
            basis="รวมคะแนนงานทุกวิชา ÷ คะแนนเต็มของงานที่ครูสั่งทั้งหมด (งานที่ยังไม่ตรวจยังไม่มีคะแนน)" />
        )}
        {attendance.loading ? <Skeleton className="h-40" /> : attendance.error ? <ErrorState message={attendance.error} onRetry={attendance.reload} /> : (
          <StatCard icon={CalendarCheck} label="อัตราการเข้าเรียน" tone="secondary" to="/student/attendance" testId="stat-attendance"
            value={formatPercent(att?.rate ?? null)}
            sub={att && att.total > 0 ? `มาเรียน ${att.present} จาก ${att.total} คาบ` : 'ครูยังไม่ได้บันทึกการเข้าเรียน'}
            basis="มาเรียน ÷ คาบที่ครูบันทึกแล้ว (คาบที่ยังไม่บันทึกไม่นับเป็นขาด)" />
        )}
        {assignments.loading ? <Skeleton className="h-40" /> : assignments.error ? null : (
          <StatCard icon={ClipboardList} label="งานที่ยังไม่ส่ง" tone={work && work.overdue.length > 0 ? 'error' : 'warning'} to="/student/assignments" testId="stat-pending"
            value={work?.notTurnedIn.length ?? 0}
            sub={work && work.overdue.length > 0 ? `เลยกำหนดแล้ว ${work.overdue.length} ชิ้น` : work && work.awaiting > 0 ? `ส่งแล้วรอตรวจ ${work.awaiting} ชิ้น` : 'ไม่มีงานค้าง'}
            basis="งานที่ยังไม่ได้ส่ง ไม่นับงานที่ได้รับการยกเว้น" />
        )}
        {courses.loading ? <Skeleton className="h-40" /> : courses.error ? <ErrorState message={courses.error} onRetry={courses.reload} /> : (
          <StatCard icon={BookOpen} label="รายวิชาที่กำลังเรียน" tone="blue" to="/student/subjects" testId="stat-courses"
            value={activeCourses.length}
            sub={courses.data && courses.data.length > activeCourses.length ? `รายวิชาที่จบแล้ว ${courses.data.length - activeCourses.length}` : 'รายวิชาในห้องเรียนของฉัน'}
            basis="รายวิชาที่เปิดอยู่ในห้องเรียนที่ฉันเป็นสมาชิก" />
        )}
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          {/* ── my classrooms ── */}
          <Section title="ห้องเรียนของฉัน" icon={BookOpen} action={{ label: 'ดูทั้งหมด', to: '/student/subjects' }} testId="my-classrooms">
            {courses.loading ? <div className="grid gap-3 sm:grid-cols-2"><Skeleton className="h-52" /><Skeleton className="h-52" /></div>
              : courses.error ? <ErrorState message={courses.error} onRetry={courses.reload} />
                : activeCourses.length === 0 ? <EmptyState icon={BookOpen} title="ยังไม่มีรายวิชา">เมื่อครูเพิ่มรายวิชาให้ห้องเรียนของเธอ รายวิชาจะปรากฏที่นี่</EmptyState>
                  : (
                    <ul className="grid gap-3 sm:grid-cols-2">
                      {activeCourses.slice(0, 4).map((c) => {
                        const p = submittedFor(c.subjectId, c.classroomId)
                        return (
                          <li key={c.key}>
                            <Link to={`/student/subjects/${c.subjectId}?classroom=${c.classroomId}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="course-card">
                              <CourseCover name={c.name} code={c.subjectCode} className="h-20" />
                              <div className="flex flex-1 flex-col gap-1.5 p-3">
                                <p className="line-clamp-2 font-semibold leading-snug" title={c.name}>{c.name}</p>
                                <p className="truncate text-xs text-muted-foreground">{c.teacherName ? `ครู${c.teacherName.replace(/^ครู/, '')}` : 'ครูผู้สอน'} · {c.lessonCount} บทเรียน</p>
                                <div className="mt-auto space-y-1 pt-2">
                                  <div className="flex justify-between text-xs text-muted-foreground"><span>งานที่ส่งแล้ว</span><span className="tabular-nums">{p.done}/{p.total}</span></div>
                                  <ProgressBar value={percent(p.done, p.total)} tone="secondary" label={`งานที่ส่งแล้ว ${c.name}`} />
                                </div>
                                <span className="mt-2 inline-flex items-center justify-center rounded-xl bg-primary-light px-3 py-1.5 text-sm font-medium text-primary group-hover:bg-primary group-hover:text-primary-foreground">เข้าสู่ห้องเรียน</span>
                              </div>
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                  )}
          </Section>

          {/* ── upcoming work ── */}
          <Section title="งานที่ใกล้ครบกำหนด" icon={ClipboardList} action={{ label: 'งานทั้งหมด', to: '/student/assignments' }} testId="upcoming">
            {assignments.loading ? <SkeletonRows /> : assignments.error ? <ErrorState message={assignments.error} onRetry={assignments.reload} />
              : !work || (work.overdue.length === 0 && work.upcoming.length === 0) ? <EmptyState icon={ClipboardList} title="ไม่มีงานค้าง">งานที่ยังไม่ได้ส่งจะแสดงที่นี่ เรียงตามวันกำหนดส่ง</EmptyState>
                : (
                  <ul className="divide-y divide-border">
                    {[...work.overdue, ...work.upcoming].slice(0, 6).map((a) => {
                      const overdue = work.overdue.includes(a)
                      return (
                        <li key={a.id}>
                          <Link to={`/student/subjects/${a.subjectId}/assignments/${a.id}`} className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="upcoming-row">
                            <span className={`h-9 w-1 shrink-0 rounded-full ${overdue ? 'bg-[var(--sp-error)]' : 'bg-[var(--sp-warning)]'}`} aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium" title={a.title}>{a.title}</span>
                              <span className="block truncate text-xs text-muted-foreground">{courseName.get(`${a.subjectId}:${a.classroomId}`) ?? a.subjectName} · คะแนนเต็ม {formatScore(a.maxScore)}</span>
                            </span>
                            <Pill tone={overdue ? 'error' : 'warning'}>{dueLabel(a.dueDate, today)}</Pill>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
          </Section>

          {/* ── continue learning ── */}
          <Section title="เรียนต่อจากครั้งก่อน" icon={PlayCircle} testId="continue-learning">
            {recent.loading ? <SkeletonRows rows={1} /> : recent.error ? <ErrorState message={recent.error} onRetry={recent.reload} /> : !recent.data?.length ? (
              <EmptyState icon={PlayCircle} title="ยังไม่มีบทเรียนที่เรียนค้างไว้">เมื่อเปิดเรียนบทเรียน บทเรียนล่าสุดจะแสดงที่นี่ให้กลับมาเรียนต่อได้ทันที</EmptyState>
            ) : (
              <ul className="space-y-2">
                {recent.data.map((r) => (
                  <li key={r.lesson.id}>
                    <Link to={`/student/subjects/${r.lesson.subjectId}/lessons/${r.lesson.id}?classroom=${r.classroomId}`} className="flex items-center gap-3 rounded-xl border border-border p-3 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="continue-item">
                      <PlayCircle className="size-6 shrink-0 text-primary" aria-hidden />
                      <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium leading-snug">{r.lesson.title}</span><span className="block text-xs text-muted-foreground">{r.unitTitle}</span></span>
                      <Pill tone={r.status === 'completed' ? 'secondary' : 'blue'}>{r.status === 'completed' ? 'เรียนจบแล้ว' : 'กำลังเรียน'}</Pill>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="space-y-6">
          {/* ── latest materials ── */}
          <Section title="สื่อการเรียนรู้ล่าสุด" icon={Library} action={{ label: 'คลังการเรียนรู้', to: '/student/library' }} testId="latest-materials">
            {materials.loading ? <SkeletonRows /> : materials.error ? <ErrorState message={materials.error} onRetry={materials.reload} />
              : !materials.data?.length ? <EmptyState icon={Library} title="ยังไม่มีสื่อที่เผยแพร่">คลิป เอกสาร และสไลด์ที่ครูเผยแพร่ในบทเรียนจะแสดงที่นี่</EmptyState>
                : (
                  <ul className="space-y-1">
                    {materials.data.map((m: MyMaterial) => {
                      const Icon = MATERIAL_ICON[m.type]
                      return (
                        <li key={m.id}>
                          <Link to={`/student/subjects/${m.subjectId}?classroom=${m.classroomId}&tab=lessons`} className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary" aria-hidden="true"><Icon className="size-4" /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium" title={m.title}>{m.title}</span>
                              <span className="block truncate text-xs text-muted-foreground">{courseName.get(`${m.subjectId}:${m.classroomId}`) ?? ''} · {m.lessonTitle}</span>
                            </span>
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                )}
          </Section>

          {/* ── announcements (messages from teachers) ── */}
          <Section title="ประกาศจากครู" icon={Megaphone} action={{ label: 'ทั้งหมด', to: '/student/notifications' }} testId="announcements">
            {messagesLoading ? <SkeletonRows rows={2} /> : notifications.length === 0 ? <EmptyState icon={Bell} title="ยังไม่มีประกาศ">ข้อความและประกาศจากครูประจำวิชาจะแสดงที่นี่</EmptyState> : (
              <ul className="space-y-2">
                {notifications.slice(0, 4).map((n) => (
                  <li key={n.id} className="rounded-xl border border-border p-3">
                    <div className="flex items-start gap-2">
                      <p className="min-w-0 flex-1 text-sm font-medium leading-snug">{n.title ?? 'ข้อความจากครู'}</p>
                      {!n.readAt && <Pill tone="error">ใหม่</Pill>}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{n.message}</p>
                    <p className="mt-1 text-[11px] text-muted-foreground">{n.senderName} · {thaiDate(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  )
}
