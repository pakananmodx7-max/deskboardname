/**
 * Universal Document Core — shared types (ADR-0001, ADR-0004, ADR-0012).
 *
 * Everything under core/ is pure TypeScript with relative `.ts` imports
 * only (no `@/` alias, no React, no Supabase), so the same files can be
 * imported by the browser (Vite) and later by a Supabase Edge Function
 * (Deno) that serves Hermes. Nothing here knows about any particular kind
 * of document: an official order, an exam and a worksheet are all just a
 * template version (schema + mappings) and a JSON data object.
 */

// ── JSON values ──────────────────────────────────────────────────────

export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }

/** A path into the document data: object keys and array indexes. */
export type DataPath = (string | number)[]

// ── Field schema (a documented subset of JSON Schema) ─────────────────

export type FieldKind =
  | 'text'
  | 'long-text'
  /** long text with light inline marks (**bold**, *italic*, "- " bullets) */
  | 'rich-text'
  | 'number'
  | 'date'
  /** a Buddhist-era year, e.g. 2569 — what shift_year changes */
  | 'year'
  | 'choice'
  | 'boolean'
  | 'person'
  /** several values chosen from enum or from a data source */
  | 'multi-select'
  /** a list rendered as a grid of rows and columns */
  | 'table'
  /** an image: { name, mime, data } */
  | 'image'
  | 'list'
  | 'group'

export interface FieldSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean'
  title?: string
  description?: string
  properties?: Record<string, FieldSchema>
  required?: string[]
  items?: FieldSchema
  enum?: JsonPrimitive[]
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  minItems?: number
  maxItems?: number
  /** "date" = ISO YYYY-MM-DD (Gregorian, stored); shown in Thai by a formatter. */
  format?: 'date'
  default?: JsonValue
  /** UI hint for the Dynamic Form; does not change validation. */
  'x-kind'?: FieldKind
  /** Display order inside an object (lower first). */
  'x-order'?: number
  /** Placeholder / help text for the form. */
  'x-placeholder'?: string
  /** One line of guidance under the field. */
  'x-help'?: string
  /**
   * Values come from the Data Source Registry (staff, subjects, classrooms,
   * semester …). The form shows a picker instead of a free-text box.
   */
  'x-source'?: { key: string; select?: string; filters?: Record<string, string>; multiple?: boolean }
  /** Section of the form this field belongs to (a heading in the editor). */
  'x-section'?: string
  /**
   * A section (object or list) the user may switch off. Off = the value is
   * cleared / the list is emptied, and everything after it is renumbered.
   */
  'x-optional'?: boolean
  /** For a table: the item keys to show as columns, in order. */
  'x-columns'?: string[]
  /** on the ROOT schema of a template: the native page layout of this document type (layouts/registry.ts) */
  'x-layout'?: string
  /** on the ROOT schema: the number of a school template made from the school's own Word file ("001") */
  'x-template-id'?: string
  /** on the ROOT schema: where the editable parts of a committee-order template are in its original file (school-templates/committee-docx.ts) */
  'x-committee-docx'?: JsonObject
  /** on the ROOT schema: where the editable parts of an activity-order template are in its original file (school-templates/activity-docx.ts) */
  'x-activity-docx'?: JsonObject
  /** on the ROOT schema: typography and page settings of the template (layouts/style.ts) — line spacing, paragraph spacing, indent, margins */
  'x-style'?: JsonObject
  /** a field the Staff Directory fills in when a person is picked; shown only under "แก้เฉพาะเอกสารนี้" */
  'x-bound'?: boolean
  /** the form offers "เลือกจากเอกสารเดิม": text of the same field in the user's earlier documents (no model involved) */
  'x-reuse'?: boolean
  /** a field that is stored but never shown in the form (ids, provenance) */
  'x-hidden'?: boolean
}

// ── Template ─────────────────────────────────────────────────────────

export type TemplateVisibility = 'private' | 'shared' | 'system'
export type TemplateVersionStatus = 'draft' | 'in_review' | 'verified' | 'retired'
export type RenderStrategy = 'docx-patch' | 'xlsx-patch' | 'pdf-overlay' | 'native'
export type SourceFormat = 'docx' | 'xlsx' | 'pdf'

export type MappingTargetKind =
  | 'docx_content_control'
  | 'docx_bookmark'
  | 'xlsx_cell'
  | 'xlsx_defined_name'
  | 'pdf_form_field'
  | 'pdf_coordinates'
  | 'native_slot'

export interface FieldMapping {
  id: string
  /** "title", "members[].name", "header.year" */
  fieldKey: string
  targetKind: MappingTargetKind
  locator: JsonObject
  formatter: string | null
  blockKey: string | null
  sortOrder: number
}

export interface RepeatableBlock {
  key: string
  /** Data path of the array, dot separated ("committee.groups"). */
  path: string
  label?: string
  /** Anchor of the prototype range in the source file (Phase 3). */
  anchor?: JsonObject
  /** How the items of this block are numbered (fidelity/numbering.ts). Default: 1, 2, 3 … restarting in each parent item. */
  numbering?: BlockNumbering
}

export type NumberStyle = 'decimal' | 'thai-letter' | 'lower-alpha' | 'upper-alpha'

