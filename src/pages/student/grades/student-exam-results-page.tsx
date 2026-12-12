import { ArrowLeft, BadgeCheck, FileSpreadsheet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { NativeSelect } from '@/components/ui/select'
import { EXAM_TYPE_LABEL } from '@/features/exam-studio/model'
import { when } from '@/features/exam-studio/publication/model'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { EmptyState, ErrorState, PageHeader, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getMyExamResults, type MyExamResult } from '@/services/exam-publication-service'

/**
 * Student Portal V2 — ผลสอบของฉัน. Only scores a teacher published (migration 0056, my_exam_results()):
 * the server finds the student from the session, returns that student's LIVE snapshots and nothing
 * else. A score the teacher has not published, or has revoked, is simply not here — it is never shown
 * as 0, and nothing on this page changes the accumulated score of ผลการเรียน.
 */
export function StudentExamResultsPage() {
  const state = useLoad(() => getMyExamResults())
  const [term, setTerm] = useState('all')
  const results = useMemo(() => state.data?.results ?? [], [state.data])
  const terms = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of results) {
      if (r.academicYear || r.semester) m.set(`${r.academicYear ?? ''}|${r.semester ?? ''}`, [r.academicYear && `ปี ${r.academicYear}`, r.semester && `ภาค ${r.semester}`].filter(Boolean).join(' '))
    }
    return [...m].sort((a, b) => b[0].localeCompare(a[0]))
  }, [results])
  const rows = useMemo(() => (term === 'all' ? results : results.filter((r) => `${r.academicYear ?? ''}|${r.semester ?? ''}` === term)), [results, term])

  const header = (
    <PageHeader icon={FileSpreadsheet} title="ผลสอบของฉัน" description="คะแนนสอบที่ครูเผยแพร่ให้แล้ว แยกจากคะแนนงานในหน้าผลการเรียน"
      actions={terms.length > 1 ? (
        <NativeSelect value={term} onChange={(e) => setTerm(e.target.value)} aria-label="เลือกภาคเรียน" data-testid="examresults-term">
          <option value="all">ทุกภาคเรียน</option>
          {terms.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </NativeSelect>
      ) : undefined} />
  )
  const back = (
    <Link to="/student/grades" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground" data-testid="examresults-back">
      <ArrowLeft className="size-4" />กลับไปหน้าผลการเรียน
    </Link>
  )

  if (state.loading && !state.data) return <div className="space-y-4">{back}{header}<SkeletonRows rows={4} /></div>
  if (state.error) return <div className="space-y-4">{back}{header}<ErrorState what="ผลสอบ" message={state.error} onRetry={state.reload} /></div>
  if (!state.data?.installed || results.length === 0) {
    return (
      <div className="space-y-4" data-testid="student-exam-results">
        {back}
        {header}
        <EmptyState icon={FileSpreadsheet} title="ยังไม่มีคะแนนสอบที่เผยแพร่" testId="examresults-empty">
          <p>เมื่อครูตรวจข้อสอบเสร็จและกดเผยแพร่คะแนน คะแนนจะแสดงที่นี่พร้อมการแจ้งเตือน</p>
        </EmptyState>
      </div>
    )
  }
  return (
    <div className="space-y-4" data-testid="student-exam-results">
      {back}
      {header}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0 space-y-3">
          <ul className="grid gap-3" data-testid="examresults-list">
            {rows.map((r) => <ResultCard key={`${r.examId}-${r.version}`} r={r} />)}
          </ul>
          {rows.length === 0 && <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground">ไม่มีผลสอบในภาคเรียนที่เลือก</p>}
        </div>
        <aside className="rounded-2xl border border-border bg-card p-4 text-sm lg:sticky lg:top-4" aria-label="เกี่ยวกับผลสอบ">
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-1">
            <div>
              <dt className="text-xs text-muted-foreground">ผลสอบที่แสดง</dt>
              <dd className="text-xl font-semibold tabular-nums">{rows.length} รายการ</dd>
            </div>
            {rows[0] && (
              <div>
                <dt className="text-xs text-muted-foreground">เผยแพร่ล่าสุด</dt>
                <dd className="font-medium">{when(latest(rows))}</dd>
              </div>
            )}
          </dl>
          <p className="mt-3 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">คะแนนในหน้านี้คือฉบับล่าสุดที่ครูเผยแพร่ หากครูถอนการเผยแพร่ คะแนนนั้นจะหายไปจากหน้านี้จนกว่าจะเผยแพร่ใหม่</p>
        </aside>
      </div>
    </div>
  )
}

function latest(rows: MyExamResult[]): string {
  return rows.reduce((m, r) => (r.publishedAt > m ? r.publishedAt : m), rows[0].publishedAt)
}

function ResultCard({ r }: { r: MyExamResult }) {
  const term = [r.academicYear && `ปี ${r.academicYear}`, r.semester && `ภาค ${r.semester}`].filter(Boolean).join(' ')
  const pct = r.maxScore > 0 ? Math.round((r.score / r.maxScore) * 100) : null
  return (
    <li className="rounded-2xl border border-border bg-card p-4 sm:flex sm:items-center sm:gap-6 sm:p-5" data-testid="examresults-item">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start gap-2">
          <p className="min-w-0 flex-1 font-semibold leading-snug sm:text-lg">{r.title}</p>
          {r.updated && <Pill tone="blue" className="shrink-0">คะแนนปรับใหม่</Pill>}
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {r.subjectName}{r.subjectCode ? ` (${r.subjectCode})` : ''} · {EXAM_TYPE_LABEL[r.examType as keyof typeof EXAM_TYPE_LABEL] ?? r.examType}
          {term ? ` · ${term}` : ''}{r.classroomName ? ` · ${r.classroomName}` : ''}
        </p>
        <p className="mt-2 flex items-center gap-1 text-xs text-muted-foreground">
          <BadgeCheck className="size-3.5" aria-hidden="true" />เผยแพร่เมื่อ {when(r.publishedAt)}{r.version > 1 ? ` · ฉบับที่ ${r.version}` : ''}
        </p>
      </div>
      <div className="mt-3 shrink-0 sm:mt-0 sm:w-48 sm:text-right">
        <p className="text-3xl font-semibold tabular-nums text-primary sm:text-4xl" data-testid="examresults-score">
          {formatCents(r.score)} <span className="text-base font-normal text-muted-foreground">/ {formatCents(r.maxScore)}</span>
        </p>
        {pct !== null && (
          <div className="mt-1.5 flex items-center gap-2 sm:justify-end">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted sm:max-w-28" aria-hidden="true">
              <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">{pct}%</span>
          </div>
        )}
      </div>
    </li>
  )
}
