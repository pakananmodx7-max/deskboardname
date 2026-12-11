import { Bell, BookOpen, CalendarCheck, ClipboardList, FileText, Gamepad2, GraduationCap, Image as ImageIcon, Library, PlayCircle, Presentation, Link2, Megaphone, Pin, Video } from 'lucide-react'
import { Link, useOutletContext } from 'react-router-dom'

import { StudentAvatar } from '@/components/layout/student-avatar'
import { MediaCover } from '@/features/media/media-ui'
import { byNewest, byTeacherOrder, CATEGORY_LABEL } from '@/features/media/model'
import { CourseCover } from '@/features/student-portal-v2/course-cover'
import { attendanceStats, dueLabel, formatPercent, formatScore, localToday, percent, scoreOverview, summarizeWork, thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Pill, ProgressBar, Section, Skeleton, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import type { StudentShellContext } from '@/layouts/student-layout'
import { useStudentNotificationsContext } from '@/lib/student-notifications-context'
import { LIBRARY_TYPE_LABEL, type LibraryType } from '@/features/learning/model'
import { continueLearning, libraryItems, orderedLessons, sortLibrary } from '@/features/learning/overview'
import { getCourseAnnouncements, getMyLearningOverview } from '@/services/learning-content-service'
import { getStudentMediaCenter } from '@/services/learning-media-service'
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
function activeCoursesOf<T extends { active: boolean }>(list: T[]): T[] {
  return list.filter((c) => c.active)
}

const LIBRARY_ICON: Record<LibraryType, typeof Video> = { video: Video, document: FileText, summary: FileText, slides: Presentation, image: ImageIcon, link: Link2 }
const LEGACY_LABEL = { video: 'วิดีโอ', document: 'เอกสาร', slide: 'สไลด์', link: 'แหล่งเรียนรู้เพิ่มเติม' } as const

interface LatestItem { key: string; title: string; sub: string; href: string; at: string; icon: typeof Video; typeLabel: string }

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
  const learning = useLoad(getMyLearningOverview)
  const courseAnnouncements = useLoad(() => getCourseAnnouncements())
  const media = useLoad(getStudentMediaCenter)
  const { notifications, loading: messagesLoading } = useStudentNotificationsContext()

  const work = assignments.data ? summarizeWork(assignments.data, today) : null
  const scores = assignments.data ? scoreOverview(assignments.data) : null
  const att = attendance.data ? attendanceStats(attendance.data) : null
  const activeCourses = courses.data?.filter((c) => c.active) ?? []
  // recommended media: what teachers starred first (in their order), then the newest — real items only
  const mediaItems = media.data?.items ?? []
  const recommendedMedia = [...mediaItems.filter((m) => m.featured).sort(byTeacherOrder), ...mediaItems.filter((m) => !m.featured).sort(byNewest)].slice(0, 3)
  const term = [classroom?.semester ? `ภาคเรียนที่ ${classroom.semester}` : null, classroom?.academicYear ? `ปีการศึกษา ${classroom.academicYear}` : null].filter(Boolean).join(' · ')
  const courseName = new Map((courses.data ?? []).map((c) => [`${c.subjectId}:${c.classroomId}`, c.name]))
  const subjectName = new Map((courses.data ?? []).map((c) => [c.subjectId, c.name]))
  // lessons of the new learning units (0043) next to the older lesson pages (0015) — both are real content
  const unitLessons = learning.data ? orderedLessons(learning.data) : new Map<string, { unit: { id: string } }[]>()
  const learningCount = (subjectId: string) => {
    const list = unitLessons.get(subjectId) ?? []
    return { units: new Set(list.map((x) => x.unit.id)).size, lessons: list.length }
  }
  // latest materials: blocks of published units + older lesson resources, newest first
  const latest: LatestItem[] = [
    ...(learning.data && courses.data ? sortLibrary(libraryItems(learning.data, activeCoursesOf(courses.data)), 'latest').slice(0, 6) : []).map((m) => ({
      key: `u:${m.id}`, title: m.title, sub: `${m.course.name} · ${m.lessonTitle}`, href: m.href, at: m.updatedAt, icon: LIBRARY_ICON[m.type], typeLabel: LIBRARY_TYPE_LABEL[m.type],
    })),
    ...(materials.data ?? []).map((m: MyMaterial) => ({
      key: `l:${m.id}`, title: m.title, sub: `${courseName.get(`${m.subjectId}:${m.classroomId}`) ?? ''} · ${m.lessonTitle}`, href: `/student/subjects/${m.subjectId}?classroom=${m.classroomId}&tab=lessons`, at: m.createdAt, icon: MATERIAL_ICON[m.type], typeLabel: LEGACY_LABEL[m.type],
    })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
  // show whichever source arrived first; a skeleton only while there is nothing yet to show
  const materialsLoading = !latest.length && (materials.loading || learning.loading)
  const submittedFor = (subjectId: string, classroomId: string) => {
    const mine = (assignments.data ?? []).filter((a) => a.subjectId === subjectId && a.classroomId === classroomId)
    return { done: mine.filter((a) => a.status === 'submitted' || a.status === 'late' || a.score !== null || a.status === 'excused').length, total: mine.length }
  }

  return (
    <div className="space-y-6" data-testid="student-dashboard">
      {/* ── welcome ── */}
      <section className="relative overflow-hidden rounded-2xl bg-[#1d4ed8] bg-gradient-to-br from-[#1e40af] via-[#1d4ed8] to-[#2563eb] px-5 py-5 text-white shadow-soft sm:px-6" aria-label="ยินดีต้อนรับ" data-testid="welcome">
        <span className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full bg-white/10" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-20 right-28 size-44 rounded-full bg-[#38bdf8]/25" aria-hidden="true" />
        <GraduationCap className="pointer-events-none absolute bottom-3 right-6 hidden size-24 -rotate-12 text-white/20 sm:block" strokeWidth={1.25} aria-hidden="true" />
        <div className="relative flex flex-wrap items-center gap-4">
          <StudentAvatar avatarPath={profile.avatarPath} firstName={profile.firstName} className="size-14 border-2 border-white/50 text-base" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-white/90">{greeting()} · {thaiDate(today)}</p>
            <h1 className="text-xl font-semibold leading-snug text-white sm:text-2xl">ยินดีต้อนรับ {profile.firstName} {profile.lastName}{profile.nickname ? ` (${profile.nickname})` : ''}</h1>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-medium">
              {[classroom?.gradeLevel ? `ชั้น ${classroom.gradeLevel}` : null, classroom ? `ห้อง ${classroom.name}` : null, profile.studentCode ? `รหัส ${profile.studentCode}` : null, profile.number ? `เลขที่ ${profile.number}` : null, term || null].filter(Boolean).map((t) => (
                <span key={t} className="rounded-full bg-white/20 px-2.5 py-0.5 leading-5">{t}</span>
              ))}
            </div>
          </div>
        </div>
        <p className="relative mt-3 text-sm leading-relaxed text-white/95 sm:max-w-[70%]">
          {work && work.overdue.length > 0 ? `มีงานเลยกำหนด ${work.overdue.length} ชิ้น ลองเริ่มจากงานนั้นก่อนนะ` : work && work.upcoming.length > 0 ? `มีงานที่ใกล้ครบกำหนด ${work.upcoming.length} ชิ้น ค่อย ๆ ทำทีละชิ้น` : 'ขอให้วันนี้เป็นวันที่ดีของการเรียนรู้'}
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

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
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
                                <p className="truncate text-xs text-muted-foreground">{c.teacherName ? `ครู${c.teacherName.replace(/^ครู/, '')}` : 'ครูผู้สอน'} · {(() => { const n = learningCount(c.subjectId); return `${n.units ? `${n.units} หน่วย · ` : ''}${n.lessons + c.lessonCount} บทเรียน` })()}</p>
                                <div className="mt-auto space-y-1 pt-2">
                                  <div className="flex justify-between text-xs text-muted-foreground"><span>งานที่ส่งแล้ว</span><span className="tabular-nums">{p.done}/{p.total}</span></div>
                                  <ProgressBar value={percent(p.done, p.total)} tone="primary" label={`งานที่ส่งแล้ว ${c.name}`} />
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

          {/* ── continue learning ── */}
          <Section title="เรียนต่อจากครั้งล่าสุด" icon={PlayCircle} action={{ label: 'ประวัติการเรียนรู้', to: '/student/learning-history' }} testId="continue-learning">
            {learning.loading || courses.loading ? <SkeletonRows rows={2} /> : learning.error ? <ErrorState message={learning.error} onRetry={learning.reload} /> : (() => {
              const items = continueLearning(learning.data!, courses.data ?? [])
              if (!items.length) return <EmptyState icon={PlayCircle} title="ยังไม่มีบทเรียนให้เรียนต่อ">เมื่อครูเผยแพร่บทเรียนในรายวิชาของเธอ บทเรียนจะแสดงที่นี่ให้เริ่มเรียนได้ทันที</EmptyState>
              return (
                <>
                  {items[0].kind === 'suggested' && <p className="mb-2 text-xs text-muted-foreground">ยังไม่มีประวัติการเรียน — แนะนำบทเรียนแรกที่ยังไม่ได้เรียนของแต่ละวิชา</p>}
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                    {items.map((r) => {
                      const pct = r.total ? Math.round((r.done / r.total) * 100) : 0
                      return (
                        <li key={`${r.course.subjectId}:${r.course.classroomId}`} className="flex overflow-hidden rounded-2xl border border-border bg-card" data-testid="continue-item">
                          <CourseCover name={r.course.name} code={r.course.subjectCode} className="w-20 shrink-0 sm:w-24" />
                          <div className="flex min-w-0 flex-1 flex-col gap-2 p-3">
                            <div className="min-w-0">
                              <p className="break-words text-xs text-muted-foreground">{r.course.name} · หน่วยที่ {r.unitNo} {r.unit.title}</p>
                              <p className="break-words text-sm font-semibold leading-snug">{r.lesson.title}</p>
                              <p className="text-xs text-muted-foreground">{r.lastOpenedAt ? `เปิดล่าสุด ${thaiDate(r.lastOpenedAt)}` : 'ยังไม่ได้เริ่ม'}</p>
                            </div>
                            <div className="space-y-1"><p className="text-xs text-muted-foreground">เรียนจบ {r.done}/{r.total} บทเรียน</p><ProgressBar value={pct} tone="primary" label={`เรียนจบ ${r.done}/${r.total} บทเรียน`} /></div>
                            <Link to={r.href} className="inline-flex min-h-10 items-center justify-center gap-1.5 self-start rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="continue-button">
                              <PlayCircle className="size-4" aria-hidden />{r.kind === 'suggested' ? 'เริ่มเรียน' : 'เรียนต่อ'}
                            </Link>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )
            })()}
          </Section>
          {/* ── recommended media (Learning Media Center) ── */}
          {(media.loading || media.error || recommendedMedia.length > 0) && (
            <Section title="สื่อการเรียนรู้แนะนำ" icon={Gamepad2} action={{ label: 'สื่อทั้งหมด', to: '/student/media' }} testId="recommended-media">
              {media.loading ? <div className="grid gap-3 sm:grid-cols-3"><Skeleton className="aspect-video" /><Skeleton className="aspect-video" /><Skeleton className="aspect-video" /></div>
                : media.error ? <ErrorState message={media.error} onRetry={media.reload} />
                  : (
                    <ul className="grid gap-3 sm:grid-cols-3">
                      {recommendedMedia.map((m) => (
                        <li key={m.id}>
                          <Link to={`/student/media/${m.id}`} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="recommended-media-card">
                            <MediaCover item={m} url={m.coverUrl} />
                            <span className="flex flex-1 flex-col gap-0.5 p-3">
                              <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground" title={m.title}>{m.title}</span>
                              <span className="truncate text-xs text-muted-foreground" title={CATEGORY_LABEL[m.category]}>{CATEGORY_LABEL[m.category]}{m.featured ? ' · ครูแนะนำ' : ''}</span>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
            </Section>
          )}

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

        </div>

        <div className="min-w-0 space-y-6">
          {/* ── latest materials ── */}
          <Section title="สื่อการเรียนรู้ล่าสุด" icon={Library} action={{ label: 'คลังการเรียนรู้', to: '/student/library' }} testId="latest-materials">
            {materialsLoading ? <SkeletonRows /> : materials.error && learning.error ? <ErrorState message={materials.error} onRetry={() => { materials.reload(); learning.reload() }} />
              : !latest.length ? <EmptyState icon={Library} title="ยังไม่มีสื่อที่เผยแพร่">คลิป เอกสาร และสไลด์ที่ครูเผยแพร่ในบทเรียนจะแสดงที่นี่</EmptyState>
                : (
                  <ul className="space-y-1">
                    {latest.map((m) => {
                      const Icon = m.icon
                      return (
                        <li key={m.key}>
                          <Link to={m.href} className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="latest-material">
                            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-light text-primary" aria-hidden="true"><Icon className="size-4" /></span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium" title={m.title}>{m.title}</span>
                              <span className="block truncate text-xs text-muted-foreground" title={m.sub}>{m.typeLabel} · {m.sub}</span>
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
            {(() => {
              if (messagesLoading || courseAnnouncements.loading) return <SkeletonRows rows={2} />
              const items = [
                ...(courseAnnouncements.data?.items ?? []).map((a) => ({ key: `a:${a.id}`, title: a.title, body: a.body ?? '', from: subjectName.get(a.subjectId) ?? 'ประกาศรายวิชา', at: a.publishedAt ?? a.updatedAt, pinned: a.pinned, unread: false, href: `/student/subjects/${a.subjectId}?tab=announcements` })),
                ...notifications.map((n) => ({ key: `m:${n.id}`, title: n.title ?? 'ข้อความจากครู', body: n.message, from: n.senderName, at: n.createdAt, pinned: false, unread: !n.readAt, href: '/student/notifications' })),
              ].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at.localeCompare(a.at)).slice(0, 4)
              if (!items.length) return <EmptyState icon={Bell} title="ยังไม่มีประกาศ">ประกาศจากครูประจำวิชาจะแสดงที่นี่</EmptyState>
              return (
                <ul className="space-y-2">
                  {items.map((n) => (
                    <li key={n.key}>
                      <Link to={n.href} className="block rounded-xl border border-border p-3 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="dashboard-announcement">
                        <div className="flex items-start gap-2">
                          {n.pinned && <Pin className="mt-0.5 size-3.5 shrink-0 text-primary" aria-label="ปักหมุด" />}
                          <p className="min-w-0 flex-1 break-words text-sm font-medium leading-snug">{n.title}</p>
                          {n.unread && <Pill tone="error">ใหม่</Pill>}
                        </div>
                        {n.body && <p className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground">{n.body}</p>}
                        <p className="mt-1 text-[11px] text-muted-foreground">{n.from} · {thaiDate(n.at)}</p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )
            })()}
          </Section>
        </div>
      </div>
    </div>
  )
}
