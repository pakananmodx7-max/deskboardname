/**
 * Phase 4 Interface Contract (ADR-0018 §7).
 *
 * The services the Dynamic Document Workspace will call. Types only — the
 * functions that implement them already exist in fidelity/ and core/ and
 * are named next to each method. The UI depends on these interfaces, never
 * on a document type, so new forms need no change here.
 *
 * Rules that hold for every service:
 *   · the original file is never modified; every write is a Document Command
 *     or a new template version
 *   · anything proposed by rules or by Hermes arrives as a Proposal /
 *     Change Set the user accepts or rejects
 *   · nothing is invented: a value the database does not hold is `null`
 *     with status "input"
 */

import type { ChangeSet, DataSourceRegistry, DocumentCommand, FieldMapping, FieldSchema, JsonObject, NumeralStyle, RepeatableBlock, SmartDocument, SourceFormat, TemplateVersion, ValidationIssue } from '../../core/index.ts'
import type { AdaptationExportCheck, ImageDecision, SourceSchoolTraces } from '../adaptation-export.ts'
import type { AdaptationPlan, SchoolContext } from '../adaptation.ts'
import type { DocumentProfile } from '../analysis/profile.ts'
import type { TemplateCapabilities, VerificationEvidence } from '../capabilities.ts'
import type { Finding, ValidationReport } from '../checks/types.ts'
import type { DocxComparison } from '../docx/compare.ts'
import type { FillReport } from '../docx/fill.ts'
import type { DocxImage } from '../docx/images.ts'
import type { ParagraphInfo } from '../docx/inspect.ts'
import type { AnchorSpec } from '../docx/instrument.ts'
import type { FormatDeviations, ImportOptions } from '../docx/standardize.ts'
import type { FontPolicyResult } from '../fonts/policy.ts'
import type { Proposal } from '../intents.ts'
import type { LayoutFinding } from '../layout/types.ts'
import type { Capability, WorkingMode } from '../modes.ts'
import type { PdfInspection } from '../pdf/inspect.ts'
import type { RendererId, RenderResult } from '../rendering/contract.ts'

// ── 1. Template Import ────────────────────────────────────────────────

export interface ImportAnalysis {
  format: SourceFormat
  sha256: string
  /** check set that applies; "unknown" still gets every engine capability */
  profile: DocumentProfile
  /** DOCX: paragraphs the mapping screen shows; PDF: triage result */
  paragraphs?: ParagraphInfo[]
  pdf?: PdfInspection
  images: DocxImage[]
  /** differences from the school standard — reported, never applied by themselves */
  deviations: FormatDeviations | null
  fonts: FontPolicyResult
  /** another school's form? (drives the suggested mode) */
  sourceSchool: { name: string; variants: string[] } | null
  suggestedMode: { mode: WorkingMode; reason: string }
  /** data read from the source (people, dates, items) — a starting point the user reviews */
  extractedData: JsonObject
  findings: Finding[]
}

export interface TemplateImportService {
  /** inspectDocx / inspectPdf / inspectXlsx · detectDocumentProfile · detectFormatDeviations · evaluateFontPolicy · analyzeOrderRows / analyzeExamParagraphs */
  analyze(file: Uint8Array, fileName: string): Promise<ImportAnalysis>
  /** applyImportOptions — only what the user ticked; returns the bytes to keep as the template source (the upload itself is stored untouched) */
  applyImportOptions(file: Uint8Array, options: ImportOptions): Promise<{ bytes: Uint8Array; changed: string[] }>
  /** instrumentDocx — places anchors in a COPY; fails when a spec no longer matches the file */
  instrument(file: Uint8Array, anchors: AnchorSpec[]): Promise<{ instrumented: Uint8Array; anchors: { name: string; text: string }[] }>
  /** stores source + instrumented file and creates a DRAFT template version (smart_doc_* RPCs of 0034) */
  saveDraftTemplate(input: { name: string; categoryKey: string; source: Uint8Array; instrumented: Uint8Array; fieldSchema: FieldSchema; mappings: Omit<FieldMapping, 'id'>[]; repeatableBlocks: RepeatableBlock[] }): Promise<TemplateVersion>
}

