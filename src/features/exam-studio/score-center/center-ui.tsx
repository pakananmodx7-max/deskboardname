import { CheckCircle2, ExternalLink, History, Lock, ScanLine, PenLine } from 'lucide-react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { TableFrame } from '@/components/ui/table-frame'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getStudentHistory } from '@/services/exam-score-center-service'
import {
  REASON_LABEL, SCAN_ISSUE_LABEL, fullName, objectiveText, scanLink, statusText, statusTone, writtenLink, writtenText,
  type CenterStudent, type ScoreCenter,
} from './model'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '')

/** the total cell: the total when complete; otherwise a clearly labelled preliminary sum, or a dash */
export function TotalCell({ s, max }: { s: CenterStudent; max: number }) {
  if (s.total !== null) {
    return <span className="font-semibold tabular-nums" data-testid="center-total">{formatCents(s.total)}<span className="font-normal text-muted-foreground"> / {formatCents(max)}</span></span>
  }
  if (s.preliminary !== null) {
    return (
      <span className="text-muted-foreground" data-testid="center-preliminary" title="คะแนนเบื้องต้นจากส่วนที่ตรวจแล้วเท่านั้น ยังไม่ใช่คะแนนรวม">
        <span className="tabular-nums">{formatCents(s.preliminary)}</span> <span className="whitespace-nowrap text-xs">(เบื้องต้น)</span>
      </span>
    )
  }
  return <span className="text-muted-foreground" data-testid="center-no-total">–</span>
}

export function StatusPill({ s }: { s: CenterStudent }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill tone={statusTone(s)}>{statusText(s)}</Pill>
      {s.reviewStale && s.status !== 'REVIEWED' && <Pill tone="warning">ข้อมูลเปลี่ยนหลังยืนยัน</Pill>}
    </span>
  )
}

const objectiveClass = (s: CenterStudent) => (s.objectiveState === 'confirmed' ? 'tabular-nums' : 'text-muted-foreground')
const writtenClass = (s: CenterStudent) => (s.writtenState === 'complete' ? 'tabular-nums' : 'text-muted-foreground')

export function CenterTable({ rows, center, onOpen }: { rows: CenterStudent[]; center: ScoreCenter; onOpen: (s: CenterStudent) => void }) {
  const hasObj = center.objectiveMax !== null
  const hasWri = center.writtenMax !== null
  return (
    <TableFrame scrollClassName="max-h-[70vh] overflow-auto" label="ตารางคะแนนรวม" testId="center-table">
      <table className="w-full min-w-[48rem] border-separate border-spacing-0 text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:border-b [&>th]:border-border [&>th]:bg-muted">
            <th className="left-0 z-20 w-14 px-3 py-2 font-semibold">เลขที่</th>
            <th className="left-14 z-20 min-w-48 border-r px-3 py-2 font-semibold">ชื่อ-นามสกุล · รหัส</th>
            <th className="px-3 py-2 font-semibold">ห้อง</th>
            {hasObj && <th className="px-3 py-2 text-right font-semibold">ปรนัย<span className="block font-normal">เต็ม {formatCents(center.objectiveMax)}</span></th>}
            {hasWri && <th className="px-3 py-2 text-right font-semibold">อัตนัย<span className="block font-normal">เต็ม {formatCents(center.writtenMax)}</span></th>}
            <th className="px-3 py-2 text-right font-semibold">คะแนนรวม<span className="block font-normal">เต็ม {formatCents(center.maxScore)}</span></th>
            <th className="px-3 py-2 font-semibold">สถานะ</th>
            <th className="px-3 py-2"><span className="sr-only">รายละเอียด</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.studentId} className="group align-top [&>td]:border-b [&>td]:border-border" data-testid="center-row" data-status={s.status}>
              <td className="sticky left-0 z-[1] bg-card px-3 py-2 tabular-nums group-hover:bg-accent">{s.number ?? '–'}</td>
              <td className="sticky left-14 z-[1] border-r bg-card px-3 py-2 group-hover:bg-accent">
                <span className="block font-medium leading-snug">{fullName(s)}</span>
                <span className="block text-xs tabular-nums text-muted-foreground">{s.studentCode ?? '–'}</span>
              </td>
              <td className="max-w-36 truncate whitespace-nowrap px-3 py-2 text-muted-foreground" title={s.classroomName}>{s.classroomName}</td>
              {hasObj && <td className={cn('px-3 py-2 text-right', objectiveClass(s))} data-testid="center-objective">{objectiveText(s)}</td>}
              {hasWri && <td className={cn('px-3 py-2 text-right', writtenClass(s))} data-testid="center-written">{writtenText(s)}</td>}
              <td className="whitespace-nowrap px-3 py-2 text-right"><TotalCell s={s} max={center.maxScore} /></td>
              <td className="px-3 py-2"><StatusPill s={s} /></td>
              <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" onClick={() => onOpen(s)} data-testid="center-open">รายละเอียด</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  )
}

