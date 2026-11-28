import { Bot, Check, CopyPlus, FileInput, FilePlus2, FileText, History, Search, Sparkles, Undo2, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { pathLabel, type DocumentCategory, type DocumentRevision, type DocumentTemplate, type SmartDocument } from '../core/index.ts'
import type { ChangeSetReview } from '../api/document-api.ts'
import { commandLabel, statusLabel } from './studio-labels.ts'

// ── Library (left) ───────────────────────────────────────────────────

export function LibraryPanel({
  categories,
  templates,
  documents,
  selectedId,
  onSelect,
  onCreate,
  onImport,
}: {
  categories: DocumentCategory[]
  templates: DocumentTemplate[]
  documents: SmartDocument[]
  selectedId: string | null
  onSelect: (doc: SmartDocument) => void
  onCreate: (template: DocumentTemplate) => void
  onImport: () => void
}) {
  const [tab, setTab] = useState<'documents' | 'templates'>('documents')
  const [category, setCategory] = useState<string>('all')
  const [query, setQuery] = useState('')
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.key, c.name])), [categories])
  const q = query.trim().toLowerCase()
  const shownTemplates = templates.filter((t) => (category === 'all' || t.categoryKey === category) && (!q || t.name.toLowerCase().includes(q)))
  const shownDocuments = documents.filter((d) => (category === 'all' || d.categoryKey === category) && (!q || d.title.toLowerCase().includes(q)))

  return (
    <section aria-label="คลังแบบฟอร์มและเอกสาร" className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">คลังเอกสาร</h2>
        <Button type="button" variant="outline" size="sm" onClick={onImport}>
          <FileInput />
          นำเข้าต้นฉบับ
        </Button>
      </div>
      <div role="tablist" aria-label="ประเภทรายการ" className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1">
        {(
          [
            ['documents', `เอกสารของฉัน (${documents.length})`],
            ['templates', `คลังแบบฟอร์ม (${templates.length})`],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={cn('rounded-full px-2 py-1.5 text-xs font-medium transition-colors', tab === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            {label}
          </button>
        ))}
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหา" aria-label="ค้นหาเอกสารหรือแบบฟอร์ม" className="pl-9" />
      </div>
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="หมวดเอกสาร">
        {[{ key: 'all', name: 'ทั้งหมด' }, ...categories].map((c) => (
          <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)}
            className={cn('shrink-0 rounded-full border px-2.5 py-1 text-xs', category === c.key ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto">
        {tab === 'documents' &&
          (shownDocuments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">ยังไม่มีเอกสาร — เลือก “คลังแบบฟอร์ม” เพื่อสร้างฉบับร่าง</p>
          ) : (
            shownDocuments.map((d) => (
              <button key={d.id} type="button" onClick={() => onSelect(d)} aria-current={selectedId === d.id || undefined}
                className={cn('flex w-full items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors', selectedId === d.id ? 'border-primary bg-primary/5' : 'border-border bg-card hover:bg-accent')}>
                <FileText className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <StatusBadge status={d.status} />
                    {categoryName.get(d.categoryKey)}
                    {d.academicYear && <span>· ปี {d.academicYear}</span>}
                  </span>
                </span>
              </button>
            ))
          ))}
        {tab === 'templates' &&
          shownTemplates.map((t) => (
            <div key={t.id} className="rounded-xl border border-border bg-card px-3 py-2.5">
              <p className="text-sm font-medium">{t.name}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {categoryName.get(t.categoryKey)} · {t.visibility === 'system' ? 'แบบฟอร์มระบบ' : t.visibility === 'shared' ? 'ใช้ร่วมกัน' : 'ส่วนตัว'}
              </p>
              {t.description && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>}
              <Button type="button" size="sm" className="mt-2" onClick={() => onCreate(t)}>
                <FilePlus2 />
                สร้างฉบับร่าง
              </Button>
            </div>
          ))}
      </div>
    </section>
  )
}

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
    <section aria-label="Hermes ผู้ช่วยอัจฉริยะ" className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
          <Bot className="size-5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">Hermes ผู้ช่วยอัจฉริยะ</h2>
          <p className="text-xs text-muted-foreground">ยังไม่เชื่อมต่อในหน้านี้ — ข้อเสนอจาก Hermes จะมาแสดงที่นี่ให้คุณอนุมัติ</p>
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
              <Badge variant={review.changeSet.actorType === 'agent' ? 'default' : 'secondary'}>{review.changeSet.actorType === 'agent' ? 'Hermes' : 'ผู้ใช้'}</Badge>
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
                {r.actorType === 'agent' ? 'Hermes' : r.actorType === 'system' ? 'ระบบ' : r.changeSetId ? 'ผู้ใช้ (ยอมรับข้อเสนอ)' : 'ผู้ใช้'} · {new Date(r.createdAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}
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
