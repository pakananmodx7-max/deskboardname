import { completenessOf } from '../../../../supabase/functions/_shared/hermes/documents.ts'
import { prefillFromRegistry } from '../binding/prefill.ts'
import type { DataSourceRegistry, DocumentCommand, JsonObject } from '../core/index.ts'
import type { StudioApi } from '../studio-services.ts'

/**
 * A draft the teacher has just approved (made by เมนเนม from a template, or
 * copied from an older document) is finished here, in the teacher's own
 * browser and session:
 *
 *   1. what the school registry already knows — the school's name, the
 *      default signer, the current academic year and semester — goes into
 *      the fields that are still EMPTY (the Studio's own prefill, so a draft
 *      made through the assistant is filled exactly like one made by hand);
 *   2. what is still missing is listed by field name — the draft is NOT
 *      blocked by it: blanks stay blank for the teacher to fill later.
 *
 * Nothing is invented: a value the registry does not have stays empty. The
 * fill is one revision by the teacher, guarded by the revision it read.
 */

export interface DraftFollowUp {
  documentId: string
  title: string
  /** field titles filled from the registry */
  filled: string[]
  /** required fields still empty, and fields still holding "......" */
  missing: string[]
  /** the fill could not be saved (the draft exists either way) */
  error: string | null
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

export async function finishDraft(api: StudioApi, registry: DataSourceRegistry, documentId: string, today: string = new Date().toISOString().slice(0, 10)): Promise<DraftFollowUp> {
  const { document, version } = await api.load(documentId)
  const schema = version.fieldSchema
  const data: JsonObject = document.data ?? {}
  let after = data
  const filled: string[] = []
  let error: string | null = null

  if (document.status === 'draft') {
    const next = await prefillFromRegistry(schema, data, registry, today)
    const commands: DocumentCommand[] = []
    for (const [key, value] of Object.entries(next)) {
      if (same(data[key], value)) continue
      commands.push({ type: 'set_field', path: [key], value } as DocumentCommand)
      filled.push(schema.properties?.[key]?.title ?? key)
    }
    if (commands.length > 0) {
      try {
        const saved = await api.executeCommands(documentId, commands.length === 1 ? commands : [{ type: 'batch', commands } as DocumentCommand], document.headSeq)
        after = saved.data
      } catch (err) {
        filled.length = 0
        error = (err as Error).message || 'เติมข้อมูลจากทะเบียนไม่สำเร็จ'
      }
    }
  }

  const check = completenessOf(schema, after)
  const missing = [...new Set([...check.missingRequired, ...check.placeholders].map((g) => g.title))]
  return { documentId, title: document.title, filled, missing, error }
}

/** one line for the chat: what was filled, what is still missing — never the content */
export function followUpText(result: DraftFollowUp): string {
  const parts = [`สร้างฉบับร่าง “${result.title}” แล้ว`]
  if (result.filled.length) parts.push(`เติมจากข้อมูลโรงเรียน: ${result.filled.join(', ')}`)
  if (result.error) parts.push(`เติมข้อมูลโรงเรียนไม่สำเร็จ (${result.error}) — กรอกเองได้ใน Studio`)
  parts.push(result.missing.length ? `ยังขาด: ${result.missing.slice(0, 8).join(', ')}${result.missing.length > 8 ? ` และอีก ${result.missing.length - 8} ช่อง` : ''} — เว้นไว้ให้กรอกภายหลังได้` : 'ช่องที่จำเป็นครบแล้ว')
  return parts.join(' · ')
}
