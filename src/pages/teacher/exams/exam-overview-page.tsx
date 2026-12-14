import { CalendarDays, CheckCircle2, FilePlus2, FileText, Lock, School } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ExamNotInstalled, ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { describeSections, EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { STUDIO_BASE, studioNav } from '@/features/exam-studio/studio-nav'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Section, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { listExamSessions } from '@/services/exam-studio-service'

/** Smart Exam Studio — ภาพรวม: counts from the teacher's own exams and the workflow, step by step. */
export function ExamOverviewPage() {
  const list = useLoad(listExamSessions)
  if (list.loading) return <SkeletonRows rows={4} />
  if (list.error) return <ErrorState message={list.error} onRetry={list.reload} />
  if (!list.data?.installed) return <ExamNotInstalled />

  const items = list.data.items
  const live = items.filter((e) => e.status !== 'archived')
  const rooms = new Set(live.flatMap((e) => e.rooms.map((r) => r.classroomId)))
  const steps = studioNav.filter((i) => i.key !== 'overview' && i.key !== 'list')

  return (
    <div className="space-y-6" data-testid="exam-overview">
      <section aria-label="สรุป" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={FileText} label="รายการสอบ" value={live.length} sub="ไม่รวมที่เก็บถาวร" />
        <StatCard icon={FilePlus2} label="ฉบับร่าง" value={live.filter((e) => e.status === 'draft').length} tone="warning" />
        <StatCard icon={CheckCircle2} label="พร้อมใช้งาน" value={live.filter((e) => e.status === 'ready').length} tone="secondary" />
        <StatCard icon={School} label="ห้องเรียนที่มีรายการสอบ" value={rooms.size} tone="blue" />
      </section>

      <div className="flex items-start gap-3 rounded-2xl border border-border bg-card p-4" data-testid="exam-privacy-note">
        <Lock className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">คะแนนสอบเป็นข้อมูลส่วนตัวของครูจนกว่าครูจะกดเผยแพร่เอง</span>{' '}
          การสร้างรายการสอบไม่ได้เขียนคะแนนใด ๆ และนักเรียนมองไม่เห็นรายการสอบ เฉลย หรือคะแนนจากหน้านี้
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <Section title="รายการสอบล่าสุด" icon={FileText} action={{ label: 'ดูทั้งหมด', to: `${STUDIO_BASE}/list` }} testId="exam-recent">
            {live.length === 0 ? (
              <EmptyState icon={FilePlus2} title="ยังไม่มีรายการสอบ">
                <p className="text-sm text-muted-foreground">เริ่มจากกำหนดรายวิชา ห้องเรียน จำนวนข้อ และคะแนน ไม่ต้องกรอกโจทย์</p>
                <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`} data-testid="exam-create-first"><FilePlus2 />สร้างรายการสอบ</Link></Button>
              </EmptyState>
            ) : (
              <ul className="divide-y divide-border">
                {live.slice(0, 5).map((e) => (
                  <li key={e.id}>
                    <Link to={`${STUDIO_BASE}?exam=${e.id}`} data-testid="exam-recent-open" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-1 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-medium">{e.title}</span>
                        <span className="block break-words text-xs text-muted-foreground">
                          {EXAM_TYPE_LABEL[e.examType]} · {e.subjectName} · {describeSections(e.sections)} · เต็ม {formatScore(e.maxScore)}
                        </span>
                      </span>
                      {e.examDate && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CalendarDays className="size-3.5" aria-hidden="true" />{thaiDate(e.examDate)}</span>}
                      <ExamStatusPill status={e.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="min-w-0">
          <Section title="ขั้นตอนการทำงาน" icon={CheckCircle2} testId="exam-steps">
            <ol className="space-y-2">
              {steps.map((s, i) => {
                const Icon = s.icon
                return (
                  <li key={s.key}>
                    <Link to={s.to} className="flex items-start gap-3 rounded-xl border border-border p-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                      <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold', s.ready ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')} aria-hidden="true">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium"><Icon className="size-4 shrink-0" aria-hidden="true" />{s.label}
                          {!s.ready && <span className="rounded-full bg-muted px-1.5 text-[11px] font-normal leading-4 text-muted-foreground">เร็ว ๆ นี้</span>}
                        </span>
                        <span className="block text-xs leading-relaxed text-muted-foreground">{s.summary}</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ol>
          </Section>
        </div>
      </div>
    </div>
  )
}
