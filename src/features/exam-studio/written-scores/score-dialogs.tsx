import { ClipboardPaste, History } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listScoreLog } from '@/services/exam-written-score-service'
import { ATTENDANCE_LABEL, formatCents, parseClipboard, planPaste, type PastePlan, type PasteStudent, type ScoreItem } from './model'

const dash = (c: number | null) => (c === null ? '–' : formatCents(c))

/** a block from Excel: shown cell by cell, checked, and only then put into the table (not saved yet) */
export function PasteDialog({ open, onOpenChange, initialText, start, visible, roster, items, current, onApply }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialText: string
  start: { row: number; col: number; label: string }
  visible: PasteStudent[]
  roster: PasteStudent[]
  items: ScoreItem[]
  current: (studentId: string, key: string) => number | null
  onApply: (plan: PastePlan) => void
}) {
  const [text, setText] = useState(initialText)
  const plan = useMemo(() => planPaste({ grid: parseClipboard(text), visible, roster, items, startRow: start.row, startCol: start.col, current }),
    [text, visible, roster, items, start.row, start.col, current])
  const shown = plan.cells.slice(0, 300)
  const ready = plan.cells.length > 0 && plan.errors === 0 && plan.unknownCodes.length === 0
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" data-testid="paste-dialog">
        <DialogHeader>
          <DialogTitle>วางคะแนนจาก Excel</DialogTitle>
          <DialogDescription>
            คัดลอกช่องคะแนนจาก Excel หรือ Google Sheets แล้ววางที่นี่ ถ้าคอลัมน์แรกเป็นรหัสนักเรียน ระบบจะจับคู่ตามรหัส
            ถ้าไม่ใช่ จะวางเรียงตามแถวที่แสดงในตาราง เริ่มที่{start.label} ช่องว่างจะไม่เปลี่ยนคะแนนเดิม
          </DialogDescription>
        </DialogHeader>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={'71001\t4\t3.5\n71002\t5\t2.25'} className="font-mono text-sm" aria-label="ข้อมูลที่วาง" data-testid="paste-text" />
        {plan.cells.length === 0 && plan.unknownCodes.length === 0 ? (
          <p className="text-sm text-muted-foreground">ยังไม่มีคะแนนที่จะนำเข้า</p>
        ) : (
          <div className="space-y-2" data-testid="paste-preview">
            <p className="text-sm" data-testid="paste-summary">
              {plan.byCode ? 'จับคู่ตามรหัสนักเรียน · ' : 'วางตามลำดับแถว · '}
              นักเรียน {plan.students} คน · เปลี่ยน {plan.changed} ช่อง
              {plan.blanks > 0 && ` · ช่องว่าง ${plan.blanks} ช่อง (ไม่เปลี่ยน)`}
              {plan.outside > 0 && ` · เกินตาราง ${plan.outside} ช่อง (ไม่ใช้)`}
            </p>
            {(plan.errors > 0 || plan.unknownCodes.length > 0) && (
              <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive" role="alert" data-testid="paste-errors">
                {plan.errors > 0 && `มีช่องที่ใช้ไม่ได้ ${plan.errors} ช่อง แก้ใน Excel แล้ววางใหม่ `}
                {plan.unknownCodes.length > 0 && `ไม่พบรหัสนักเรียน ${plan.unknownCodes.slice(0, 5).join(', ')}${plan.unknownCodes.length > 5 ? ' …' : ''} ในรายการสอบนี้`}
              </p>
            )}
            <div className="max-h-64 overflow-y-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                  <tr><th className="px-3 py-2 font-medium">นักเรียน</th><th className="px-3 py-2 font-medium">ข้อ</th><th className="px-3 py-2 font-medium">เดิม → ใหม่</th></tr>
                </thead>
                <tbody>
                  {shown.map((c, i) => (
                    <tr key={i} className={c.error ? 'bg-destructive/5' : c.cents === c.before ? 'text-muted-foreground' : ''} data-testid="paste-row" data-error={c.error ? '1' : '0'}>
                      <td className="px-3 py-1.5">{c.studentName}</td>
                      <td className="px-3 py-1.5">{c.label}</td>
                      <td className="px-3 py-1.5 tabular-nums">
                        {c.error ? <span className="text-destructive">"{c.text}" — {c.error}</span> : <>{dash(c.before)} → <strong>{dash(c.cents)}</strong>{c.cents === c.before && ' (เท่าเดิม)'}</>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {plan.cells.length > shown.length && <p className="text-xs text-muted-foreground">แสดง {shown.length} จาก {plan.cells.length} ช่อง</p>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button onClick={() => onApply(plan)} disabled={!ready} data-testid="paste-apply"><ClipboardPaste className="size-4" />ใส่คะแนนลงตาราง</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

/** every change of one student's written marks: before, after, who and when */
export function HistoryDialog({ examId, student, onClose }: { examId: string; student: { id: string; name: string } | null; onClose: () => void }) {
  const log = useLoad(() => (student ? listScoreLog(examId, student.id) : Promise.resolve([])), [examId, student?.id])
  return (
    <Dialog open={Boolean(student)} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-xl" data-testid="score-history">
        <DialogHeader>
          <DialogTitle>ประวัติการแก้คะแนน · {student?.name}</DialogTitle>
          <DialogDescription>บันทึกทุกครั้งที่คะแนนข้อเขียนหรือสถานะการสอบของนักเรียนคนนี้เปลี่ยน แก้ไขหรือลบไม่ได้</DialogDescription>
        </DialogHeader>
        {log.loading && !log.data ? <SkeletonRows rows={3} /> : log.error ? <ErrorState message={log.error} onRetry={log.reload} /> : !log.data?.length ? (
          <EmptyState icon={History} title="ยังไม่มีการบันทึกคะแนน" />
        ) : (
          <ol className="space-y-2">
            {log.data.map((e) => (
              <li key={e.id} className="rounded-xl border border-border p-3 text-sm" data-testid="history-entry">
                <p className="text-xs text-muted-foreground">{when(e.createdAt)} · {e.actorName ?? 'ไม่ทราบผู้แก้'}</p>
                <ul className="mt-1 space-y-0.5">
                  {e.changes.map((c) => <li key={c.key}>ข้อ {c.label}: {dash(c.before)} → <strong>{dash(c.after)}</strong>{c.after === null && ' (ล้างคะแนน)'}</li>)}
                  {e.attendanceBefore && e.attendanceAfter && e.attendanceBefore !== e.attendanceAfter && (
                    <li>สถานะ: {ATTENDANCE_LABEL[e.attendanceBefore]} → <strong>{ATTENDANCE_LABEL[e.attendanceAfter]}</strong></li>
                  )}
                </ul>
                <p className="mt-1 text-xs text-muted-foreground">คะแนนอัตนัยรวม {dash(e.totalBefore)} → {dash(e.totalAfter)}</p>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  )
}
