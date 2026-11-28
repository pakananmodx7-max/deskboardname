import type {
  ChangeSet,
  DocumentCategory,
  DocumentCommand,
  DocumentRevision,
  DocumentTemplate,
  JsonObject,
  NumeralStyle,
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

  listSourceFiles(): Promise<SourceFile[]>
  registerSourceFile(input: SourceFileInput): Promise<SourceFile>
}
