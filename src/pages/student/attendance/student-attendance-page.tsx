import { useMemo, useState } from 'react'
import { CalendarCheck, CalendarDays, CheckCircle2, Clock3, FileHeart, Info, List, XCircle } from 'lucide-react'

import { NativeSelect } from '@/components/ui/select'
import { ATTENDANCE_LABEL, attendanceByDay, attendanceBySubject, attendanceStats, formatPercent, recordMonths, thaiDate, thaiMonth } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, PageHeader, Pill, ProgressBar, Section, SkeletonRows, StatCard, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getMyCourses } from '@/services/student-learning-service'
import { getMyAttendance } from '@/services/student-portal-service'
import type { AttendanceStatus } from '@/types/attendance'
import type { MyAttendanceRecord } from '@/types/student-portal'

/**
 * Student Portal V2 — การเข้าเรียน. The student's own attendance records, exactly as the teacher
 * recorded them (attendance_records is RLS-scoped to the student's own rows). The rate is the
 * system's one rule — present ÷ recorded sessions — and a session the teacher has not recorded yet
 * has no record, so it is never counted as absent. Statuses are the four the system stores.
 */

const TONE: Record<AttendanceStatus, Tone> = { present: 'secondary', late: 'warning', leave: 'blue', absent: 'error' }
const DOT: Record<AttendanceStatus, string> = { present: 'bg-[var(--sp-secondary)]', late: 'bg-[var(--sp-warning)]', leave: 'bg-[var(--sp-blue)]', absent: 'bg-[var(--sp-error)]' }
const WEEKDAYS = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส']

function MonthCalendar({ month, records }: { month: string; records: MyAttendanceRecord[] }) {
  const days = attendanceByDay(records)
  const [y, m] = month.split('-').map(Number)
  const first = new Date(y, m - 1, 1).getDay()
  const count = new Date(y, m, 0).getDate()
  const cells = [...Array.from({ length: first }, () => null), ...Array.from({ length: count }, (_, i) => i + 1)]
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-muted-foreground" aria-hidden="true">{WEEKDAYS.map((d) => <span key={d}>{d}</span>)}</div>
      <ol className="mt-1 grid grid-cols-7 gap-1" aria-label={`ปฏิทินการเข้าเรียน ${thaiMonth(month)}`}>
        {cells.map((d, i) => {
          if (d === null) return <li key={`x${i}`} aria-hidden="true" />
          const key = `${month}-${String(d).padStart(2, '0')}`
          const day = days.get(key)
          return (
            <li key={key} className={cn('flex aspect-square flex-col items-center justify-center rounded-lg text-xs tabular-nums', day ? 'border border-border bg-card' : 'text-muted-foreground')}
              title={day ? `${thaiDate(key)}: ${day.records.map((r) => `${r.subjectName ?? 'ประจำห้อง'} ${ATTENDANCE_LABEL[r.status]}`).join(', ')}` : undefined}
              aria-label={day ? `${d} ${ATTENDANCE_LABEL[day.status]}` : `${d} ไม่มีการบันทึก`}>
              <span>{d}</span>
              {day && <span className={cn('mt-0.5 size-1.5 rounded-full', DOT[day.status])} aria-hidden="true" />}
            </li>
          )
        })}
      </ol>
      <ul className="mt-3 flex flex-wrap gap-3 text-xs text-muted-foreground" aria-label="ความหมายของสี">
        {(Object.keys(DOT) as AttendanceStatus[]).map((s) => <li key={s} className="flex items-center gap-1.5"><span className={cn('size-2 rounded-full', DOT[s])} aria-hidden="true" />{ATTENDANCE_LABEL[s]}</li>)}
        <li className="flex items-center gap-1.5"><span className="size-2 rounded-full border border-border" aria-hidden="true" />ไม่มีการบันทึก</li>
      </ul>
    </div>
  )
}

