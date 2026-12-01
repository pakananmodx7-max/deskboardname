import type { DocumentApi } from '../api/document-api.ts'
import type { TemplateDraftInput } from '../api/store.ts'
import type { FieldMapping, FieldSchema, RenderStrategy, SourceFormat } from '../core/index.ts'
import type { ImportAnalysis } from '../fidelity/analyze-import.ts'
import type { ImportOptions } from '../fidelity/docx/standardize.ts'
import type { WorkingMode } from '../fidelity/modes.ts'

/**
 * Saves an imported file as a **draft** template (version 1, `draft`).
 *
 * - The original file is registered unchanged; the anchored copy is a
 *   second file, so the original can always be exported or re-read.
 * - Anchors ("จุดยึด") are data in the version, not code: a teacher can
 *   add a new form without a developer (ADR-0002/0014).
 * - The version stays `draft` (not verified against the real file); its owner
 *   can already make documents from it. Nothing here claims a capability the
 *   file type cannot deliver — the capability report comes from the analysis.
 */

export interface FieldMark {
  /** bookmark name, "sd_…" */
  name: string
  label: string
  paragraph: number
  text: string
}

export interface SaveImportedTemplateInput {
  file: File
  bytes: Uint8Array
  analysis: ImportAnalysis
  name: string
  categoryKey: string
  mode: WorkingMode
  marks: FieldMark[]
  options: ImportOptions
  /** the original is already stored (analysing a stored original again): it is not uploaded a second time */
  existingSourceFileId?: string
}

export interface SavedImportedTemplate {
  templateId: string
  versionId: string
  name: string
  anchors: number
  notes: string[]
}

const STRATEGY: Record<SourceFormat, RenderStrategy> = { docx: 'docx-patch', xlsx: 'xlsx-patch', pdf: 'pdf-overlay' }

function fileFrom(bytes: Uint8Array, name: string, mime: string): File {
  // copy into a fresh buffer: Blob needs an ArrayBuffer, not a possibly shared view
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new File([copy], name, { type: mime })
}

export async function saveImportedTemplate(api: DocumentApi, input: SaveImportedTemplateInput): Promise<SavedImportedTemplate> {
  const { analysis } = input
  const notes: string[] = []
  const original = input.existingSourceFileId ? { id: input.existingSourceFileId } : await api.importSourceFile(input.file)

  let instrumentedId: string | null = null
  let anchorCount = 0
  const mappings: Omit<FieldMapping, 'id'>[] = []
  const properties: Record<string, FieldSchema> = {}

  if (analysis.format === 'docx') {
    const [{ applyOptions }, { instrumentDocx }] = await Promise.all([import('../fidelity/analyze-import.ts'), import('../fidelity/docx/instrument.ts')])
    let bytes = input.bytes
    if (input.options.font || input.options.paper) {
      const applied = await applyOptions(bytes, input.options)
      bytes = applied.bytes
      notes.push(...applied.summary)
    }
    if (input.marks.length) {
      const result = await instrumentDocx(
        bytes,
        input.marks.map((m) => ({ kind: 'field' as const, name: m.name, paragraph: { index: m.paragraph }, text: m.text })),
      )
      bytes = result.bytes
      anchorCount = result.anchors.length
      for (const [i, mark] of input.marks.entries()) {
        // a new document starts with the text the original has: nothing is blank until the teacher changes it,
        // and an untouched field is written back exactly as it was
        properties[mark.name] = { type: 'string', title: mark.label, default: mark.text, ...(mark.text.length > 80 ? { 'x-kind': 'long-text' as const } : {}), 'x-order': i }
        mappings.push({ fieldKey: mark.name, targetKind: 'docx_bookmark', locator: { name: mark.name, part: 'word/document.xml' }, formatter: null, blockKey: null, sortOrder: i })
      }
    }
    if (bytes !== input.bytes) {
      const instrumented = await api.importSourceFile(fileFrom(bytes, input.file.name.replace(/\.docx$/i, '') + '-anchored.docx', input.file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))
      instrumentedId = instrumented.id
    }
  } else if (analysis.format === 'pdf' && analysis.pdf?.capabilities.fillFields) {
    // the only fields a PDF can offer are its own form fields
    for (const [i, field] of analysis.pdf.fields.entries()) {
      const key = `f${i + 1}`
      properties[key] = { type: 'string', title: field.name }
      mappings.push({ fieldKey: key, targetKind: 'pdf_form_field', locator: { name: field.name }, formatter: null, blockKey: null, sortOrder: i })
    }
    anchorCount = mappings.length
    notes.push('PDF: เติมได้เฉพาะช่องฟอร์มเดิมของไฟล์ แก้โครงสร้างหรือเพิ่มรายการไม่ได้')
  } else if (analysis.format === 'xlsx') {
    notes.push('Excel: เติมค่าในเซลล์เดิมได้ ยังไม่รองรับการเพิ่ม/ลบแถว')
  }

  const draft: TemplateDraftInput = {
    name: input.name,
    description: `นำเข้าจาก ${analysis.fileName} · ${analysis.format.toUpperCase()}`,
    categoryKey: input.categoryKey,
    renderStrategy: STRATEGY[analysis.format],
    sourceFileId: original.id,
    instrumentedFileId: instrumentedId,
    fieldSchema: { type: 'object', properties },
    repeatableBlocks: [],
    formatters: {},
    notes: [
      `โหมดเริ่มต้น: ${input.mode}`,
      `ไฟล์ต้นฉบับ SHA-256 ${analysis.sha256}`,
      `สถานะความสามารถ: ${analysis.capabilities.fidelity}`,
      ...analysis.limits.map((l) => `ข้อจำกัด: ${l}`),
      ...notes,
    ].join('\n').slice(0, 4000),
    mappings,
  }
  const { template, version } = await api.createTemplateDraft(draft)
  return { templateId: template.id, versionId: version.id, name: template.name, anchors: anchorCount, notes }
}
