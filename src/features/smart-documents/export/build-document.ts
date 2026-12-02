import type { JsonObject, SmartDocument, TemplateVersion } from '../core/index.ts'
import type { SchoolInfo } from '../layouts/helpers.ts'
import type { LayoutDocument } from '../layouts/model.ts'
import { nativeLayoutFor } from '../layouts/registry.ts'
import { readVariants, variantData } from '../exam/variants.ts'
import { pixelSize } from '../layouts/image-data.ts'
import type { LayoutAssets } from './layout-docx.ts'
import { xmlSafeData, xmlSafeText } from './xml-safe.ts'

/**
 * One place that decides HOW a document becomes a file (ADR-0020 §1):
 *
 *   original file   the template was imported from Word → the data is filled
 *                   INTO a copy of that file at its anchors; the emblem, the
 *                   logo, tables, header and footer of the original stay as
 *                   they are — the page is never rebuilt from the data
 *   native layout   the template names a layout ("x-layout") → the page is
 *                   laid out as that document type and written to .docx
 *   generic         a template with no layout of its own (custom form,
 *                   worksheet) → a plain listing of its fields; the screens
 *                   label it as such and never call it an official document
 *
 * The on-screen preview and the Word file both come from `layoutOf()`, so
 * they cannot disagree about what is on the page.
 */

export type ExportKind = 'original-file' | 'native-layout' | 'generic'

/**
 * What to produce from an exam (Phase 5B): which set — 'A' is the exam as
 * written, other labels are the stored variants — and the paper or its
 * answer key. Other document types ignore it.
 */
export interface OutputOptions {
  set?: string
  output?: 'paper' | 'key'
  /** a lesson plan (Phase 5C): the whole package, or only the plan, its forms, its sheets — or one sheet */
  part?: 'package' | 'plan' | 'forms' | 'sheets'
  sheet?: number
}

export function layoutOf(document: Pick<SmartDocument, 'data' | 'numeralStyle' | 'status'>, version: Pick<TemplateVersion, 'fieldSchema' | 'formatters' | 'renderStrategy'>, school: SchoolInfo, options: OutputOptions = {}): LayoutDocument | null {
  const layout = nativeLayoutFor(version)
  if (!layout) return null
  const ctx = { data: document.data, schema: version.fieldSchema, formatters: version.formatters, numeralStyle: document.numeralStyle, school, status: document.status }
  if (layout.key === 'lesson-plan' && (options.part || options.sheet !== undefined)) return layout.build({ ...ctx, lessonPart: { part: options.part ?? 'sheets', sheet: options.sheet } })
  if (layout.key !== 'exam' || (!options.set && options.output !== 'key')) return layout.build(ctx)
  // an exam set is derived from ชุด A at the moment of printing; its key is a document of its own
  const spec = options.set && options.set !== 'A' ? readVariants(document.data).find((v) => v.label === options.set) : undefined
  if (options.set && options.set !== 'A' && !spec) throw new Error(`ไม่พบข้อสอบชุด ${options.set}`)
  const derived = spec ? variantData(document.data, spec) : null
  const exam = { ...ctx, data: derived ? derived.data : document.data, variant: spec && derived ? { label: spec.label, original: derived.questions.map((q) => q.original) } : null }
  return options.output === 'key' ? layout.buildKey!(exam) : layout.build(exam)
}

/** the school's logo as bytes for the Word file, when the School Profile has one and it is PNG or JPEG */
async function logoAsset(school: SchoolInfo): Promise<LayoutAssets['schoolLogo']> {
  if (!school.logo) return null
  try {
    const bytes = new Uint8Array(await (await fetch(school.logo)).arrayBuffer())
    const size = pixelSize(bytes)
    return size ? { bytes, type: size.mime === 'image/png' ? 'png' : 'jpg', ratio: size.width / size.height } : null
  } catch {
    return null
  }
}