export function StudentAttendancePage() {
  const { data, error, loading, reload } = useLoad(() => getMyAttendance())
  const courses = useLoad(getMyCourses)
  const [month, setMonth] = useState('all')
  const [term, setTerm] = useState('all')
  const [view, setView] = useState<'calendar' | 'list'>('calendar')

  // the term of a record is the term of its subject (or of the classroom for homeroom sessions)
  const termOf = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of courses.data ?? []) {
      const t = [c.semester ? `ภาคเรียนที่ ${c.semester}` : '', c.academicYear ? `ปีการศึกษา ${c.academicYear}` : ''].filter(Boolean).join(' ')
      if (t) { map.set(`s:${c.subjectId}`, t); map.set(`c:${c.classroomId}`, t) }
    }
    return (r: MyAttendanceRecord) => map.get(r.subjectId ? `s:${r.subjectId}` : `c:${r.classroomId}`) ?? null
  }, [courses.data])
  const terms = [...new Set((data ?? []).map(termOf).filter((t): t is string => !!t))]
  const byTerm = (data ?? []).filter((r) => term === 'all' || termOf(r) === term)
  const months = recordMonths(byTerm)
  const shown = byTerm.filter((r) => month === 'all' || r.attendanceDate.startsWith(month))
  const stats = attendanceStats(shown)
  const bySubject = attendanceBySubject(shown)
  const calendarMonth = month !== 'all' ? month : months[0]

  return (
    <div className="space-y-6" data-testid="student-attendance">
      <PageHeader icon={CalendarCheck} title="การเข้าเรียน" description="สถิติการเข้าเรียนของฉันจากการเช็กชื่อของครู"
        actions={(
          <>
            {terms.length > 1 && (
              <NativeSelect aria-label="ภาคเรียน" value={term} onChange={(e) => { setTerm(e.target.value); setMonth('all') }} className="w-auto">
                <option value="all">ทุกภาคเรียน</option>
                {terms.map((t) => <option key={t} value={t}>{t}</option>)}
              </NativeSelect>
            )}
            {months.length > 0 && (
              <NativeSelect aria-label="เดือน" value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto" data-testid="attendance-month">
                <option value="all">ทุกเดือน</option>
                {months.map((m) => <option key={m} value={m}>{thaiMonth(m)}</option>)}
              </NativeSelect>
            )}
          </>
        )} />

      {loading ? <SkeletonRows rows={4} /> : error ? <ErrorState message={error} onRetry={reload} /> : (data ?? []).length === 0 ? (
        <EmptyState icon={CalendarCheck} title="ยังไม่มีการบันทึกการเข้าเรียน">เมื่อครูเช็กชื่อในคาบเรียน ประวัติและสถิติการเข้าเรียนของเธอจะแสดงที่นี่</EmptyState>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="สรุปการเข้าเรียน">
            <StatCard icon={CalendarCheck} label="อัตราการเข้าเรียน" tone="primary" value={formatPercent(stats.rate)} sub={`${stats.total} คาบที่บันทึกแล้ว`} basis="มาเรียน ÷ คาบที่ครูบันทึกแล้ว" testId="att-rate" />
            <StatCard icon={CheckCircle2} label="มาเรียน" tone="secondary" value={stats.present} sub="ครั้ง" testId="att-present" />
            <StatCard icon={Clock3} label="มาสาย" tone="warning" value={stats.late} sub="ครั้ง" testId="att-late" />
            <StatCard icon={FileHeart} label="ลา" tone="blue" value={stats.leave} sub="ครั้ง" testId="att-leave" />
            <StatCard icon={XCircle} label="ขาดเรียน" tone="error" value={stats.absent} sub="ครั้ง" testId="att-absent" />
          </section>

          <Section title="แยกตามรายวิชา" icon={List} testId="att-by-subject">
            <ul className="space-y-3">
              {bySubject.map((s) => (
                <li key={s.key}>
                  <div className="mb-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span className="min-w-0 flex-1 truncate font-medium" title={s.label}>{s.label}</span>
                    <span className="text-xs text-muted-foreground">มา {s.present} · สาย {s.late} · ลา {s.leave} · ขาด {s.absent}</span>
                    <span className="w-14 text-right font-semibold tabular-nums">{formatPercent(s.rate)}</span>
                  </div>
                  <ProgressBar value={s.rate} tone="secondary" label={`อัตราการเข้าเรียน ${s.label}`} />
                </li>
              ))}
            </ul>
          </Section>

          <Section title={view === 'calendar' ? `ปฏิทิน${calendarMonth ? ` ${thaiMonth(calendarMonth)}` : ''}` : 'ประวัติรายวัน'} icon={view === 'calendar' ? CalendarDays : List} testId="att-history">
            <div className="-mt-1 mb-3 flex gap-1" role="radiogroup" aria-label="มุมมอง">
              {([['calendar', 'ปฏิทิน'], ['list', 'รายการ']] as const).map(([k, label]) => (
                <button key={k} type="button" role="radio" aria-checked={view === k} onClick={() => setView(k)} className={cn('rounded-full border px-3 py-1 text-xs font-medium', view === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-accent')}>{label}</button>
              ))}
            </div>
            {shown.length === 0 ? <EmptyState icon={CalendarDays} title="ไม่มีการบันทึกในช่วงที่เลือก" /> : view === 'calendar' && calendarMonth ? (
              <MonthCalendar month={calendarMonth} records={shown.filter((r) => r.attendanceDate.startsWith(calendarMonth))} />
            ) : (
              <ul className="divide-y divide-border">
                {shown.map((r) => (
                  <li key={r.sessionId} className="flex flex-wrap items-center gap-2 py-2.5 text-sm" data-testid="att-row">
                    <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{thaiDate(r.attendanceDate)}</span>
                    <span className="min-w-0 flex-1 truncate">{r.subjectName ?? `ประจำห้อง ${r.classroomName}`}{r.periodNumber ? ` · คาบ ${r.periodNumber}` : ''}</span>
                    <Pill tone={TONE[r.status]}>{ATTENDANCE_LABEL[r.status]}</Pill>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <p className="flex items-start gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            อัตราการเข้าเรียนคิดจาก "มาเรียน" ÷ คาบที่ครูบันทึกแล้ว ตามเกณฑ์เดียวกับรายงานของครู (มาสายและลาไม่นับเป็นมาเรียน) คาบที่ครูยังไม่ได้เช็กชื่อจะไม่ถูกนับเป็นขาดเรียน
          </p>
        </>
      )}
    </div>
  )
}
