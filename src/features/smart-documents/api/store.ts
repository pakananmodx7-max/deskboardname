import type { CapabilityKey, VerificationEvidence } from '../fidelity/capabilities.ts'
import type { RendererId } from '../fidelity/rendering/contract.ts'
import type {
  ChangeSet,
  DocumentCategory,
  DocumentCommand,
  DocumentRevision,
  DocumentTemplate,
  FieldMapping,
  FieldSchema,
  JsonObject,
  NumeralStyle,
  RenderStrategy,
  RepeatableBlock,
  SmartDocument,
  SourceFile,
  SourceFormat,
  TemplateVersion,
} from '../core/index.ts'

/**
 * Persistence primitives of the Document Core. Two implementations:
 *   - supabase-store.ts: the RPCs and RLS-protected tables of migration 0034
 *     (the server is the authority on permissions, draft status and locking)
 *   - memory-store.ts: Demo Mode / Preview, same rules in memory, no network
 * Business logic (reducer, validation, change review) lives in
 * document-api.ts on top of this interface, so both behave the same.
 */

export interface CreateDocumentInput {
  templateVersionId: string
  title: string
  data: JsonObject
  academicYear: string | null
  semester: string | null
  numeralStyle: NumeralStyle
}

export interface DocumentMetaInput {
  title: string
  academicYear: string | null
  semester: string | null
  numeralStyle: NumeralStyle
}

export interface SourceFileInput {
  fileName: string
  format: SourceFormat
  mimeType: string
  sizeBytes: number
  sha256: string
  body: Blob
}

/**
 * A template imported from a real file, saved as version 1 in `draft`
 * status. Only a human review can move it on (0034's
 * smart_doc_transition_template_version), so nothing an import produces
 * can create documents until someone verifies it.
 */
export interface TemplateDraftInput {
  name: string
  description: string
  categoryKey: string
  renderStrategy: RenderStrategy
  sourceFileId: string | null
  instrumentedFileId: string | null
  fieldSchema: FieldSchema
  repeatableBlocks: RepeatableBlock[]
  formatters: Record<string, string>
  notes: string
  mappings: Omit<FieldMapping, 'id'>[]
}

/**
 * One recorded test or sign-off for a template version (migration 0036).
 * `kind: 'synthetic_test'` never raises a status — the rule lives in
 * fidelity/capabilities.ts and in smart_doc_verification_status().
 */
export interface VerificationRecord {
  id: string
  versionId: string
  capability: CapabilityKey
  kind: VerificationEvidence['kind']
  result: 'pass' | 'fail'
  renderer: RendererId | 'none'
  fonts: { family: string; version?: string; sha256?: string }[]
  evidence: JsonObject
  sourceFileId: string | null
  reviewerId: string | null
  reviewedAt: string
  note: string
}

export type VerificationInput = Omit<VerificationRecord, 'id' | 'reviewerId' | 'reviewedAt'>

export interface SmartDocStore {
  readonly mode: 'demo' | 'supabase'
  currentUserId(): Promise<string | null>

  listCategories(): Promise<DocumentCategory[]>
  listTemplates(): Promise<DocumentTemplate[]>
  listTemplateVersions(templateId: string): Promise<TemplateVersion[]>
  getTemplateVersion(versionId: string): Promise<TemplateVersion | null>

  listDocuments(): Promise<SmartDocument[]>
  getDocument(documentId: string): Promise<SmartDocument | null>
  listRevisions(documentId: string): Promise<DocumentRevision[]>
  listChangeSets(documentId: string): Promise<ChangeSet[]>

  createDocument(input: CreateDocumentInput): Promise<SmartDocument>
  commitRevision(documentId: string, baseSeq: number, command: DocumentCommand, dataAfter: JsonObject, changeSetId?: string): Promise<SmartDocument>
  proposeChangeSet(documentId: string, baseSeq: number, commands: DocumentCommand[], summary: string): Promise<ChangeSet>
  rejectChangeSet(changeSetId: string): Promise<ChangeSet>
  updateDocumentMeta(documentId: string, meta: DocumentMetaInput): Promise<SmartDocument>
  finalizeDocument(documentId: string, baseSeq: number): Promise<SmartDocument>
  cancelDocument(documentId: string, reason: string): Promise<SmartDocument>
  deleteDraft(documentId: string): Promise<void>
  cloneDocument(sourceDocumentId: string, title: string | null): Promise<SmartDocument>

  createTemplateDraft(input: TemplateDraftInput): Promise<{ template: DocumentTemplate; version: TemplateVersion }>

  /** Verification evidence of a template version (migration 0036) */
  listVerifications(versionId: string): Promise<VerificationRecord[]>
  recordVerification(input: VerificationInput): Promise<VerificationRecord>
  /** may the current user sign off a human review of this version? */
  canReviewTemplate(versionId: string): Promise<boolean>

  listSourceFiles(): Promise<SourceFile[]>
  /** bytes of a registered source file the user may read — an imported template is filled INTO this file */
  readSourceFile(sourceFileId: string): Promise<Uint8Array>
  registerSourceFile(input: SourceFileInput): Promise<SourceFile>
}
