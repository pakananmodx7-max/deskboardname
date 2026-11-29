import type { SmartDocument, TemplateVersion } from '../core/index.ts'
import type { SchoolInfo } from '../layouts/helpers.ts'
import type { LayoutDocument } from '../layouts/model.ts'
import { nativeLayoutFor } from '../layouts/registry.ts'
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

export function layoutOf(document: Pick<SmartDocument, 'data' | 'numeralStyle' | 'status'>, version: Pick<TemplateVersion, 'fieldSchema' | 'formatters' | 'renderStrategy'>, school: SchoolInfo): LayoutDocument | null {
  const layout = nativeLayoutFor(version)
  if (!layout) return null
  return layout.build({ data: document.data, schema: version.fieldSchema, formatters: version.formatters, numeralStyle: document.numeralStyle, school, status: document.status })
}

export async function buildDocumentDocx(
  document: Pick<SmartDocument, 'data' | 'numeralStyle' | 'status' | 'title'>,
  version: Pick<TemplateVersion, 'fieldSchema' | 'formatters' | 'renderStrategy' | 'repeatableBlocks' | 'mappings' | 'sourceFileId' | 'instrumentedFileId'>,
  school: SchoolInfo,
  /** reads a registered source file; needed for templates imported from Word */
  readSource?: (sourceFileId: string) => Promise<Uint8Array>,
): Promise<{ bytes: Uint8Array; kind: ExportKind; fonts: string[] }> {
  // every way out of the system passes here: no writer ever sees a character Word cannot open
  document = { ...document, title: xmlSafeText(document.title), data: xmlSafeData(document.data) }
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
  const layout = layoutOf(document, version, school)
  if (layout) {
    const { exportLayoutDocx } = await import('./layout-docx.ts')
    return { bytes: await exportLayoutDocx(layout), kind: 'native-layout', fonts: [layout.font.family] }
  }
  const { exportNativeDocx } = await import('./native-docx.ts')
  const bytes = await exportNativeDocx({
    title: document.title, schema: version.fieldSchema, data: document.data, formatters: version.formatters, numeralStyle: document.numeralStyle,
    watermarkNote: document.status === 'draft' ? 'ฉบับร่าง' : document.status === 'cancelled' ? 'ยกเลิก' : null,
  })
  return { bytes, kind: 'generic', fonts: ['TH SarabunPSK'] }
}
