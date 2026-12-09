import { useMemo, useState } from 'react'
import { BookOpen, CalendarCheck, ClipboardList, GraduationCap, Layers, Search } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { CourseCover } from '@/features/student-portal-v2/course-cover'
import { courseStats, termKey, termLabel, type CourseStats } from '@/features/student-portal-v2/courses'
import { formatPercent, formatScore } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, PageHeader, Pill, ProgressBar, Skeleton } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getMyLearningStats } from '@/services/learning-content-service'
import { getMyCourses, type MyCourse } from '@/services/student-learning-service'
import { getMyAssignments, getMyAttendance } from '@/services/student-portal-service'

type Scope = 'current' | 'past' | 'all'

/**
 * /student/subjects — ห้องเรียนของฉัน. The student's courses appear by themselves from the records
 * teachers already keep (classroom membership × subjects linked to that classroom, 0011 RLS); there
 * is no course code to type. "ที่ผ่านมา" are courses whose subject or classroom the teacher closed.
 * Each card's numbers come from the existing work, score and attendance records; the unit/lesson
 * progress appears once the learning content tables (0043) exist.
 */
export function StudentSubjectsPage() {
  const courses = useLoad(getMyCourses)
  const assignments = useLoad(() => getMyAssignments())
  const attendance = useLoad(() => getMyAttendance())
  const learning = useLoad(getMyLearningStats)
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<Scope>('current')
  const [term, setTerm] = useState('all')

  const list = courses.data ?? []
  const terms = useMemo(() => [...new Map(list.map((c) => [termKey(c), termLabel(c)])).entries()].sort((a, b) => b[0].localeCompare(a[0])), [list])
  const shown = list.filter((c) =>
    (scope === 'all' || (scope === 'current') === c.active)
    && (term === 'all' || termKey(c) === term)
    && (!q.trim() || `${c.name} ${c.subjectCode ?? ''} ${c.teacherName ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())))

  return (
    <div className="space-y-5" data-testid="student-classrooms">
      <PageHeader icon={BookOpen} title="ห้องเรียนของฉัน" description="รายวิชาที่เธอเรียนอยู่ แสดงจากห้องเรียนที่ครูจัดไว้ ไม่ต้องกรอกรหัสเข้าห้อง" />

      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="relative min-w-0 flex-1 sm:min-w-56">
          <span className="sr-only">ค้นหารายวิชา</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อวิชา รหัสวิชา หรือครูผู้สอน" className="pl-9" data-testid="classroom-search" />
        </label>
        <NativeSelect aria-label="ภาคเรียนและปีการศึกษา" value={term} onChange={(e) => setTerm(e.target.value)} className="sm:w-60" data-testid="classroom-term">
          <option value="all">ทุกภาคเรียน</option>
          {terms.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </NativeSelect>
        <Chips label="ช่วงเวลา" value={scope} onChange={setScope} options={[
          { key: 'current', label: 'กำลังเรียน', count: list.filter((c) => c.active).length },
          { key: 'past', label: 'ที่ผ่านมา', count: list.filter((c) => !c.active).length },
          { key: 'all', label: 'ทั้งหมด', count: list.length },
        ]} />
      </div>

      {courses.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-80" />)}</div>
      ) : courses.error ? (
        <ErrorState message={courses.error} onRetry={courses.reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={BookOpen} title={list.length ? 'ไม่พบรายวิชาที่ตรงกับตัวกรอง' : 'ยังไม่มีรายวิชา'}>
          {list.length ? 'ลองเปลี่ยนคำค้นหรือช่วงเวลา' : 'เมื่อครูเพิ่มรายวิชาให้ห้องเรียนของเธอ รายวิชาจะแสดงที่นี่เอง'}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="classroom-grid">
          {shown.map((c) => (
            <li key={c.key}>
              <CourseCard course={c}
                stats={assignments.data && attendance.data ? courseStats(c, assignments.data, attendance.data, learning.data?.bySubject.get(c.subjectId)) : null}
                learningReady={!!learning.data?.installed}
                statsError={assignments.error ?? attendance.error} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function CourseCard({ course: c, stats, learningReady, statsError }: { course: MyCourse; stats: CourseStats | null; learningReady: boolean; statsError?: string | null }) {
  const href = `/student/subjects/${c.subjectId}?classroom=${c.classroomId}`
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-soft" data-testid="course-card">
      <CourseCover name={c.name} code={c.subjectCode} className="h-28" />
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div>
          <div className="flex items-start gap-2">
            <h2 className="min-w-0 flex-1 break-words text-base font-semibold leading-snug">{c.name}</h2>
            {!c.active && <Pill>ที่ผ่านมา</Pill>}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {[c.subjectCode, c.teacherName ? `ครู${c.teacherName.replace(/^ครู/, '')}` : null, c.classroomName, termLabel(c)].filter(Boolean).join(' · ')}
          </p>
        </div>

        {statsError ? (
          <p className="text-xs text-destructive">โหลดคะแนนหรือการเข้าเรียนไม่สำเร็จ</p>
        ) : !stats ? (
          <Skeleton className="h-16" />
        ) : (
          <dl className="grid grid-cols-3 gap-2 text-center">
            <Stat icon={GraduationCap} label="คะแนน" value={stats.possibleAll ? `${formatScore(stats.earned)}/${formatScore(stats.possibleAll)}` : '-'} testId="card-score" />
            <Stat icon={CalendarCheck} label="เข้าเรียน" value={formatPercent(stats.attendanceRate)} testId="card-attendance" />
            <Stat icon={ClipboardList} label="ยังไม่ส่ง" value={String(stats.pending)} warn={stats.pending > 0} testId="card-pending" />
          </dl>
        )}

        <div className="mt-auto space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Layers className="size-3.5" aria-hidden />
            <span className="min-w-0 flex-1" data-testid="card-units">
              {learningReady && stats ? `${stats.units} หน่วย · ${stats.lessons} บทเรียน` : `${c.lessonCount} บทเรียน`}
            </span>
            {learningReady && stats && stats.lessons > 0 && <span className="tabular-nums">เรียนจบ {stats.completed}/{stats.lessons}</span>}
          </div>
          <ProgressBar value={stats?.progress ?? null} tone="secondary" label={`ความก้าวหน้า ${c.name}`} />
        </div>
        <Link to={href} className="inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50" data-testid="enter-course">
          เข้าสู่ห้องเรียน
        </Link>
      </div>
    </article>
  )
}

function Stat({ icon: Icon, label, value, warn, testId }: { icon: typeof BookOpen; label: string; value: string; warn?: boolean; testId?: string }) {
  return (
    <div className="rounded-xl bg-muted/50 px-1 py-2" data-testid={testId}>
      <dt className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground"><Icon className="size-3" aria-hidden />{label}</dt>
      <dd className={warn ? 'text-sm font-semibold tabular-nums text-[var(--sp-error-ink)]' : 'text-sm font-semibold tabular-nums'}>{value}</dd>
    </div>
  )
}
