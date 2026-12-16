import { ArrowLeft, CheckCircle2, FileDown, Trash2, Users, XCircle } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { APPLIED_EVENT, JOB_DONE_EVENT } from '@/features/hermes-assistant/assistant-controller'
import { DOCUMENT_CHANGED_EVENT, OPEN_ASSISTANT_EVENT, PREVIEW_MODE_EVENT } from '@/features/hermes-assistant/document-proposals'
import { combineProposals, type CombinedProposals } from '../agent/proposal-view.ts'
import type { OrderMapping } from '../import/auto-map.ts'
import type { DirectoryStore } from '../directory/directory-store.ts'
import type { ReadResult } from '../open/docx-read.ts'
import { buildRenderModel } from '../open/layout.ts'
import { buildContent, commandForEdit, committeeMapOf, editablePaths } from '../school-templates/committee-docx.ts'
import { activityCommandForEdit, activityMapOf, activityMarks, buildActivityContent } from '../school-templates/activity-docx.ts'
import { installSchoolTemplate, offeredInMenu, SCHOOL_TEMPLATES, schoolTemplateId, schoolTemplateStart } from '../school-templates/catalog.ts'
import type { StaffCandidate } from '../school-templates/staff-from-file.ts'
import { CommitteeDocxForm } from './committee-docx-form'
import { ActivityDocxForm } from './activity-docx-form'
import { OpenPage } from './open-page'
import { StaffCandidatesDialog } from './staff-candidates-dialog'
import { SmartOrderDialog } from './smart-order-dialog'
import { useAssistantPageContext } from '@/features/hermes-assistant/page-selection'
import { cn } from '@/lib/utils'

import {
  DocumentCoreError,
  sectionsOf,
  validateForSave,
  type DataSourceRecord,
  type DataSourceRegistry,
  type DocumentCategory,
  type DocumentCommand,
  type DocumentRevision,
  emptyDataFor,
  getAt,
  type DocumentTemplate,
  type NumeralStyle,
  type SmartDocument,
  type SourceFile,
  type SourceFormat,
  type TemplateVersion,
  type ValidationIssue,
} from '../core/index.ts'
import type { ChangeSetReview, DocumentApi, LoadedDocument } from '../api/document-api.ts'
import { clearStaffSelection, readStaffSelection } from '../directory/ui/selection'
import { detectDocumentProfile } from '../fidelity/analysis/profile.ts'
import { SAKNGAM_STANDARD } from '../fidelity/docx/standardize.ts'
import type { FontPolicyResult } from '../fidelity/fonts/policy.ts'
import { prefillFromRegistry, schoolInfo } from '../binding/prefill.ts'
import { buildDocumentDocx, layoutOf } from '../export/build-document.ts'
import { createHttpRenderer, renderServiceUrl } from '../fidelity/rendering/http-renderer.ts'
import type { SchoolInfo } from '../layouts/helpers.ts'
import { buildValidation, validationSummary } from '../validation/build-report.ts'
import { DocumentCenter, VerificationBadge, type TemplateEntry } from './document-center'
import { DocumentPreview } from './document-preview'
import { DynamicForm, type PickPrevious, type PickSource } from './dynamic-form'
import { PreviousTextDialog, type PreviousText } from './previous-text-dialog'
import { EDIT_BLOCK_MESSAGE, editBlockOf, type EditorSelectionContext } from '../editor/adapter.ts'
import { commandPath, fieldTitle, markCommand, markOf, pageFormatValue, resetCommand, styleCommand, supportsPageFormat, templateStyleFrom } from '../editor/page-format.ts'
import { layoutKeyOf, nativeLayoutFor } from '../layouts/registry.ts'
import { memberItemSchema } from '../committee/model.ts'
import { CommitteeBuilder } from './committee-builder'
import { ExamBuilder } from './exam-builder'
import { LessonBuilder, type LessonExport } from './lesson-builder'
import { resolveStyle } from '../layouts/style.ts'
import { layoutTexts, LayoutPreview, type PageEditing } from './layout-preview'
import { PageToolbar } from './page-toolbar'
import { SelectionCard } from './selection-card'
import { TemplateSettingsDialog } from './template-settings-dialog'
import { ImportSourceDialog } from './import-source-dialog'
import { PreviewFrame, type PreviewMode } from './preview-frame'
import { SourcePickerDialog } from './source-picker-dialog'
import { StaffPickerDialog } from './staff-picker-dialog'
import { HistoryPanel, ProposalsWaiting, QuickActions, StatusBadge } from './studio-panels'
import { ValidationPanel } from './validation-panel'
import { VerificationDialog } from './verification-dialog'
import { WorkspaceLayout, type WorkspaceMode } from './workspace-layout'

/**
 * Universal Document Workspace. The Document Center lists what the teacher
 * can start or continue; opening a document shows the workspace: the form
 * on the left, the assistant and the validation report in the middle, the
 * preview on the right. Nothing here knows about a document type — the
 * template's schema drives the form, the preview and the checks.
 */

type AssistantTab = 'check' | 'history'

/** which file a template version patches — 'native' when it has no source file */
const strategyFormat = (strategy: TemplateVersion['renderStrategy']): SourceFormat | 'native' =>
  strategy === 'docx-patch' ? 'docx' : strategy === 'xlsx-patch' ? 'xlsx' : strategy === 'pdf-overlay' ? 'pdf' : 'native'

/**
 * Prints the page of a school template as it is handed out: the copy drawn without yellow marks
 * (the same page as the Word file, drawn by the browser). Returns false when it could not open.
 */
function printPrintSource(title: string): boolean {
  const source = document.querySelector('[data-testid="print-source"]')
  const win = window.open('', '_blank')
  if (!source || !win) return false
  win.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, '')}</title><style>@page{size:A4;margin:0}body{margin:0;background:#fff}article{box-shadow:none!important;break-after:page}[data-testid="open-page"]>div{max-width:none!important}</style></head><body>${source.innerHTML}</body></html>`)
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 300)
  return true
}

const fieldKeys = (version: TemplateVersion | null | undefined): string[] => Object.keys(version?.fieldSchema.properties ?? {})

/** Verification status of a template version until the evidence table exists (migration 0036). */
function verificationOf(version: TemplateVersion | null): TemplateEntry['verification'] {
  if (!version) return 'unverified'
  return version.status === 'verified' ? 'partially_verified' : 'unverified'
}

