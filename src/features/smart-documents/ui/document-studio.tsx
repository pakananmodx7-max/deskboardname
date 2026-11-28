import { ArrowLeft, ArrowLeftRight, CheckCircle2, Maximize2, Minimize2, Trash2, Users, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

import {
  DocumentCoreError,
  validateForSave,
  type DataSourceRecord,
  type DataSourceRegistry,
  type DocumentCategory,
  type DocumentCommand,
  type DocumentRevision,
  type DocumentTemplate,
  type NumeralStyle,
  type SmartDocument,
  type SourceFile,
  type ValidationIssue,
} from '../core/index.ts'
import type { ChangeSetReview, DocumentApi, LoadedDocument } from '../api/document-api.ts'
import { DocumentPreview } from './document-preview'
import { DynamicForm } from './dynamic-form'
import { clearStaffSelection, readStaffSelection } from '../directory/ui/selection'
import { ImportSourceDialog } from './import-source-dialog'
import { StaffPickerDialog } from './staff-picker-dialog'
import { HermesPanel, HistoryPanel, LibraryPanel, StatusBadge } from './studio-panels'

/**
 * Document Workspace (ระบบเอกสาร → Document Studio).
 * Desktop: library (left) · Hermes (center) · preview + editor (right),
 * with "swap" and "expand editor". Mobile: one pane at a time.
 * Every change goes through the Document API (same path Hermes will use).
 */

type Pane = 'library' | 'hermes' | 'document'
type DocTab = 'preview' | 'edit' | 'history'

export function DocumentStudio({ api, demo, registry }: { api: DocumentApi; demo: boolean; registry?: DataSourceRegistry }) {
  const { toast } = useToast()
  const [categories, setCategories] = useState<DocumentCategory[]>([])
  const [templates, setTemplates] = useState<DocumentTemplate[]>([])
  const [documents, setDocuments] = useState<SmartDocument[]>([])
  const [sourceFiles, setSourceFiles] = useState<SourceFile[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<LoadedDocument | null>(null)
  const [revisions, setRevisions] = useState<DocumentRevision[]>([])
  const [reviews, setReviews] = useState<ChangeSetReview[]>([])
  const [busy, setBusy] = useState(false)

  const [mobilePane, setMobilePane] = useState<Pane>('library')
  const [docTab, setDocTab] = useState<DocTab>('preview')
  const [swapped, setSwapped] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  // staff picker (Data Source Registry); a selection made in the directory pre-selects people
  const [picker, setPicker] = useState<{ apply: (people: DataSourceRecord[]) => void; initial: string[] } | null>(null)
  const pickPeople = registry?.get('staff')
    ? (apply: (people: DataSourceRecord[]) => void) => setPicker({ apply, initial: readStaffSelection() })
    : undefined

  const refreshLists = useCallback(async () => {
    const [c, t, d, f] = await Promise.all([api.listCategories(), api.listTemplates(), api.listDocuments(), api.listSourceFiles()])
    setCategories(c)
    setTemplates(t)
    setDocuments(d)
    setSourceFiles(f)
  }, [api])

  const openDocument = useCallback(
    async (documentId: string) => {
      const next = await api.load(documentId)
      const [revs, sets] = await Promise.all([api.listRevisions(documentId), api.listChangeSets(documentId)])
      setLoaded(next)
      setRevisions(revs)
      setReviews(await Promise.all(sets.map((cs) => api.reviewChangeSet(cs, next))))
      setSelectedId(documentId)
    },
    [api],
  )

  useEffect(() => {
    let active = true
    Promise.all([api.listCategories(), api.listTemplates(), api.listDocuments(), api.listSourceFiles()]).then(
      ([c, t, d, f]) => {
        if (!active) return
        setCategories(c)
        setTemplates(t)
        setDocuments(d)
        setSourceFiles(f)
      },
      (err: unknown) => active && setLoadError((err as Error).message),
    )
    return () => {
      active = false
    }
  }, [api])

  /** Runs an action, refreshes the open document and the lists, reports errors. */
  async function run(action: () => Promise<SmartDocument | void>, success?: string) {
    setBusy(true)
    try {
      const result = await action()
      const id = result?.id ?? selectedId
      await refreshLists()
      if (id && result !== undefined) await openDocument(id)
      else if (id) await openDocument(id).catch(() => clearSelection())
      if (success) toast(success)
    } catch (err) {
      const e = err as DocumentCoreError
      toast(e.code === 'conflict' ? 'เอกสารถูกแก้ไขจากที่อื่น โหลดฉบับล่าสุดแล้ว' : e.message || 'ดำเนินการไม่สำเร็จ', 'error')
      if (selectedId) await openDocument(selectedId).catch(() => clearSelection())
    } finally {
      setBusy(false)
    }
  }

  function clearSelection() {
    setSelectedId(null)
    setLoaded(null)
    setRevisions([])
    setReviews([])
  }

  const doc = loaded?.document ?? null
  const isDraft = doc?.status === 'draft'
  const templateName = useMemo(() => templates.find((t) => t.id === loaded?.version.templateId)?.name ?? '', [templates, loaded])
  const issues: ValidationIssue[] = useMemo(() => (loaded ? validateForSave(loaded.version.fieldSchema, loaded.document.data, true) : []), [loaded])

  const sendCommand = (command: DocumentCommand) => {
    if (!doc) return
    void run(() => api.executeCommands(doc.id, [command], doc.headSeq))
  }

  const library = (
    <LibraryPanel
      categories={categories}
      templates={templates}
      documents={documents}
      selectedId={selectedId}
      onSelect={(d) => {
        setMobilePane('document')
        void openDocument(d.id).catch((err: unknown) => toast((err as Error).message, 'error'))
      }}
      onCreate={(t) => {
        setMobilePane('document')
        setDocTab('edit')
        void run(async () => {
          const version = await api.latestVerifiedVersion(t.id)
          if (!version) throw new DocumentCoreError('version_not_verified', 'แบบฟอร์มนี้ยังไม่มีเวอร์ชันที่ผ่านการรับรอง')
          return api.createDocument({ templateVersionId: version.id, title: `${t.name} (ฉบับร่าง)` })
        }, 'สร้างฉบับร่างแล้ว')
      }}
      onImport={() => setImportOpen(true)}
    />
  )

  const hermes = (
    <HermesPanel
      document={doc}
      reviews={reviews}
      busy={busy}
      onAccept={(r) => void run(() => api.acceptChangeSet(r.changeSet), 'ยอมรับข้อเสนอแล้ว')}
      onReject={(r) => void run(async () => void (await api.rejectChangeSet(r.changeSet.id)), 'ปฏิเสธข้อเสนอแล้ว')}
      onShiftYear={(delta) => doc && void run(() => api.executeCommands(doc.id, [{ type: 'shift_year', delta }], doc.headSeq), `เลื่อนปี ${delta > 0 ? '+' : ''}${delta} แล้ว`)}
      onReuse={() =>
        doc &&
        void run(() => api.reuseDocument(doc.id, { title: `${doc.title.replace(/\s*\d{4}$/, '')} ${doc.academicYear ? Number(doc.academicYear) + 1 : ''}`.trim(), shiftYears: 1 }), 'สร้างฉบับร่างปีถัดไปแล้ว')
      }
    />
  )

  const preview = loaded && (
    <DocumentPreview
      heading={doc?.title ?? templateName}
      schema={loaded.version.fieldSchema}
      data={loaded.document.data}
      formatters={loaded.version.formatters}
      numeralStyle={loaded.document.numeralStyle}
      watermark={doc?.status === 'draft' ? 'ฉบับร่าง' : doc?.status === 'cancelled' ? 'ยกเลิก' : null}
    />
  )
  const form = loaded && (
    <DynamicForm schema={loaded.version.fieldSchema} data={loaded.document.data} disabled={!isDraft || busy} issues={issues} onCommand={sendCommand} onPickPeople={pickPeople} />
  )
  const history = doc && <HistoryPanel revisions={revisions} headSeq={doc.headSeq} canRestore={isDraft} busy={busy} onRestore={(seq) => void run(() => api.restoreRevision(doc.id, seq), `กู้คืนฉบับ #${seq} แล้ว`)} />

  const documentPane = (
    <section aria-label="ตัวอย่างเอกสารและเครื่องมือแก้ไข" className="flex h-full min-h-0 flex-col gap-3">
      {!doc ? (
        <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">เลือกเอกสาร หรือสร้างฉบับร่างจากคลังแบบฟอร์ม</div>
      ) : (
        <>
          <DocumentToolbar
            key={`${doc.id}-${doc.updatedAt}`}
            document={doc}
            busy={busy}
            canFinalize={isDraft && issues.length === 0}
            missing={issues.length}
            onMeta={(meta) => void run(() => api.updateMeta(doc.id, { title: meta.title ?? doc.title, academicYear: doc.academicYear, semester: doc.semester, numeralStyle: meta.numeralStyle ?? doc.numeralStyle }))}
            onFinalize={() => void run(() => api.finalize(doc.id), 'ยืนยันเป็นฉบับจริงแล้ว')}
            onDelete={() => {
              if (!window.confirm('ลบฉบับร่างนี้? ประวัติของฉบับร่างจะถูกลบด้วย')) return
              void run(async () => {
                await api.deleteDraft(doc.id)
                clearSelection()
              }, 'ลบฉบับร่างแล้ว')
            }}
            onCancel={() => {
              const reason = window.prompt('เหตุผลที่ยกเลิกเอกสารนี้')
              if (reason === null) return
              void run(() => api.cancel(doc.id, reason), 'ยกเลิกเอกสารแล้ว')
            }}
          />
          <div role="tablist" aria-label="มุมมองเอกสาร" className="flex gap-1">
            {(
              [
                ['preview', 'ตัวอย่าง'],
                ['edit', isDraft ? 'แก้ไข' : 'ข้อมูล'],
                ['history', 'ประวัติ'],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={docTab === key} onClick={() => setDocTab(key)}
                className={cn('rounded-full px-3.5 py-1.5 text-xs font-medium', docTab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent')}>
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {expanded && docTab !== 'history' ? (
              <div className="grid gap-4 xl:grid-cols-2">
                <div>{form}</div>
                <div>{preview}</div>
              </div>
            ) : docTab === 'preview' ? (
              preview
            ) : docTab === 'edit' ? (
              form
            ) : (
              history
            )}
          </div>
        </>
      )}
    </section>
  )

  if (loadError) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">โหลดระบบเอกสารไม่สำเร็จ: {loadError}</p>
  }

  const panes: Record<Pane, React.ReactNode> = { library, hermes, document: documentPane }
  const order: Pane[] = swapped ? ['library', 'document', 'hermes'] : ['library', 'hermes', 'document']

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="กลับไประบบเอกสาร">
            <Link to="/teacher/documents">
              <ArrowLeft />
            </Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Document Studio</h1>
            <p className="text-xs text-muted-foreground">สร้างเอกสารจากแบบฟอร์ม · ใช้เอกสารเดิมซ้ำ · ประวัติทุกการแก้ไข{demo ? ' · ข้อมูลจำลอง' : ''}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {registry?.get('staff') && (
            <Button asChild variant="outline" size="sm">
              <Link to="/teacher/documents/directory"><Users />ทะเบียนบุคลากร</Link>
            </Button>
          )}
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <Button type="button" variant="outline" size="sm" onClick={() => setSwapped((s) => !s)} aria-pressed={swapped}>
            <ArrowLeftRight />
            สลับแผง
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => setExpanded((s) => !s)} aria-pressed={expanded}>
            {expanded ? <Minimize2 /> : <Maximize2 />}
            {expanded ? 'ย่อพื้นที่แก้ไข' : 'ขยายพื้นที่แก้ไข'}
          </Button>
        </div>
      </header>

      {/* mobile / tablet: one pane at a time */}
      <div role="tablist" aria-label="ส่วนของหน้า" className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1 lg:hidden">
        {(
          [
            ['library', 'คลัง'],
            ['hermes', 'ผู้ช่วย'],
            ['document', 'เอกสาร'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={mobilePane === key} onClick={() => setMobilePane(key)}
            className={cn('rounded-full py-1.5 text-xs font-medium', mobilePane === key ? 'bg-background shadow-sm' : 'text-muted-foreground')}>
            {label}
          </button>
        ))}
      </div>
      <div className="lg:hidden">
        <div className="rounded-2xl border border-border bg-card p-3">{panes[mobilePane]}</div>
      </div>

      {/* desktop: three panes */}
      <div
        className={cn(
          'hidden gap-4 lg:grid lg:h-[calc(100vh-11rem)] lg:min-h-[560px]',
          expanded ? 'lg:grid-cols-[minmax(0,1fr)]' : swapped ? 'lg:grid-cols-[260px_minmax(0,1.5fr)_minmax(0,1fr)]' : 'lg:grid-cols-[260px_minmax(0,1fr)_minmax(0,1.5fr)]',
        )}
      >
        {(expanded ? (['document'] as Pane[]) : order).map((pane) => (
          <div key={pane} className="min-h-0 overflow-hidden rounded-2xl border border-border bg-card p-4">
            {panes[pane]}
          </div>
        ))}
      </div>

      {picker && registry && (
        <StaffPickerDialog
          open
          onOpenChange={(open) => !open && setPicker(null)}
          registry={registry}
          initialSelected={picker.initial}
          onPick={(people) => {
            picker.apply(people)
            clearStaffSelection()
          }}
        />
      )}

      <ImportSourceDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        files={sourceFiles}
        demo={demo}
        onImport={async (file) => {
          const result = await api.importSourceFile(file)
          setSourceFiles(await api.listSourceFiles())
          return result
        }}
      />
    </div>
  )
}

function DocumentToolbar({
  document,
  busy,
  canFinalize,
  missing,
  onMeta,
  onFinalize,
  onDelete,
  onCancel,
}: {
  document: SmartDocument
  busy: boolean
  canFinalize: boolean
  missing: number
  onMeta: (meta: { title?: string; numeralStyle?: NumeralStyle }) => void
  onFinalize: () => void
  onDelete: () => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(document.title)
  const isDraft = document.status === 'draft'
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          value={title}
          aria-label="ชื่อเอกสาร"
          disabled={!isDraft || busy}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== document.title && onMeta({ title })}
          className="h-9 min-w-0 flex-1 font-semibold"
        />
        <StatusBadge status={document.status} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          ตัวเลข
          <NativeSelect value={document.numeralStyle} disabled={!isDraft || busy} onChange={(e) => onMeta({ numeralStyle: e.target.value as NumeralStyle })} className="h-8 text-xs" aria-label="รูปแบบตัวเลข">
            <option value="thai">เลขไทย ๑๒๓</option>
            <option value="arabic">เลขอารบิก 123</option>
          </NativeSelect>
        </label>
        <span className="text-xs text-muted-foreground tabular-nums">ฉบับที่ {document.headSeq}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {isDraft && (
            <>
              <Button type="button" size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={onDelete}>
                <Trash2 />
                ลบฉบับร่าง
              </Button>
              <Button type="button" size="sm" disabled={busy || !canFinalize} onClick={onFinalize} title={canFinalize ? undefined : `ยังขาดข้อมูลที่จำเป็น ${missing} ช่อง`}>
                <CheckCircle2 />
                ยืนยันฉบับจริง
              </Button>
            </>
          )}
          {document.status === 'final' && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
              <XCircle />
              ยกเลิกเอกสาร
            </Button>
          )}
        </div>
      </div>
      {isDraft && missing > 0 && <p className="text-xs text-muted-foreground">ยังขาดข้อมูลที่จำเป็น {missing} ช่อง — บันทึกเป็นฉบับร่างได้ แต่ยืนยันฉบับจริงไม่ได้</p>}
    </div>
  )
}
