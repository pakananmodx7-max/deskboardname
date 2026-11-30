import { Bot, Check, CopyPlus, History, Sparkles, Undo2, X } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { pathLabel, type DocumentRevision, type SmartDocument } from '../core/index.ts'
import type { ChangeSetReview } from '../api/document-api.ts'
import { commandLabel, statusLabel } from './studio-labels.ts'

export function StatusBadge({ status }: { status: SmartDocument['status'] }) {
  return <Badge variant={status === 'draft' ? 'warning' : status === 'final' ? 'success' : 'outline'}>{statusLabel(status)}</Badge>
}

// ── Hermes (center) ──────────────────────────────────────────────────

export function HermesPanel({
  document,
  reviews,
  busy,
  onAccept,
  onReject,
  onShiftYear,
  onReuse,
}: {
  document: SmartDocument | null
  reviews: ChangeSetReview[]
  busy: boolean
  onAccept: (review: ChangeSetReview) => void
  onReject: (review: ChangeSetReview) => void
  onShiftYear: (delta: number) => void
  onReuse: () => void
}) {
  const pending = reviews.filter((r) => r.changeSet.status === 'pending')
  const isDraft = document?.status === 'draft'
  return (
    <section aria-label="เมนเนม ผู้ช่วยอัจฉริยะ" className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
          <Bot className="size-5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">เมนเนม ผู้ช่วยอัจฉริยะ</h2>
          <p className="text-xs text-muted-foreground">ข้อเสนอของเมนเนมจะมาแสดงที่นี่ให้คุณดูก่อน/หลังและยอมรับเอง — เรียกเมนเนมได้จากปุ่มลอยที่มุมจอ</p>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          คำสั่งด่วน (ทำงานทันที ไม่ใช้ AI)
        </p>
        {!document && <p className="mt-2 text-xs text-muted-foreground">เลือกเอกสารจากคลังทางซ้ายก่อน</p>}
        {document && (
          <div className="mt-2 flex flex-wrap gap-2">
            {document.status !== 'draft' && (
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onReuse}>
                <CopyPlus />
                ใช้เป็นต้นแบบปีถัดไป
              </Button>
            )}
            {isDraft && (
              <>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onShiftYear(1)}>
                  เลื่อนปี/วันที่ +1 ปี
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onShiftYear(-1)}>
                  −1 ปี
                </Button>
              </>
            )}
          </div>
        )}
        <p className="mt-2 text-[11px] text-muted-foreground">เปลี่ยนเฉพาะช่องที่แบบฟอร์มกำหนดว่าเป็นปีหรือวันที่ ข้อความอื่นไม่ถูกแตะ</p>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        <h3 className="text-xs font-semibold text-muted-foreground">ข้อเสนอการแก้ไขที่รออนุมัติ ({pending.length})</h3>
        {pending.length === 0 && <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">ยังไม่มีข้อเสนอ</p>}
        {pending.map((review) => (
          <article key={review.changeSet.id} className="rounded-xl border border-primary/30 bg-primary/5 p-3">
            <div className="flex items-center gap-2">
              <Badge variant={review.changeSet.actorType === 'agent' ? 'default' : 'secondary'}>{review.changeSet.actorType === 'agent' ? 'เมนเนม' : 'ผู้ใช้'}</Badge>
              {review.stale && <Badge variant="warning">เอกสารเปลี่ยนไปแล้ว</Badge>}
            </div>
            <p className="mt-1.5 text-sm">{review.changeSet.summary || 'ข้อเสนอการแก้ไข'}</p>
            {review.error ? (
              <p className="mt-1 text-xs text-destructive">ใช้กับฉบับปัจจุบันไม่ได้: {review.error}</p>
            ) : (
              <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                {review.changes.slice(0, 6).map((c, i) => (
                  <li key={i} className="truncate">
                    {c.kind === 'added' ? '＋' : c.kind === 'removed' ? '−' : '～'} {pathLabel(c.path)}
                    {c.after !== undefined && typeof c.after !== 'object' ? `: ${String(c.after)}` : ''}
                  </li>
                ))}
                {review.changes.length > 6 && <li>และอีก {review.changes.length - 6} จุด</li>}
              </ul>
            )}
            {isDraft && (
              <div className="mt-2 flex gap-2">
                <Button type="button" size="sm" disabled={busy || !!review.error} onClick={() => onAccept(review)}>
                  <Check />
                  ยอมรับ
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onReject(review)}>
                  <X />
                  ปฏิเสธ
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
    </section>
  )
}

// ── History ──────────────────────────────────────────────────────────

export function HistoryPanel({
  revisions,
  headSeq,
  canRestore,
  busy,
  onRestore,
}: {
  revisions: DocumentRevision[]
  headSeq: number
  canRestore: boolean
  busy: boolean
  onRestore: (seq: number) => void
}) {
  return (
    <section aria-label="ประวัติเอกสาร" className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <History className="size-4 text-primary" aria-hidden="true" />
        ประวัติเอกสาร ({revisions.length} ฉบับ)
      </h3>
      <ol className="space-y-1.5">
        {revisions.map((r) => (
          <li key={r.id} className="flex items-start justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm">
                <span className="font-semibold tabular-nums">#{r.seq}</span> {commandLabel(r.command)}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {r.actorType === 'agent' ? 'เมนเนม' : r.actorType === 'system' ? 'ระบบ' : r.changeSetId ? 'ผู้ใช้ (ยอมรับข้อเสนอ)' : 'ผู้ใช้'} · {new Date(r.createdAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}
              </p>
            </div>
            {canRestore && r.seq !== headSeq && (
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => onRestore(r.seq)}>
                <Undo2 />
                กู้คืน
              </Button>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
