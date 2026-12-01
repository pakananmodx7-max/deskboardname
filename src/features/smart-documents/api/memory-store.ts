import {
  DocumentCoreError,
  type ChangeSet,
  type DocumentCategory,
  type DocumentCommand,
  type DocumentRevision,
  type DocumentTemplate,
  type JsonObject,
  type SmartDocument,
  type SourceFile,
  type TemplateVersion,
} from '../core/index.ts'
import type { CreateDocumentInput, DocumentMetaInput, SmartDocStore, SourceFileInput, TemplateDraftInput, VerificationInput, VerificationRecord } from './store.ts'

/**
 * In-memory store for Demo Mode / Vercel Preview. No network, nothing
 * persisted beyond the tab. It mirrors the rules the SQL functions of
 * migration 0034 enforce (draft-only edits, optimistic locking, verified
 * versions only, owner-only finalize/cancel/delete), so the UI behaves the
 * same in Preview as it will against Supabase. Single demo user.
 */

export interface MemorySeed {
  userId: string
  categories: DocumentCategory[]
  templates: { template: DocumentTemplate; version: TemplateVersion }[]
  documents?: { document: Omit<SmartDocument, 'headSeq'>; revisions?: number }[]
  changeSets?: Omit<ChangeSet, 'baseSeq'>[]
}

