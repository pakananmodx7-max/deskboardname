import { CheckCircle2, Circle, CircleDot, History, RotateCcw } from 'lucide-react'
import { Link } from 'react-router-dom'

import { PROGRESS_LABEL } from '@/features/learning/model'
import { learningHistory } from '@/features/learning/overview'
import { CourseCover } from '@/features/student-portal-v2/course-cover'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, PageHeader, Pill, ProgressBar, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getMyLearningOverview } from '@/services/learning-content-service'
import { getMyCourses } from '@/services/student-learning-service'

/**
 * /student/learning-history — the student's own learning record per course: lessons opened,
 * lessons they marked as completed, last visit, lessons not started yet, and a way back to review.
 *
 * This is learning progress only. It is NOT the school's attendance (การเข้าเรียน): opening a lesson
 * or a video is never counted as being present in class, and nothing here changes attendance,
 * scores or submissions.
 */
export function StudentLearningHistoryPage() {
  const overview = useLoad(getMyLearningOverview)
  const courses = useLoad(getMyCourses)
  const loading = overview.loading || courses.loading
  const error = courses.error ?? overview.error
  const history = overview.data && courses.data ? learningHistory(overview.data, courses.data) : []

  return (
    <div className="space-y-5" data-testid="learning-history">
      <PageHeader icon={History} title="ประวัติการเรียนรู้" description="บทเรียนที่เคยเปิด บทเรียนที่ทำเครื่องหมายว่าเรียนจบ และบทเรียนที่ยังไม่ได้เริ่ม แยกตามรายวิชา" />
      <p className="rounded-xl border border-border bg-card px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        ข้อมูลนี้เป็นความก้าวหน้าในการเรียนบทเรียนออนไลน์เท่านั้น ไม่ใช่การเช็กชื่อเข้าเรียนของโรงเรียน — การเปิดบทเรียนหรือคลิปไม่นับเป็นการมาเรียน
        และ "เรียนจบแล้ว" คือสิ่งที่เธอทำเครื่องหมายเอง
      </p>
      {loading ? <SkeletonRows rows={4} /> : error ? <ErrorState message={error} onRetry={() => { courses.reload(); overview.reload() }} /> : !history.length ? (
        <EmptyState icon={History} title="ยังไม่มีบทเรียนในรายวิชาของเธอ" testId="history-empty">เมื่อครูเผยแพร่บทเรียน ความก้าวหน้าของเธอจะแสดงที่นี่</EmptyState>
      ) : (
        <div className="space-y-4">
          {history.map((h) => (
            <section key={`${h.course.subjectId}:${h.course.classroomId}`} className="overflow-hidden rounded-2xl border border-border bg-card" data-testid="history-course">
              <div className="flex flex-wrap items-center gap-3 p-4">
                <CourseCover name={h.course.name} code={h.course.subjectCode} className="h-14 w-20 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <h2 className="break-words font-semibold leading-snug">{h.course.name}</h2>
                  <p className="text-xs text-muted-foreground">เปิดแล้ว {h.opened}/{h.total} · เรียนจบ {h.completed}/{h.total}{h.lastOpenedAt ? ` · เข้าเรียนเนื้อหาล่าสุด ${thaiDate(h.lastOpenedAt)}` : ''}</p>
                </div>
                <div className="w-full sm:w-48"><ProgressBar value={h.total ? (h.completed / h.total) * 100 : 0} tone="secondary" label={`เรียนจบ ${h.completed} จาก ${h.total} บทเรียน`} /></div>
              </div>
              <ol className="divide-y divide-border border-t border-border">
                {h.lessons.map((l) => {
                  const Icon = l.status === 'completed' ? CheckCircle2 : l.status === 'in_progress' ? CircleDot : Circle
                  return (
                    <li key={l.lesson.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5" data-testid="history-lesson">
                      <Icon className={l.status === 'completed' ? 'size-5 shrink-0 text-[var(--sp-secondary-ink)]' : 'size-5 shrink-0 text-muted-foreground'} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium leading-snug">{l.lesson.title}</p>
                        <p className="text-xs text-muted-foreground">
                          หน่วยที่ {l.unitNo} {l.unitTitle}
                          {l.lastOpenedAt && ` · เปิดล่าสุด ${thaiDate(l.lastOpenedAt)}`}
                          {l.completedAt && ` · ทำเครื่องหมายว่าจบ ${thaiDate(l.completedAt)}`}
                        </p>
                      </div>
                      <Pill tone={l.status === 'completed' ? 'secondary' : l.status === 'in_progress' ? 'blue' : 'muted'}>{PROGRESS_LABEL[l.status]}</Pill>
                      <Link to={l.href} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-border px-3 text-xs font-medium hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                        {l.status === 'not_started' ? 'เริ่มเรียน' : <><RotateCcw className="size-3.5" aria-hidden />ทบทวน</>}
                      </Link>
                    </li>
                  )
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
