import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronLeft, Lock, RotateCcw } from 'lucide-react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { LessonPlayer } from '@/features/learning/lesson-player'
import type { LessonProgress } from '@/features/learning/model'
import { dueLabel, localToday, thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { buildStudentAssignmentDetailPath } from '@/features/subjects-shared/subject-classroom-nav'
import { learningErrorMessage } from '@/features/learning/errors'
import { getCourseCurriculum, getLessonView, markLesson } from '@/services/learning-content-service'
import { getMyAssignments } from '@/services/student-portal-service'
import { getMyCourses } from '@/services/student-learning-service'

import { studentLessonPath } from './student-subject-detail-page'

/**
 * /student/subjects/:subjectId/lessons/:lessonId?classroom= — one lesson.
 *
 * The lesson, its blocks and its files are read through RLS: a draft, hidden, archived or
 * other-classroom lesson simply comes back empty, and the page says "not available" without
 * telling what exists. Opening the page records "กำลังเรียน" through the server-side RPC;
 * "เรียนจบแล้ว" is only ever the student's own click — opening a video is never counted as watching it.
 */
export function StudentLessonPage() {
  const { subjectId = '', lessonId = '' } = useParams()
  const [params] = useSearchParams()
  const classroomId = params.get('classroom') ?? ''
  const { toast } = useToast()

  const view = useLoad(() => getLessonView(lessonId), [lessonId])
  const curriculum = useLoad(() => (classroomId ? getCourseCurriculum(subjectId, classroomId) : Promise.resolve(null)), [subjectId, classroomId])
  const work = useLoad(() => (classroomId ? getMyAssignments(subjectId, classroomId) : Promise.resolve([])), [subjectId, classroomId])
  const courses = useLoad(getMyCourses)
  const [mine, setMine] = useState<Map<string, LessonProgress>>(new Map())
  const [busy, setBusy] = useState(false)
  const opened = useRef<string | null>(null)

  useEffect(() => { if (curriculum.data) setMine(new Map(curriculum.data.progress)) }, [curriculum.data])

  // record "opened" once per lesson, only for a lesson the database let us read
  useEffect(() => {
    if (!view.data || !classroomId || opened.current === lessonId) return
    opened.current = lessonId
    markLesson(lessonId, classroomId, 'open').then((p) => setMine((m) => new Map(m).set(p.lessonId, p)), () => {})
  }, [view.data, lessonId, classroomId])

  // a library link (#block-<id>) lands on that material once the lesson is on screen
  const { hash } = useLocation()
  useEffect(() => {
    if (!view.data || !/^#block-[0-9a-f-]{36}$/.test(hash)) return
    const t = setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }), 50)
    return () => clearTimeout(t)
  }, [view.data, hash])

  const assignmentById = useMemo(() => new Map((work.data ?? []).map((a) => [a.id, a])), [work.data])
  const today = localToday()

  if (view.loading || curriculum.loading) return <div className="space-y-4"><Skeleton className="aspect-video" /><SkeletonRows rows={3} /></div>
  if (view.error) return <ErrorState message={view.error} onRetry={view.reload} />
  if (!view.data || !classroomId) {
    return (
      <div className="space-y-4">
        <Link to={`/student/subjects/${subjectId}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" aria-hidden />กลับไปที่รายวิชา</Link>
        <EmptyState icon={Lock} title="เปิดบทเรียนนี้ไม่ได้" testId="lesson-unavailable">บทเรียนอาจยังไม่เผยแพร่ หรือไม่ได้เผยแพร่ให้ห้องเรียนของเธอ</EmptyState>
      </div>
    )
  }

  const p = mine.get(lessonId)
  const set = async (action: 'complete' | 'reset') => {
    setBusy(true)
    try {
      const row = await markLesson(lessonId, classroomId, action)
      setMine((m) => new Map(m).set(row.lessonId, row))
      toast(action === 'complete' ? 'บันทึกว่าเรียนจบแล้ว' : 'ยกเลิกการเรียนจบแล้ว')
    } catch (err) {
      toast(learningErrorMessage(err, 'บันทึกความก้าวหน้าไม่สำเร็จ'))
    } finally {
      setBusy(false)
    }
  }

  const course = (courses.data ?? []).find((c) => c.subjectId === subjectId && c.classroomId === classroomId)
  const courseHref = `/student/subjects/${subjectId}?classroom=${classroomId}&tab=lessons`
  const done = p?.status === 'completed'
  return (
    <div className="space-y-4">
      <LessonPlayer
        course={{ title: course?.name ?? 'รายวิชา', code: course?.subjectCode, href: courseHref, rootHref: '/student/subjects' }}
        mobileBar={done
          ? <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--sp-secondary-ink)]"><CheckCircle2 className="size-4" aria-hidden />เรียนจบแล้ว</span>
          : <Button type="button" size="sm" disabled={busy} onClick={() => void set('complete')} className="min-h-11 w-full"><CheckCircle2 />เรียนจบแล้ว</Button>}
        view={view.data}
        units={curriculum.data?.units ?? []}
        progress={mine}
        go={{ href: (id) => studentLessonPath(subjectId, id, classroomId) }}
        resolveAssignment={(id) => {
          const a = assignmentById.get(id)
          return a ? { title: a.title, href: buildStudentAssignmentDetailPath(a.subjectId, a.id), sub: dueLabel(a.dueDate, today) } : null
        }}
        actions={
          <div className="flex flex-wrap items-center gap-3" data-testid="lesson-progress">
            {p?.status === 'completed' ? (
              <>
                <CheckCircle2 className="size-6 text-[var(--sp-secondary-ink)]" aria-hidden />
                <p className="min-w-[min(100%,15rem)] flex-1 text-sm"><span className="block font-medium">เธอบันทึกว่าเรียนบทนี้จบแล้ว</span><span className="text-xs text-muted-foreground">นักเรียนทำเครื่องหมายเอง{p.completedAt ? ` · ${thaiDate(p.completedAt)}` : ''}</span></p>
                <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void set('reset')}><RotateCcw />ยังเรียนไม่จบ</Button>
              </>
            ) : (
              <>
                <p className="min-w-[min(100%,15rem)] flex-1 text-sm leading-relaxed text-muted-foreground">เมื่อดูคลิปและอ่านเนื้อหาครบแล้ว กดปุ่มนี้เพื่อบันทึกว่าเรียนจบ (การเปิดหน้านี้อย่างเดียวไม่นับว่าเรียนจบ และไม่เกี่ยวกับการเช็กชื่อเข้าเรียน)</p>
                <Button type="button" disabled={busy} onClick={() => void set('complete')} data-testid="mark-complete"><CheckCircle2 />ทำเครื่องหมายว่าเรียนจบแล้ว</Button>
              </>
            )}
          </div>
        }
      />
    </div>
  )
}
