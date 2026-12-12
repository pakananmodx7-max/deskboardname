import { useState } from 'react'
import { BarChart3, ClipboardCheck, FileSpreadsheet, GraduationCap, Hourglass, Info, ListChecks } from 'lucide-react'
import { Link } from 'react-router-dom'

import { NativeSelect } from '@/components/ui/select'
import { formatPercent, formatScore, percent, scoreOverview, thaiDate, workState, WORK_STATE_LABEL, type SubjectScore, type WorkState } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, PageHeader, Pill, ProgressBar, Section, SkeletonRows, StatCard, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getMyAssignments } from '@/services/student-portal-service'

/**
 * Student Portal V2 — ผลการเรียน. Only the student's own scores, exactly as the teacher entered them
 * on each assignment (RLS gives the student their own submission rows and nothing else). No grade
 * is calculated and no formula is changed:
 *
 *  - "คะแนนสะสม" is the system's existing total — scores ÷ the full marks of every assignment set
 *  - "จากงานที่ตรวจแล้ว" divides by the full marks of the marked work only, so a student can see how
 *    they did on what has been marked so far
 *  - 0 is a score; "ส่งแล้ว รอตรวจ", "ยังไม่ส่ง" and "ยกเว้น" are never shown as 0
 *
 * Midterm/final and the weighting a teacher sets in the SGS score sheet are not readable by students
 * in this database (teacher-only RLS); the page says so instead of guessing them.
 */

const STATE_TONE: Record<WorkState, Tone> = { scored: 'secondary', awaiting: 'blue', excused: 'muted', not_turned_in: 'warning' }

function SubjectChart({ subjects }: { subjects: SubjectScore[] }) {
  return (
    <ul className="space-y-3" aria-label="กราฟคะแนนรายวิชา">
      {subjects.map((s) => {
        const all = percent(s.earned, s.possibleAll)
        const marked = percent(s.earned, s.possibleScored)
        return (
          <li key={s.key}>
            <div className="mb-1 flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium" title={s.subjectName}>{s.subjectName}</span>
              <span className="tabular-nums text-muted-foreground">{formatScore(s.earned)} / {formatScore(s.possibleAll)}</span>
              <span className="w-14 text-right font-semibold tabular-nums">{formatPercent(all)}</span>
            </div>
            <ProgressBar value={all} label={`คะแนนสะสม ${s.subjectName}`} />
            <p className="mt-1 text-[11px] text-muted-foreground">จากงานที่ตรวจแล้ว {s.scoredCount}/{s.total} ชิ้น: {formatPercent(marked)}</p>
          </li>
        )
      })}
    </ul>
  )
}

