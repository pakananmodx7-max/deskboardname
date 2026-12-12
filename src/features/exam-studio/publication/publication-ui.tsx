import { AlertTriangle, BellRing, CheckCircle2, Lock } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { problemText } from '@/features/exam-studio/gradebook/model'
import { formatCents } from '@/features/exam-studio/written-scores/model'
import { Pill } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import type { DeliverResult, PublishResult } from '@/services/exam-publication-service'
import {
  STATE_LABEL, STATE_TONE, fullName, isLive, isRepublish, publishable, reasonText, scoreText, when,
  type PubDetail, type PubRoom, type PubStudent,
} from './model'

/** one room: destination column, who may publish it, and its counts */
export function PubRoomCard({ room, readOnly, onChooseReady }: { room: PubRoom; readOnly: boolean; onChooseReady: () => void }) {
  const blocked = !room.isTeacher || room.problems.length > 0
  const left = room.students - room.published
  return (
    <li className={cn('rounded-2xl border bg-card p-4 shadow-soft', blocked ? 'border-warning/50' : 'border-border')} data-testid="pub-room" data-room={room.classroomId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold leading-snug">{room.name}</p>
          <p className="text-xs text-muted-foreground">{room.students} คน · ช่องคะแนน {room.columnLabel ?? 'ยังไม่ได้เลือก'}</p>
        </div>
        {room.students > 0 && room.published >= room.students
          ? <Pill tone="secondary">เผยแพร่ครบ</Pill>
          : room.published > 0 ? <Pill tone="blue">เผยแพร่แล้ว {room.published} คน</Pill> : <Pill tone="muted">ยังไม่เผยแพร่</Pill>}
      </div>
      {blocked && (
        <ul className="mt-2 space-y-1 text-sm text-destructive" data-testid="pub-room-problems">
          {!room.isTeacher && <li className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />คุณไม่ใช่ครูประจำห้องนี้ จึงเผยแพร่คะแนนของห้องนี้ไม่ได้</li>}
          {room.problems.filter((p) => p !== 'not_room_teacher').map((p) => <li key={p} className="flex items-start gap-1.5"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{problemText(p)}</li>)}
        </ul>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs" data-testid="pub-room-counts">
        <Pill tone="blue">พร้อมเผยแพร่ {room.ready}</Pill>
        <Pill tone="secondary">เผยแพร่แล้ว {room.published}</Pill>
        {room.pending > 0 && <Pill tone="muted">รอตรวจ/รอบันทึก {room.pending}</Pill>}
        {room.incomplete > 0 && <Pill tone="muted">ยังไม่ครบ {room.incomplete}</Pill>}
        {room.exception > 0 && <Pill tone="warning">มีปัญหา {room.exception}</Pill>}
        {left > 0 && room.published > 0 && <span className="text-muted-foreground">ยังไม่ได้รับคะแนน {left} คน</span>}
      </div>
      {!readOnly && !blocked && room.ready > 0 && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onChooseReady} data-testid="pub-room-choose">เลือกทุกคนที่พร้อมในห้องนี้</Button>
      )}
    </li>
  )
}

export function PubStatePill({ s }: { s: PubStudent }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Pill tone={STATE_TONE[s.state]}>{STATE_LABEL[s.state]}</Pill>
      {isRepublish(s) && <Pill tone="warning">คะแนนเปลี่ยน</Pill>}
    </span>
  )
}

const Published = ({ s }: { s: PubStudent }) => (s.publishedVersion === null
  ? <span className="text-muted-foreground">ยังไม่เผยแพร่</span>
  : <>{scoreText(s.published)}<span className="block text-xs font-normal text-muted-foreground">ฉบับที่ {s.publishedVersion} · {when(s.publishedAt)}</span></>)

const Note = ({ s }: { s: PubStudent }) => {
  const t = reasonText(s.reason)
  return t ? <span className={cn(s.state === 'EXCEPTION' ? 'text-destructive' : 'text-muted-foreground')} data-testid="pub-reason">{t}</span> : null
}

interface RowProps {
  rows: PubStudent[]; detail: PubDetail; chosen: ReadonlySet<string>; readOnly: boolean
  canTouch: (s: PubStudent) => boolean; onChoose: (id: string, on: boolean) => void
}
const choosable = (s: PubStudent) => publishable(s) || isLive(s)

