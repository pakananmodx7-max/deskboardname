import type { PageLine } from '../layout/types.ts'

/**
 * Renderer contract (ADR-0015/0018). The Document Engine produces DOCX /
 * XLSX / PDF bytes; turning them into pages is a separate, replaceable
 * step. Today: the user's own Microsoft Word (DOCX export). Later: a
 * LibreOffice service, Microsoft Graph, or anything else that implements
 * this interface — the engine and the UI do not change.
 */

export type RendererId = 'user-word' | 'libreoffice-service' | 'pdf-direct' | (string & {})

export interface RendererInfo {
  id: RendererId
  label: string
  /** runs where */
  location: 'user-device' | 'browser' | 'render-server'
  input: ('docx' | 'xlsx' | 'pdf')[]
  output: ('pdf' | 'png-preview' | 'none')[]
  /** output of this renderer may be shown as the school's final document without a "preview" label */
  authoritative: boolean
  notes: string
}

/** the renderers the architecture knows; only "user-word" and "pdf-direct" exist today */
export const RENDERERS: RendererInfo[] = [
  { id: 'user-word', label: 'Microsoft Word ของผู้ใช้ (ส่งออก DOCX)', location: 'user-device', input: ['docx', 'xlsx'], output: ['none'], authoritative: true, notes: 'เส้นทางหลักของเอกสาร Word: ระบบส่งออกไฟล์ ผู้ใช้เปิด/พิมพ์/บันทึกเป็น PDF เอง — ตรงต้นฉบับที่สุด มีฟอนต์ครบ' },
  { id: 'pdf-direct', label: 'วาดลง PDF โดยตรง (HarfBuzz)', location: 'browser', input: ['pdf'], output: ['pdf'], authoritative: true, notes: 'เติมฟอร์ม/วางทับพื้นที่คงที่; ข้อความไทยจัดด้วย HarfBuzz; flatten เมื่อจำเป็น' },
  { id: 'libreoffice-service', label: 'บริการแปลงไฟล์ (LibreOffice headless)', location: 'render-server', input: ['docx', 'xlsx'], output: ['pdf', 'png-preview'], authoritative: false, notes: 'ยังไม่ติดตั้ง — ผลเป็น "ตัวอย่าง" จนกว่าจะเทียบกับ Microsoft Word และฟอนต์ครบ' },
]

export interface RenderRequest {
  /** bytes produced by the Document Engine */
  file: Uint8Array
  format: 'docx' | 'xlsx' | 'pdf'
  output: 'pdf' | 'png-preview'
  dpi?: number
  /** fonts the document names (for the fallback check) */
  documentFonts: string[]
  signal?: AbortSignal
}

export interface RenderResult {
  renderer: RendererId
  pdf?: Uint8Array
  /** PNG per page when a preview was asked for */
  pages?: Uint8Array[]
  pageCount: number
  pageSizes: { width: number; height: number }[]
  /** fonts embedded in the output */
  fonts: string[]
  /** fonts in the output that the document did not name — never empty silently */
  fontFallback: string[]
  /** text lines with positions, for the post-render layout checks */
  lines: PageLine[]
  seconds: number
}

export type RenderJobState = 'queued' | 'running' | 'done' | 'failed' | 'expired' | 'cancelled'

export interface DocumentRenderer {
  info: RendererInfo
  /** resolves when the job is done; rejects with RenderError */
  render(request: RenderRequest): Promise<RenderResult>
}

export class RenderError extends Error {
  readonly code: 'timeout' | 'too_large' | 'unsupported' | 'queue_full' | 'font_missing' | 'failed' | 'unavailable' | 'unauthorized'
  constructor(code: RenderError['code'], message: string) {
    super(message)
    this.name = 'RenderError'
    this.code = code
  }
}

/** picks a renderer; falls back to the user's Word (always available) instead of failing */
export function chooseRenderer(available: RendererInfo[], want: { format: 'docx' | 'xlsx' | 'pdf'; output: 'pdf' | 'png-preview' }): RendererInfo {
  return available.find((r) => r.input.includes(want.format) && r.output.includes(want.output)) ?? (RENDERERS.find((r) => r.id === 'user-word') as RendererInfo)
}
