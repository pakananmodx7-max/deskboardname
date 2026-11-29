import type { SupabaseClient } from '@supabase/supabase-js'

import {
  DocumentCoreError,
  type ChangeSet,
  type CoreErrorCode,
  type DocumentCategory,
  type DocumentCommand,
  type DocumentRevision,
  type DocumentTemplate,
  type FieldMapping,
  type FieldSchema,
  type JsonObject,
  type SmartDocument,
  type SourceFile,
  type TemplateVersion,
} from '../core/index.ts'
import type { CreateDocumentInput, DocumentMetaInput, SmartDocStore, SourceFileInput, TemplateDraftInput, VerificationInput, VerificationRecord } from './store.ts'

/**
 * Supabase implementation over migration 0034 (smart_doc_* tables and
 * RPCs). Reads go through RLS; every write that changes a document goes
 * through a SECURITY DEFINER RPC that checks permission, draft status and
 * base_seq. Nothing here bypasses RLS and no service key is involved.
 *
 * Not used anywhere until migration 0034 is applied AND both feature flags
 * are on (VITE_ENABLE_SMART_DOCUMENTS and smart_doc_settings.enabled).
 */

export const SOURCE_BUCKET = 'smart-doc-sources'

interface PgError {
  code?: string
  message?: string
  hint?: string
}

const HINT_CODES: Record<string, CoreErrorCode> = {
  smart_doc_disabled: 'disabled',
  smart_doc_forbidden: 'forbidden',
  smart_doc_conflict: 'conflict',
  smart_doc_not_draft: 'not_draft',
  smart_doc_version_not_verified: 'version_not_verified',
  smart_doc_version_locked: 'forbidden',
  smart_doc_validation_failed: 'validation_failed',
}

export function toCoreError(error: PgError): DocumentCoreError {
  const fromHint = error.hint ? HINT_CODES[error.hint] : undefined
  const code: CoreErrorCode =
    fromHint ?? (error.code === '40001' ? 'conflict' : error.code === '42501' ? 'forbidden' : error.code === 'P0002' ? 'not_found' : 'invalid_command')
  return new DocumentCoreError(code, error.message || 'เกิดข้อผิดพลาด', error)
}

function check<T>(result: { data: T | null; error: PgError | null }): T {
  if (result.error) throw toCoreError(result.error)
  return result.data as T
}

/* eslint-disable @typescript-eslint/no-explicit-any -- row mappers over untyped PostgREST rows */
const mapCategory = (r: any): DocumentCategory => ({ key: r.key, name: r.name, description: r.description, sortOrder: r.sort_order })
const mapTemplate = (r: any): DocumentTemplate => ({
  id: r.id, ownerId: r.owner_id, categoryKey: r.category_key, name: r.name, description: r.description,
  visibility: r.visibility, isArchived: r.is_archived, createdAt: r.created_at, updatedAt: r.updated_at,
})
const mapMapping = (r: any): FieldMapping => ({
  id: r.id, fieldKey: r.field_key, targetKind: r.target_kind, locator: r.locator, formatter: r.formatter, blockKey: r.block_key, sortOrder: r.sort_order,
})
const mapVersion = (r: any): TemplateVersion => ({
  id: r.id, templateId: r.template_id, version: r.version, status: r.status, renderStrategy: r.render_strategy,
  sourceFileId: r.source_file_id, instrumentedFileId: r.instrumented_file_id, fieldSchema: r.field_schema as FieldSchema,
  repeatableBlocks: r.repeatable_blocks ?? [], formatters: r.formatters ?? {}, dataBindings: r.data_bindings ?? {},
  manifestVersion: r.manifest_version, notes: r.notes, mappings: (r.smart_doc_field_mappings ?? []).map(mapMapping),
  verifiedAt: r.verified_at, createdAt: r.created_at,
})
export const mapDocument = (r: any): SmartDocument => ({
  id: r.id, ownerId: r.owner_id, templateVersionId: r.template_version_id, categoryKey: r.category_key, title: r.title,
  status: r.status, data: r.data as JsonObject, numeralStyle: r.numeral_style, academicYear: r.academic_year, semester: r.semester,
  sourceDocumentId: r.source_document_id, headSeq: Number(r.head_seq), finalizedAt: r.finalized_at, cancelledAt: r.cancelled_at,
  createdAt: r.created_at, updatedAt: r.updated_at,
})
const mapRevision = (r: any): DocumentRevision => ({
  id: r.id, documentId: r.document_id, seq: Number(r.seq), command: r.command as DocumentCommand, dataAfter: r.data_after,
  actorType: r.actor_type, actorId: r.actor_id, changeSetId: r.change_set_id, createdAt: r.created_at,
})
const mapChangeSet = (r: any): ChangeSet => ({
  id: r.id, documentId: r.document_id, baseSeq: Number(r.base_seq), commands: r.commands, summary: r.summary, status: r.status,
  actorType: r.actor_type, proposedBy: r.proposed_by, decidedAt: r.decided_at, appliedSeq: r.applied_seq === null ? null : Number(r.applied_seq),
  createdAt: r.created_at,
})
const mapVerification = (r: any): VerificationRecord => ({
  id: r.id, versionId: r.version_id, capability: r.capability, kind: r.kind, result: r.result, renderer: r.renderer,
  fonts: r.fonts ?? [], evidence: r.evidence ?? {}, sourceFileId: r.source_file_id, reviewerId: r.reviewer_id,
  reviewedAt: r.reviewed_at, note: r.note ?? '',
})
const mapSourceFile = (r: any): SourceFile => ({
  id: r.id, ownerId: r.owner_id, fileName: r.file_name, format: r.format, mimeType: r.mime_type, sizeBytes: Number(r.size_bytes),
  sha256: r.sha256, storagePath: r.storage_path, createdAt: r.created_at,
})
/* eslint-enable @typescript-eslint/no-explicit-any */