// ── 2. Dynamic Field Editor ───────────────────────────────────────────

export interface FieldEditorService {
  /** the form is generated from the version's field schema (ui/dynamic-form.tsx) */
  schemaOf(version: TemplateVersion): FieldSchema
  /** validateData — the same rules the server enforces */
  validate(version: TemplateVersion, data: JsonObject): ValidationIssue[]
  /** every edit is a Document Command (createDocumentApi(...).applyCommand) */
  apply(documentId: string, baseSeq: number, command: DocumentCommand): Promise<SmartDocument>
  /** values from the Data Source Registry (staff, school, semester, subjects…) under the user's rights */
  sources: DataSourceRegistry
}

/** optional sections of a template (e.g. lesson-plan headings): shown/hidden without touching numbering by hand */
export interface SectionToggle { key: string; label: string; enabled: boolean; required: boolean; order: number }

// ── 3. Repeatable Blocks ──────────────────────────────────────────────

export interface RepeatableBlockService {
  /** blocks of a version with their nesting and numbering (binding.manifestFor, numbering.assignStarts) */
  describe(version: TemplateVersion): { block: RepeatableBlock; parent: string | null; itemCount: (data: JsonObject) => number }[]
  /** add / remove / move / transfer = add_block_item · remove_block_item · move_block_item · transfer_block_item */
  commands: { add: DocumentCommand; remove: DocumentCommand; move: DocumentCommand; transfer: DocumentCommand }
  /** numbers shown in the form are computed, never typed (renderDataFor) */
  numbersFor(version: TemplateVersion, data: JsonObject, numerals: NumeralStyle): Record<string, string[]>
}

// ── 4. Document Preview ───────────────────────────────────────────────

export interface PreviewService {
  /** fillDocx / patchXlsx / fillPdfForm / overlayPdf — bytes produced from the ORIGINAL file */
  produce(version: TemplateVersion, data: JsonObject, numerals: NumeralStyle): Promise<{ bytes: Uint8Array; format: SourceFormat; report: FillReport | null }>
  /** fast, approximate view while typing (HTML from the DOCX) — always labelled "ตัวอย่างโดยประมาณ" */
  quickPreview(bytes: Uint8Array): Promise<{ html: string; approximate: true }>
  /** true pages from a renderer (rendering/contract.ts); unavailable → the UI offers the DOCX download instead */
  renderedPreview(bytes: Uint8Array, renderer?: RendererId): Promise<RenderResult | { unavailable: true; reason: string }>
  /** the untouched original, for side-by-side */
  original(version: TemplateVersion): Promise<Uint8Array>
}

// ── 5. Repair & Complete ──────────────────────────────────────────────

export interface RepairService {
  /** check set chosen by profile: checkCommitteeDocument / checkExamDocument / … */
  check(profile: DocumentProfile, data: JsonObject, context: { schoolName?: string }): ValidationReport
  /** applyFixes / renumber — proposals of deterministic fixes only */
  proposeFixes(findings: Finding[], rules?: string[]): Proposal
  /** findings with needs = "hermes" are forwarded in Phase 6; before that the UI lists them as "ต้องเติมเอง" */
  pendingForHermes(findings: Finding[]): Finding[]
}

// ── 6. School Adaptation ──────────────────────────────────────────────

export interface SchoolAdaptationService {
  /** SchoolContext is read from School Profile / Signers / Staff Directory (Phase 2) through the registry */
  context(sources: DataSourceRegistry): Promise<SchoolContext>
  /** planSchoolAdaptation — replacements + staff slots by role; missing data = "input" */
  plan(data: JsonObject, context: SchoolContext): AdaptationPlan
  /** listDocxImages — every picture needs a decision before export */
  images(file: Uint8Array): Promise<DocxImage[]>
  /** removeDocxImages / replaceDocxImage — changes the FILE */
  applyImageDecisions(file: Uint8Array, decisions: Record<string, ImageDecision>, replacements: Record<string, { bytes: Uint8Array; extension: 'png' | 'jpeg' | 'jpg' }>): Promise<Uint8Array>
  /** checkAdaptationExport — reads the output file; export is refused while `exportable` is false */
  exportGate(output: Uint8Array, source: SourceSchoolTraces, decisions: Record<string, ImageDecision>): Promise<AdaptationExportCheck>
}

