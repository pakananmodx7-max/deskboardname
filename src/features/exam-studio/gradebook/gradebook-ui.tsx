import { AlertTriangle, CheckCircle2, History } from 'lucide-react'

import { NativeSelect } from '@/components/ui/select'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getSyncHistory } from '@/services/exam-gradebook-service'
import {
  OUTCOME_LABEL, STATE_LABEL, STATE_TONE, cellText, fullName, pendingText, problemText, reasonText, resultByRoom, scoreText, selectable,
  type GradebookPreview, type GradebookRoom, type GradebookStudent, type SyncResult,
} from './model'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** one room: its destination column, what blocks it, and its counts */
export function RoomCard({ room, examMax, readOnly, busy, onColumn }: {
  room: GradebookRoom; examMax: number; readOnly: boolean; busy: boolean; onColumn: (columnId: string | null) => void
}) {
  const blocked = room.problems.length > 0
  return (
    <li className={cn('rounded-2xl border bg-card p-4 shadow-soft', blocked ? 'border-warning/50' : 'border-border')} data-testid="gb-room" data-room={room.classroomId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold leading-snug">{room.name}</p>
          <p className="text-xs text-muted-foreground">{room.students} คน · คะแนนเต็มของรายการสอบ {formatCents(examMax)}</p>
        </div>
        {blocked ? <Pill tone="warning">ยังบันทึกไม่ได้</Pill> : <Pill tone="secondary">พร้อมรับคะแนน</Pill>}
      </div>
      <label className="mt-3 block text-xs text-muted-foreground">ช่องคะแนนปลายทางในสมุดคะแนน
        <NativeSelect value={room.columnId ?? ''} disabled={readOnly || busy} onChange={(e) => onColumn(e.target.value || null)} className="mt-1 block w-full" data-testid="gb-room-column">
          <option value="">— ยังไม่ได้เลือก —</option>
          {room.candidates.map((c) => {
            const bad = c.problems.filter((p) => p === 'max_mismatch' || p === 'formula')
            return <option key={c.id} value={c.id} disabled={bad.length > 0 && c.id !== room.columnId}>{c.label} · เต็ม {formatCents(c.maxScore)}{bad.length ? ` (${bad.map(problemText).join(', ')})` : ''}</option>
          })}
        </NativeSelect>
      </label>
      {room.candidates.length === 0 && <p className="mt-1 text-xs text-muted-foreground">ห้องนี้ยังไม่มีช่องคะแนนในสมุดคะแนนของรายวิชา สร้างช่องคะแนน (คะแนนเต็ม {formatCents(examMax)}) ในแท็บคะแนนของรายวิชาก่อน</p>}
      {blocked && (
        <ul className="mt-2 space-y-1 text-sm text-destructive" data-testid="gb-room-problems">
          {room.problems.map((p) => <li key={p} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{problemText(p)}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs" data-testid="gb-room-counts">
        <Pill tone="blue">พร้อม {room.ready}</Pill>
        {room.conflict > 0 && <Pill tone="warning">มีคะแนนเดิม {room.conflict}</Pill>}
        {room.failed > 0 && <Pill tone="error">ไม่สำเร็จ {room.failed}</Pill>}
        <Pill tone="muted">ยังไม่พร้อม {room.pending}</Pill>
        {room.skipped > 0 && <Pill tone="muted">ข้าม {room.skipped}</Pill>}
        <Pill tone="secondary">บันทึกแล้ว {room.synced}</Pill>
        {room.existing > 0 && <span className="text-muted-foreground">มีคะแนนในช่องอยู่แล้ว {room.existing} คน</span>}
      </div>
    </li>
  )
}

export function StatePill({ s }: { s: GradebookStudent }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</Pill>
      {s.editedAfterSync && <Pill tone="warning">แก้ในสมุดคะแนนหลังบันทึก</Pill>}
    </span>
  )
}

/** what happens to this student, in words */
function Note({ s, overwrite }: { s: GradebookStudent; overwrite: boolean }) {
  if (s.state === 'PENDING') return <span className="text-muted-foreground">{pendingText(s)}</span>
  if (s.state === 'SYNCED') return <span className="text-muted-foreground">อยู่ในสมุดคะแนนแล้ว{s.itemAt ? ` · ${when(s.itemAt)}` : ''}{s.itemBy ? ` · ${s.itemBy}` : ''}</span>
  if (s.state === 'FAILED') return <span className="text-destructive">ครั้งก่อนไม่สำเร็จ{s.itemReason ? `: ${reasonText('failed', s.itemReason)}` : ''}</span>
  if (s.state === 'SKIPPED') return <span className="text-muted-foreground">ข้ามไว้ครั้งก่อน</span>
  if (s.same) return <span className="text-muted-foreground">ค่าในสมุดคะแนนตรงกันอยู่แล้ว</span>
  if (s.cell !== null && s.cell !== s.total) return <span>{overwrite ? 'จะเขียนทับ' : 'จะข้าม'} {cellText(s)} → {scoreText(s.total)}</span>
  return null
}

type RowProps = {
  rows: GradebookStudent[]; preview: GradebookPreview; chosen: ReadonlySet<string>; overwrite: ReadonlySet<string>; readOnly: boolean
  onChoose: (id: string, on: boolean) => void; onOverwrite: (id: string, on: boolean) => void
}

function ConflictChoice({ s, overwrite, readOnly, onOverwrite, compact = false }: { s: GradebookStudent; overwrite: boolean; readOnly: boolean; onOverwrite: (id: string, on: boolean) => void; compact?: boolean }) {
  if (!(s.cell !== null && s.cell !== s.total && selectable(s))) return null
  return (
    <NativeSelect value={overwrite ? 'overwrite' : 'skip'} disabled={readOnly} onChange={(e) => onOverwrite(s.studentId, e.target.value === 'overwrite')}
      className={cn('block', compact ? 'mt-2 w-full' : 'min-w-[9rem]')} aria-label={`คะแนนเดิมของ ${fullName(s)}`} data-testid="gb-conflict-choice">
      <option value="skip">ข้ามคนนี้ (คงคะแนนเดิม)</option>
      <option value="overwrite">เขียนทับคะแนนเดิม</option>
    </NativeSelect>
  )
}

export function GbTable({ rows, preview, chosen, overwrite, readOnly, onChoose, onOverwrite }: RowProps) {
  const pickable = rows.filter(selectable)
  const all = pickable.length > 0 && pickable.every((s) => chosen.has(s.studentId))
  return (
    <div className="max-h-[70vh] overflow-auto rounded-2xl border border-border bg-card shadow-soft" data-testid="gb-table">
      <table className="w-full min-w-[60rem] text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2">
              <input type="checkbox" className="size-4 accent-primary" checked={all} disabled={readOnly || pickable.length === 0} aria-label="เลือกทุกคนที่บันทึกได้ในรายการที่แสดง"
                onChange={(e) => pickable.forEach((s) => onChoose(s.studentId, e.target.checked))} data-testid="gb-choose-all" />
            </th>
            <th className="px-3 py-2 font-medium">เลขที่</th>
            <th className="px-3 py-2 font-medium">รหัส</th>
            <th className="px-3 py-2 font-medium">ชื่อ-นามสกุล</th>
            <th className="px-3 py-2 font-medium">ห้อง → ช่องคะแนน</th>
            <th className="px-3 py-2 text-right font-medium">คะแนนที่จะบันทึก<span className="block font-normal">เต็ม {formatCents(preview.maxScore)}</span></th>
            <th className="px-3 py-2 text-right font-medium">ในสมุดคะแนนตอนนี้</th>
            <th className="px-3 py-2 font-medium">สถานะ</th>
            <th className="px-3 py-2 font-medium">หมายเหตุ / คะแนนเดิม</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const room = preview.rooms.find((r) => r.classroomId === s.classroomId)
            return (
              <tr key={s.studentId} className="border-t border-border align-top" data-testid="gb-row" data-state={s.state} data-student={s.studentId}>
                <td className="px-3 py-2">
                  <input type="checkbox" className="size-4 accent-primary" checked={chosen.has(s.studentId)} disabled={readOnly || !selectable(s)}
                    aria-label={`เลือก ${fullName(s)}`} onChange={(e) => onChoose(s.studentId, e.target.checked)} data-testid="gb-choose" />
                </td>
                <td className="px-3 py-2 tabular-nums">{s.number ?? '–'}</td>
                <td className="px-3 py-2 tabular-nums text-muted-foreground">{s.studentCode ?? '–'}</td>
                <td className="px-3 py-2 font-medium">{fullName(s)}</td>
                <td className="px-3 py-2 text-muted-foreground">{s.classroomName || '–'}<span className="block text-xs">→ {room?.columnLabel ?? 'ยังไม่ได้เลือกช่อง'}</span></td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums" data-testid="gb-total">{scoreText(s.total)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums" data-testid="gb-cell">
                  {cellText(s)}
                  {s.cellUpdatedAt && s.cell !== null && <span className="block text-xs font-normal text-muted-foreground">แก้ล่าสุด {when(s.cellUpdatedAt)}</span>}
                </td>
                <td className="px-3 py-2"><StatePill s={s} /></td>
                <td className="px-3 py-2 text-xs">
                  <Note s={s} overwrite={overwrite.has(s.studentId)} />
                  <ConflictChoice s={s} overwrite={overwrite.has(s.studentId)} readOnly={readOnly} onOverwrite={onOverwrite} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function GbCards({ rows, preview, chosen, overwrite, readOnly, onChoose, onOverwrite }: RowProps) {
  return (
    <ul className="space-y-2" data-testid="gb-cards">
      {rows.map((s) => {
        const room = preview.rooms.find((r) => r.classroomId === s.classroomId)
        return (
          <li key={s.studentId} className="rounded-2xl border border-border bg-card p-3 shadow-soft" data-testid="gb-row" data-state={s.state} data-student={s.studentId}>
            <div className="flex items-start gap-3">
              <input type="checkbox" className="mt-1 size-5 accent-primary" checked={chosen.has(s.studentId)} disabled={readOnly || !selectable(s)}
                aria-label={`เลือก ${fullName(s)}`} onChange={(e) => onChoose(s.studentId, e.target.checked)} data-testid="gb-choose" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-medium leading-snug">{s.number ?? '–'}. {fullName(s)}</span>
                    <span className="block text-xs text-muted-foreground">{s.studentCode ?? ''} · {s.classroomName} → {room?.columnLabel ?? 'ยังไม่ได้เลือกช่อง'}</span>
                  </span>
                  <StatePill s={s} />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <span><span className="block text-xs text-muted-foreground">จะบันทึก (เต็ม {formatCents(preview.maxScore)})</span><span className="font-semibold tabular-nums" data-testid="gb-total">{scoreText(s.total)}</span></span>
                  <span><span className="block text-xs text-muted-foreground">ในสมุดคะแนนตอนนี้</span><span className="tabular-nums" data-testid="gb-cell">{cellText(s)}</span></span>
                </div>
                <p className="mt-1 text-xs"><Note s={s} overwrite={overwrite.has(s.studentId)} /></p>
                <ConflictChoice s={s} overwrite={overwrite.has(s.studentId)} readOnly={readOnly} onOverwrite={onOverwrite} compact />
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** what the last save did: per room and per student that did not go through */
export function ResultPanel({ result, preview, onRetry }: { result: SyncResult; preview: GradebookPreview; onRetry: () => void }) {
  const byId = new Map(preview.students.map((s) => [s.studentId, s]))
  const rooms = resultByRoom(result.rows)
  const notDone = result.rows.filter((r) => !['written', 'updated', 'unchanged', 'skipped'].includes(r.outcome))
  const c = result.counts
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="gb-result" aria-live="polite">
      <h2 className="flex items-center gap-2 font-semibold"><CheckCircle2 className="size-5 text-primary" />ผลการบันทึก{result.replayed ? ' (คำขอนี้ถูกบันทึกไปแล้ว ไม่ได้บันทึกซ้ำ)' : ''}</h2>
      <p className="mt-1 text-sm" data-testid="gb-result-counts">
        บันทึกใหม่ {c.written} · เขียนทับ {c.updated} · ตรงกันอยู่แล้ว {c.unchanged} · ข้าม {c.skipped} · มีคะแนนเดิม/ถูกแก้ระหว่างนี้ {c.conflicts} · ไม่สำเร็จ {c.failed}
      </p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {rooms.map((r) => (
          <li key={r.classroomId ?? 'none'} className="rounded-xl border border-border p-2 text-sm" data-testid="gb-result-room">
            <span className="font-medium">{preview.rooms.find((x) => x.classroomId === r.classroomId)?.name ?? 'ไม่ระบุห้อง'}</span>
            <span className="block text-xs text-muted-foreground">สำเร็จ {r.done} · ข้าม {r.skipped} · มีคะแนนเดิม {r.conflict} · ล้มเหลว {r.failed}</span>
          </li>
        ))}
      </ul>
      {notDone.length > 0 && (
        <>
          <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm" data-testid="gb-result-problems">
            {notDone.map((r) => {
              const s = byId.get(r.studentId)
              return <li key={r.studentId}>{s ? `${s.number ?? '–'}. ${fullName(s)}` : 'นักเรียนที่ไม่อยู่ในรายการสอบ'} — {OUTCOME_LABEL[r.outcome]}{r.reason ? `: ${reasonText(r.outcome, r.reason)}` : ''}</li>
            })}
          </ul>
          <button type="button" onClick={onRetry} className="mt-2 text-sm font-medium text-primary underline" data-testid="gb-retry">เลือกเฉพาะรายการที่ยังไม่สำเร็จเพื่อลองใหม่</button>
        </>
      )}
    </section>
  )
}

/** every save of this exam, newest first, with what happened to each student */
export function SyncHistory({ examId, preview, nonce }: { examId: string; preview: GradebookPreview; nonce: number }) {
  const h = useLoad(() => getSyncHistory(examId), [examId, nonce])
  const byId = new Map(preview.students.map((s) => [s.studentId, s]))
  return (
    <section className="space-y-2" data-testid="gb-history">
      <h2 className="flex items-center gap-2 font-semibold"><History className="size-5" />ประวัติการบันทึกลงสมุดคะแนน</h2>
      {h.loading && !h.data ? <SkeletonRows rows={2} /> : h.error ? <ErrorState message={h.error} onRetry={h.reload} /> : !h.data || h.data.batches.length === 0 ? (
        <p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">ยังไม่เคยบันทึกคะแนนของรายการสอบนี้ลงสมุดคะแนน</p>
      ) : (
        <ul className="space-y-2">
          {h.data.batches.map((b) => {
            const entries = h.data!.log.filter((l) => l.batchId === b.id)
            return (
              <li key={b.id} className="rounded-2xl border border-border bg-card p-3 text-sm shadow-soft" data-testid="gb-history-batch">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-medium">{when(b.createdAt)}</span>{b.actorName ? ` · ${b.actorName}` : ''}
                    <span className="block text-xs text-muted-foreground">ขอ {b.requested} คน · บันทึกใหม่ {b.written} · เขียนทับ {b.updated} · ตรงกันอยู่แล้ว {b.unchanged} · ข้าม {b.skipped} · มีคะแนนเดิม {b.conflicts} · ไม่สำเร็จ {b.failed}</span>
                  </summary>
                  <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs" data-testid="gb-history-entries">
                    {entries.map((l) => {
                      const s = l.studentId ? byId.get(l.studentId) : undefined
                      return (
                        <li key={l.id} data-testid="gb-history-entry">
                          {s ? `${s.number ?? '–'}. ${fullName(s)} (${s.classroomName})` : 'นักเรียนที่ไม่อยู่ในรายการสอบ'} — {OUTCOME_LABEL[l.outcome]}
                          {(l.outcome === 'written' || l.outcome === 'updated') && <> · {l.previous === null ? 'ช่องว่าง' : formatCents(l.previous)} → {scoreText(l.score)}{l.max !== null ? ` / ${formatCents(l.max)}` : ''}</>}
                          {l.reason ? ` · ${reasonText(l.outcome, l.reason)}` : ''}
                        </li>
                      )
                    })}
                  </ul>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

