import { FileInput, FilePlus2, FileText, HelpCircle, Search, ShieldCheck, ShieldQuestion, Sparkles, Trash2 } from 'lucide-react'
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
  /** the original file this template was imported from (kept unchanged; every new document is a copy) */
  source?: { fileName: string; importedAt: string; format?: string; /** fields that can be edited in a document made from it */ fields?: number; /** the fields were made automatically from every paragraph */ auto?: boolean }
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

/** The four ways in. Nothing else is offered on the start page. */
type View = 'new' | 'source' | 'templates' | 'mine'
type Filter = 'recent' | 'drafts' | 'all'

const FILTERS: [Filter, string][] = [
  ['recent', 'ล่าสุด'],
  ['drafts', 'ฉบับร่าง'],
  ['all', 'ทั้งหมด'],
]

const CHOICE = 'flex h-full w-full flex-col gap-1 rounded-2xl border p-4 text-left transition-colors hover:border-primary/50 hover:bg-primary/5'

function Choice({ icon: Icon, title, hint, active, testId, onClick, href }: { icon: typeof FileText; title: string; hint: string; active?: boolean; testId: string; onClick?: () => void; href?: string }) {
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        {title}
      </span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </>
  )
  const tone = active ? 'border-primary bg-primary/5' : 'border-border bg-card'
  return href ? (
    <Link to={href} className={cn(CHOICE, tone)} data-testid={testId}>{body}</Link>
  ) : (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn(CHOICE, tone)} data-testid={testId}>{body}</button>
  )
}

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
  initialView,
  onSmart,
  onRemap,
  busy,
  schoolTemplates,
  onInstall,
  inMenu,
  simple,
  onExport,
  onDelete,
  canDelete,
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
  /** open on this choice (e.g. after an import: the list of imported originals) */
  initialView?: View
  /** read a stored Word original again into a structured document (nothing is uploaded) */
  onSmart?: (entry: TemplateEntry) => void
  /** make every paragraph of a stored Word original editable (a new template from the same stored file) */
  onRemap?: (entry: TemplateEntry) => void
  busy?: boolean
  /**
   * the school's own templates (001 …) — when given, they are the only choices of "สร้างเอกสารใหม่";
   * one that is not installed yet asks for its original Word file
   */
  schoolTemplates?: { id: string; name: string; description: string; entry: TemplateEntry | null }[]
  onInstall?: (id: string) => void
  /** which templates the "ใช้แม่แบบ" menu offers (default: all) */
  inMenu?: (entry: TemplateEntry) => boolean
  /**
   * the simple start page: only "สร้างเอกสารใหม่" (the school's templates) and "เอกสารของฉัน".
   * The imported originals and the template library still exist (and open by link) — they are just not main menus.
   */
  simple?: boolean
  /** export a saved document again from its latest data, without opening it */
  onExport?: (document: SmartDocument, format: 'docx' | 'pdf') => void
  /** เอกสารของฉัน → delete a draft (the server allows only the owner, and only drafts) */
  onDelete?: (document: SmartDocument) => void
  /** whether the row offers delete (drafts the user owns) */
  canDelete?: (document: SmartDocument) => boolean
}) {
  const [view, setView] = useState<View>(initialView ?? 'new')
  const [filter, setFilter] = useState<Filter>('recent')
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const categoryName = useMemo(() => new Map(categories.map((c) => [c.key, c.name])), [categories])
  const q = query.trim().toLowerCase()

  const matches = (categoryKey: string, text: string) => (category === 'all' || categoryKey === category) && (!q || text.toLowerCase().includes(q))
  const shownDocuments = documents
    .filter((d) => matches(d.categoryKey, d.title))
    .filter((d) => (filter === 'drafts' ? d.status === 'draft' : true))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const found = templates.filter((t) => matches(t.template.categoryKey, `${t.template.name} ${t.template.description} ${t.source?.fileName ?? ''}`))
  const shownTemplates = inMenu ? found.filter(inMenu) : found
  // originals the teacher imported, newest first — found by template name or by the file's own name
  // (a school template is used from its card, not as a loose original)
  const shownSources = found.filter((t) => t.source && !t.version?.fieldSchema['x-template-id']).sort((a, b) => b.source!.importedAt.localeCompare(a.source!.importedAt))
  const importedOn = (iso: string) => new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })
  const list = filter === 'recent' ? shownDocuments.slice(0, 8) : shownDocuments

  const search = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-[12rem] flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาเอกสารหรือแม่แบบ" aria-label="ค้นหา" className="pl-9" />
      </div>
      <NativeSelect aria-label="ประเภทเอกสาร" value={category} onChange={(e) => setCategory(e.target.value)} className="w-auto">
        <option value="all">ทุกประเภท</option>
        {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
      </NativeSelect>
    </div>
  )

  return (
    <div className="space-y-5" data-testid="document-center">
      <section aria-label="เริ่มต้น" className="space-y-2">
        <h2 className="text-sm font-semibold">วันนี้จะทำเอกสารแบบไหน</h2>
        <ul className={cn('grid gap-2 sm:grid-cols-2', !simple && 'xl:grid-cols-4')} data-testid="studio-start">
          <li><Choice icon={FilePlus2} title="สร้างเอกสารใหม่" hint={simple ? 'เลือกแม่แบบของโรงเรียน แล้วเอกสารจะเปิดพร้อมข้อมูลเริ่มต้นทันที' : 'เลือกชนิดเอกสารแล้วเริ่มกรอก'} active={view === 'new'} testId="studio-start-new" onClick={() => setView('new')} /></li>
          {!simple && <li><Choice icon={FileInput} title="ใช้เอกสารต้นฉบับ" hint="ไฟล์ Word ของโรงเรียนที่นำเข้าไว้ ใช้ซ้ำได้ — ดูสถานะการตรวจสอบของแต่ละไฟล์" active={view === 'source'} testId="studio-start-source" onClick={() => setView('source')} /></li>}
          {!simple && <li><Choice icon={ShieldCheck} title="ใช้แม่แบบ" hint="คลังแม่แบบ พร้อมสถานะการตรวจสอบกับไฟล์จริง" active={view === 'templates'} testId="studio-start-template" onClick={() => setView('templates')} /></li>}
          <li><Choice icon={FileText} title="เอกสารของฉัน" hint={simple ? 'เอกสารที่สร้างไว้ทั้งหมด — วันที่สร้าง แก้ไขล่าสุด สถานะ เปิดแก้ต่อ และส่งออก Word / PDF ใหม่ได้' : 'ฉบับร่างและเอกสารที่ทำไว้ นำฉบับเก่ามาใช้ซ้ำได้'} active={view === 'mine'} testId="studio-start-mine" onClick={() => setView('mine')} /></li>
        </ul>
      </section>

      {view === 'new' && (
        <section aria-label="เลือกชนิดเอกสาร" className="space-y-2" data-testid="starter-list">
          <h2 className="text-sm font-semibold">เลือกชนิดเอกสาร</h2>
          {schoolTemplates && (
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="school-templates">
              {schoolTemplates.map((t) => (
                <li key={t.id}>
                  <div className="flex h-full flex-col gap-1.5 rounded-xl border border-border bg-card p-3" data-testid="school-template" data-installed={t.entry ? 'true' : 'false'}>
                    <span className="text-xs font-semibold tabular-nums text-muted-foreground">แม่แบบ {t.id}</span>
                    <span className="text-sm font-semibold text-foreground">{t.name}</span>
                    <span className="line-clamp-3 text-xs text-muted-foreground">{t.description}</span>
                    {t.entry
                      ? <Button type="button" size="sm" className="mt-auto self-start" disabled={busy || !t.entry.version} onClick={() => onCreate(t.entry!)} data-testid="school-template-use">สร้างเอกสาร</Button>
                      : <Button type="button" size="sm" variant="outline" className="mt-auto self-start" disabled={busy || !onInstall} onClick={() => onInstall?.(t.id)} data-testid="school-template-install">ติดตั้งจากไฟล์ต้นฉบับ (.docx)</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {!schoolTemplates && <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {starters.map((entry) => (
              <li key={entry.template.id}>
                <button
                  type="button" onClick={() => onCreate(entry)} disabled={!entry.version}
                  className="flex h-full w-full flex-col gap-1.5 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 disabled:opacity-60"
                >
                  <span className="text-sm font-semibold text-foreground">{entry.template.name}</span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{entry.template.description}</span>
                  <VerificationBadge status={entry.verification} className="mt-auto self-start" />
                </button>
              </li>
            ))}
          </ul>}
        </section>
      )}

      {view === 'source' && (
        <section aria-label="เอกสารต้นฉบับที่นำเข้าไว้" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">{search}</div>
            <Button asChild size="sm"><Link to={importHref} data-testid="studio-start-import"><FileInput />นำเข้าไฟล์ใหม่</Link></Button>
          </div>
          <ul className="grid gap-2 md:grid-cols-2" data-testid="source-list">
            {shownSources.length === 0 && (
              <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground md:col-span-2">
                {templates.some((t) => t.source) ? 'ไม่พบเอกสารต้นฉบับที่ตรงกับคำค้น' : 'ยังไม่มีเอกสารต้นฉบับที่นำเข้าไว้ — กด "นำเข้าไฟล์ใหม่" เลือกไฟล์ แล้วกดบันทึกในหน้านั้น ไฟล์จึงจะถูกเก็บไว้ใช้ซ้ำ'}
              </li>
            )}
            {shownSources.map((entry) => (
              <li key={entry.template.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{entry.template.name}</p>
                  <p className="truncate text-xs text-muted-foreground">ไฟล์: {entry.source!.fileName} · นำเข้าเมื่อ {importedOn(entry.source!.importedAt)}</p>
                  {/* what THIS file can do, from its own analysis — not one fixed label */}
                  <p className="mt-1.5 flex flex-wrap items-center gap-1.5" data-testid="source-capabilities">
                    <Badge variant="secondary">{categoryName.get(entry.template.categoryKey) ?? entry.template.categoryKey}</Badge>
                    {(entry.source!.fields ?? 0) > 0
                      ? <Badge variant="success">แก้ไขข้อความได้ {entry.source!.fields} ช่อง</Badge>
                      : <Badge variant="warning">ยังไม่มีช่องแก้ไข</Badge>}
                    <Badge variant="outline">{entry.verification === 'verified' || entry.verification === 'partially_verified' ? 'ตรวจสอบรูปแบบ Word แล้วบางส่วน' : 'ยังไม่ได้ตรวจสอบรูปแบบ Word'}</Badge>
                  </p>
                </div>
                <span className="flex shrink-0 flex-col gap-1.5">
                  <Button type="button" size="sm" disabled={!entry.version || busy} onClick={() => onCreate(entry)}>ใช้ต้นฉบับนี้</Button>
                  {/* fields marked by hand cover only part of the file: the same stored file can be read again in full */}
                  {onRemap && entry.source!.format === 'docx' && !entry.source!.auto && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onRemap(entry)} data-testid="source-remap">วิเคราะห์ใหม่ให้แก้ได้ทั้งฉบับ</Button>}
                  {onSmart && entry.source!.format === 'docx' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onSmart(entry)} data-testid="source-smart">แปลงเป็นเอกสารอัจฉริยะ</Button>}
                  {onInspect && entry.version && <Button type="button" size="sm" variant="ghost" onClick={() => onInspect(entry)}>สถานะการตรวจสอบ</Button>}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">ไฟล์ต้นฉบับถูกเก็บไว้ตามเดิม ไม่ถูกแก้ไข — ทุกครั้งที่ใช้ ระบบสร้างเอกสารฉบับใหม่จากสำเนา · รายการที่ขึ้นว่า “ยังไม่ได้ตรวจสอบกับไฟล์จริง” ยังไม่มีการยืนยันว่ารูปแบบที่ส่งออกตรงกับต้นฉบับ ควรเปิดไฟล์ Word ที่ส่งออกเทียบก่อนใช้งานจริง</p>
        </section>
      )}

      {view === 'templates' && (
        <section aria-label="คลังแม่แบบ" className="space-y-3">
          {search}
          <ul className="grid gap-2 md:grid-cols-2" data-testid="template-list">
            {shownTemplates.length === 0 && <li className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">ไม่พบแม่แบบ</li>}
            {shownTemplates.map((entry) => (
              <li key={entry.template.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{entry.template.name}</p>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{entry.template.description}</p>
                  {entry.source && <p className="truncate text-xs text-muted-foreground">ไฟล์ต้นฉบับ: {entry.source.fileName} · นำเข้าเมื่อ {importedOn(entry.source.importedAt)}</p>}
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
        </section>
      )}

      {view === 'mine' && (
        <section aria-label="เอกสารของฉัน" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="มุมมอง" className="flex rounded-full bg-muted p-1">
              {FILTERS.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
                  className={cn('rounded-full px-3 py-1.5 text-xs font-medium transition-colors', filter === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  {label}
                </button>
              ))}
            </div>
            <div className="min-w-[12rem] flex-1">{search}</div>
          </div>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border" data-testid="document-list">
            {list.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">{filter === 'drafts' ? 'ยังไม่มีฉบับร่าง' : 'ยังไม่มีเอกสาร — เริ่มจาก “สร้างเอกสารใหม่” ด้านบน'}</li>}
            {list.map((d) => (
              <li key={d.id} className="flex items-center gap-1 pr-2 hover:bg-muted/60" data-testid="document-row">
                <button type="button" onClick={() => onOpen(d)} className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{d.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {categoryName.get(d.categoryKey) ?? d.categoryKey}{simple ? ` · สร้าง ${new Date(d.createdAt).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}` : ''} · แก้ไข{relative(d.updatedAt)}
                    </span>
                  </span>
                  <Badge variant={d.status === 'draft' ? 'secondary' : d.status === 'final' ? 'default' : 'outline'}>{statusLabel(d.status)}</Badge>
                </button>
                {onExport && (
                  <span className="flex shrink-0 gap-1">
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => onExport(d, 'docx')} data-testid="row-export-docx">Word</Button>
                    <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busy} onClick={() => onExport(d, 'pdf')} data-testid="row-export-pdf">PDF</Button>
                  </span>
                )}
                {onDelete && (canDelete?.(d) ?? d.status === 'draft') && (
                  <Button type="button" size="sm" variant="ghost" className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" disabled={busy}
                    onClick={() => onDelete(d)} aria-label={`ลบ ${d.title}`} title="ลบฉบับร่าง" data-testid="row-delete">
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!simple && <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        แม่แบบที่นำเข้าใหม่จะเริ่มที่สถานะ “{STATUS_LABELS.unverified}” และเลื่อนขึ้นเมื่อทดสอบกับไฟล์จริงและผู้ใช้ยืนยันผลลัพธ์แล้ว
      </p>}
    </div>
  )
}
