import { useMemo, useState } from 'react'
import { Download, Users } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { analyticsCsv, learningAnalytics, type AFilter, type ALesson, type AStatus } from '@/features/learning/analytics'
import { PROGRESS_LABEL } from '@/features/learning/model'
import { thaiDate } from '@/features/student-portal-v2/derive'
import { EmptyState, ErrorState, Pill, ProgressBar, SkeletonRows, StatCard } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { getSubjectProgress, type UnitWithLessons } from '@/services/learning-content-service'
import { getStudentsByClassroom } from '@/services/student-service'

/**
 * ความก้าวหน้าของนักเรียน — inside the subject's Content Studio. Reads only what the teacher's RLS
 * returns (their own subject's progress and their own classroom's roster). Opening a lesson is
 * recorded by the system; "เรียนจบ" is the student's own mark. It is not achievement, a score or
 * attendance, and the page says so.
 */
export function ProgressPanel({ subjectId, units, targets, links: unsortedLinks }: {
  subjectId: string
  units: UnitWithLessons[]
  targets: { unitId: string; classroomId: string }[]
  links: { classroomId: string; classroomName: string | null; studentCount: number }[]
}) {
  // rooms in name order (ม.2/3 before ม.2/4) so the default room is always the same one
  const links = [...unsortedLinks].sort((a, b) => (a.classroomName ?? '').localeCompare(b.classroomName ?? '', 'th', { numeric: true }))
  const [room, setRoom] = useState(links[0]?.classroomId ?? '')
  const [f, setF] = useState<AFilter>({ unitId: 'all', lessonId: 'all', status: 'all', from: null, to: null })
  const rows = useLoad(() => getSubjectProgress(subjectId), [subjectId])
  const roster = useLoad(() => (room ? getStudentsByClassroom(room) : Promise.resolve([])), [room])

  const roomUnits = units.filter((u) => u.status !== 'archived' && targets.some((t) => t.unitId === u.id && t.classroomId === room))
  const lessons: ALesson[] = useMemo(() => roomUnits.flatMap((u) => {
    const unitNo = units.indexOf(u) + 1
    return u.lessons.filter((l) => l.status === 'published').map((l) => ({ id: l.id, title: l.title, unitId: u.id, unitTitle: u.title, unitNo, order: l.sortOrder }))
  }), [roomUnits, units])
  const students = useMemo(() => (roster.data ?? []).filter((s) => s.status === 'active').map((s) => ({ id: s.id, name: `${s.firstName} ${s.lastName}`, number: s.number, code: s.studentCode })), [roster.data])
  const a = rows.data && roster.data ? learningAnalytics(students, lessons, rows.data, room, f) : null
  const set = (patch: Partial<AFilter>) => setF((x) => ({ ...x, ...patch }))
  const roomName = links.find((l) => l.classroomId === room)?.classroomName ?? ''

  const exportCsv = () => {
    if (!a) return
    const blob = new Blob([analyticsCsv(a.students, (iso) => thaiDate(iso, { full: true }))], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `ความก้าวหน้า-${roomName || 'ห้อง'}.csv`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <section className="space-y-4" data-testid="studio-progress">
      <div className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 [&>div]:min-w-0 [&_select]:w-full [&_input]:w-full">
        <div className="space-y-1"><Label htmlFor="pg-room">ห้องเรียน</Label>
          <NativeSelect id="pg-room" value={room} onChange={(e) => { setRoom(e.target.value); set({ unitId: 'all', lessonId: 'all' }) }} data-testid="progress-room">{links.map((l) => <option key={l.classroomId} value={l.classroomId}>{l.classroomName}</option>)}</NativeSelect></div>
        <div className="space-y-1"><Label htmlFor="pg-unit">หน่วยการเรียนรู้</Label>
          <NativeSelect id="pg-unit" value={f.unitId} onChange={(e) => set({ unitId: e.target.value, lessonId: 'all' })} data-testid="progress-unit"><option value="all">ทุกหน่วย</option>{roomUnits.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}</NativeSelect></div>
        <div className="space-y-1"><Label htmlFor="pg-lesson">บทเรียน</Label>
          <NativeSelect id="pg-lesson" value={f.lessonId} onChange={(e) => set({ lessonId: e.target.value })}><option value="all">ทุกบทเรียน</option>{lessons.filter((l) => f.unitId === 'all' || l.unitId === f.unitId).map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</NativeSelect></div>
        <div className="space-y-1"><Label htmlFor="pg-status">สถานะ</Label>
          <NativeSelect id="pg-status" value={f.status} onChange={(e) => set({ status: e.target.value as AStatus })} data-testid="progress-status">
            <option value="all">ทุกสถานะ</option><option value="not_started">ยังไม่เริ่ม</option><option value="in_progress">กำลังเรียน</option><option value="completed">เรียนจบทุกบท (ตามที่เลือก)</option>
          </NativeSelect></div>
        <div className="space-y-1"><Label htmlFor="pg-from">เข้าเรียนล่าสุด ตั้งแต่</Label><Input id="pg-from" type="date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} /></div>
        <div className="space-y-1"><Label htmlFor="pg-to">ถึง</Label><Input id="pg-to" type="date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} /></div>
      </div>

      {rows.loading || roster.loading ? <SkeletonRows rows={4} /> : rows.error || roster.error ? <ErrorState message={(rows.error ?? roster.error)!} onRetry={() => { rows.reload(); roster.reload() }} /> : !a || lessons.length === 0 ? (
        <EmptyState icon={Users} title="ยังไม่มีบทเรียนที่เผยแพร่ให้ห้องนี้" testId="progress-empty">เผยแพร่หน่วยการเรียนรู้ให้ห้องนี้ก่อน แล้วความก้าวหน้าของนักเรียนจะแสดงที่นี่</EmptyState>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="progress-summary">
            <StatCard icon={Users} label="นักเรียนที่มีสิทธิ์เรียน" value={`${a.eligible} คน`} sub={roomName} />
            <StatCard icon={Users} label="เริ่มเรียนแล้ว" tone="blue" value={`${a.started} คน`} sub="เปิดบทเรียนอย่างน้อย 1 บท (ระบบบันทึก)" />
            <StatCard icon={Users} label="ทำเครื่องหมายว่าเรียนจบ" tone="secondary" value={`${a.markedAny} คน`} sub="อย่างน้อย 1 บท (นักเรียนทำเอง)" />
            <StatCard icon={Users} label="เรียนจบครบทุกบทที่เลือก" tone="secondary" value={`${a.completedAll} คน`} sub={`${lessons.filter((l) => (f.unitId === 'all' || l.unitId === f.unitId) && (f.lessonId === 'all' || l.id === f.lessonId)).length} บทเรียน`} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Table title="รายหน่วย" testId="progress-units" head={['หน่วย', 'บทเรียน', 'เปิดแล้ว (ครั้ง-คน)', 'เรียนจบ (ครั้ง-คน)']}
              rows={a.units.map((u) => ({ key: u.unitId, cells: [`หน่วยที่ ${u.unitNo} ${u.unitTitle}`, `${u.lessons}`, `${u.opened} / ${u.lessons * u.eligible}`, `${u.completed} / ${u.lessons * u.eligible}`], bar: u.lessons * u.eligible ? (u.completed / (u.lessons * u.eligible)) * 100 : null }))} />
            <Table title="รายบทเรียน" testId="progress-lessons" head={['บทเรียน', 'เปิดแล้ว', 'เรียนจบ']}
              rows={a.lessons.map((l) => ({ key: l.lesson.id, cells: [l.lesson.title, `${l.opened} / ${l.eligible}`, `${l.completed} / ${l.eligible}`], bar: l.eligible ? (l.completed / l.eligible) * 100 : null }))} />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex-1 text-sm font-semibold">รายบุคคล ({a.students.length} คน)</h3>
              <Button type="button" variant="outline" size="sm" onClick={exportCsv} disabled={!a.students.length} data-testid="progress-csv"><Download />ส่งออก CSV</Button>
            </div>
            {a.students.length === 0 ? <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">ไม่มีนักเรียนตามตัวกรองนี้</p> : (
              <div className="overflow-x-auto rounded-2xl border border-border bg-card" data-testid="progress-students">
                <table className="w-full min-w-[38rem] text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>
                    <th className="px-3 py-2 font-medium">เลขที่</th><th className="px-3 py-2 font-medium">ชื่อ</th><th className="px-3 py-2 font-medium">เปิดแล้ว</th><th className="px-3 py-2 font-medium">เรียนจบ</th><th className="px-3 py-2 font-medium">สถานะ</th><th className="px-3 py-2 font-medium">เข้าเรียนเนื้อหาล่าสุด</th>
                  </tr></thead>
                  <tbody className="divide-y divide-border">
                    {a.students.map((r) => (
                      <tr key={r.student.id} data-testid="progress-student">
                        <td className="px-3 py-2 tabular-nums">{r.student.number ?? '-'}</td>
                        <td className="px-3 py-2 break-words">{r.student.name}</td>
                        <td className="px-3 py-2 tabular-nums">{r.opened} / {r.total}</td>
                        <td className="px-3 py-2 tabular-nums">{r.completed} / {r.total}</td>
                        <td className="px-3 py-2"><Pill tone={r.state === 'completed' ? 'secondary' : r.state === 'in_progress' ? 'blue' : 'muted'}>{PROGRESS_LABEL[r.state]}</Pill></td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{r.lastActivity ? thaiDate(r.lastActivity, { full: true }) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        "เปิดแล้ว" ระบบบันทึกเมื่อนักเรียนเปิดหน้าบทเรียน · "เรียนจบ" คือสิ่งที่นักเรียนทำเครื่องหมายเอง ระบบไม่ได้ตรวจว่าดูวิดีโอหรืออ่านครบ ·
        ข้อมูลนี้ไม่ใช่ผลสัมฤทธิ์ทางการเรียน ไม่ใช่คะแนน และไม่เกี่ยวกับการเช็กชื่อเข้าเรียน
      </p>
    </section>
  )
}

function Table({ title, head, rows, testId }: { title: string; head: string[]; rows: { key: string; cells: string[]; bar: number | null }[]; testId: string }) {
  return (
    <div className="space-y-2" data-testid={testId}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full min-w-[30rem] text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr>{head.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}<th className="w-28 px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.key}>{r.cells.map((c, i) => <td key={i} className={i === 0 ? 'px-3 py-2 break-words' : 'px-3 py-2 tabular-nums'}>{c}</td>)}<td className="px-3 py-2"><ProgressBar value={r.bar} tone="secondary" label={`เรียนจบ ${r.cells[0]}`} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