export function PubTable({ rows, detail, chosen, readOnly, canTouch, onChoose }: RowProps) {
  const pickable = rows.filter((s) => publishable(s) && canTouch(s))
  const all = pickable.length > 0 && pickable.every((s) => chosen.has(s.studentId))
  return (
    <div className="max-h-[70vh] overflow-auto rounded-2xl border border-border bg-card shadow-soft" data-testid="pub-table">
      <table className="w-full min-w-[62rem] text-sm">
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2">
              <input type="checkbox" className="size-4 accent-primary" checked={all} disabled={readOnly || pickable.length === 0} aria-label="เลือกทุกคนที่พร้อมเผยแพร่ในรายการที่แสดง"
                onChange={(e) => pickable.forEach((s) => onChoose(s.studentId, e.target.checked))} data-testid="pub-choose-all" />
            </th>
            <th className="whitespace-nowrap px-3 py-2 font-medium">เลขที่</th>
            <th className="px-3 py-2 font-medium">รหัส</th>
            <th className="px-3 py-2 font-medium">ชื่อ-นามสกุล</th>
            <th className="px-3 py-2 font-medium">ห้อง → ช่องคะแนน</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-medium">ปรนัย + อัตนัย</th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-medium">คะแนนที่จะเผยแพร่<span className="block font-normal">เต็ม {formatCents(detail.maxScore)}</span></th>
            <th className="whitespace-nowrap px-3 py-2 text-right font-medium">นักเรียนเห็นตอนนี้</th>
            <th className="px-3 py-2 font-medium">สถานะ</th>
            <th className="px-3 py-2 font-medium">หมายเหตุ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.studentId} className="border-t border-border align-top" data-testid="pub-row" data-state={s.state} data-student={s.studentId}>
              <td className="px-3 py-2">
                <input type="checkbox" className="size-4 accent-primary" checked={chosen.has(s.studentId)} disabled={readOnly || !choosable(s) || !canTouch(s)}
                  aria-label={`เลือก ${fullName(s)}`} onChange={(e) => onChoose(s.studentId, e.target.checked)} data-testid="pub-choose" />
              </td>
              <td className="px-3 py-2 tabular-nums">{s.number ?? '–'}</td>
              <td className="px-3 py-2 tabular-nums text-muted-foreground">{s.studentCode ?? '–'}</td>
              <td className="px-3 py-2 font-medium">{fullName(s)}{!s.hasAccount && <span className="block text-xs font-normal text-muted-foreground">ยังไม่มีบัญชีนักเรียน (ไม่ได้รับแจ้งเตือน)</span>}</td>
              <td className="px-3 py-2 text-muted-foreground">{s.classroomName || '–'}<span className="block text-xs">→ {s.columnLabel ?? 'ยังไม่ได้เลือกช่อง'}</span></td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted-foreground">{s.total === null ? '–' : `${scoreText(s.objective)} + ${scoreText(s.written)}`}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums" data-testid="pub-total">{scoreText(s.total)}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums" data-testid="pub-live"><Published s={s} /></td>
              <td className="px-3 py-2"><PubStatePill s={s} /></td>
              <td className="px-3 py-2 text-xs"><Note s={s} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function PubCards({ rows, detail, chosen, readOnly, canTouch, onChoose }: RowProps) {
  return (
    <ul className="space-y-2" data-testid="pub-cards">
      {rows.map((s) => (
        <li key={s.studentId} className="rounded-2xl border border-border bg-card p-3 shadow-soft" data-testid="pub-row" data-state={s.state} data-student={s.studentId}>
          <div className="flex items-start gap-3">
            <input type="checkbox" className="mt-1 size-5 shrink-0 accent-primary" checked={chosen.has(s.studentId)} disabled={readOnly || !choosable(s) || !canTouch(s)}
              aria-label={`เลือก ${fullName(s)}`} onChange={(e) => onChoose(s.studentId, e.target.checked)} data-testid="pub-choose" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block font-medium leading-snug">{s.number ?? '–'}. {fullName(s)}</span>
                  <span className="block text-xs text-muted-foreground">{s.studentCode ?? ''} · {s.classroomName} → {s.columnLabel ?? 'ยังไม่ได้เลือกช่อง'}</span>
                </span>
                <PubStatePill s={s} />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
                <span><span className="block text-xs text-muted-foreground">จะเผยแพร่ (เต็ม {formatCents(detail.maxScore)})</span><span className="font-semibold tabular-nums" data-testid="pub-total">{scoreText(s.total)}</span></span>
                <span><span className="block text-xs text-muted-foreground">นักเรียนเห็นตอนนี้</span><span className="tabular-nums" data-testid="pub-live"><Published s={s} /></span></span>
              </div>
              <p className="mt-1 text-xs"><Note s={s} />{!s.hasAccount && <span className="block text-muted-foreground">ยังไม่มีบัญชีนักเรียน (ไม่ได้รับแจ้งเตือน)</span>}</p>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** what the last publication did */
export function PubResultPanel({ result, delivered }: { result: PublishResult; delivered: DeliverResult | null }) {
  return (
    <section className="rounded-2xl border border-primary/40 bg-card p-4 shadow-soft" data-testid="pub-result" aria-live="polite">
      <h2 className="flex items-center gap-2 font-semibold"><CheckCircle2 className="size-5 text-primary" />เผยแพร่ฉบับที่ {result.version} แล้ว{result.replayed ? ' (คำขอนี้ถูกดำเนินการไปแล้ว ไม่ได้เผยแพร่ซ้ำ)' : ''}</h2>
      <p className="mt-1 text-sm" data-testid="pub-result-counts">
        เผยแพร่ใหม่ {result.published} คน · เผยแพร่เวอร์ชันใหม่ {result.republished} คน{result.partial ? ` · เผยแพร่บางส่วน (ยังไม่ได้รับคะแนน ${result.leftOut} คน)` : ''}
      </p>
      <p className="mt-1 text-sm text-muted-foreground" data-testid="pub-result-notices">
        การแจ้งเตือน: จัดคิว {result.notices} คน{result.noAccount ? ` · ไม่มีบัญชีนักเรียน ${result.noAccount} คน (ไม่ได้รับแจ้งเตือน)` : ''}
        {delivered ? ` · ส่งแล้ว ${delivered.sent} · ไม่สำเร็จ ${delivered.failed}${delivered.remaining ? ` · ยังค้าง ${delivered.remaining}` : ''}` : ''}
      </p>
    </section>
  )
}

/** queued notices of this exam, with the retry */
export function NoticesCard({ notices, readOnly, busy, onDeliver }: { notices: PubDetail['notices']; readOnly: boolean; busy: boolean; onDeliver: () => void }) {
  const waiting = notices.pending + notices.failed
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="pub-notices">
      <h2 className="flex items-center gap-2 font-semibold"><BellRing className="size-5 text-primary" />การแจ้งเตือนนักเรียน</h2>
      <p className="mt-1 text-sm" data-testid="pub-notice-counts">ส่งแล้ว {notices.sent} · รอส่ง {notices.pending} · ส่งไม่สำเร็จ {notices.failed} · ยกเลิก (ถอนคะแนนแล้ว) {notices.cancelled}</p>
      <p className="mt-1 text-xs text-muted-foreground">ข้อความแจ้งเตือนไม่มีคะแนนและไม่มีข้อมูลของนักเรียนคนอื่น นักเรียนต้องเข้าระบบเพื่อดูคะแนนของตนเอง ส่งซ้ำไม่ได้ (คนละ 1 ครั้งต่อการเผยแพร่)</p>
      {!readOnly && waiting > 0 && (
        <Button variant="outline" size="sm" className="mt-2" onClick={onDeliver} disabled={busy} data-testid="pub-deliver">ส่งการแจ้งเตือนที่ค้างอยู่ ({waiting})</Button>
      )}
    </section>
  )
}

export function PrivacyNote() {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm" data-testid="pub-private">
      <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
      การตรวจข้อสอบ การยืนยันคะแนน และการบันทึกลงสมุดคะแนน ยังไม่ใช่การเผยแพร่ นักเรียนจะเห็นคะแนนสอบเฉพาะคนที่ครูกดยืนยันเผยแพร่ในหน้านี้เท่านั้น
      และเห็นเฉพาะคะแนนของตนเอง คะแนนที่เผยแพร่เป็นสำเนา ถ้าแก้คะแนนภายหลัง นักเรียนยังเห็นฉบับเดิมจนกว่าครูจะเผยแพร่ฉบับใหม่ ไม่เปลี่ยนคะแนนสะสมเดิมของนักเรียน
    </p>
  )
}
