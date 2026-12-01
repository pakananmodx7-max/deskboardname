import { Bot, CopyPlus, History, Sparkles, Undo2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import type { DocumentRevision, SmartDocument } from '../core/index.ts'
import { commandLabel, statusLabel } from './studio-labels.ts'

export function StatusBadge({ status }: { status: SmartDocument['status'] }) {
  return <Badge variant={status === 'draft' ? 'warning' : status === 'final' ? 'success' : 'outline'}>{statusLabel(status)}</Badge>
}

// ── Quick commands (program logic, no AI) ────────────────────────────

/**
 * Year shift and "use as next year's template": instant commands of the Studio itself. Everything
 * that involves เมนเนม — asking, proposals, accepting them — lives in the chat panel only.
 */
export function QuickActions({ document, busy, onShiftYear, onReuse }: { document: SmartDocument; busy: boolean; onShiftYear: (delta: number) => void; onReuse: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-2.5 py-1.5" data-testid="quick-actions">
      <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground" title="เปลี่ยนเฉพาะช่องที่แบบฟอร์มกำหนดว่าเป็นปีหรือวันที่ ข้อความอื่นไม่ถูกแตะ">
        <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
        คำสั่งด่วน
      </span>
      {document.status === 'draft' ? (
        <>
          <Button type="button" size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => onShiftYear(1)}>เลื่อนปี/วันที่ +1 ปี</Button>
          <Button type="button" size="sm" variant="ghost" className="h-7" disabled={busy} onClick={() => onShiftYear(-1)}>−1 ปี</Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="outline" className="h-7" disabled={busy} onClick={onReuse}>
          <CopyPlus />
          ใช้เป็นต้นแบบปีถัดไป
        </Button>
      )}
    </div>
  )
}

/** Proposals wait in the chat; the Studio only says so and opens it. */
export function ProposalsWaiting({ count, onOpen }: { count: number; onOpen: () => void }) {
  if (count === 0) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm" data-testid="proposals-waiting">
      <Bot className="size-4 text-primary" aria-hidden="true" />
      <span>เมนเนมเสนอแก้ไขเอกสารนี้ {count} รายการ รอคุณตรวจ</span>
      <Button type="button" size="sm" className="ml-auto h-7" onClick={onOpen}>เปิดแชตเพื่อดูและยอมรับ</Button>
    </div>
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