export function createSupabaseStore(client: SupabaseClient): SmartDocStore {
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => check(await client.rpc(fn, args)) as T

  return {
    mode: 'supabase',
    async currentUserId() {
      const { data } = await client.auth.getUser()
      return data.user?.id ?? null
    },

    listCategories: async () =>
      check(await client.from('smart_doc_categories').select('*').eq('is_active', true).order('sort_order')).map(mapCategory),
    listTemplates: async () =>
      check(await client.from('smart_doc_templates').select('*').eq('is_archived', false).order('name')).map(mapTemplate),
    listTemplateVersions: async (templateId) =>
      check(await client.from('smart_doc_template_versions').select('*, smart_doc_field_mappings(*)').eq('template_id', templateId).order('version', { ascending: false })).map(mapVersion),
    async getTemplateVersion(versionId) {
      const row = check(await client.from('smart_doc_template_versions').select('*, smart_doc_field_mappings(*)').eq('id', versionId).maybeSingle())
      return row ? mapVersion(row) : null
    },

    listDocuments: async () => check(await client.from('smart_doc_documents').select('*').order('updated_at', { ascending: false })).map(mapDocument),
    async getDocument(documentId) {
      const row = check(await client.from('smart_doc_documents').select('*').eq('id', documentId).maybeSingle())
      return row ? mapDocument(row) : null
    },
    listRevisions: async (documentId) =>
      check(await client.from('smart_doc_revisions').select('*').eq('document_id', documentId).order('seq', { ascending: false })).map(mapRevision),
    listChangeSets: async (documentId) =>
      check(await client.from('smart_doc_change_sets').select('*').eq('document_id', documentId).order('created_at', { ascending: false })).map(mapChangeSet),

    createDocument: async (input: CreateDocumentInput) =>
      mapDocument(await rpc('smart_doc_create_document', {
        p_template_version_id: input.templateVersionId, p_title: input.title, p_data: input.data,
        p_academic_year: input.academicYear, p_semester: input.semester, p_numeral_style: input.numeralStyle,
      })),
    commitRevision: async (documentId, baseSeq, command, dataAfter, changeSetId) =>
      mapDocument(await rpc('smart_doc_commit_revision', {
        p_document_id: documentId, p_base_seq: baseSeq, p_command: command, p_data_after: dataAfter, p_change_set_id: changeSetId ?? null,
      })),
    proposeChangeSet: async (documentId, baseSeq, commands, summary) =>
      mapChangeSet(await rpc('smart_doc_propose_change_set', { p_document_id: documentId, p_base_seq: baseSeq, p_commands: commands, p_summary: summary })),
    rejectChangeSet: async (changeSetId) => mapChangeSet(await rpc('smart_doc_reject_change_set', { p_change_set_id: changeSetId })),
    updateDocumentMeta: async (documentId, meta: DocumentMetaInput) =>
      mapDocument(await rpc('smart_doc_update_document_meta', {
        p_document_id: documentId, p_title: meta.title, p_academic_year: meta.academicYear, p_semester: meta.semester, p_numeral_style: meta.numeralStyle,
      })),
    finalizeDocument: async (documentId, baseSeq) => mapDocument(await rpc('smart_doc_finalize_document', { p_document_id: documentId, p_base_seq: baseSeq })),
    cancelDocument: async (documentId, reason) => mapDocument(await rpc('smart_doc_cancel_document', { p_document_id: documentId, p_reason: reason })),
    deleteDraft: async (documentId) => {
      await rpc('smart_doc_delete_draft', { p_document_id: documentId })
    },
    cloneDocument: async (sourceDocumentId, title) => mapDocument(await rpc('smart_doc_clone_document', { p_source_document_id: sourceDocumentId, p_title: title })),

    /**
     * Import path: a new template plus version 1 in `draft`. Uses only
     * what 0034 already allows — the insert policy on smart_doc_templates,
     * smart_doc_create_template_version(), the draft-only update policy on
     * versions and the mapping insert policy. No new migration, and the
     * version stays unverified until a person transitions it.
     */
    async createTemplateDraft(input: TemplateDraftInput) {
      const template = mapTemplate(check(await client
        .from('smart_doc_templates')
        .insert({ category_key: input.categoryKey, name: input.name, description: input.description, visibility: 'private' })
        .select('*')
        .single()))
      try {
        const created = mapVersion(await rpc('smart_doc_create_template_version', { p_template_id: template.id, p_copy_from: null }))
        check(await client
          .from('smart_doc_template_versions')
          .update({
            render_strategy: input.renderStrategy,
            source_file_id: input.sourceFileId,
            instrumented_file_id: input.instrumentedFileId,
            field_schema: input.fieldSchema,
            repeatable_blocks: input.repeatableBlocks,
            formatters: input.formatters,
            notes: input.notes,
          })
          .eq('id', created.id)
          .select('id')
          .single())
        if (input.mappings.length) {
          check(await client.from('smart_doc_field_mappings').insert(input.mappings.map((m, i) => ({
            version_id: created.id,
            field_key: m.fieldKey,
            target_kind: m.targetKind,
            locator: m.locator,
            formatter: m.formatter,
            block_key: m.blockKey,
            sort_order: m.sortOrder ?? i,
          }))).select('id'))
        }
        const row = check(await client.from('smart_doc_template_versions').select('*, smart_doc_field_mappings(*)').eq('id', created.id).single())
        return { template, version: mapVersion(row) }
      } catch (err) {
        // the template would otherwise be left without a usable version
        await client.from('smart_doc_templates').delete().eq('id', template.id)
        throw err
      }
    },

    // migration 0036: read through RLS, write only through the RPC (which
    // refuses a human sign-off from someone without the right to give one)
    listVerifications: async (versionId) =>
      check(await client.from('smart_doc_template_verifications').select('*').eq('version_id', versionId).order('reviewed_at', { ascending: false })).map(mapVerification),
    recordVerification: async (input: VerificationInput) =>
      mapVerification(await rpc('smart_doc_record_verification', {
        p_version_id: input.versionId, p_capability: input.capability, p_kind: input.kind, p_result: input.result,
        p_renderer: input.renderer, p_fonts: input.fonts, p_evidence: input.evidence,
        p_source_file_id: input.sourceFileId, p_note: input.note,
      })),
    async canReviewTemplate(versionId) {
      const { data } = await client.rpc('smart_doc_can_review_template', { p_version_id: versionId })
      return data === true
    },

    listSourceFiles: async () => check(await client.from('smart_doc_source_files').select('*').order('created_at', { ascending: false })).map(mapSourceFile),
    // read through the bucket's own RLS policy (0034): only files the user may read come back
    async readSourceFile(sourceFileId) {
      const row = check(await client.from('smart_doc_source_files').select('storage_path').eq('id', sourceFileId).maybeSingle()) as { storage_path: string } | null
      if (!row) throw new DocumentCoreError('not_found', 'ไม่พบไฟล์ต้นฉบับ หรือคุณไม่มีสิทธิ์')
      const download = await client.storage.from(SOURCE_BUCKET).download(row.storage_path)
      if (download.error || !download.data) throw new DocumentCoreError('not_found', 'ดาวน์โหลดไฟล์ต้นฉบับไม่สำเร็จ', download.error)
      return new Uint8Array(await download.data.arrayBuffer())
    },
    async registerSourceFile(input: SourceFileInput) {
      const { data: auth } = await client.auth.getUser()
      const uid = auth.user?.id
      if (!uid) throw new DocumentCoreError('forbidden', 'กรุณาเข้าสู่ระบบ')
      const path = `${uid}/${crypto.randomUUID()}.${input.format}`
      const upload = await client.storage.from(SOURCE_BUCKET).upload(path, input.body, { contentType: input.mimeType, upsert: false })
      if (upload.error) throw new DocumentCoreError('invalid_command', 'อัปโหลดไฟล์ต้นฉบับไม่สำเร็จ', upload.error)
      const inserted = await client
        .from('smart_doc_source_files')
        .insert({ file_name: input.fileName, format: input.format, mime_type: input.mimeType, size_bytes: input.sizeBytes, sha256: input.sha256, storage_path: path })
        .select('*')
        .single()
      if (inserted.error) {
        // keep storage and table consistent: the object is not registered, remove it
        await client.storage.from(SOURCE_BUCKET).remove([path])
        throw toCoreError(inserted.error)
      }
      return mapSourceFile(inserted.data)
    },
  }
}