// ── 7. Hermes Change Sets ─────────────────────────────────────────────

export interface ChangeSetService {
  /** proposals from deterministic intents (intents.ts) and, from Phase 6, from Hermes — same shape */
  propose(documentId: string, baseSeq: number, proposal: Proposal, actor: 'user' | 'agent'): Promise<ChangeSet>
  list(documentId: string): Promise<ChangeSet[]>
  /** before/after of one change set without applying it (reducer on a copy + diffData) */
  preview(documentId: string, changeSetId: string): Promise<{ before: JsonObject; after: JsonObject; changes: { path: string; before: string; after: string; category: Proposal['category'] }[] }>
  accept(changeSetId: string): Promise<SmartDocument>
  reject(changeSetId: string): Promise<void>
}

// ── 8. Validation Report ──────────────────────────────────────────────

export interface ValidationReportView {
  /** content: deterministic check set of the profile */
  content: ValidationReport
  /** schema: required fields, types (validateData) */
  schema: ValidationIssue[]
  /** layout: preflight (before rendering) and post-render checks when a rendering exists */
  layout: LayoutFinding[]
  fonts: FontPolicyResult
  /** Mode C only */
  adaptation: AdaptationExportCheck | null
  /** changes since the original, in the four categories the product keeps apart */
  changes: { layoutFidelity: number; contentCorrection: number; schoolDataReplacement: number; structuralChange: number }
  /** what blocks export (errors) vs what is only shown (warnings/info) */
  blocking: Finding[]
}

export interface ValidationService {
  /** runs everything that needs no renderer; safe to call on every change */
  report(version: TemplateVersion, data: JsonObject, mode: WorkingMode, capabilities: Capability[]): Promise<ValidationReportView>
  /** compareDocx / compareXlsx against the original */
  structuralDiff(original: Uint8Array, output: Uint8Array): Promise<DocxComparison>
}

// ── 9. Template Verification ──────────────────────────────────────────

export interface TemplateVerificationService {
  /** buildCapabilityRegistry — status per capability; "verified" needs a real-file test AND a person */
  capabilities(version: TemplateVersion): Promise<TemplateCapabilities>
  /** runs the fidelity cases on the template's own source in the browser (identity, year, items) and records real_file_test evidence */
  runFidelityCases(version: TemplateVersion): Promise<VerificationEvidence[]>
  /** a school user confirms a printed/opened result — recorded as human_review evidence with who and when */
  recordHumanReview(versionId: string, capability: VerificationEvidence['capability'], result: 'pass' | 'fail', note: string): Promise<void>
  /** pending list for the school: templates and capabilities still waiting for a real file or a review */
  pending(): Promise<{ templateId: string; name: string; waitingFor: string[] }[]>
}

// ── 10. Export ────────────────────────────────────────────────────────

export type ExportTarget = 'docx' | 'xlsx' | 'pdf'

export interface ExportDecision {
  allowed: boolean
  /** why not, in the user's language (validation errors, adaptation gate, missing fonts for a verified PDF) */
  reasons: string[]
  /** shown with the file: "ตัวอย่าง", font substitution, unverified template */
  labels: string[]
}

export interface ExportService {
  /** export of DOCX/XLSX is always offered (the user's Word/Excel renders); PDF follows the renderer and font policy */
  canExport(target: ExportTarget, report: ValidationReportView, capabilities: TemplateCapabilities): ExportDecision
  export(documentId: string, target: ExportTarget): Promise<{ bytes: Uint8Array; fileName: string; labels: string[] }>
  /** finalising stores the produced file and locks the revision (existing finalize RPC) */
  finalize(documentId: string): Promise<SmartDocument>
}

/** everything the workspace needs, in one place */
export interface DocumentWorkspaceServices {
  import: TemplateImportService
  fields: FieldEditorService
  blocks: RepeatableBlockService
  preview: PreviewService
  repair: RepairService
  adaptation: SchoolAdaptationService
  changeSets: ChangeSetService
  validation: ValidationService
  verification: TemplateVerificationService
  export: ExportService
}
