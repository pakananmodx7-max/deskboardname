import type { DocumentApi } from '../api/document-api.ts'
import type { DocumentTemplate, FieldSchema, JsonObject, TemplateVersion } from '../core/index.ts'
import { readOpenDocument } from '../open/docx-read.ts'
import { committeeSchema, initialData, mapCommitteeDocx, type CommitteeDocxMap } from './committee-docx.ts'

/**
 * The school's own templates, made one at a time from the Word files the school sends — nothing
 * here is invented. Each entry says what kind of file it is made from; the FILE itself is uploaded
 * by the school (it holds the school's names and is never part of the code).
 *
 * These are the only templates the template menus offer. The ready-made templates that came with
 * the system are no longer offered there (they are not deleted: documents made from them still
 * open, and the definitions stay in templates/built-in.ts and in the database).
 */

export interface SchoolTemplate {
  id: string
  name: string
  description: string
  categoryKey: string
  kind: 'committee-docx'
}

export const SCHOOL_TEMPLATES: SchoolTemplate[] = [
  {
    id: '001',
    name: 'คำสั่งแต่งตั้งคณะกรรมการหลักสูตร',
    description: 'คำสั่งแต่งตั้งคณะกรรมการบริหารหลักสูตร และคณะกรรมการปรับปรุงหลักสูตร — ตามไฟล์ต้นฉบับของโรงเรียน แก้เลขที่ วันที่ และรายชื่อคณะกรรมการได้',
    categoryKey: 'official_order',
    kind: 'committee-docx',
  },
]

export const schoolTemplateId = (schema: FieldSchema | null | undefined): string | null => (typeof schema?.['x-template-id'] === 'string' ? schema['x-template-id'] : null)

/**
 * The template menus offer the school's templates and the teacher's own; the ready-made templates
 * that came with the system (visibility "system") are not offered any more.
 */
export const offeredInMenu = (template: Pick<DocumentTemplate, 'visibility'>): boolean => template.visibility !== 'system'

export interface InstallResult { templateId: string; versionId: string; map: CommitteeDocxMap; data: JsonObject }

/**
 * Makes a school template from its original Word file. The file is stored once, unchanged; the
 * template is a draft of the school (nothing is published to other schools). A file that does not
 * have the shape the template expects is refused with a reason, not half-installed.
 */
export async function installSchoolTemplate(api: DocumentApi, entry: SchoolTemplate, file: File): Promise<InstallResult> {
  if (!/\.docx$/i.test(file.name)) throw new Error('แม่แบบนี้สร้างจากไฟล์ Word (.docx) เท่านั้น')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { content } = await readOpenDocument(bytes)
  const map = mapCommitteeDocx(content)
  if (!map) throw new Error('ไฟล์นี้ไม่ตรงกับรูปแบบของแม่แบบ: ไม่พบคำสั่งที่มีบรรทัด "ที่ …" / "สั่ง ณ วันที่ …" และตารางรายชื่อคณะกรรมการ')
  const original = await api.importSourceFile(file)
  const { template, version } = await api.createTemplateDraft({
    name: `${entry.id} ${entry.name}`,
    description: entry.description,
    categoryKey: entry.categoryKey,
    renderStrategy: 'docx-patch',
    sourceFileId: original.id,
    instrumentedFileId: null,
    fieldSchema: committeeSchema(entry.id, map),
    repeatableBlocks: [],
    formatters: {},
    mappings: [],
    notes: [`แม่แบบโรงเรียน ${entry.id} จากไฟล์ ${file.name}`, `คำสั่ง ${map.orders.length} ฉบับ · คณะกรรมการ ${map.groups.length} กลุ่ม`, 'ส่วนที่แก้ได้: เลขที่คำสั่ง วันที่สั่ง และรายชื่อคณะกรรมการ — ส่วนอื่นคงตามต้นฉบับ'].join('\n'),
  })
  return { templateId: template.id, versionId: version.id, map, data: initialData(content, map) }
}

/** the data a new document of an installed school template starts with: what its original file says */
export async function schoolTemplateStart(api: DocumentApi, version: Pick<TemplateVersion, 'fieldSchema' | 'sourceFileId'>): Promise<JsonObject> {
  if (!version.sourceFileId) throw new Error('แม่แบบนี้ไม่มีไฟล์ต้นฉบับ')
  const { content } = await readOpenDocument(await api.readSourceFile(version.sourceFileId))
  const map = mapCommitteeDocx(content)
  if (!map) throw new Error('อ่านไฟล์ต้นฉบับของแม่แบบไม่ได้')
  return initialData(content, map)
}
