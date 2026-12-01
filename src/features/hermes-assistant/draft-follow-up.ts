import { ENABLE_SMART_DOCUMENTS } from '@/lib/feature-flags'
import { getSupabaseClient } from '@/lib/supabase'

/**
 * After the teacher approves a NEW draft proposed by เมนเนม, the draft is
 * finished in this browser with the Studio's own code (school data into the
 * empty fields) and the chat says what is still missing, with a link that
 * opens the draft in the Studio. The Studio code is loaded only then.
 */

export const DRAFT_TOOLS: ReadonlySet<string> = new Set(['create_document_from_template', 'reuse_document'])

export interface FollowUp {
  text: string
  href: string
  /** the draft just made from a template: เมนเนม goes on to write its content (a proposal the teacher reviews in the Studio) */
  fill?: { documentId: string }
}

/**
 * Sent on the teacher's behalf right after they approve a new draft, in the same conversation, so
 * the assistant continues from the original request. It names no content: the document is the one
 * in the page context, and what to write comes from the earlier request.
 */
export const FILL_PROMPT =
  'ครูอนุมัติแล้ว ฉบับร่างถูกสร้างแล้ว คือเอกสารใน PAGE_CONTEXT (documentId) — ทำขั้นเติมเนื้อหาตามคำขอก่อนหน้าของครูต่อทันที: get_document_outline {documentId, withForm: true} แล้วเสนอเนื้อหาทั้งหมดด้วย propose_document_changes ครั้งเดียว ห้ามสร้างเอกสารใหม่ซ้ำ'

export const studioHref = (documentId: string) => `/teacher/documents/studio?doc=${encodeURIComponent(documentId)}`

export async function draftFollowUp(toolName: string, result: unknown): Promise<FollowUp | null> {
  if (!ENABLE_SMART_DOCUMENTS || !DRAFT_TOOLS.has(toolName)) return null
  const documentId = result && typeof result === 'object' ? (result as { documentId?: unknown }).documentId : null
  if (typeof documentId !== 'string' || !documentId) return null
  const href = studioHref(documentId)
  // a copy of an older document already has its content; a draft from a template is empty
  const fill = toolName === 'create_document_from_template' ? { fill: { documentId } } : {}
  try {
    const [{ createStudioServices }, { finishDraft, followUpText }] = await Promise.all([
      import('@/features/smart-documents/studio-services'),
      import('@/features/smart-documents/agent/finish-draft'),
    ])
    const { api, registry } = createStudioServices(getSupabaseClient())
    return { text: followUpText(await finishDraft(api, registry, documentId)), href, ...fill }
  } catch {
    return { text: 'สร้างฉบับร่างแล้ว — เปิดใน Studio เพื่อกรอกต่อ', href, ...fill }
  }
}
