import type { DocumentApi } from '../api/document-api.ts'
import type { DocumentTemplate, FieldSchema, JsonObject, TemplateVersion } from '../core/index.ts'
import { readOpenDocument } from '../open/docx-read.ts'
import { activityInitialData, activitySchema, mapActivityDocx, readActivity } from './activity-docx.ts'
import { committeeSchema, initialData, mapCommitteeDocx, readData } from './committee-docx.ts'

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
  kind: 'committee-docx' | 'activity-docx'
}

export const SCHOOL_TEMPLATES: SchoolTemplate[] = [
  {
    id: '001',
    name: 'คำสั่งแต่งตั้งคณะกรรมการหลักสูตร',
    description: 'คำสั่งแต่งตั้งคณะกรรมการบริหารหลักสูตร และคณะกรรมการปรับปรุงหลักสูตร — ตามไฟล์ต้นฉบับของโรงเรียน แก้เลขที่ วันที่ และรายชื่อคณะกรรมการได้',
    categoryKey: 'official_order',
    kind: 'committee-docx',
  },
  {
    id: '002',
    name: 'คำสั่งแต่งตั้งคณะกรรมการดำเนินกิจกรรมวันพ่อแห่งชาติ',
    description: 'คำสั่งแต่งตั้งคณะกรรมการดำเนินกิจกรรมวันพ่อแห่งชาติ พร้อมหน้าที่และกำหนดการ — ตามไฟล์ต้นฉบับของโรงเรียน แก้เลขที่ วันที่ สถานที่ รายชื่อ หน้าที่ และกำหนดการได้',
    categoryKey: 'official_order',
    kind: 'activity-docx',
  },
]

export const schoolTemplateId = (schema: FieldSchema | null | undefined): string | null => (typeof schema?.['x-template-id'] === 'string' ? schema['x-template-id'] : null)

/**
 * The template menus offer the school's templates and the teacher's own; the ready-made templates
 * that came with the system (visibility "system") are not offered any more.
 */
export const offeredInMenu = (template: Pick<DocumentTemplate, 'visibility'>): boolean => template.visibility !== 'system'

export interface InstallResult { templateId: string; versionId: string; data: JsonObject; groups: number; members: { name: string; position: string; role: string }[] }

/**
 * Makes a school template from its original Word file. The file is stored once, unchanged; the
 * template is a draft of the school (nothing is published to other schools). A file that does not
 * have the shape the template expects is refused with a reason, not half-installed.
 */
export async function installSchoolTemplate(api: DocumentApi, entry: SchoolTemplate, file: File): Promise<InstallResult> {
  if (!/\.docx$/i.test(file.name)) throw new Error('แม่แบบนี้สร้างจากไฟล์ Word (.docx) เท่านั้น')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { content } = await readOpenDocument(bytes)
  const read = readTemplate(entry.kind, entry.id, content)
  if (!read) throw new Error(entry.kind === 'committee-docx'
    ? 'ไฟล์นี้ไม่ตรงกับรูปแบบของแม่แบบ: ไม่พบคำสั่งที่มีบรรทัด "ที่ …" / "สั่ง ณ วันที่ …" และตารางรายชื่อคณะกรรมการ'
    : 'ไฟล์นี้ไม่ตรงกับรูปแบบของแม่แบบ: ไม่พบคำสั่งที่มีบรรทัด "ที่ …" และตารางคณะกรรมการ (ชื่อ | ตำแหน่ง | หน้าที่)')
  const original = await api.importSourceFile(file)
  const { template, version } = await api.createTemplateDraft({
    name: `${entry.id} ${entry.name}`,
    description: entry.description,
    categoryKey: entry.categoryKey,
    renderStrategy: 'docx-patch',
    sourceFileId: original.id,
    instrumentedFileId: null,
    fieldSchema: read.schema,
    repeatableBlocks: [],
    formatters: {},
    mappings: [],
    notes: [`แม่แบบโรงเรียน ${entry.id} จากไฟล์ ${file.name}`, `คณะกรรมการ ${read.groups} กลุ่ม`, 'ส่วนที่แก้ได้ตามแม่แบบ — ส่วนอื่นคงตามต้นฉบับ'].join('\n'),
  })
  return { templateId: template.id, versionId: version.id, data: read.data, groups: read.groups, members: read.members }
}

/** the data a new document of an installed school template starts with: what its original file says */
export async function schoolTemplateStart(api: DocumentApi, version: Pick<TemplateVersion, 'fieldSchema' | 'sourceFileId'>): Promise<JsonObject> {
  if (!version.sourceFileId) throw new Error('แม่แบบนี้ไม่มีไฟล์ต้นฉบับ')
  const { content } = await readOpenDocument(await api.readSourceFile(version.sourceFileId))
  const read = readTemplate(version.fieldSchema['x-activity-docx'] ? 'activity-docx' : 'committee-docx', schoolTemplateId(version.fieldSchema) ?? '', content)
  if (!read) throw new Error('อ่านไฟล์ต้นฉบับของแม่แบบไม่ได้')
  return read.data
}

/** what a file gives a template of this kind: its schema, its starting data, and the people it names */
function readTemplate(kind: SchoolTemplate['kind'], id: string, content: Awaited<ReturnType<typeof readOpenDocument>>['content']) {
  if (kind === 'committee-docx') {
    const map = mapCommitteeDocx(content)
    if (!map) return null
    const data = initialData(content, map)
    return { schema: committeeSchema(id, map), data, groups: map.groups.length, members: readData(data, map).groups.flatMap((g) => g.members) }
  }
  const map = mapActivityDocx(content)
  if (!map) return null
  const data = activityInitialData(content, map)
  return { schema: activitySchema(id, map), data, groups: map.groups.length, members: readActivity(data, map).groups.flatMap((g) => g.members) }
}