export function DocumentStudio({ api, demo, registry, importHref = '/teacher/documents/import', renderToken, directory, currentUserId }: {
  api: DocumentApi
  /** the signed-in teacher: the list offers delete only on drafts they own (the server checks again) */
  currentUserId?: string | null
  demo: boolean
  registry?: DataSourceRegistry
  /** the staff directory: a school template's file can add the people it names (checked for duplicates first) */
  directory?: DirectoryStore
  importHref?: string
  /** access token of the signed-in user for the Rendering Service (none in Demo Mode) */
  renderToken?: () => Promise<string | null>
}) {
  const { toast } = useToast()
  const [categories, setCategories] = useState<DocumentCategory[]>([])
  const [templates, setTemplates] = useState<DocumentTemplate[]>([])
  const [versions, setVersions] = useState<Record<string, TemplateVersion | null>>({})
  const [documents, setDocuments] = useState<SmartDocument[]>([])
  const [sourceFiles, setSourceFiles] = useState<SourceFile[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<LoadedDocument | null>(null)
  const [revisions, setRevisions] = useState<DocumentRevision[]>([])
  const [reviews, setReviews] = useState<ChangeSetReview[]>([])
  // every pending proposal of the open document as ONE preview (a computation on a copy — nothing is saved)
  const [combined, setCombined] = useState<CombinedProposals | null>(null)
  // ── school templates (001 …): their original files, read once per version; the install in progress; people to add ──
  const [originals, setOriginals] = useState<Record<string, ReadResult | 'error'>>({})
  const [installing, setInstalling] = useState<string | null>(null)
  const installInput = useRef<HTMLInputElement | null>(null)
  const [candidates, setCandidates] = useState<{ list: StaffCandidate[]; fileName: string } | null>(null)
  const [marks, setMarks] = useState(true)
  /** "PDF" pressed in เอกสารของฉัน: the document is opened, and printed once its page is drawn */
  const [pendingPrint, setPendingPrint] = useState<string | null>(null)
  useEffect(() => {
    if (!pendingPrint || loaded?.document.id !== pendingPrint) return
    if (!document.querySelector('[data-testid="print-source"] [data-testid="open-page"]')) return
    setPendingPrint(null)
    if (!printPrintSource(loaded.document.title)) toast('เปิดหน้าต่างพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ แล้วกด "พิมพ์ / PDF" อีกครั้ง', 'error')
  })
  const committeeVersion = loaded && (committeeMapOf(loaded.version.fieldSchema) || activityMapOf(loaded.version.fieldSchema)) ? loaded.version : null
  useEffect(() => {
    const v = committeeVersion
    if (!v || !v.sourceFileId || originals[v.id]) return
    let alive = true
    void Promise.all([import('../open/docx-read.ts'), api.readSourceFile(v.sourceFileId)])
      .then(([{ readOpenDocument }, bytes]) => readOpenDocument(bytes))
      .then(
        (result) => alive && setOriginals((o) => ({ ...o, [v.id]: result })),
        () => alive && setOriginals((o) => ({ ...o, [v.id]: 'error' })),
      )
    return () => {
      alive = false
    }
  }, [api, committeeVersion, originals])
  /** what was read from a stored original, waiting for the teacher to look at it before a document is made */
  const [smartOrder, setSmartOrder] = useState<{ name: string; mapping: OrderMapping } | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)
  const [busy, setBusy] = useState(false)

  const [assistantTab, setAssistantTab] = useState<AssistantTab>('check')
  const [previewMode, setPreviewMode] = useState<PreviewMode>('structure')
  const [mode, setMode] = useState<WorkspaceMode>('form')
  /** what the user selected on the page (page-editing mode) */
  const [selection, setSelection] = useState<{ documentId: string; field: string | null; text: string } | null>(null)
  /** revisions to go back / forward to; every change is already a saved revision, so undo is a restore */
  const [history, setHistory] = useState<{ documentId: string; undo: number[]; redo: number[] }>({ documentId: '', undo: [], redo: [] })
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** page mode: 'edit' = Interactive Preview (drawn by the browser), 'check' = Actual PDF Render of the exported file */
  const [pageView, setPageView] = useState<'edit' | 'check'>('edit')
  /** edits made on the page are saved one after another, each against the revision the previous one produced */
  const latest = useRef<LoadedDocument | null>(null)
  const saving = useRef<Promise<void>>(Promise.resolve())
  const [section, setSection] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [inspect, setInspect] = useState<TemplateEntry | null>(null)
  /** school profile from the Data Source Registry: the layouts print its name, never an invented one */
  const [school, setSchool] = useState<SchoolInfo>({ name: null })
  useEffect(() => {
    let alive = true
    schoolInfo(registry).then((info) => alive && setSchool(info), () => {})
    return () => {
      alive = false
    }
  }, [registry])
  /** pages of the real .docx, made by the Rendering Service on request */
  const renderer = useMemo(() => {
    const url = renderServiceUrl()
    return url ? createHttpRenderer(url, { getToken: renderToken }) : null
  }, [renderToken])
  const [rendered, setRendered] = useState<{ documentId: string; seq: number; pages: string[]; pdf: Uint8Array; rendererLabel: string; fontFallback: string[] } | null>(null)
  const [rendering, setRendering] = useState(false)
  useEffect(() => () => rendered?.pages.forEach((url) => URL.revokeObjectURL(url)), [rendered])
  const [picker, setPicker] = useState<{ apply: (people: DataSourceRecord[]) => void; initial: string[] } | null>(null)
  const [sourcePick, setSourcePick] = useState<Parameters<PickSource>[0] | null>(null)
  const [previousPick, setPreviousPick] = useState<Parameters<PickPrevious>[0] | null>(null)
  /**
   * Which fonts this browser really has. Layout widths are only exact when
   * the school standard is present; otherwise the report says the numbers
   * are approximate, and no substitute font is used silently (ADR-0018 §2).
   */
  const [fontCheck, setFontCheck] = useState<{ policy: FontPolicyResult; note: string | null } | null>(null)
  useEffect(() => {
    let alive = true
    Promise.all([import('../fidelity/fonts/installed.ts'), import('../fidelity/fonts/policy.ts')])
      .then(async ([{ browserFontReport, BROWSER_FONT_SOURCE }, { evaluateFontPolicy }]) => {
        const report = await browserFontReport([])
        if (!alive) return
        setFontCheck({
          policy: evaluateFontPolicy([SAKNGAM_STANDARD.font], report.fonts),
          note: report.readiness.note ? `${report.readiness.note} (${BROWSER_FONT_SOURCE})` : null,
        })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const pickPeople = registry?.get('staff')
    ? (apply: (people: DataSourceRecord[]) => void) => setPicker({ apply, initial: readStaffSelection() })
    : undefined
  const pickSource: PickSource | undefined = registry ? (request) => setSourcePick(request) : undefined

  const readLists = useCallback(async () => {
    const [categories, templates, documents, files] = await Promise.all([api.listCategories(), api.listTemplates(), api.listDocuments(), api.listSourceFiles()])
    // a template the teacher imported is usable by them from its draft version (the database allows its owner)
    const versions = await Promise.all(templates.map(async (t) => [t.id, await api.latestUsableVersion(t).catch(() => null)] as const))
    return { categories, templates, documents, files, versions: Object.fromEntries(versions) }
  }, [api])

  const applyLists = useCallback((lists: Awaited<ReturnType<typeof readLists>>) => {
    setCategories(lists.categories)
    setTemplates(lists.templates)
    setDocuments(lists.documents)
    setSourceFiles(lists.files)
    setVersions(lists.versions)
  }, [])

  const loadLists = useCallback(async () => applyLists(await readLists()), [applyLists, readLists])

  const openDocument = useCallback(
    async (documentId: string) => {
      const next = await api.load(documentId)
      const [revs, sets] = await Promise.all([api.listRevisions(documentId), api.listChangeSets(documentId)])
      setLoaded(next)
      setRevisions(revs)
      setReviews(await Promise.all(sets.map((cs) => api.reviewChangeSet(cs, next))))
      setSelectedId(documentId)
      setSection(null)
      setPreviewMode('structure')
    },
    [api],
  )

  // The assistant (เมนเนม): it is told WHICH document is open (an id, never its text); a document can be
  // opened by link (?doc=…, e.g. from the assistant's reply); and when the assistant finished a job or an
  // approved request was applied, the lists and the open document's proposals are read again — the
  // document being edited is never replaced by anything the assistant did.
  useAssistantPageContext({ documentId: selectedId })
  const [searchParams] = useSearchParams()
  const linkedDocument = searchParams.get('doc')
  const openedLink = useRef<string | null>(null)
  useEffect(() => {
    if (!linkedDocument || openedLink.current === linkedDocument || !/^[0-9a-z-]{6,64}$/i.test(linkedDocument)) return
    openedLink.current = linkedDocument
    void openDocument(linkedDocument).catch(() => undefined)
  }, [linkedDocument, openDocument])
  useEffect(() => {
    const refresh = () => {
      void loadLists().catch(() => undefined)
      if (selectedId) {
        void api
          .listChangeSets(selectedId)
          .then(async (sets) => {
            const current = await api.load(selectedId)
            setReviews(await Promise.all(sets.map((cs) => api.reviewChangeSet(cs, current))))
          })
          .catch(() => undefined)
      }
    }
    // a proposal was accepted or rejected in the chat: show the document as it is now (new revision,
    // history, remaining proposals) without a reload — the section and the view stay where they are
    const changed = (event: Event) => {
      const id = (event as CustomEvent<{ documentId?: string }>).detail?.documentId
      if (!selectedId || (id && id !== selectedId)) return
      void Promise.all([api.load(selectedId), api.listRevisions(selectedId), api.listChangeSets(selectedId)])
        .then(async ([next, revs, sets]) => {
          setLoaded(next)
          setRevisions(revs)
          setReviews(await Promise.all(sets.map((cs) => api.reviewChangeSet(cs, next))))
        })
        .catch(() => undefined)
      void loadLists().catch(() => undefined)
    }
    window.addEventListener(JOB_DONE_EVENT, refresh)
    window.addEventListener(APPLIED_EVENT, refresh)
    window.addEventListener(DOCUMENT_CHANGED_EVENT, changed)
    return () => {
      window.removeEventListener(JOB_DONE_EVENT, refresh)
      window.removeEventListener(APPLIED_EVENT, refresh)
      window.removeEventListener(DOCUMENT_CHANGED_EVENT, changed)
    }
  }, [api, loadLists, selectedId])

  useEffect(() => {
    if (!loaded) {
      setCombined(null)
      return
    }
    let active = true
    combineProposals(api, loaded, reviews.map((r) => r.changeSet))
      .then((c) => active && setCombined(c.items.length > 0 ? c : null))
      .catch(() => active && setCombined(null))
    return () => {
      active = false
    }
  }, [api, loaded, reviews])
  // a new proposal is shown at once; the chat card's "ดูเอกสารเดิม" switches between the two views
  const pendingKey = reviews.filter((r) => r.changeSet.status === 'pending').map((r) => r.changeSet.id).join(',')
  useEffect(() => setShowOriginal(false), [pendingKey])
  useEffect(() => {
    const mode = (event: Event) => setShowOriginal(Boolean((event as CustomEvent<{ original?: boolean }>).detail?.original))
    window.addEventListener(PREVIEW_MODE_EVENT, mode)
    return () => window.removeEventListener(PREVIEW_MODE_EVENT, mode)
  }, [])
  // bring the first marked change into view (the teacher can switch this off)
  useEffect(() => {
    if (!combined || combined.changes.length === 0 || showOriginal || !autoScroll) return
    const timer = window.setTimeout(() => {
      const marks = [...document.querySelectorAll<HTMLElement>('[data-proposed], [data-proposed-field]')].filter((el) => el.offsetParent !== null)
      marks.find((el) => el.hasAttribute('data-proposed'))?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      marks.find((el) => el.hasAttribute('data-proposed-field'))?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }, 250)
    return () => window.clearTimeout(timer)
  }, [combined, showOriginal, autoScroll, pendingKey])

  useEffect(() => {
    let active = true
    readLists().then(
      (lists) => active && applyLists(lists),
      (err: unknown) => active && setLoadError((err as Error).message),
    )
    return () => {
      active = false
    }
  }, [readLists, applyLists])

  async function run(action: () => Promise<SmartDocument | void>, success?: string) {
    setBusy(true)
    try {
      const result = await action()
      const id = result?.id ?? selectedId
      await loadLists()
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

  const entries: TemplateEntry[] = useMemo(
    () => templates.map((template) => {
      const version = versions[template.id] ?? null
      const file = version?.sourceFileId ? sourceFiles.find((f) => f.id === version.sourceFileId) : undefined
      return { template, version, verification: verificationOf(version), ...(file ? { source: { fileName: file.fileName, importedAt: file.createdAt, format: file.format, fields: fieldKeys(version).length, auto: fieldKeys(version).length > 0 && fieldKeys(version).every((k) => k.startsWith('sd_p')) } } : {}) }
    }),
    [templates, versions, sourceFiles],
  )
  const starters = useMemo(() => {
    const wanted = ['official_order', 'memo', 'official_letter', 'exam', 'lesson_plan']
    return wanted.map((key) => entries.find((e) => e.template.categoryKey === key)).filter((e): e is TemplateEntry => !!e)
  }, [entries])

  const createFrom = (entry: TemplateEntry) =>
    void run(async () => {
      if (!entry.version) throw new DocumentCoreError('version_not_verified', 'แบบฟอร์มนี้ยังไม่มีเวอร์ชันที่ใช้งานได้')
      // a school template starts with what its original file says
      if (schoolTemplateId(entry.version.fieldSchema)) {
        const data = await schoolTemplateStart(api, entry.version)
        return api.createDocument({ templateVersionId: entry.version.id, title: `${entry.template.name} (ฉบับร่าง)`, data })
      }
      // what the registry already knows (default signer, school, academic year) is filled in before the user types anything
      const data = await prefillFromRegistry(entry.version.fieldSchema, emptyDataFor(entry.version.fieldSchema), registry)
      return api.createDocument({ templateVersionId: entry.version.id, title: `${entry.template.name} (ฉบับร่าง)`, data })
    }, 'สร้างฉบับร่างแล้ว')

  // ── school templates: install one from its original Word file, then offer the people it names to the staff directory ──
  /** เอกสารของฉัน → Word / PDF of a saved document, always from its latest saved data */
  const exportSaved = (d: SmartDocument, format: 'docx' | 'pdf') => {
    if (format === 'pdf') {
      setPendingPrint(d.id)
      void openDocument(d.id).catch((err: unknown) => toast((err as Error).message, 'error'))
      return
    }
    setBusy(true)
    void (async () => {
      const { document: saved, version } = await api.load(d.id)
      const [{ bytes }, { downloadFile, DOCX_MIME }] = await Promise.all([buildDocumentDocx(saved, version, school, api.readSourceFile), import('../export/native-docx.ts')])
      downloadFile(bytes, `${saved.title.replace(/[\\/:*?"<>|]/g, '_')}.docx`, DOCX_MIME)
      toast('ส่งออก Word จากข้อมูลล่าสุดที่บันทึกไว้แล้ว')
    })()
      .catch((err: unknown) => toast((err as Error).message || 'ส่งออกไม่สำเร็จ', 'error'))
      .finally(() => setBusy(false))
  }
  /** เอกสารของฉัน → delete a draft from the list (the same server rule as the editor: owner only, drafts only) */
  const canDeleteSaved = (d: SmartDocument) => d.status === 'draft' && (!currentUserId || d.ownerId === currentUserId)
  const deleteSaved = (d: SmartDocument) => {
    if (!window.confirm(`ลบฉบับร่าง “${d.title}”?\nประวัติของฉบับร่างจะถูกลบด้วย และกู้คืนไม่ได้`)) return
    void run(async () => {
      await api.deleteDraft(d.id)
      if (selectedId === d.id) clearSelection()
    }, 'ลบฉบับร่างแล้ว')
  }
  const schoolTemplates = SCHOOL_TEMPLATES.map((item) => ({ ...item, entry: entries.find((e) => schoolTemplateId(e.version?.fieldSchema) === item.id) ?? null }))
  const install = (file: File) => {
    const item = SCHOOL_TEMPLATES.find((t) => t.id === installing)
    setInstalling(null)
    if (!item) return
    void run(async () => {
      const result = await installSchoolTemplate(api, item, file)
      if (!directory) return
      const schools = await directory.listMySchools()
      const school = schools[0]?.school
      if (!school) return
      const [{ staffCandidates }, staff] = await Promise.all([import('../school-templates/staff-from-file.ts'), directory.listStaff(school.id)])
      const members = result.members
      setCandidates({ list: staffCandidates(members, staff), fileName: file.name })
    }, `ติดตั้งแม่แบบ ${item.id} แล้ว — ไฟล์ต้นฉบับถูกเก็บไว้ไม่แก้ไข`)
  }
  const addPeople = (chosen: StaffCandidate[]) => {
    const fileName = candidates?.fileName ?? 'แม่แบบ'
    setCandidates(null)
    if (!directory) return
    setBusy(true)
    void (async () => {
      const school = (await directory.listMySchools())[0]?.school
      if (!school) throw new Error('ไม่พบโรงเรียนของบัญชีนี้')
      const { addCandidates } = await import('../school-templates/staff-from-file.ts')
      const result = await addCandidates(directory, school.id, chosen, fileName)
      toast(`เพิ่มบุคลากร ${result.added} คนเข้าทะเบียนแล้ว${result.skipped.length ? ` · ข้าม ${result.skipped.length} คน (มีในทะเบียนแล้ว)` : ''}`)
    })()
      .catch((err: unknown) => toast((err as Error).message || 'เพิ่มบุคลากรไม่สำเร็จ', 'error'))
      .finally(() => setBusy(false))
  }

  // ── originals already stored: read again without uploading anything (the file is only read) ──
  const smartFrom = (entry: TemplateEntry) => {
    const sourceFileId = entry.version?.sourceFileId
    if (!sourceFileId || !registry) return
    setBusy(true)
    void (async () => {
      const [{ readOrder }, bytes] = await Promise.all([import('../import/smart-order.ts'), api.readSourceFile(sourceFileId)])
      setSmartOrder({ name: entry.template.name, mapping: await readOrder({ api, registry }, bytes) })
    })()
      .catch((err: unknown) => toast((err as Error).message || 'อ่านไฟล์ต้นฉบับไม่สำเร็จ', 'error'))
      .finally(() => setBusy(false))
  }
  const remapFrom = (entry: TemplateEntry) => {
    const sourceFileId = entry.version?.sourceFileId
    if (!sourceFileId || !entry.source) return
    void run(async () => {
      const [{ analyzeImport }, { autoMarks }, { saveImportedTemplate }, bytes] = await Promise.all([
        import('../fidelity/analyze-import.ts'), import('../import/auto-map.ts'), import('../import/save-template.ts'), api.readSourceFile(sourceFileId),
      ])
      const analysis = await analyzeImport({ name: entry.source!.fileName, bytes, mime: '' }, [])
      const { marks, skipped } = autoMarks(analysis.paragraphs)
      if (marks.length === 0) throw new DocumentCoreError('validation_failed', 'ไม่พบข้อความที่แก้ไขได้ในไฟล์นี้')
      // a NEW template from the stored original (not uploaded again); the original and the old template stay as they are
      await saveImportedTemplate(api, { file: new File([bytes.slice().buffer], entry.source!.fileName), bytes, analysis, name: `${entry.template.name} (แก้ได้ทั้งฉบับ)`.slice(0, 200), categoryKey: entry.template.categoryKey, mode: 'preserve', marks, options: {}, existingSourceFileId: sourceFileId })
      toast(`สร้างช่องแก้ไขอัตโนมัติ ${marks.length} ช่อง${skipped ? ` (อีก ${skipped} ย่อหน้าเกินจำนวนที่รองรับ ยังแก้ไม่ได้)` : ''}`)
    })
  }

  if (loadError) {
    return <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">โหลดระบบเอกสารไม่สำเร็จ: {loadError}</p>
  }

  const doc = loaded?.document ?? null
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="กลับไประบบเอกสาร">
          <Link to="/teacher/documents"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-xl font-bold tracking-tight">ระบบเอกสาร</h1>
          <p className="text-xs text-muted-foreground">เอกสารทุกประเภทจากแบบฟอร์มเดียวกัน · ประวัติทุกการแก้ไข{demo ? ' · ข้อมูลจำลอง' : ''}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        {registry?.get('staff') && (
          <Button asChild variant="outline" size="sm">
            <Link to="/teacher/documents/directory"><Users />ทะเบียนบุคลากร</Link>
          </Button>
        )}
      </div>
    </header>
  )

  if (!loaded || !doc) {
    return (
      <div className="space-y-4">
        {header}
        <DocumentCenter
          categories={categories} templates={entries} documents={documents} starters={starters}
          schoolTemplates={schoolTemplates} inMenu={(e) => offeredInMenu(e.template)} simple onExport={exportSaved} onDelete={deleteSaved} canDelete={canDeleteSaved}
          onInstall={(id) => { setInstalling(id); installInput.current?.click() }}
          onOpen={(d) => void openDocument(d.id).catch((err: unknown) => toast((err as Error).message, 'error'))}
          onCreate={createFrom}
          onInspect={setInspect}
          importHref={importHref} initialView={searchParams.get('start') === 'source' ? 'source' : undefined}
          onSmart={registry ? smartFrom : undefined} onRemap={remapFrom} busy={busy}
        />
        {inspect?.version && (
          <VerificationDialog
            open
            onOpenChange={(next) => !next && setInspect(null)}
            api={api}
            version={inspect.version}
            templateName={inspect.template.name}
            sourceFormat={strategyFormat(inspect.version.renderStrategy)}
          />
        )}
        {smartOrder && (
          <SmartOrderDialog
            name={smartOrder.name} mapping={smartOrder.mapping} busy={busy} onClose={() => setSmartOrder(null)}
            onCreate={() => {
              const { mapping } = smartOrder
              setSmartOrder(null)
              if (!registry) return
              void run(async () => (await import('../import/smart-order.ts')).createSmartOrder({ api, registry }, mapping), 'สร้างเอกสารอัจฉริยะจากไฟล์ต้นฉบับแล้ว — ไฟล์ต้นฉบับไม่ถูกแก้ไข')
            }}
          />
        )}
        <input ref={installInput} type="file" accept=".docx" className="hidden" data-testid="school-template-file"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) install(f) }} />
        {candidates && <StaffCandidatesDialog candidates={candidates.list} busy={busy} onAdd={addPeople} onClose={() => setCandidates(null)} />}
        <ImportSourceDialog open={importOpen} onOpenChange={setImportOpen} files={sourceFiles} demo={demo}
          onImport={async (file) => {
            const result = await api.importSourceFile(file)
            setSourceFiles(await api.listSourceFiles())
            return result
          }} />
      </div>
    )
  }

  const isDraft = doc.status === 'draft'
  const version = loaded.version
  // Temporary preview: what the page and the form SHOW while proposals wait. `doc` stays the stored
  // document — every command, check and export below works on `doc`, never on the preview.
  const previewing = isDraft && !!combined && combined.changes.length > 0 && !showOriginal
  const shown = previewing ? { ...doc, data: combined.after } : doc
  const proposedKeys = previewing ? new Set(combined.fields.map((f) => f.key)) : undefined
  // a school template: its page is its original file with the editable parts filled from the data
  // a school template (001 committee orders, 002 activity orders …): its page is its original file with the editable parts filled from the data
  const committeeMap = committeeMapOf(version.fieldSchema)
  const activityMap = activityMapOf(version.fieldSchema)
  const schoolKind = committeeMap ? 'committee' : activityMap ? 'activity' : null
  const original = schoolKind ? originals[version.id] : undefined
  const committee = schoolKind && original && original !== 'error'
    ? (() => {
      if (committeeMap) {
        const built = buildContent(original.content, committeeMap, shown.data)
        return { model: buildRenderModel(original.skeleton, built), highlight: editablePaths(built, committeeMap), ranges: undefined, edit: (data: SmartDocument['data'], path: string, text: string) => commandForEdit(built, committeeMap, data, path, text) }
      }
      const built = buildActivityContent(original.content, activityMap!, shown.data)
      const marks = activityMarks(built, activityMap!, shown.data)
      return { model: buildRenderModel(original.skeleton, built), highlight: marks.whole, ranges: marks.ranges, edit: (data: SmartDocument['data'], path: string, text: string) => activityCommandForEdit(built, activityMap!, data, path, text) }
    })()
    : null
  const template = templates.find((t) => t.id === version.templateId)
  const issues: ValidationIssue[] = validateForSave(version.fieldSchema, doc.data, true)
  const sections = sectionsOf(version.fieldSchema).map((s) => s.title).filter(Boolean)
  const profile = detectDocumentProfile([doc.title, template?.name ?? '', ...Object.keys(doc.data)])
  const validation = buildValidation({
    schema: version.fieldSchema, data: doc.data, profile: profile.profile, requireComplete: true,
    fonts: fontCheck?.policy ?? null,
  })
  const selected = selection?.documentId === doc.id ? selection : null
  const selectedField = selected?.field ?? null
  const selectionContext: EditorSelectionContext | null = selected ? {
    documentId: doc.id, revision: doc.headSeq, text: selected.text,
    field: selected.field ? commandPath(selected.field) : null,
    fieldLabel: selected.field ? fieldTitle(version.fieldSchema, selected.field) : null,
    fieldText: selected.field ? String(commandPath(selected.field).reduce<unknown>((v, k) => (v as Record<string | number, unknown> | undefined)?.[k], doc.data) ?? '') : null,
  } : null
  latest.current = loaded
  const past = history.documentId === doc.id ? history : { documentId: doc.id, undo: [], redo: [] }
  const remember = (seq: number) => setHistory((h) => ({ documentId: doc.id, undo: [...(h.documentId === doc.id ? h.undo : []), seq].slice(-100), redo: [] }))
  const sendCommand = (command: DocumentCommand) => {
    remember(doc.headSeq)
    void run(() => api.executeCommands(doc.id, [command], doc.headSeq))
  }
  /** autosave of the page: queued, so a second edit never races the first one's revision */
  const savePageEdit = (build: (data: SmartDocument['data']) => DocumentCommand | null, success?: string) => {
    saving.current = saving.current.then(async () => {
      const now = latest.current?.document
      if (!now || now.id !== doc.id || now.status !== 'draft') return
      // built from the LATEST revision, so indices and names are those the user sees now
      const command = build(now.data)
      if (!command) return
      remember(now.headSeq)
      await run(() => api.executeCommands(now.id, [command], now.headSeq), success)
      // let React show the new revision before the next queued edit reads it
      for (let i = 0; i < 40 && latest.current?.document.headSeq === now.headSeq; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
  const travel = (from: 'undo' | 'redo') => {
    const target = past[from].at(-1)
    if (target === undefined) return
    const to = from === 'undo' ? 'redo' : 'undo'
    setHistory({ documentId: doc.id, [from]: past[from].slice(0, -1), [to]: [...past[to], doc.headSeq] } as typeof history)
    void run(() => api.restoreRevision(doc.id, target))
  }

  const pickStaffForTemplate = registry
    ? (add: (people: { name: string; position: string; staffId: string }[]) => void) => setPicker({
      initial: [],
      apply: (people) => add(people.map((p) => ({ name: String(p.value.name ?? p.label), position: String(p.value.positionLine || p.value.position || ''), staffId: p.id }))),
    })
    : undefined
  const form = (
    <div className="space-y-3">
      <DocumentToolbar
        key={`${doc.id}-${doc.updatedAt}`}
        document={doc} busy={busy} canFinalize={isDraft && issues.length === 0} missing={issues.length}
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
      <ProposalsWaiting
        count={reviews.filter((r) => r.changeSet.status === 'pending').length} previewing={previewing} canPreview={isDraft && !!combined && combined.changes.length > 0}
        autoScroll={autoScroll} onAutoScroll={setAutoScroll} onMode={(original) => window.dispatchEvent(new CustomEvent(PREVIEW_MODE_EVENT, { detail: { original } }))}
        onOpen={() => window.dispatchEvent(new CustomEvent(OPEN_ASSISTANT_EVENT))}
      />
      {committeeMap ? (
        <CommitteeDocxForm
          map={committeeMap} data={shown.data} disabled={!isDraft || busy || previewing}
          onCommand={(command, success) => savePageEdit(() => command, success)}
          onPickStaff={pickStaffForTemplate}
        />
      ) : activityMap ? (
        <ActivityDocxForm
          map={activityMap} data={shown.data} disabled={!isDraft || busy || previewing}
          onCommand={(command, success) => savePageEdit(() => command, success)}
          onPickStaff={pickStaffForTemplate}
        />
      ) : (<>
      <QuickActions
        document={doc} busy={busy}
        onShiftYear={(delta) => void run(() => api.executeCommands(doc.id, [{ type: 'shift_year', delta }], doc.headSeq), `เลื่อนปี ${delta > 0 ? '+' : ''}${delta} แล้ว`)}
        onReuse={() => void run(() => api.reuseDocument(doc.id, { title: `${doc.title.replace(/\s*\d{4}$/, '')} ${doc.academicYear ? Number(doc.academicYear) + 1 : ''}`.trim(), shiftYears: 1 }), 'สร้างฉบับร่างปีถัดไปแล้ว')}
      />
      {sections.length > 1 && (
        <nav aria-label="หัวข้อของเอกสาร" className="flex flex-wrap gap-1">
          <SectionChip label="ทั้งหมด" active={section === null} onClick={() => setSection(null)} />
          {sections.map((title) => <SectionChip key={title} label={title} active={section === title} onClick={() => setSection(title)} />)}
        </nav>
      )}
      <DynamicForm
        schema={version.fieldSchema} data={shown.data} disabled={!isDraft || busy || previewing} issues={previewing ? [] : issues} highlight={proposedKeys}
        sections={section ? [section] : undefined}
        onCommand={sendCommand} onPickPeople={pickPeople} onPickSource={pickSource} onPickPrevious={setPreviousPick} onError={(m) => toast(m, 'error')}
      />
      </>)}
    </div>
  )

  const assistant = (
    <div className="space-y-3">
      <div role="tablist" aria-label="ผู้ช่วยและการตรวจ" className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1">
        {([['check', `ตรวจเอกสาร`], ['history', 'ประวัติ']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={assistantTab === key} onClick={() => setAssistantTab(key)}
            className={cn('rounded-full px-2 py-1.5 text-xs font-medium transition-colors', assistantTab === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
            {label}
          </button>
        ))}
      </div>
      {assistantTab === 'check' && (
        <ValidationPanel
          validation={validation} busy={busy}
          measurementNote={fontCheck?.note ?? null}
          onApplyFixes={() => {
            const commands = validation.content.findings.map((f) => f.fix).filter((c): c is DocumentCommand => !!c)
            if (commands.length === 0) return
            void run(() => api.executeCommands(doc.id, [{ type: 'batch', commands }], doc.headSeq), `แก้ไข ${commands.length} จุดแล้ว`)
          }}
        />
      )}
      {mode !== 'form' && <SelectionCard selection={selectionContext} />}
      {assistantTab === 'history' && (
        <HistoryPanel revisions={revisions} headSeq={doc.headSeq} canRestore={isDraft} busy={busy} onRestore={(seq) => void run(() => api.restoreRevision(doc.id, seq), `กู้คืนฉบับ #${seq} แล้ว`)} />
      )}
    </div>
  )

  const pageLayout = layoutOf(shown, version, school)
  const baseline = previewing ? layoutTexts(layoutOf(doc, version, school)) : null
  const fileName = doc.title.replace(/[\\/:*?"<>|]/g, '_')

  const exportDocx = async () => {
    setBusy(true)
    try {
      const [{ bytes, kind }, { downloadFile, DOCX_MIME }] = await Promise.all([buildDocumentDocx(doc, version, school, api.readSourceFile), import('../export/native-docx.ts')])
      downloadFile(bytes, `${fileName}.docx`, DOCX_MIME)
      toast(kind === 'original-file' ? (version.status === 'verified' ? 'เติมข้อมูลลงไฟล์ Word ต้นฉบับแล้ว — รูปแบบเดิมของไฟล์ถูกรักษาไว้' : 'เติมข้อมูลลงไฟล์ Word ต้นฉบับแล้ว — แม่แบบนี้ยังไม่ได้ตรวจสอบกับไฟล์จริง โปรดเปิดไฟล์เทียบกับต้นฉบับก่อนใช้งาน') : kind === 'native-layout' ? 'ส่งออกไฟล์ Word ตามแม่แบบของเอกสารแล้ว — เปิดด้วย Microsoft Word เพื่อดูหน้าจริง' : 'ส่งออกไฟล์ Word แล้ว (แม่แบบนี้ยังไม่มีรูปแบบหน้ากระดาษของตนเอง จึงเป็นรายการข้อมูล)')
    } catch (err) {
      toast((err as Error).message || 'ส่งออกไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  /** the SAME .docx as the export, sent to the Rendering Service; the pages shown are pictures of that file */
  const renderPages = async () => {
    if (!renderer) return
    setRendering(true)
    try {
      const { bytes, fonts } = await buildDocumentDocx(doc, version, school, api.readSourceFile)
      const result = await renderer.render({ file: bytes, format: 'docx', output: 'png-preview', dpi: 110, documentFonts: fonts })
      setRendered({
        documentId: doc.id, seq: doc.headSeq, pdf: result.pdf ?? new Uint8Array(), fontFallback: result.fontFallback,
        rendererLabel: `${renderer.info.label} · ${result.pageCount} หน้า`,
        pages: (result.pages ?? []).map((png) => URL.createObjectURL(new Blob([png as unknown as BlobPart], { type: 'image/png' }))),
      })
    } catch (err) {
      toast((err as Error).message || 'สร้างหน้าจริงไม่สำเร็จ', 'error')
    } finally {
      setRendering(false)
    }
  }
  const fontReady = fontCheck ? fontCheck.policy.requirements.every((r) => r.status === 'available') : undefined

  // ── แก้ไขบนหน้ากระดาษ (Phase 4.3) ──
  const editBlock = editBlockOf(doc.status, version.renderStrategy, !!pageLayout)
  const formatSupported = !editBlock && supportsPageFormat(version.fieldSchema)
  const editing: PageEditing | null = editBlock ? null : {
    selectedField,
    onCommit: (path, text) => savePageEdit(() => ({ type: 'set_field', path: commandPath(path), value: text })),
    onSelect: (s) => setSelection(s ? { documentId: doc.id, ...s } : null),
  }
  const templateStyle = resolveStyle(version.fieldSchema, nativeLayoutFor(version)?.style)
  const pageToolbar = pageLayout && (
    <PageToolbar
      style={pageLayout.style} mark={formatSupported && selectedField ? markOf(doc.data, selectedField) : null}
      selectedLabel={selectedField ? fieldTitle(version.fieldSchema, selectedField) : null}
      formatSupported={formatSupported} disabled={!!editBlock}
      canUndo={past.undo.length > 0} canRedo={past.redo.length > 0} saving={busy} revision={doc.headSeq}
      onUndo={() => travel('undo')} onRedo={() => travel('redo')}
      onStyle={(change) => savePageEdit((data) => styleCommand(data, change))}
      onMark={(change) => selectedField && savePageEdit((data) => markCommand(data, selectedField, change))}
      onSettings={() => setSettingsOpen(true)}
    />
  )
  const renderedHere = rendered?.documentId === doc.id ? rendered : null
  const renderStale = !!renderedHere && renderedHere.seq !== doc.headSeq
  const showCheck = () => {
    setPageView('check')
    if (renderer && !rendering && (!renderedHere || renderStale)) void renderPages()
  }
  const newDraft = () => void run(() => api.reuseDocument(doc.id, { title: `${doc.title} (ฉบับแก้ไข)` }), 'สร้างฉบับร่างใหม่จากเอกสารนี้แล้ว')
  // ── Smart Exam Builder (Phase 5B): exams laid out by the exam layout ──
  const exportExam = async (set: string, output: 'paper' | 'key') => {
    setBusy(true)
    try {
      const [{ bytes }, { downloadFile, DOCX_MIME }] = await Promise.all([buildDocumentDocx(doc, version, school, api.readSourceFile, { set, output }), import('../export/native-docx.ts')])
      downloadFile(bytes, `${fileName}${set === 'A' ? '' : `-ชุด${set}`}${output === 'key' ? '-เฉลย' : ''}.docx`, DOCX_MIME)
      toast(output === 'key' ? `ส่งออกเฉลยชุด ${set} แล้ว — เอกสารสำหรับครู ห้ามเผยแพร่ให้นักเรียน` : `ส่งออกข้อสอบชุด ${set} แล้ว`)
    } catch (err) {
      toast((err as Error).message || 'ส่งออกไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }
  const examBuilder = layoutKeyOf(version.fieldSchema) === 'exam' ? (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {!isDraft && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="builder-block">
          <span className="min-w-0 flex-1">{EDIT_BLOCK_MESSAGE[doc.status === 'cancelled' ? 'cancelled' : 'final']}</span>
          {doc.status === 'final' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={newDraft}>สร้างฉบับร่างใหม่</Button>}
        </div>
      )}
      <ExamBuilder
        data={doc.data} disabled={!isDraft} registry={registry ?? null}
        onCommand={(build, success) => savePageEdit(build, success)}
        onNotice={(message) => toast(message)}
        onExport={(set, output) => void exportExam(set, output)}
      />
    </div>
  ) : null

  // ── Smart Lesson Plan Builder (Phase 5C): lesson plans laid out by the lesson-plan layout ──
  const exportLesson = async (what: LessonExport) => {
    setBusy(true)
    try {
      const [{ bytes }, { downloadFile, DOCX_MIME }] = await Promise.all([buildDocumentDocx(doc, version, school, api.readSourceFile, { part: what.part, sheet: what.sheet }), import('../export/native-docx.ts')])
      downloadFile(bytes, `${fileName}${what.part === 'package' ? '' : `-${what.label}`}.docx`, DOCX_MIME)
      toast(`ส่งออก${what.label}แล้ว`)
    } catch (err) {
      toast((err as Error).message || 'ส่งออกไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }
  const lessonBuilder = layoutKeyOf(version.fieldSchema) === 'lesson-plan' ? (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {!isDraft && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="builder-block">
          <span className="min-w-0 flex-1">{EDIT_BLOCK_MESSAGE[doc.status === 'cancelled' ? 'cancelled' : 'final']}</span>
          {doc.status === 'final' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={newDraft}>สร้างฉบับร่างใหม่</Button>}
        </div>
      )}
      <LessonBuilder
        data={doc.data} schema={version.fieldSchema} disabled={!isDraft} registry={registry ?? null}
        documents={documents} documentId={doc.id}
        onCommand={(build, success) => savePageEdit(build, success)}
        onNotice={(message) => toast(message)}
        onExport={(what) => void exportLesson(what)}
      />
    </div>
  ) : null

  // ── Smart Committee Builder (Phase 5A): orders laid out as official orders ──
  const committeeBuilder = layoutKeyOf(version.fieldSchema) === 'official-order' && memberItemSchema(version.fieldSchema) ? (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {!isDraft && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="builder-block">
          <span className="min-w-0 flex-1">{EDIT_BLOCK_MESSAGE[doc.status === 'cancelled' ? 'cancelled' : 'final']}</span>
          {doc.status === 'final' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={newDraft}>สร้างฉบับร่างใหม่</Button>}
        </div>
      )}
      <CommitteeBuilder
        data={doc.data} schema={version.fieldSchema} disabled={!isDraft}
        asOf={typeof doc.data.issueDate === 'string' && doc.data.issueDate ? doc.data.issueDate : new Date().toISOString().slice(0, 10)}
        registry={registry ?? null} documents={documents} documentId={doc.id}
        onCommand={(build, success) => savePageEdit(build, success)}
        onNotice={(message) => toast(message)}
      />
    </div>
  ) : null
  const pageEditor = (
    <div className="space-y-2" data-testid="page-editor">
      {editBlock && (
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="edit-block">
          <span className="min-w-0 flex-1">{EDIT_BLOCK_MESSAGE[editBlock]}</span>
          {editBlock === 'final' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={newDraft}>สร้างฉบับร่างใหม่</Button>}
          {editBlock === 'imported-file' && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void exportDocx()}><FileDown />ส่งออก Word</Button>}
        </div>
      )}
      {pageLayout && (
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center gap-2" data-testid="page-view">
          <div role="radiogroup" aria-label="มุมมองหน้ากระดาษ" className="flex gap-1 rounded-full bg-background p-1 shadow-sm ring-1 ring-border">
            {([['edit', 'แก้ไขเอกสาร', () => setPageView('edit')], ['check', 'ตรวจสอบหน้ากระดาษ', showCheck]] as const).map(([key, label, go]) => (
              <button key={key} type="button" role="radio" aria-checked={pageView === key} onClick={go}
                className={cn('rounded-full px-3 py-1 text-xs font-medium transition-colors', pageView === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground" data-testid="page-view-kind">
            {pageView === 'edit'
              ? 'Interactive Preview — เบราว์เซอร์วาดเอง การตัดบรรทัดและการแบ่งหน้าอาจต่างจากไฟล์จริง'
              : 'Actual PDF Render — ภาพจากไฟล์ Word ฉบับเดียวกับที่ดาวน์โหลด แปลงโดย Rendering Service (LibreOffice) ยังไม่ใช่การยืนยันผลใน Microsoft Word'}
          </span>
        </div>
      )}
      {pageLayout && pageView === 'edit' && <LayoutPreview layout={pageLayout} fontReady={fontReady} schoolLogo={school.logo} editing={editing} wide baseline={baseline} />}
      {pageLayout && pageView === 'check' && (
        <div className="mx-auto max-w-[960px] space-y-2" data-testid="actual-render">
          {!renderer ? (
            <div className="rounded-xl border border-dashed border-border bg-background p-4 text-sm">
              <p className="font-medium">ยังไม่ได้เชื่อม Rendering Service</p>
              <p className="mt-1 text-xs text-muted-foreground">หน้าจริงสร้างจากไฟล์ Word ที่ส่งออก ระบบจะไม่นำภาพที่เบราว์เซอร์วาดมาแสดงแทน — ระหว่างนี้ให้ส่งออก Word แล้วเปิดใน Microsoft Word เพื่อตรวจหน้ากระดาษ</p>
              <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy} onClick={() => void exportDocx()}><FileDown />ส่งออก Word</Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{rendering ? 'กำลังสร้างหน้าจริงจากไฟล์ Word…' : renderedHere ? renderedHere.rendererLabel : 'ยังไม่ได้สร้างหน้าจริง'}</span>
                {renderStale && !rendering && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800" data-testid="render-stale">เอกสารถูกแก้หลังสร้างภาพนี้</span>}
                <Button type="button" size="sm" variant="outline" className="ml-auto" disabled={rendering} onClick={() => void renderPages()}>{renderedHere ? 'สร้างใหม่จากฉบับล่าสุด' : 'สร้างหน้าจริง'}</Button>
                {renderedHere?.pdf.length ? <Button type="button" size="sm" variant="outline" onClick={() => void import('../export/native-docx.ts').then(({ downloadFile }) => downloadFile(renderedHere.pdf, `${fileName}.pdf`, 'application/pdf'))}><FileDown />PDF</Button> : null}
              </div>
              {renderedHere && renderedHere.fontFallback.length > 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-800" data-testid="render-font-fallback">บริการแปลงไฟล์ไม่มีฟอนต์ {renderedHere.fontFallback.join(', ')} จึงใช้ฟอนต์อื่นแทน — ภาพนี้ยังใช้ตรวจหน้ากระดาษไม่ได้</p>
              )}
              {renderedHere?.pages.map((src, i) => <img key={src} src={src} alt={`หน้า ${i + 1}`} className="w-full bg-white shadow-sm ring-1 ring-border" />)}
            </>
          )}
        </div>
      )}
      {pageLayout && !editBlock && pageView === 'edit' && (
        <p className="mx-auto max-w-[960px] text-center text-[11px] text-muted-foreground">
          แก้ได้เฉพาะข้อความที่มีเส้นใต้สีฟ้า (ผูกกับช่องในแบบฟอร์ม) — รายชื่อบุคลากร ตาราง ตราครุฑ และข้อความคงที่ของแม่แบบ แก้ในแบบฟอร์มหรือใน Microsoft Word หลังส่งออก · หน้านี้เป็นภาพโดยประมาณ หน้าจริงคือไฟล์ Word
        </p>
      )}
    </div>
  )

  /** prints the page as it is handed out: no yellow marks (the same page as the Word file, drawn by the browser) */
  const printPage = () => {
    if (!printPrintSource(doc.title)) toast('เปิดหน้าต่างพิมพ์ไม่ได้ — อนุญาตป๊อปอัปของเว็บนี้ หรือส่งออก Word แล้วพิมพ์จาก Word', 'error')
  }
  const committeePage = schoolKind ? (
    <div className="space-y-2" data-testid="school-template-page">
      <div className="mx-auto flex max-w-[880px] flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} data-testid="toggle-marks" />แสดงแถบสีเหลือง (ส่วนที่แก้ไขได้)</label>
        <span className="ml-auto flex gap-1.5">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void exportDocx()}><FileDown />ส่งออก Word</Button>
          <Button type="button" size="sm" variant="outline" disabled={!committee} onClick={printPage} data-testid="print-pdf">พิมพ์ / PDF</Button>
        </span>
      </div>
      {original === 'error' ? (
        <p className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive" data-testid="original-error">อ่านไฟล์ต้นฉบับของแม่แบบไม่ได้ — หน้ากระดาษจึงแสดงไม่ได้ (ระบบไม่แสดงหน้าว่างแทน)</p>
      ) : !committee ? (
        <p className="p-6 text-center text-sm text-muted-foreground">กำลังเปิดไฟล์ต้นฉบับ…</p>
      ) : (
        <>
          <OpenPage
            model={committee.model} highlight={committee.highlight} ranges={committee.ranges} marks={marks}
            onEdit={isDraft && !previewing ? (path, text) => savePageEdit((data) => committee.edit(data, path, text)) : undefined}
          />
          <div hidden data-testid="print-source"><OpenPage model={committee.model} marks={false} /></div>
          <p className="mx-auto max-w-[880px] text-center text-[11px] text-muted-foreground">หน้านี้วาดจากไฟล์ต้นฉบับของโรงเรียน — แก้ได้เฉพาะส่วนสีเหลือง (พิมพ์บนหน้ากระดาษหรือในแบบฟอร์มก็ได้) · เบราว์เซอร์ตัดบรรทัดและแบ่งหน้าเอง หน้าจริงคือไฟล์ Word ที่ส่งออก · แถบสีเหลืองไม่ปรากฏในไฟล์ Word/PDF</p>
        </>
      )}
    </div>
  ) : null

  const preview = (
    <PreviewFrame
      mode={previewMode} onModeChange={setPreviewMode}
      structureKind={pageLayout ? 'layout' : 'fields'}
      onExportDocx={() => void exportDocx()} canExportDocx={!busy}
      exportNote={version.renderStrategy === 'native' ? 'แม่แบบนี้สร้างในระบบ: ไฟล์ Word จะถูกสร้างตามมาตรฐานโรงเรียน (A4 · TH SarabunPSK 16 pt)' : 'แม่แบบนี้มีไฟล์ต้นฉบับ: ระบบจะเติมข้อมูลลงไฟล์เดิมโดยไม่เปลี่ยนรูปแบบ'}
      canRender={!!renderer} rendering={rendering} onRender={() => void renderPages()}
      renderedPages={renderedHere?.pages ?? []} rendererName={renderedHere?.rendererLabel ?? null}
      renderStale={renderStale} renderFontFallback={renderedHere?.fontFallback ?? []}
      onDownloadPdf={renderedHere?.pdf.length ? () => void import('../export/native-docx.ts').then(({ downloadFile }) => downloadFile(renderedHere.pdf, `${fileName}.pdf`, 'application/pdf')) : undefined}
    >
      {pageLayout ? (
        <>
          <LayoutPreview layout={pageLayout} fontReady={fontReady} schoolLogo={school.logo} baseline={baseline} />
          {pageLayout.blanks.length > 0 && (
            <p className="mx-auto mt-2 max-w-[640px] text-center text-[11px] text-muted-foreground" data-testid="layout-blanks">
              ช่องที่ยังเว้นไว้ในหน้ากระดาษ ({pageLayout.blanks.length}): {pageLayout.blanks.slice(0, 6).join(' · ')}{pageLayout.blanks.length > 6 ? ' …' : ''}
            </p>
          )}
        </>
      ) : (
        <DocumentPreview
          heading={doc.title} schema={version.fieldSchema} data={shown.data} formatters={version.formatters} numeralStyle={doc.numeralStyle}
          watermark={doc.status === 'draft' ? 'ฉบับร่าง' : doc.status === 'cancelled' ? 'ยกเลิก' : null}
        />
      )}
    </PreviewFrame>
  )

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[560px] flex-col gap-3">
      <WorkspaceLayout
        header={
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={clearSelection}><ArrowLeft />คลังเอกสาร</Button>
            <span className="truncate text-sm font-semibold">{doc.title}</span>
            {template && <VerificationBadge status={verificationOf(version)} />}
            <span className={cn('text-xs', validation.ok ? 'text-muted-foreground' : 'text-amber-600')}>{validationSummary(validation)}</span>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void exportDocx()}><FileDown />ส่งออก Word</Button>
          </div>
        }
        form={form}
        assistant={assistant}
        // a document without a page of its own keeps the ordinary preview in every mode
        preview={committeePage ?? (mode !== 'form' && pageLayout ? pageEditor : mode !== 'form' && editBlock ? <div className="space-y-2">{pageEditor}{preview}</div> : preview)}
        toolbar={pageToolbar}
        builder={committeeBuilder ? { label: 'จัดคณะกรรมการ', short: 'จัดกรรมการ', content: committeeBuilder } : examBuilder ? { label: 'จัดข้อสอบ', short: 'จัดข้อสอบ', content: examBuilder } : lessonBuilder ? { label: 'จัดแผนการสอน', short: 'จัดแผน', content: lessonBuilder } : undefined}
        mode={mode}
        onModeChange={setMode}
      />
      {settingsOpen && pageLayout && (
        <TemplateSettingsDialog
          open onOpenChange={setSettingsOpen} style={pageLayout.style} templateStyle={templateStyle}
          changed={!!pageFormatValue(doc.data)} templateName={template?.name ?? doc.title} busy={busy || !formatSupported}
          onStyle={(change) => savePageEdit((data) => styleCommand(data, change))}
          onReset={() => savePageEdit(() => resetCommand())}
          exam={layoutKeyOf(version.fieldSchema) === 'exam' ? { data: doc.data, onSet: (key, value) => savePageEdit(() => (value === null ? { type: 'clear_field', path: [key] } : { type: 'set_field', path: [key], value })) } : undefined}
          onSaveAsTemplate={(name) => {
            setSettingsOpen(false)
            void run(async () => {
              await api.createTemplateDraft({
                name, description: `รูปแบบหน้ากระดาษที่บันทึกจากเอกสาร “${doc.title}”`, categoryKey: doc.categoryKey, renderStrategy: 'native',
                sourceFileId: null, instrumentedFileId: null, repeatableBlocks: version.repeatableBlocks, formatters: version.formatters, mappings: [],
                fieldSchema: { ...version.fieldSchema, 'x-style': templateStyleFrom(version.fieldSchema, doc.data) },
                notes: `สร้างจากแม่แบบ “${template?.name ?? ''}” โดยบันทึกรูปแบบหน้ากระดาษเป็นค่าเริ่มต้น`,
              })
            }, `บันทึกแม่แบบใหม่ “${name}” เป็นฉบับร่างแล้ว`)
          }}
        />
      )}

      {picker && registry && (
        <StaffPickerDialog open onOpenChange={(open) => !open && setPicker(null)} registry={registry} initialSelected={picker.initial}
          asOf={doc.data.issueDate ? String(doc.data.issueDate) : undefined}
          onPick={(people) => {
            picker.apply(people)
            clearStaffSelection()
          }} />
      )}
      {previousPick && (
        <PreviousTextDialog open onOpenChange={(open) => !open && setPreviousPick(null)} label={previousPick.label}
          items={previousTexts(documents, doc, previousPick.path)} onPick={(text) => previousPick.apply(text)} />
      )}
      {sourcePick && registry && (
        <SourcePickerDialog open onOpenChange={(open) => !open && setSourcePick(null)} registry={registry}
          sourceKey={sourcePick.sourceKey} filters={sourcePick.filters} multiple={sourcePick.multiple}
          onPick={(records) => sourcePick.apply(records)} />
      )}
    </div>
  )
}

/** the same field in the user's other documents of the same type — distinct, newest first; a lookup, never generated */
function previousTexts(documents: SmartDocument[], current: SmartDocument, path: (string | number)[]): PreviousText[] {
  const seen = new Set<string>()
  const out: PreviousText[] = []
  for (const other of [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    if (other.id === current.id || other.categoryKey !== current.categoryKey) continue
    const value = getAt(other.data, path)
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push({ documentId: other.id, documentTitle: other.title, text })
  }
  return out
}

function SectionChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn('rounded-full border px-2.5 py-1 text-xs transition-colors', active ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted')}>
      {label}
    </button>
  )
}

function DocumentToolbar({
  document, busy, canFinalize, missing, onMeta, onFinalize, onDelete, onCancel,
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
        <Input value={title} aria-label="ชื่อเอกสาร" disabled={!isDraft || busy} onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== document.title && onMeta({ title })} className="h-9 min-w-0 flex-1 font-semibold" />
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
        <span className="text-xs tabular-nums text-muted-foreground">ฉบับที่ {document.headSeq}</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {isDraft && (
            <>
              <Button type="button" size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={onDelete}><Trash2 />ลบฉบับร่าง</Button>
              <Button type="button" size="sm" disabled={busy || !canFinalize} onClick={onFinalize} title={canFinalize ? undefined : `ยังขาดข้อมูลที่จำเป็น ${missing} ช่อง`}>
                <CheckCircle2 />ยืนยันฉบับจริง
              </Button>
            </>
          )}
          {document.status === 'final' && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}><XCircle />ยกเลิกเอกสาร</Button>
          )}
        </div>
      </div>
      {isDraft && missing > 0 && <p className="text-xs text-muted-foreground">ยังขาดข้อมูลที่จำเป็น {missing} ช่อง — บันทึกเป็นฉบับร่างได้ แต่ยืนยันฉบับจริงไม่ได้</p>}
    </div>
  )
}
