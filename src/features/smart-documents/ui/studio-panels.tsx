import { Bot, CopyPlus, History, Sparkles, Undo2 } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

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

/**
 * Proposals wait in the chat. While they do, the page and the form show what the document WOULD be
 * (marked, read-only, not saved); this bar says so, switches to the stored document and back, and
 * opens the chat — where accepting and rejecting happen.
 */
export function ProposalsWaiting({ count, previewing, canPreview, autoScroll, onAutoScroll, onMode, onOpen }: {
  count: number; previewing: boolean; canPreview: boolean; autoScroll: boolean
  onAutoScroll: (on: boolean) => void; onMode: (original: boolean) => void; onOpen: () => void
}) {
  if (count === 0) return null
  return (
    <div role="status" className={cn('flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-sm', previewing ? 'border-yellow-400/70 bg-yellow-100/60 dark:bg-yellow-500/10' : 'border-primary/30 bg-primary/5')} data-testid="proposals-waiting">
      <Bot className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {previewing
          ? <><strong>ตัวอย่างข้อเสนอของเมนเนม — ยังไม่บันทึก</strong> · ส่วนที่ไฮไลต์คือสิ่งที่จะเพิ่มหรือแก้ไข ({count} รายการ)</>
          : <>เมนเนมเสนอแก้ไขเอกสารนี้ {count} รายการ รอคุณตรวจ{canPreview ? ' — กำลังดูเอกสารเดิม' : ''}</>}
      </span>
      {canPreview && (
        <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => onMode(previewing)} data-testid="proposal-preview-toggle">
          {previewing ? 'ดูเอกสารเดิม' : 'ดูตัวอย่างข้อเสนอ'}
        </Button>
      )}
      <Button type="button" size="sm" className="h-7" onClick={onOpen}>เปิดแชตเพื่อยอมรับหรือปฏิเสธ</Button>
      {previewing && (
        <label className="flex w-full cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
          <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={autoScroll} onChange={(e) => onAutoScroll(e.target.checked)} />
          เลื่อนไปยังส่วนที่เปลี่ยนให้อัตโนมัติ
        </label>
      )}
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
