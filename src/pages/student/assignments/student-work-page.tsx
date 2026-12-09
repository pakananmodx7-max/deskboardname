import { useState } from 'react'
import { ClipboardList, Search } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { dueLabel, formatScore, localToday, workState, WORK_STATE_LABEL, type WorkState } from '@/features/student-portal-v2/derive'
import { Chips, EmptyState, ErrorState, PageHeader, Pill, SkeletonRows, type Tone } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getMyAssignments } from '@/services/student-portal-service'

/**
 * Student Portal V2 — งานของฉัน. Every assignment of every subject the student takes, with the
 * student's own status, read from the existing assignments/submissions (nothing new is stored).
 * Turning work in still happens on the assignment's own page (the existing submission flow).
 */

type Filter = 'todo' | 'awaiting' | 'scored' | 'all'
const STATE_TONE: Record<WorkState, Tone> = { scored: 'secondary', awaiting: 'blue', excused: 'muted', not_turned_in: 'warning' }

export function StudentWorkPage() {
  const { data, error, loading, reload } = useLoad(() => getMyAssignments())
  const [filter, setFilter] = useState<Filter>('todo')
  const [subject, setSubject] = useState('all')
  const [query, setQuery] = useState('')
  const today = localToday()
  const all = data ?? []
  const subjects = [...new Map(all.map((a) => [a.subjectId, a.subjectName])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'th'))
  const count = (f: Filter) => all.filter((a) => match(f, workState(a))).length
  function match(f: Filter, s: WorkState) {
    return f === 'all' || (f === 'todo' && s === 'not_turned_in') || (f === 'awaiting' && s === 'awaiting') || (f === 'scored' && s === 'scored')
  }
  const q = query.trim().toLowerCase()
  const shown = all
    .filter((a) => match(filter, workState(a)))
    .filter((a) => subject === 'all' || a.subjectId === subject)
    .filter((a) => !q || `${a.title} ${a.subjectName}`.toLowerCase().includes(q))

  return (
    <div className="space-y-5" data-testid="student-work">
      <PageHeader icon={ClipboardList} title="งานของฉัน" description="งานทุกรายวิชา พร้อมสถานะการส่งและคะแนนของฉัน" />
      <div className="flex flex-wrap items-center gap-2">
        <Chips label="สถานะงาน" value={filter} onChange={setFilter} options={[
          { key: 'todo', label: 'ต้องส่ง', count: count('todo') },
          { key: 'awaiting', label: 'รอตรวจ', count: count('awaiting') },
          { key: 'scored', label: 'ได้คะแนนแล้ว', count: count('scored') },
          { key: 'all', label: 'ทั้งหมด', count: all.length },
        ]} />
        <div className="ml-auto flex min-w-0 flex-1 flex-wrap justify-end gap-2 sm:flex-none">
          <div className="relative min-w-[11rem] flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหางาน" aria-label="ค้นหางาน" className="pl-9" />
          </div>
          {subjects.length > 1 && (
            <NativeSelect aria-label="รายวิชา" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-auto">
              <option value="all">ทุกรายวิชา</option>
              {subjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </NativeSelect>
          )}
        </div>
      </div>

      {loading ? <SkeletonRows rows={5} /> : error ? <ErrorState message={error} onRetry={reload} /> : shown.length === 0 ? (
        <EmptyState icon={ClipboardList} title={all.length === 0 ? 'ยังไม่มีงาน' : filter === 'todo' ? 'ไม่มีงานที่ต้องส่ง' : 'ไม่พบงานตามที่เลือก'}>
          {all.length === 0 ? 'เมื่อครูสั่งงานในรายวิชาที่เธอเรียน งานจะแสดงที่นี่' : null}
        </EmptyState>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card" data-testid="work-list">
          {shown.map((a) => {
            const state = workState(a)
            const overdue = state === 'not_turned_in' && a.dueDate !== null && a.dueDate.slice(0, 10) < today
            return (
              <li key={a.id}>
                <Link to={`/student/subjects/${a.subjectId}/assignments/${a.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50" data-testid="work-row" data-state={state}>
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="block font-medium leading-snug">{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.subjectName} · {a.classroomName}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{state === 'not_turned_in' ? <span className={overdue ? 'font-medium text-[var(--sp-error-ink)]' : ''}>{dueLabel(a.dueDate, today)}</span> : `คะแนนเต็ม ${formatScore(a.maxScore)}`}</span>
                  {state === 'scored' && <span className="text-sm font-semibold tabular-nums">{formatScore(a.score!)} / {formatScore(a.maxScore)}</span>}
                  <Pill tone={overdue ? 'error' : STATE_TONE[state]}>{overdue ? 'เลยกำหนด' : WORK_STATE_LABEL[state]}</Pill>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