export function createMemoryStore(seed: MemorySeed, clock: () => Date = () => new Date()): SmartDocStore {
  const uid = seed.userId
  const templates = new Map(seed.templates.map((t) => [t.template.id, structuredClone(t.template)]))
  const versions = new Map(seed.templates.map((t) => [t.version.id, structuredClone(t.version)]))
  const documents = new Map<string, SmartDocument>()
  const revisions = new Map<string, DocumentRevision[]>()
  const changeSets = new Map<string, ChangeSet>()
  const sourceFiles: SourceFile[] = []
  const verifications: VerificationRecord[] = []
  const sourceBodies = new Map<string, Blob>()
  let counter = 0
  const id = (prefix: string) => `${prefix}-${++counter}-${Math.random().toString(36).slice(2, 8)}`
  const now = () => clock().toISOString()

  function addRevision(documentId: string, seq: number, command: DocumentCommand, dataAfter: JsonObject, actorType: 'user' | 'agent' | 'system', changeSetId: string | null = null) {
    const list = revisions.get(documentId) ?? []
    list.push({ id: id('rev'), documentId, seq, command, dataAfter: structuredClone(dataAfter), actorType, actorId: actorType === 'user' ? uid : null, changeSetId, createdAt: now() })
    revisions.set(documentId, list)
  }

  for (const { document } of seed.documents ?? []) {
    documents.set(document.id, { ...structuredClone(document), headSeq: 1 })
    addRevision(document.id, 1, { type: 'create_from_template', templateVersionId: document.templateVersionId }, document.data, 'system')
  }
  for (const cs of seed.changeSets ?? []) {
    const doc = documents.get(cs.documentId)
    if (doc) changeSets.set(cs.id, { ...structuredClone(cs), baseSeq: doc.headSeq })
  }

  function ownDoc(documentId: string): SmartDocument {
    const doc = documents.get(documentId)
    if (!doc) throw new DocumentCoreError('not_found', 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์')
    if (doc.ownerId !== uid) throw new DocumentCoreError('forbidden', 'เฉพาะเจ้าของเอกสาร')
    return doc
  }
  function draftDoc(documentId: string): SmartDocument {
    const doc = ownDoc(documentId)
    if (doc.status !== 'draft') throw new DocumentCoreError('not_draft', 'แก้ไขได้เฉพาะฉบับร่าง')
    return doc
  }
  function save(doc: SmartDocument): SmartDocument {
    const next = { ...doc, updatedAt: now() }
    documents.set(doc.id, next)
    return structuredClone(next)
  }

  const store: SmartDocStore = {
    mode: 'demo',
    currentUserId: async () => uid,

    listCategories: async () => structuredClone(seed.categories),
    listTemplates: async () => [...templates.values()].filter((t) => !t.isArchived).map((t) => structuredClone(t)),
    listTemplateVersions: async (templateId) => [...versions.values()].filter((v) => v.templateId === templateId).map((v) => structuredClone(v)),
    getTemplateVersion: async (versionId) => {
      const v = versions.get(versionId)
      return v ? structuredClone(v) : null
    },

    listDocuments: async () =>
      [...documents.values()].filter((d) => d.ownerId === uid).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((d) => structuredClone(d)),
    getDocument: async (documentId) => {
      const d = documents.get(documentId)
      return d && d.ownerId === uid ? structuredClone(d) : null
    },
    listRevisions: async (documentId) => structuredClone(revisions.get(documentId) ?? []).sort((a, b) => b.seq - a.seq),
    listChangeSets: async (documentId) =>
      [...changeSets.values()].filter((c) => c.documentId === documentId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((c) => structuredClone(c)),

    async createDocument(input: CreateDocumentInput) {
      const version = versions.get(input.templateVersionId)
      if (!version) throw new DocumentCoreError('not_found', 'ไม่พบแบบฟอร์ม')
      // same rule as smart_doc_create_document (0034): only verified versions, except the template's owner trying their own draft
      const ownDraft = version.status === 'draft' && templates.get(version.templateId)?.ownerId === uid
      if (version.status !== 'verified' && !ownDraft) throw new DocumentCoreError('version_not_verified', 'แบบฟอร์มนี้ยังไม่ผ่านการรับรอง')
      const template = templates.get(version.templateId)
      const doc: SmartDocument = {
        id: id('doc'),
        ownerId: uid,
        templateVersionId: version.id,
        categoryKey: template?.categoryKey ?? 'other',
        title: input.title,
        status: 'draft',
        data: structuredClone(input.data),
        numeralStyle: input.numeralStyle,
        academicYear: input.academicYear,
        semester: input.semester,
        sourceDocumentId: null,
        headSeq: 1,
        finalizedAt: null,
        cancelledAt: null,
        createdAt: now(),
        updatedAt: now(),
      }
      documents.set(doc.id, doc)
      addRevision(doc.id, 1, { type: 'create_from_template', templateVersionId: version.id }, doc.data, 'user')
      return structuredClone(doc)
    },

    async commitRevision(documentId, baseSeq, command, dataAfter, changeSetId) {
      const doc = draftDoc(documentId)
      if (baseSeq !== doc.headSeq) throw new DocumentCoreError('conflict', 'เอกสารถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดฉบับล่าสุด')
      if (changeSetId) {
        const cs = changeSets.get(changeSetId)
        if (!cs || cs.documentId !== documentId || cs.status !== 'pending') throw new DocumentCoreError('invalid_command', 'ข้อเสนอการแก้ไขนี้ไม่อยู่ในสถานะรออนุมัติ')
        changeSets.set(changeSetId, { ...cs, status: 'accepted', decidedAt: now(), appliedSeq: doc.headSeq + 1 })
      }
      const seq = doc.headSeq + 1
      // like the server: the person who commits is the actor; changeSetId links the proposal
      addRevision(documentId, seq, command, dataAfter, 'user', changeSetId ?? null)
      return save({ ...doc, data: structuredClone(dataAfter), headSeq: seq })
    },

    async proposeChangeSet(documentId, baseSeq, commands, summary) {
      draftDoc(documentId)
      const cs: ChangeSet = { id: id('cs'), documentId, baseSeq, commands: structuredClone(commands), summary, status: 'pending', actorType: 'user', proposedBy: uid, decidedAt: null, appliedSeq: null, createdAt: now() }
      changeSets.set(cs.id, cs)
      return structuredClone(cs)
    },

    async rejectChangeSet(changeSetId) {
      const cs = changeSets.get(changeSetId)
      if (!cs) throw new DocumentCoreError('not_found', 'ไม่พบข้อเสนอการแก้ไข')
      ownDoc(cs.documentId)
      if (cs.status !== 'pending') throw new DocumentCoreError('invalid_command', 'ข้อเสนอนี้ได้รับการตัดสินแล้ว')
      const next = { ...cs, status: 'rejected' as const, decidedAt: now() }
      changeSets.set(changeSetId, next)
      return structuredClone(next)
    },

    async updateDocumentMeta(documentId, meta: DocumentMetaInput) {
      const doc = draftDoc(documentId)
      return save({ ...doc, ...meta })
    },

    async finalizeDocument(documentId, baseSeq) {
      const doc = draftDoc(documentId)
      if (baseSeq !== doc.headSeq) throw new DocumentCoreError('conflict', 'เอกสารถูกแก้ไขโดยผู้อื่นแล้ว กรุณาโหลดฉบับล่าสุด')
      for (const cs of changeSets.values()) {
        if (cs.documentId === documentId && cs.status === 'pending') changeSets.set(cs.id, { ...cs, status: 'superseded', decidedAt: now() })
      }
      return save({ ...doc, status: 'final', finalizedAt: now() })
    },

    async cancelDocument(documentId) {
      const doc = ownDoc(documentId)
      if (doc.status !== 'final') throw new DocumentCoreError('invalid_command', 'ยกเลิกได้เฉพาะเอกสารฉบับจริง (ฉบับร่างให้ลบแทน)')
      return save({ ...doc, status: 'cancelled', cancelledAt: now() })
    },

    async deleteDraft(documentId) {
      draftDoc(documentId)
      documents.delete(documentId)
      revisions.delete(documentId)
      for (const cs of [...changeSets.values()]) if (cs.documentId === documentId) changeSets.delete(cs.id)
    },

    async cloneDocument(sourceDocumentId, title) {
      const src = documents.get(sourceDocumentId)
      if (!src || src.ownerId !== uid) throw new DocumentCoreError('not_found', 'ไม่พบเอกสาร หรือคุณไม่มีสิทธิ์')
      const version = versions.get(src.templateVersionId)
      if (version?.status === 'retired') throw new DocumentCoreError('invalid_command', 'แบบฟอร์มเวอร์ชันของเอกสารนี้เลิกใช้แล้ว')
      const doc: SmartDocument = {
        ...structuredClone(src),
        id: id('doc'),
        title: title?.trim() || `${src.title} (สำเนา)`,
        status: 'draft',
        sourceDocumentId: src.id,
        headSeq: 1,
        finalizedAt: null,
        cancelledAt: null,
        createdAt: now(),
        updatedAt: now(),
      }
      documents.set(doc.id, doc)
      addRevision(doc.id, 1, { type: 'clone_from_document', sourceDocumentId: src.id, sourceSeq: src.headSeq }, doc.data, 'user')
      return structuredClone(doc)
    },

    async createTemplateDraft(input: TemplateDraftInput) {
      const template: DocumentTemplate = {
        id: id('tpl'),
        ownerId: uid,
        categoryKey: input.categoryKey,
        name: input.name,
        description: input.description,
        visibility: 'private',
        isArchived: false,
        createdAt: now(),
        updatedAt: now(),
      }
      const version: TemplateVersion = {
        id: id('tplv'),
        templateId: template.id,
        version: 1,
        // draft: only a human review can verify it, so it cannot create documents yet
        status: 'draft',
        renderStrategy: input.renderStrategy,
        sourceFileId: input.sourceFileId,
        instrumentedFileId: input.instrumentedFileId,
        fieldSchema: structuredClone(input.fieldSchema),
        repeatableBlocks: structuredClone(input.repeatableBlocks),
        formatters: { ...input.formatters },
        dataBindings: {},
        manifestVersion: 1,
        notes: input.notes,
        mappings: input.mappings.map((m, i) => ({ ...structuredClone(m), id: id('map'), sortOrder: m.sortOrder ?? i })),
        verifiedAt: null,
        createdAt: now(),
      }
      templates.set(template.id, template)
      versions.set(version.id, version)
      return { template: structuredClone(template), version: structuredClone(version) }
    },

    listVerifications: async (versionId) => structuredClone(verifications.filter((v) => v.versionId === versionId)),
    async recordVerification(input: VerificationInput) {
      if (!versions.has(input.versionId)) throw new DocumentCoreError('not_found', 'ไม่พบแม่แบบ')
      const row: VerificationRecord = { ...structuredClone(input), id: id('ver'), reviewerId: uid, reviewedAt: now() }
      verifications.push(row)
      return structuredClone(row)
    },
    // Demo Mode has no school membership; the sign-off is recorded as the
    // demo user's, and nothing it produces reaches Production.
    canReviewTemplate: async (versionId) => versions.has(versionId),

    listSourceFiles: async () => structuredClone(sourceFiles),
    async readSourceFile(sourceFileId) {
      const body = sourceBodies.get(sourceFileId)
      if (!body) throw new DocumentCoreError('not_found', 'ไม่พบไฟล์ต้นฉบับ')
      return new Uint8Array(await body.arrayBuffer())
    },
    async registerSourceFile(input: SourceFileInput) {
      const file: SourceFile = {
        id: id('src'),
        ownerId: uid,
        fileName: input.fileName,
        format: input.format,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        sha256: input.sha256,
        storagePath: `${uid}/${id('file')}.${input.format}`,
        createdAt: now(),
      }
      sourceFiles.unshift(file)
      sourceBodies.set(file.id, input.body)
      return structuredClone(file)
    },
  }
  return store
}