export async function buildDocumentDocx(
  document: Pick<SmartDocument, 'data' | 'numeralStyle' | 'status' | 'title'>,
  version: Pick<TemplateVersion, 'fieldSchema' | 'formatters' | 'renderStrategy' | 'repeatableBlocks' | 'mappings' | 'sourceFileId' | 'instrumentedFileId'>,
  school: SchoolInfo,
  /** reads a registered source file; needed for templates imported from Word */
  readSource?: (sourceFileId: string) => Promise<Uint8Array>,
  options: OutputOptions = {},
): Promise<{ bytes: Uint8Array; kind: ExportKind; fonts: string[] }> {
  // every way out of the system passes here: no writer ever sees a character Word cannot open
  document = { ...document, title: xmlSafeText(document.title), data: xmlSafeData(document.data) }
  // a school template (001 …): its original file with the editable parts replaced; the editor's yellow marks never reach the file
  if (version.renderStrategy === 'docx-patch' && version.fieldSchema['x-activity-docx']) {
    if (!version.sourceFileId || !readSource) throw new Error('อ่านไฟล์ต้นฉบับของแม่แบบไม่ได้ จึงส่งออกไม่ได้')
    const [{ readOpenDocument }, { writeOpenDocument }, { buildActivityContent, activityMapOf }] = await Promise.all([
      import('../open/docx-read.ts'), import('../open/docx-write.ts'), import('../school-templates/activity-docx.ts'),
    ])
    const original = await readSource(version.sourceFileId)
    const { content, skeleton } = await readOpenDocument(original)
    const built = buildActivityContent(content, activityMapOf(version.fieldSchema)!, document.data)
    const { bytes } = await writeOpenDocument(original, built as unknown as JsonObject, { removeYellowHighlight: true })
    return { bytes, kind: 'original-file', fonts: skeleton.fonts }
  }
  if (version.renderStrategy === 'docx-patch' && version.fieldSchema['x-committee-docx']) {
    if (!version.sourceFileId || !readSource) throw new Error('อ่านไฟล์ต้นฉบับของแม่แบบไม่ได้ จึงส่งออกไม่ได้')
    const [{ readOpenDocument }, { writeOpenDocument }, { buildContent, committeeMapOf }] = await Promise.all([
      import('../open/docx-read.ts'), import('../open/docx-write.ts'), import('../school-templates/committee-docx.ts'),
    ])
    const original = await readSource(version.sourceFileId)
    const { content, skeleton } = await readOpenDocument(original)
    const built = buildContent(content, committeeMapOf(version.fieldSchema)!, document.data)
    const { bytes } = await writeOpenDocument(original, built as unknown as JsonObject, { removeYellowHighlight: true })
    return { bytes, kind: 'original-file', fonts: skeleton.fonts }
  }
  if (version.renderStrategy === 'docx-patch') {
    // An imported template is NEVER regenerated from its data: without the
    // file there is nothing faithful to hand out, so this fails loudly
    // instead of falling back to a generic listing.
    const fileId = version.instrumentedFileId ?? version.sourceFileId
    if (!fileId || !readSource) throw new Error('แม่แบบนี้นำเข้าจากไฟล์ Word แต่อ่านไฟล์ต้นฉบับไม่ได้ จึงส่งออกไม่ได้ (ระบบไม่สร้างหน้ากระดาษใหม่แทนไฟล์เดิม)')
    const [{ fillDocx }, { manifestFor, renderDataFor }, { inspectDocx }] = await Promise.all([
      import('../fidelity/docx/fill.ts'), import('../fidelity/binding.ts'), import('../fidelity/docx/inspect.ts'),
    ])
    const original = await readSource(fileId)
    const { bytes } = await fillDocx(original, manifestFor(version), renderDataFor(version, document.data, document.numeralStyle))
    return { bytes, kind: 'original-file', fonts: (await inspectDocx(bytes)).fonts }
  }
  const layout = layoutOf(document, version, school, options)
  if (layout) {
    const { exportLayoutDocx } = await import('./layout-docx.ts')
    const schoolLogo = layout.blocks.some((x) => x.kind === 'image' && x.asset === 'school-logo') ? await logoAsset(school) : null
    return { bytes: await exportLayoutDocx(layout, { schoolLogo }), kind: 'native-layout', fonts: [layout.font.family] }
  }
  const { exportNativeDocx } = await import('./native-docx.ts')
  const bytes = await exportNativeDocx({
    title: document.title, schema: version.fieldSchema, data: document.data, formatters: version.formatters, numeralStyle: document.numeralStyle,
    watermarkNote: document.status === 'draft' ? 'ฉบับร่าง' : document.status === 'cancelled' ? 'ยกเลิก' : null,
  })
  return { bytes, kind: 'generic', fonts: ['TH SarabunPSK'] }
}
