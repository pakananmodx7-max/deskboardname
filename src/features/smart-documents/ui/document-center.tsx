import { CheckCircle2, Clock3, FileInput, FilePlus2, FileText, HelpCircle, Search, ShieldCheck, ShieldQuestion, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import type { DocumentCategory, DocumentTemplate, SmartDocument, TemplateVersion } from '../core/index.ts'
import { STATUS_LABELS, type VerificationStatus } from '../fidelity/capabilities.ts'
import { statusLabel } from './studio-labels.ts'

/**
 * Document Center of the Studio: start a document, browse the template
 * library with its verification status, import a form, and find what you
 * worked on. One place for every document type — nothing here knows what
 * an order or a lesson plan is.
 */

export interface TemplateEntry {
  template: DocumentTemplate
  version: TemplateVersion | null
  /** Fidelity Verification Status of the latest version */
  verification: VerificationStatus
}

const VERIFICATION_TONE: Record<VerificationStatus, string> = {
  verified: 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/30',
  partially_verified: 'text-sky-700 bg-sky-50 border-sky-200 dark:bg-sky-950/30',
  limited_support: 'text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/30',
  unverified: 'text-muted-foreground bg-muted border-border',
}
const VERIFICATION_ICON: Record<VerificationStatus, typeof ShieldCheck> = {
  verified: ShieldCheck, partially_verified: ShieldQuestion, limited_support: HelpCircle, unverified: ShieldQuestion,
}

export function VerificationBadge({ status, className }: { status: VerificationStatus; className?: string }) {
  const Icon = VERIFICATION_ICON[status]
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium', VERIFICATION_TONE[status], className)} title="สถานะการตรวจสอบแม่แบบกับไฟล์จริง">
      <Icon className="size-3" aria-hidden="true" />
      {STATUS_LABELS[status]}
    </span>
  )
}

type Tab = 'recent' | 'drafts' | 'mine' | 'templates'

const TABS: [Tab, string][] = [
  ['recent', 'ล่าสุด'],
  ['drafts', 'ฉบับร่าง'],
  ['mine', 'เอกสารของฉัน'],
  ['templates', 'คลังแม่แบบ'],
]

const relative = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return 'วันนี้'
  if (days === 1) return 'เมื่อวาน'
  if (days < 30) return `${days} วันก่อน`
  return new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })
}

export function DocumentCenter({
  categories,
  templates,
  documents,
  starters,
  onOpen,
  onCreate,
  onInspect,
  importHref,
}: {
  categories: DocumentCategory[]
  templates: TemplateEntry[]
  documents: SmartDocument[]
  /** quick-start templates shown as big cards (the built-in document types) */
  starters: TemplateEntry[]
  onOpen: (document: SmartDocument) => void
  onCreate: (entry: TemplateEntry) => void
  /** opens the template's verification status and evidence */
  onInspect?: (entry: TemplateEntry) => void
  importHref: string
}) {
  const [tab, setTab] = useState<Tab>('recent')
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.key, c.name])), [categories])
  const q = query.trim().toLowerCase()

  const matches = (categoryKey: string, text: string) => (category === 'all' || categoryKey === category) && (!q || text.toLowerCase().includes(q))
  const shownDocuments = documents
    .filter((d) => matches(d.categoryKey, d.title))
    .filter((d) => (tab === 'drafts' ? d.status === 'draft' : true))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const shownTemplates = templates.filter((t) => matches(t.template.categoryKey, `${t.template.name} ${t.template.description}`))
  const list = tab === 'recent' ? shownDocuments.slice(0, 8) : shownDocuments

  return (
    <div className="space-y-5" data-testid="document-center">
      <section aria-label="สร้างเอกสารใหม่" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">สร้างเอกสารใหม่</h2>
          <Button asChild variant="outline" size="sm">
            <Link to={importHref}><FileInput />นำเข้าแบบฟอร์ม</Link>
          </Button>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {starters.map((entry) => (
            <li key={entry.template.id}>
              <button
                type="button" onClick={() => onCreate(entry)} disabled={!entry.version}
                className="flex h-full w-full flex-col gap-1.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-60"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <FilePlus2 className="size-4 text-primary" aria-hidden="true" />
                  {entry.template.name}
                </span>
                <span className="line-clamp-2 text-xs text-muted-foreground">{entry.template.description}</span>
                <VerificationBadge status={entry.verification} className="mt-auto self-start" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="เอกสารและแม่แบบ" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="มุมมอง" className="flex rounded-full bg-muted p-1">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                className={cn('rounded-full px-3 py-1.5 text-xs font-medium transition-colors', tab === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {label}
              </button>
            ))}
          </div>
          <div className="relative min-w-[12rem] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาเอกสารหรือแม่แบบ" aria-label="ค้นหา" className="pl-9" />
          </div>
          <NativeSelect aria-label="ประเภทเอกสาร" value={category} onChange={(e) => setCategory(e.target.value)} className="w-auto">
            <option value="all">ทุกประเภท</option>
            {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </NativeSelect>
        </div>

        {tab === 'templates' ? (
          <ul className="grid gap-2 md:grid-cols-2" data-testid="template-list">
            {shownTemplates.length === 0 && <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">ไม่พบแม่แบบ</li>}
            {shownTemplates.map((entry) => (
              <li key={entry.template.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{entry.template.name}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{entry.template.description}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{categoryName.get(entry.template.categoryKey) ?? entry.template.categoryKey}</Badge>
                    <VerificationBadge status={entry.verification} />
                  </p>
                </div>
                <span className="flex shrink-0 flex-col gap-1.5">
                  <Button type="button" size="sm" variant="outline" disabled={!entry.version} onClick={() => onCreate(entry)}>ใช้แม่แบบนี้</Button>
                  {onInspect && entry.version && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => onInspect(entry)}>สถานะการตรวจสอบ</Button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border" data-testid="document-list">
            {list.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">{tab === 'drafts' ? 'ยังไม่มีฉบับร่าง' : 'ยังไม่มีเอกสาร — เริ่มจากการสร้างเอกสารใหม่ด้านบน'}</li>}
            {list.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => onOpen(d)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{d.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{categoryName.get(d.categoryKey) ?? d.categoryKey} · แก้ไข{relative(d.updatedAt)}</span>
                  </span>
                  <Badge variant={d.status === 'draft' ? 'secondary' : d.status === 'final' ? 'default' : 'outline'}>{statusLabel(d.status)}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        แม่แบบที่นำเข้าใหม่จะเริ่มที่สถานะ “{STATUS_LABELS.unverified}” และเลื่อนขึ้นเมื่อทดสอบกับไฟล์จริงและผู้ใช้ยืนยันผลลัพธ์แล้ว
        <Clock3 className="sr-only" aria-hidden="true" />
        <CheckCircle2 className="sr-only" aria-hidden="true" />
      </p>
    </div>
  )
}