export interface BlockNumbering {
  /** counter name; blocks that share a counter (in the same scope) continue each other's numbers. Default: the block key */
  counter?: string
  /**
   * where the counter starts again: "parent" (default) = in every item of the enclosing block,
   * "document" = never (one sequence for the whole document), or the key of an enclosing block
   * (e.g. the section block: numbers restart in each section)
   */
  restart?: 'parent' | 'document' | (string & {})
  /** position among the blocks that share the counter — the reading order, which a table laid out in columns may not follow. Default: declaration order */
  order?: number
  /** first number of the sequence (default 1) */
  start?: number
  /** 1 2 3 · ก ข ค ง · a b c · A B C (digits follow the document's numeral style) */
  style?: NumberStyle
}

export interface DataBinding {
  /** Data Source Registry key, e.g. "semester". */
  source: string
  /** Property of the resolved record to copy, e.g. "academicYear". */
  select?: string
}

export interface TemplateVersion {
  id: string
  templateId: string
  version: number
  status: TemplateVersionStatus
  renderStrategy: RenderStrategy
  sourceFileId: string | null
  instrumentedFileId: string | null
  fieldSchema: FieldSchema
  repeatableBlocks: RepeatableBlock[]
  /** field path → formatter key (see numerals.ts) */
  formatters: Record<string, string>
  dataBindings: Record<string, DataBinding>
  manifestVersion: number
  notes: string
  mappings: FieldMapping[]
  verifiedAt: string | null
  createdAt: string
}

export interface DocumentTemplate {
  id: string
  ownerId: string
  categoryKey: string
  name: string
  description: string
  visibility: TemplateVisibility
  isArchived: boolean
  createdAt: string
  updatedAt: string
}

export interface DocumentCategory {
  key: string
  name: string
  description: string
  sortOrder: number
}

export interface SourceFile {
  id: string
  ownerId: string
  fileName: string
  format: SourceFormat
  mimeType: string
  sizeBytes: number
  sha256: string
  storagePath: string
  createdAt: string
}

// ── Document ─────────────────────────────────────────────────────────

export type DocumentStatus = 'draft' | 'final' | 'cancelled'
export type NumeralStyle = 'thai' | 'arabic' | 'preserve'
export type ActorType = 'user' | 'agent' | 'system'
export type AccessRole = 'owner' | 'editor' | 'viewer'

export interface SmartDocument {
  id: string
  ownerId: string
  templateVersionId: string
  categoryKey: string
  title: string
  status: DocumentStatus
  data: JsonObject
  numeralStyle: NumeralStyle
  academicYear: string | null
  semester: string | null
  sourceDocumentId: string | null
  headSeq: number
  finalizedAt: string | null
  cancelledAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DocumentRevision {
  id: string
  documentId: string
  seq: number
  command: DocumentCommand
  dataAfter: JsonObject
  actorType: ActorType
  actorId: string | null
  changeSetId: string | null
  createdAt: string
}

export type ChangeSetStatus = 'pending' | 'accepted' | 'rejected' | 'superseded'

export interface ChangeSet {
  id: string
  documentId: string
  baseSeq: number
  commands: DocumentCommand[]
  summary: string
  status: ChangeSetStatus
  actorType: 'user' | 'agent'
  proposedBy: string | null
  decidedAt: string | null
  appliedSeq: number | null
  createdAt: string
}

// ── Commands (the single write vocabulary — ADR-0004) ─────────────────

export type DocumentCommand =
  | { type: 'set_field'; path: DataPath; value: JsonValue }
  | { type: 'clear_field'; path: DataPath }
  | { type: 'add_block_item'; path: DataPath; item: JsonValue; index?: number }
  | { type: 'update_block_item'; path: DataPath; index: number; patch: JsonObject }
  | { type: 'move_block_item'; path: DataPath; from: number; to: number }
  /** move an item between two lists (e.g. a person between committee groups) */
  | { type: 'transfer_block_item'; from: { path: DataPath; index: number }; to: { path: DataPath; index?: number } }
  | { type: 'remove_block_item'; path: DataPath; index: number }
  /** value already resolved from the Data Source Registry (deterministic) */
  | { type: 'apply_source'; path: DataPath; value: JsonValue; source: { key: string; id: string | null; asOf?: string } }
  /** change only fields the schema marks as year/date — never free text */
  | { type: 'shift_year'; delta: number }
  | { type: 'restore_revision'; seq: number; data: JsonObject }
  | { type: 'batch'; commands: DocumentCommand[] }
  /** bookkeeping commands written by the server */
  | { type: 'create_from_template'; templateVersionId: string }
  | { type: 'clone_from_document'; sourceDocumentId: string; sourceSeq: number }
  | { type: 'apply_change_set'; changeSetId: string; commands: DocumentCommand[] }

export type DocumentCommandType = DocumentCommand['type']

/** Commands a client (person or agent) may send. The rest are written by the system. */
export const CLIENT_COMMAND_TYPES = [
  'set_field',
  'clear_field',
  'add_block_item',
  'update_block_item',
  'move_block_item',
  'transfer_block_item',
  'remove_block_item',
  'apply_source',
  'shift_year',
  'restore_revision',
  'batch',
] as const satisfies readonly DocumentCommandType[]

// ── Errors ───────────────────────────────────────────────────────────

export type CoreErrorCode =
  | 'invalid_command'
  | 'invalid_path'
  | 'validation_failed'
  | 'not_draft'
  | 'conflict'
  | 'forbidden'
  | 'not_found'
  | 'disabled'
  | 'version_not_verified'

export class DocumentCoreError extends Error {
  readonly code: CoreErrorCode
  readonly details: unknown
  constructor(code: CoreErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'DocumentCoreError'
    this.code = code
    this.details = details
  }
}