export function CenterCards({ rows, center, onOpen }: { rows: CenterStudent[]; center: ScoreCenter; onOpen: (s: CenterStudent) => void }) {
  return (
    <ul className="space-y-2" data-testid="center-cards">
      {rows.map((s) => (
        <li key={s.studentId} className="rounded-2xl border border-border bg-card p-3 shadow-soft" data-testid="center-row" data-status={s.status}>
          <button type="button" onClick={() => onOpen(s)} className="w-full text-left focus-visible:outline-2 focus-visible:outline-primary" data-testid="center-open">
            <span className="flex items-start justify-between gap-2">
              <span className="min-w-0">
                <span className="block font-medium leading-snug">{s.number ?? '–'}. {fullName(s)}</span>
                <span className="block text-xs text-muted-foreground">{s.studentCode ?? ''} · {s.classroomName}</span>
              </span>
              <StatusPill s={s} />
            </span>
            <span className="mt-2 grid grid-cols-3 gap-2 text-sm">
              {center.objectiveMax !== null && <span><span className="block text-xs text-muted-foreground">ปรนัย</span><span className={objectiveClass(s)} data-testid="center-objective">{objectiveText(s)}</span></span>}
              {center.writtenMax !== null && <span><span className="block text-xs text-muted-foreground">อัตนัย</span><span className={writtenClass(s)} data-testid="center-written">{writtenText(s)}</span></span>}
              <span><span className="block text-xs text-muted-foreground">รวม (เต็ม {formatCents(center.maxScore)})</span><TotalCell s={s} max={center.maxScore} /></span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** one student: both parts, where each comes from, why there is no total, the review and the history */
export function StudentDialog({ s, center, onClose, onReview, onWithdraw, busy, readOnly }: {
  s: CenterStudent | null
  center: ScoreCenter
  onClose: () => void
  onReview: (s: CenterStudent) => void
  onWithdraw: (s: CenterStudent) => void
  busy: boolean
  readOnly: boolean
}) {
  return (
    <Dialog open={Boolean(s)} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="center-detail">
        {s && <StudentDetail s={s} center={center} onReview={onReview} onWithdraw={onWithdraw} busy={busy} readOnly={readOnly} />}
      </DialogContent>
    </Dialog>
  )
}

function StudentDetail({ s, center, onReview, onWithdraw, busy, readOnly }: {
  s: CenterStudent; center: ScoreCenter; onReview: (s: CenterStudent) => void; onWithdraw: (s: CenterStudent) => void; busy: boolean; readOnly: boolean
}) {
  const scan = scanLink(s)
  const objNote = s.objectiveState === 'missing' ? 'ยังไม่มีผลสแกนของนักเรียนคนนี้'
    : s.objectiveState === 'rejected' ? `ผลสแกน ${s.scanSetAside} ใบถูกคัดออกทั้งหมด ยังไม่มีผลที่ใช้ได้`
    : s.objectiveState === 'pending' ? `มีผลสแกน ${s.scanPending} ใบรอตรวจทาน${s.scanPending > 1 ? ' (อาจเป็นกระดาษซ้ำ)' : ''} ยังไม่นำมารวม`
    : s.objectiveState === 'unsupported' ? 'กระดาษคำตอบหลายหน้า ระบบยังรวมไม่ได้'
    : s.objectiveState === 'confirmed' ? `ยืนยันผลสแกนแล้ว${s.setLabel ? ` · ชุด ${s.setLabel}` : ''}${s.keyVersion ? ` · เฉลยฉบับที่ ${s.keyVersion}` : ''}${s.scanReviewedAt ? ` · ${when(s.scanReviewedAt)}` : ''}`
    : ''
  const wriNote = s.writtenState === 'partial' ? `ตรวจแล้ว ${s.writtenGraded} จาก ${s.writtenItems} ข้อ ข้อที่ว่างยังไม่นับ (ไม่ใช่ 0)`
    : s.writtenState === 'not_graded' ? (center.writtenTable ? 'ยังไม่ได้กรอกคะแนนข้อเขียน' : 'ยังไม่ได้สร้างตารางคะแนนข้อเขียน')
    : s.writtenState === 'complete' ? `ตรวจครบ ${s.writtenItems} ข้อ${s.writtenRevision ? ` · บันทึกครั้งที่ ${s.writtenRevision}` : ''}`
    : s.writtenState === 'absent' ? 'บันทึกว่าขาดสอบ' : s.writtenState === 'makeup' ? 'บันทึกว่ารอสอบเพิ่ม' : ''
  return (
    <>
      <DialogHeader>
        <DialogTitle>{fullName(s)}</DialogTitle>
        <DialogDescription>เลขที่ {s.number ?? '–'} · รหัส {s.studentCode ?? '–'} · {s.classroomName}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2"><StatusPill s={s} /></div>
        <dl className="grid gap-2 sm:grid-cols-3">
          {center.objectiveMax !== null && (
            <div className="rounded-xl border border-border p-3" data-testid="detail-objective">
              <dt className="flex items-center gap-1 text-xs text-muted-foreground"><ScanLine className="size-3.5" />ปรนัย (เต็ม {formatCents(center.objectiveMax)})</dt>
              <dd className="text-base font-semibold">{objectiveText(s)}</dd>
              <dd className="text-xs text-muted-foreground">{objNote}</dd>
              {scan && <dd className="mt-1"><Link to={scan} className="inline-flex items-center gap-1 text-xs text-primary underline" data-testid="detail-scan-link">เปิดหน้าตรวจทานผลสแกน<ExternalLink className="size-3" /></Link></dd>}
            </div>
          )}
          {center.writtenMax !== null && (
            <div className="rounded-xl border border-border p-3" data-testid="detail-written">
              <dt className="flex items-center gap-1 text-xs text-muted-foreground"><PenLine className="size-3.5" />อัตนัย (เต็ม {formatCents(center.writtenMax)})</dt>
              <dd className="text-base font-semibold">{writtenText(s)}</dd>
              <dd className="text-xs text-muted-foreground">{wriNote}</dd>
              <dd className="mt-1"><Link to={writtenLink(center.examId)} className="inline-flex items-center gap-1 text-xs text-primary underline" data-testid="detail-written-link">เปิดหน้ากรอกคะแนนข้อเขียน<ExternalLink className="size-3" /></Link></dd>
            </div>
          )}
          <div className="rounded-xl border border-border p-3" data-testid="detail-total">
            <dt className="text-xs text-muted-foreground">คะแนนรวม (เต็ม {formatCents(center.maxScore)})</dt>
            <dd className="text-base"><TotalCell s={s} max={center.maxScore} /></dd>
            {s.total === null && <dd className="text-xs text-muted-foreground">ยังไม่มีคะแนนรวม เพราะยังตรวจไม่ครบทุกส่วน</dd>}
          </div>
        </dl>

        {s.reasons.length > 0 && (
          <ul className="space-y-1 rounded-xl border border-destructive/30 bg-destructive/5 p-3" data-testid="detail-reasons">
            {s.reasons.map((r) => (
              <li key={r}>
                {REASON_LABEL[r]}
                {r === 'scan_issue' && s.scanIssues.length > 0 && <span className="text-muted-foreground"> ({s.scanIssues.map((i) => SCAN_ISSUE_LABEL[i] ?? i).join(', ')})</span>}
              </li>
            ))}
          </ul>
        )}

        {s.reviewedAt && (
          <p className={cn('flex items-start gap-2 rounded-xl border p-3', s.reviewStale ? 'border-warning/40 bg-warning/10' : 'border-primary/30 bg-primary/5')} data-testid="detail-review">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <span>
              ยืนยันคะแนนรวม {formatCents(s.reviewTotal)} เมื่อ {when(s.reviewedAt)}
              {s.reviewStale && <span className="block font-medium">หลังจากยืนยัน คะแนนปรนัยหรือข้อเขียนถูกแก้ไข การยืนยันเดิมจึงไม่นับ ต้องยืนยันใหม่</span>}
            </span>
          </p>
        )}

        <p className="flex items-start gap-2 text-xs text-muted-foreground"><Lock className="mt-0.5 size-3.5 shrink-0" />การยืนยันในหน้านี้ยังไม่บันทึกลงสมุดคะแนน ไม่เผยแพร่ และไม่ส่งการแจ้งเตือน นักเรียนยังมองไม่เห็น</p>

        <HistoryList examId={center.examId} studentId={s.studentId} />
      </div>
      <DialogFooter className="gap-2">
        {s.status === 'REVIEWED' && !readOnly && <Button variant="outline" onClick={() => onWithdraw(s)} disabled={busy} data-testid="detail-withdraw">ยกเลิกการยืนยัน</Button>}
        {s.status === 'READY_TO_REVIEW' && !readOnly && <Button onClick={() => onReview(s)} disabled={busy} data-testid="detail-review-button">ยืนยันคะแนนรวมนี้</Button>}
      </DialogFooter>
    </>
  )
}

function HistoryList({ examId, studentId }: { examId: string; studentId: string }) {
  const h = useLoad(() => getStudentHistory(examId, studentId), [examId, studentId])
  return (
    <section className="space-y-2" data-testid="detail-history">
      <h3 className="flex items-center gap-1 font-medium"><History className="size-4" />ประวัติการแก้ไข</h3>
      {h.error ? <ErrorState message={h.error} onRetry={h.reload} /> : h.loading && !h.data ? <SkeletonRows rows={2} /> : (h.data ?? []).length === 0 ? (
        <p className="text-xs text-muted-foreground">ยังไม่มีการแก้ไข</p>
      ) : (
        <ol className="max-h-56 space-y-1 overflow-y-auto text-xs">
          {(h.data ?? []).map((e) => (
            <li key={e.key} className="rounded-lg bg-muted/60 px-2 py-1" data-testid="history-entry">
              <span className="text-muted-foreground">{when(e.at)} · {e.source === 'score' ? 'คะแนนรวม' : e.source === 'written' ? 'ข้อเขียน' : 'ผลสแกน'}{e.actorName ? ` · ${e.actorName}` : ''}</span>
              <span className="block">{e.text}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