export function StudentGradesPage() {
  const { data, error, loading, reload } = useLoad(() => getMyAssignments())
  const [subject, setSubject] = useState('all')
  const overview = data ? scoreOverview(data) : null
  const shown = overview ? (subject === 'all' ? overview.subjects : overview.subjects.filter((s) => s.key === subject)) : []
  const totals = shown.reduce((t, s) => ({ earned: t.earned + s.earned, all: t.all + s.possibleAll, marked: t.marked + s.possibleScored, scored: t.scored + s.scoredCount, awaiting: t.awaiting + s.awaitingCount, missing: t.missing + s.notTurnedInCount, total: t.total + s.total }), { earned: 0, all: 0, marked: 0, scored: 0, awaiting: 0, missing: 0, total: 0 })
  const last = shown.map((s) => s.lastScoredAt).filter((x): x is string => !!x).sort().pop() ?? null

  return (
    <div className="space-y-6" data-testid="student-grades">
      <PageHeader icon={GraduationCap} title="ผลการเรียน" description="คะแนนของฉันจากงานที่ครูบันทึก แยกตามรายวิชา"
        actions={overview && overview.subjects.length > 1 ? (
          <NativeSelect aria-label="เลือกรายวิชา" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-auto min-w-[12rem]" data-testid="grade-subject">
            <option value="all">ทุกรายวิชา</option>
            {overview.subjects.map((s) => <option key={s.key} value={s.key}>{s.subjectName}</option>)}
          </NativeSelect>
        ) : undefined} />

      {/* exam scores live behind the teacher's publish step (Phase 11.10) — a separate page reads only published snapshots */}
      <Link to="/student/grades/exams" data-testid="grade-exams-link"
        className="flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-soft transition-colors hover:border-primary/40 hover:bg-primary/5">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileSpreadsheet className="size-5" aria-hidden="true" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">ผลสอบ</span>
          <span className="block text-xs text-muted-foreground">คะแนนสอบที่ครูเผยแพร่แล้ว เช่น สอบกลางภาคหรือปลายภาค (แยกจากคะแนนงาน)</span>
        </span>
        <span className="text-xs font-medium text-primary">เปิดดู</span>
      </Link>

      {loading ? <SkeletonRows rows={4} /> : error ? <ErrorState message={error} onRetry={reload} /> : !overview || overview.total === 0 ? (
        <EmptyState icon={GraduationCap} title="ยังไม่มีคะแนน">เมื่อครูสั่งงานและบันทึกคะแนน คะแนนของเธอจะแสดงที่นี่</EmptyState>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="สรุปคะแนน">
            <StatCard icon={GraduationCap} label="คะแนนสะสม" testId="grade-total"
              value={<>{formatScore(totals.earned)}<span className="text-base font-normal text-muted-foreground"> / {formatScore(totals.all)}</span></>}
              sub={formatPercent(percent(totals.earned, totals.all))}
              basis="คะแนนที่ได้ ÷ คะแนนเต็มของงานทั้งหมดที่ครูสั่ง (สูตรเดียวกับระบบครู)" />
            <StatCard icon={ClipboardCheck} label="จากงานที่ตรวจแล้ว" tone="secondary" testId="grade-marked"
              value={formatPercent(percent(totals.earned, totals.marked))}
              sub={`ตรวจแล้ว ${totals.scored} จาก ${totals.total} ชิ้น`}
              basis="คะแนนที่ได้ ÷ คะแนนเต็มของงานที่ได้คะแนนแล้วเท่านั้น" />
            <StatCard icon={Hourglass} label="ส่งแล้ว รอตรวจ" tone="blue" value={totals.awaiting} sub="ยังไม่มีคะแนน (ไม่ใช่ 0)" testId="grade-awaiting" />
            <StatCard icon={ListChecks} label="ยังไม่ส่ง" tone={totals.missing ? 'warning' : 'muted'} value={totals.missing} sub={last ? `อัปเดตคะแนนล่าสุด ${thaiDate(last)}` : 'ยังไม่มีการบันทึกคะแนน'} to="/student/assignments" testId="grade-missing" />
          </section>

          {subject === 'all' && overview.subjects.length > 0 && (
            <Section title="คะแนนรายวิชา" icon={BarChart3} testId="grade-chart">
              <SubjectChart subjects={overview.subjects} />
            </Section>
          )}

          {shown.map((s) => (
            <Section key={s.key} title={s.subjectName} icon={ListChecks} testId="grade-subject-table">
              <p className="-mt-2 mb-3 text-xs text-muted-foreground">{s.classroomName} · ได้ {formatScore(s.earned)} จาก {formatScore(s.possibleAll)} คะแนน{s.lastScoredAt ? ` · อัปเดต ${thaiDate(s.lastScoredAt)}` : ''}</p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm sm:min-w-[32rem]">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-muted-foreground">
                      <th scope="col" className="py-2 pr-2 font-medium">งาน</th>
                      <th scope="col" className="px-2 py-2 font-medium">สถานะ</th>
                      <th scope="col" className="px-2 py-2 text-right font-medium">คะแนน</th>
                      <th scope="col" className="hidden py-2 pl-2 text-right font-medium sm:table-cell">อัปเดต</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.assignments.map((a) => {
                      const state = workState(a)
                      return (
                        <tr key={a.id} className="border-b border-border last:border-0" data-testid="grade-row" data-state={state}>
                          <td className="py-2.5 pr-2"><Link to={`/student/subjects/${a.subjectId}/assignments/${a.id}`} className="font-medium hover:underline">{a.title}</Link></td>
                          <td className="px-2 py-2.5"><Pill tone={STATE_TONE[state]}>{WORK_STATE_LABEL[state]}</Pill></td>
                          <td className="px-2 py-2.5 text-right tabular-nums">{state === 'scored' ? <><span className="font-semibold">{formatScore(a.score!)}</span> / {formatScore(a.maxScore)}</> : <span className="text-muted-foreground">— / {formatScore(a.maxScore)}</span>}</td>
                          <td className="hidden py-2.5 pl-2 text-right text-xs text-muted-foreground sm:table-cell">{state === 'scored' ? thaiDate(a.reviewedAt) : '-'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Section>
          ))}

          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs leading-relaxed text-muted-foreground" data-testid="grade-note">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            คะแนนนี้มาจากงานที่ครูบันทึกในระบบ ระบบไม่ได้คำนวณเกรด คะแนนสอบที่ครูเผยแพร่แล้ว เช่น สอบกลางภาคหรือปลายภาค ดูได้ที่หน้า “ผลสอบ” ส่วนสัดส่วนคะแนนในสมุดคะแนนยังเปิดให้ครูเห็นเท่านั้น — หากคะแนนไม่ตรง สอบถามครูประจำวิชาได้
          </p>
        </>
      )}
    </div>
  )
}
