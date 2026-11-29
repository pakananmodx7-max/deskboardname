import { RenderError, RENDERERS, type DocumentRenderer, type RendererInfo, type RenderRequest, type RenderResult } from './contract.ts'

/**
 * Rendering Service client (ADR-0020 §3). The service receives the SAME
 * .docx bytes a teacher would download and returns the PDF it made from
 * them plus one PNG per page — so what the workspace shows under
 * "ผลลัพธ์จริง" is a render of the real file, never of HTML.
 *
 * HTTP contract (implemented by scripts/local-renderer.mjs for local
 * testing; a hosted service implements the same two endpoints):
 *
 *   GET  {base}/health
 *        → 200 { ok: true, renderer: "libreoffice-service", engine: "LibreOffice 7.x", fonts: string[] }
 *
 *   POST {base}/render?output=png-preview&dpi=110
 *        Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document
 *        X-Document-Fonts: <encodeURIComponent(JSON string[])>      fonts the document names
 *        body: the .docx bytes (≤ 20 MB)
 *        → 200 { renderer, engine, pdf: base64, pages: base64[], pageCount,
 *                pageSizes: {width,height}[] (pt), fonts: string[], fontFallback: string[], seconds }
 *        → 4xx/5xx { error: RenderError code, message }
 *
 * The service keeps nothing: every job works in its own temporary
 * directory that is deleted when the response is sent.
 */

export interface RenderServiceHealth {
  ok: boolean
  renderer: string
  engine: string
  fonts: string[]
}

export const DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

const b64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** the configured service URL, or null — then the workspace offers the DOCX download only */
export function renderServiceUrl(env: Record<string, string | boolean | undefined> = import.meta.env): string | null {
  const raw = typeof env.VITE_RENDER_SERVICE_URL === 'string' ? env.VITE_RENDER_SERVICE_URL.trim() : ''
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? raw.replace(/\/+$/, '') : null
  } catch {
    return null
  }
}

export function createHttpRenderer(baseUrl: string, fetcher: typeof fetch = (...args) => globalThis.fetch(...args)): DocumentRenderer & { health(): Promise<RenderServiceHealth> } {
  const info: RendererInfo = {
    ...(RENDERERS.find((r) => r.id === 'libreoffice-service') as RendererInfo),
    notes: 'แปลงไฟล์ Word เป็น PDF ด้วย LibreOffice — ใกล้เคียงหน้าจริง แต่ผลที่ถือเป็นจริงคือไฟล์ที่เปิดใน Microsoft Word',
  }
  const fail = async (response: Response): Promise<never> => {
    const body = (await response.json().catch(() => null)) as { error?: RenderError['code']; message?: string } | null
    throw new RenderError(body?.error ?? (response.status === 413 ? 'too_large' : response.status === 503 ? 'queue_full' : 'failed'), body?.message ?? `บริการแปลงไฟล์ตอบกลับ ${response.status}`)
  }
  return {
    info,
    async health() {
      let response: Response
      try {
        response = await fetcher(`${baseUrl}/health`)
      } catch {
        throw new RenderError('unavailable', 'ติดต่อบริการแปลงไฟล์ไม่ได้')
      }
      if (!response.ok) return fail(response)
      return (await response.json()) as RenderServiceHealth
    },
    async render(request: RenderRequest): Promise<RenderResult> {
      if (request.format !== 'docx') throw new RenderError('unsupported', 'บริการแปลงไฟล์รับเฉพาะไฟล์ Word ในขณะนี้')
      const body = new Uint8Array(request.file.length)
      body.set(request.file)
      let response: Response
      try {
        response = await fetcher(`${baseUrl}/render?output=${request.output}&dpi=${request.dpi ?? 110}`, {
          method: 'POST',
          headers: { 'Content-Type': DOCX_CONTENT_TYPE, 'X-Document-Fonts': encodeURIComponent(JSON.stringify(request.documentFonts)) },
          body,
          signal: request.signal,
        })
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw new RenderError('timeout', 'ยกเลิกการแปลงไฟล์แล้ว')
        throw new RenderError('unavailable', 'ติดต่อบริการแปลงไฟล์ไม่ได้')
      }
      if (!response.ok) return fail(response)
      const json = (await response.json()) as {
        renderer: string; pdf: string; pages?: string[]; pageCount: number; pageSizes: { width: number; height: number }[]; fonts: string[]; fontFallback: string[]; seconds: number
      }
      return {
        renderer: json.renderer,
        pdf: b64ToBytes(json.pdf),
        pages: (json.pages ?? []).map(b64ToBytes),
        pageCount: json.pageCount,
        pageSizes: json.pageSizes,
        fonts: json.fonts,
        fontFallback: json.fontFallback,
        lines: [],
        seconds: json.seconds,
      }
    },
  }
}
