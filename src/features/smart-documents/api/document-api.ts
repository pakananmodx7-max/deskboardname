import {
  applyAndValidate,
  applyCommands,
  diffData,
  DocumentCoreError,
  emptyDataFor,
  validateForSave,
  type ChangeSet,
  type DataChange,
  type DocumentCommand,
  type JsonObject,
  type NumeralStyle,
  type SmartDocument,
  type SourceFile,
  type SourceFormat,
  type MappingTargetKind,
  type TemplateVersion,
} from '../core/index.ts'
import { buildCapabilityRegistry, type TemplateFacts } from '../fidelity/capabilities.ts'
import type { SmartDocStore, TemplateDraftInput, VerificationInput } from './store.ts'

/**
 * Document API — the one entry point for every document operation, used by
 * the Manual Editor today and by Hermes later (through an Edge Function that
 * calls the same functions; ADR-0004, ADR-0005). It applies commands with
 * the shared reducer, validates against the template schema, and lets the
 * store enforce permissions, draft status and optimistic locking.
 *
 * Deterministic operations (change year/dates, reuse, move people, export)
 * never involve a language model.
 */

export interface LoadedDocument {
  document: SmartDocument
  version: TemplateVersion
}

export interface ChangeSetReview {
  changeSet: ChangeSet
  /** Result of applying the proposal to the CURRENT document data. */
  after: JsonObject
  changes: DataChange[]
  /** The document moved on since the proposal was made. */
  stale: boolean
  /** Applying failed (e.g. the list it edits no longer has that item). */
  error: string | null
}

const SOURCE_MIME: Record<SourceFormat, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
}
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024

export function sourceFormatOf(fileName: string): SourceFormat | null {
  const ext = fileName.toLowerCase().split('.').pop()
  return ext === 'docx' || ext === 'xlsx' || ext === 'pdf' ? ext : null
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export interface DocumentApiOptions {
  /**
   * Turns a proposal's commands into plain Document Commands against the document as it is now —
   * used for proposals that carry a prebuilt intent (agent/expand-intents.ts). Absent = commands as stored.
   */
  expand?: (commands: readonly unknown[], loaded: LoadedDocument) => Promise<DocumentCommand[]>
}

export function createDocumentApi(store: SmartDocStore, options: DocumentApiOptions = {}) {
  const expand = async (commands: readonly unknown[], loaded: LoadedDocument): Promise<DocumentCommand[]> =>
    options.expand ? options.expand(commands, loaded) : (commands as DocumentCommand[])

  async function load(documentId: string): Promise<LoadedDocument> {
    const document = await store.getDocument(documentId)
    if (!document) throw new DocumentCoreError('not_found', 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์')
    const version = await store.getTemplateVersion(document.templateVersionId)
    if (!version) throw new DocumentCoreError('not_found', 'ไม่พบแบบฟอร์มของเอกสาร')
    return { document, version }
  }

  function assertDraft(document: SmartDocument) {
    if (document.status !== 'draft') throw new DocumentCoreError('not_draft', 'แก้ไขได้เฉพาะฉบับร่าง')
  }

  async function reviewChangeSet(changeSet: ChangeSet, loaded?: LoadedDocument): Promise<ChangeSetReview> {
    const current = loaded ?? (await load(changeSet.documentId))
    const { document, version } = current
    try {
      const after = applyCommands(document.data, await expand(changeSet.commands, current), version.fieldSchema)
      return { changeSet, after, changes: diffData(document.data, after), stale: changeSet.baseSeq !== document.headSeq, error: null }
    } catch (err) {
      return { changeSet, after: document.data, changes: [], stale: changeSet.baseSeq !== document.headSeq, error: (err as Error).message }
    }
  }

  return {
    store,

    listCategories: () => store.listCategories(),
    listTemplates: () => store.listTemplates(),
    listTemplateVersions: (templateId: string) => store.listTemplateVersions(templateId),
    listDocuments: () => store.listDocuments(),
    listRevisions: (documentId: string) => store.listRevisions(documentId),
    listChangeSets: (documentId: string) => store.listChangeSets(documentId),
    listSourceFiles: () => store.listSourceFiles(),
    load,

    /** Newest verified version of a template (what new documents use). */
    async latestVerifiedVersion(templateId: string): Promise<TemplateVersion | null> {
      const versions = await store.listTemplateVersions(templateId)
      return versions.filter((v) => v.status === 'verified').sort((a, b) => b.version - a.version)[0] ?? null
    },

    /**
     * The version a document is made from. Normally the latest verified one. A template the teacher
     * imported themselves has only a draft version until it is verified — and the database lets its
     * owner use that draft (smart_doc_create_document: "template editors trying out their own draft").
     * Without this the file a teacher imported could be listed but never used.
     */
    async latestUsableVersion(template: { id: string; visibility: string }): Promise<TemplateVersion | null> {
      const versions = (await store.listTemplateVersions(template.id)).sort((a, b) => b.version - a.version)
      return versions.find((v) => v.status === 'verified') ?? (template.visibility === 'private' ? (versions.find((v) => v.status === 'draft') ?? null) : null)
    },

    async createDocument(input: {
      templateVersionId: string
      title: string
      data?: JsonObject
      academicYear?: string | null
      semester?: string | null
      numeralStyle?: NumeralStyle
    }): Promise<SmartDocument> {
      const version = await store.getTemplateVersion(input.templateVersionId)
      if (!version) throw new DocumentCoreError('not_found', 'ไม่พบแบบฟอร์ม')
      const data = input.data ?? emptyDataFor(version.fieldSchema)
      const issues = validateForSave(version.fieldSchema, data, false)
      if (issues.length) throw new DocumentCoreError('validation_failed', issues[0].message, issues)
      return store.createDocument({
        templateVersionId: version.id,
        title: input.title.trim(),
        data,
        academicYear: input.academicYear ?? null,
        semester: input.semester ?? null,
        numeralStyle: input.numeralStyle ?? 'thai',
      })
    },

    /** Apply commands now (Manual Editor path). One revision per call. */
    async executeCommands(documentId: string, commands: DocumentCommand[], expectedSeq?: number): Promise<SmartDocument> {
      if (commands.length === 0) throw new DocumentCoreError('invalid_command', 'ไม่มีคำสั่ง')
      const { document, version } = await load(documentId)
      assertDraft(document)
      const baseSeq = expectedSeq ?? document.headSeq
      if (baseSeq !== document.headSeq) throw new DocumentCoreError('conflict', 'เอกสารถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดฉบับล่าสุด')
      const dataAfter = applyAndValidate(document.data, commands, version.fieldSchema)
      const command: DocumentCommand = commands.length === 1 ? commands[0] : { type: 'batch', commands }
      return store.commitRevision(documentId, baseSeq, command, dataAfter)
    },

    /** Propose commands for review (Hermes path; a person may also use it). */
    async proposeChangeSet(documentId: string, commands: DocumentCommand[], summary: string): Promise<ChangeSet> {
      const { document, version } = await load(documentId)
      assertDraft(document)
      // dry run: a proposal that cannot apply cleanly is rejected up front
      applyAndValidate(document.data, commands, version.fieldSchema)
      return store.proposeChangeSet(documentId, document.headSeq, commands, summary)
    },

    reviewChangeSet,

    async acceptChangeSet(changeSet: ChangeSet): Promise<SmartDocument> {
      const loaded = await load(changeSet.documentId)
      assertDraft(loaded.document)
      if (changeSet.status !== 'pending') throw new DocumentCoreError('invalid_command', 'ข้อเสนอนี้ได้รับการตัดสินแล้ว')
      // a prebuilt intent is compiled now, against the document as it is at this moment; what is
      // recorded in the revision is the resulting commands, so history shows exactly what was applied
      const commands = await expand(changeSet.commands, loaded)
      const dataAfter = applyAndValidate(loaded.document.data, commands, loaded.version.fieldSchema)
      return store.commitRevision(
        changeSet.documentId,
        loaded.document.headSeq,
        { type: 'apply_change_set', changeSetId: changeSet.id, commands },
        dataAfter,
        changeSet.id,
      )
    },

    rejectChangeSet: (changeSetId: string) => store.rejectChangeSet(changeSetId),

    async restoreRevision(documentId: string, seq: number): Promise<SmartDocument> {
      const revision = (await store.listRevisions(documentId)).find((r) => r.seq === seq)
      if (!revision) throw new DocumentCoreError('not_found', 'ไม่พบฉบับที่เลือก')
      return this.executeCommands(documentId, [{ type: 'restore_revision', seq, data: revision.dataAfter }])
    },

    /** "Use last year's document": clone, then move every year/date field by `shiftYears`. */
    async reuseDocument(sourceDocumentId: string, options: { title?: string; shiftYears?: number } = {}): Promise<SmartDocument> {
      const copy = await store.cloneDocument(sourceDocumentId, options.title ?? null)
      if (!options.shiftYears) return copy
      const shifted = await this.executeCommands(copy.id, [{ type: 'shift_year', delta: options.shiftYears }])
      const nextYear = copy.academicYear && /^\d{4}$/.test(copy.academicYear) ? String(Number(copy.academicYear) + options.shiftYears) : copy.academicYear
      return store.updateDocumentMeta(shifted.id, { title: shifted.title, academicYear: nextYear, semester: shifted.semester, numeralStyle: shifted.numeralStyle })
    },

    async updateMeta(documentId: string, meta: { title: string; academicYear: string | null; semester: string | null; numeralStyle: NumeralStyle }) {
      if (!meta.title.trim()) throw new DocumentCoreError('validation_failed', 'กรุณาตั้งชื่อเอกสาร')
      return store.updateDocumentMeta(documentId, { ...meta, title: meta.title.trim() })
    },

    /** Finalize requires every required field (drafts may be incomplete). */
    async finalize(documentId: string): Promise<SmartDocument> {
      const { document, version } = await load(documentId)
      assertDraft(document)
      const issues = validateForSave(version.fieldSchema, document.data, true)
      if (issues.length) throw new DocumentCoreError('validation_failed', issues[0].message, issues)
      return store.finalizeDocument(documentId, document.headSeq)
    },

    cancel: (documentId: string, reason: string) => store.cancelDocument(documentId, reason),
    deleteDraft: (documentId: string) => store.deleteDraft(documentId),

    /** Import path: a new template whose version 1 stays `draft` (see store.ts). */
    createTemplateDraft: (input: TemplateDraftInput) => store.createTemplateDraft(input),

    /* ── Template verification (migration 0036) ─────────────────────── */
    listVerifications: (versionId: string) => store.listVerifications(versionId),
    recordVerification: (input: VerificationInput) => store.recordVerification(input),
    canReviewTemplate: (versionId: string) => store.canReviewTemplate(versionId),

    /**
     * Capability report of a template version: what its structure allows,
     * with the status of each capability derived from the recorded
     * evidence. The same rule as smart_doc_verification_status() in 0036 —
     * a synthetic test never raises a status, and 'verified' needs a
     * person's sign-off.
     */
    async capabilityReport(versionId: string, facts: Omit<TemplateFacts, 'mappings' | 'repeatableBlocks'> & Partial<Pick<TemplateFacts, 'mappings' | 'repeatableBlocks'>>) {
      const version = await store.getTemplateVersion(versionId)
      if (!version) throw new DocumentCoreError('not_found', 'ไม่พบแม่แบบ')
      const records = await store.listVerifications(versionId)
      // A template built in the system has no anchors: its fields ARE its
      // slots, so the capability report reads them from the schema instead
      // of reporting "no field of this kind" for every capability.
      const mappings =
        facts.mappings ??
        (version.mappings.length > 0
          ? version.mappings
          : version.renderStrategy === 'native'
            ? nativeSlots(version)
            : version.mappings)
      return buildCapabilityRegistry(
        {
          ...facts,
          mappings,
          repeatableBlocks: facts.repeatableBlocks ?? version.repeatableBlocks,
        },
        records.map((r) => ({ capability: r.capability, kind: r.kind, result: r.result, at: r.reviewedAt, ref: r.note || (r.evidence.case as string) || '' })),
      )
    },

    readSourceFile: (sourceFileId: string) => store.readSourceFile(sourceFileId),

    async importSourceFile(file: File): Promise<SourceFile> {
      const format = sourceFormatOf(file.name)
      if (!format) throw new DocumentCoreError('validation_failed', 'รองรับเฉพาะไฟล์ Word (.docx), Excel (.xlsx) และ PDF')
      if (file.size <= 0) throw new DocumentCoreError('validation_failed', 'ไฟล์ว่างเปล่า')
      if (file.size > MAX_SOURCE_BYTES) throw new DocumentCoreError('validation_failed', 'ไฟล์ใหญ่เกิน 20 MB')
      return store.registerSourceFile({
        fileName: file.name,
        format,
        mimeType: SOURCE_MIME[format],
        sizeBytes: file.size,
        sha256: await sha256Hex(file),
        body: file,
      })
    },
  }
}

export type DocumentApi = ReturnType<typeof createDocumentApi>

/** field paths of a native template, as the slots they are */
function nativeSlots(version: TemplateVersion): { fieldKey: string; formatter: string | null; targetKind: MappingTargetKind }[] {
  const keys = new Set<string>([...Object.keys(version.fieldSchema.properties ?? {}), ...Object.keys(version.formatters)])
  return [...keys].map((fieldKey) => ({ fieldKey, formatter: version.formatters[fieldKey] ?? null, targetKind: 'native_slot' as const }))
}
