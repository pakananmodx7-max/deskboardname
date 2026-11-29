import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

import { RenderRejection, reject } from './errors.mjs'

/**
 * The HTTP surface of the Rendering Service. Two endpoints, the contract of
 * src/features/smart-documents/fidelity/rendering/http-renderer.ts:
 *
 *   GET  /health   liveness + whether the required fonts are installed
 *   POST /render   a .docx in, { pdf, pages[], fonts, fontFallback } out
 *
 * Order of the checks on /render — each one refuses before the next costs
 * anything: origin → authentication → declared size → queue → body (size
 * enforced while reading) → file validation → conversion.
 *
 * Everything that touches the machine is injected (`deps`), so the request
 * handling is tested without LibreOffice.
 */

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * @param {import('./config.mjs').RenderConfig} config
 * @param {{
 *   authenticate: (authorization: string | undefined) => Promise<{ subject: string }>,
 *   validate: (bytes: Uint8Array) => Promise<unknown>,
 *   convert: (bytes: Uint8Array, request: { output: 'pdf' | 'png-preview', dpi: number, documentFonts: string[] }) => Promise<object>,
 *   fonts: () => Promise<string[]>,
 *   log?: (line: object) => void,
 * }} deps
 */
export function createRenderServer(config, deps) {
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)))
  let running = 0
  const waiting = []

  const originAllowed = (origin) => !!origin && (config.allowedOrigins.includes(origin) || (config.allowLoopbackOrigins && LOOPBACK_ORIGIN.test(origin)))
  const send = (res, status, body, origin, extra = {}) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(originAllowed(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
      ...extra,
    })
    res.end(JSON.stringify(body))
  }

  /** one slot of the converter; rejects at once when the queue is full */
  const acquire = () => {
    if (running < config.concurrency) {
      running += 1
      return Promise.resolve()
    }
    if (waiting.length >= config.maxQueue) throw reject(503, 'queue_full', 'บริการแปลงไฟล์กำลังทำงานเต็ม กรุณาลองใหม่อีกครั้ง')
    return new Promise((resolve) => waiting.push(resolve))
  }
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else running -= 1
  }

  async function readBody(req) {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > config.maxBytes) throw reject(413, 'too_large', `ไฟล์ใหญ่เกิน ${Math.round(config.maxBytes / 1024 / 1024)} MB`)
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > config.maxBytes) {
        req.destroy()
        throw reject(413, 'too_large', `ไฟล์ใหญ่เกิน ${Math.round(config.maxBytes / 1024 / 1024)} MB`)
      }
      chunks.push(chunk)
    }
    return new Uint8Array(Buffer.concat(chunks))
  }

  const server = createServer(async (req, res) => {
    const origin = req.headers.origin
    const url = new URL(req.url ?? '/', 'http://render.local')
    const job = randomUUID().slice(0, 8)
    const started = Date.now()

    try {
      if (req.method === 'OPTIONS') {
        if (!originAllowed(origin)) return send(res, 403, { error: 'unauthorized', message: 'origin not allowed' }, origin)
        res.writeHead(204, {
          'Access-Control-Allow-Origin': origin, Vary: 'Origin',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Document-Fonts',
          'Access-Control-Max-Age': '600',
        })
        return res.end()
      }

      if (req.method === 'GET' && url.pathname === '/health') {
        const installed = (await deps.fonts()).map((f) => f.replace(/[\s-]/g, '').toLowerCase())
        const missing = config.requiredFonts.filter((f) => !installed.includes(f.replace(/[\s-]/g, '').toLowerCase()))
        // enough to monitor the service; not a listing of the machine
        return send(res, 200, { ok: true, renderer: 'libreoffice-service', engine: 'LibreOffice headless', fontsReady: missing.length === 0, missingFonts: missing, queue: { running, waiting: waiting.length } }, origin)
      }

      if (url.pathname !== '/render') throw reject(404, 'unsupported', 'not found')
      if (req.method !== 'POST') throw reject(405, 'unsupported', 'method not allowed')
      // a browser always sends Origin on a cross-site POST: an unknown one is refused before anything is read
      if (origin && !originAllowed(origin)) throw reject(403, 'unauthorized', 'origin not allowed')

      const { subject } = await deps.authenticate(req.headers.authorization)
      if (!String(req.headers['content-type'] ?? '').startsWith(DOCX_TYPE)) throw reject(415, 'unsupported', 'บริการรับเฉพาะไฟล์ .docx')

      await acquire()
      try {
        const bytes = await readBody(req)
        await deps.validate(bytes)
        let documentFonts = []
        try {
          const parsed = JSON.parse(decodeURIComponent(String(req.headers['x-document-fonts'] ?? '%5B%5D')))
          if (Array.isArray(parsed)) documentFonts = parsed.slice(0, 32).map((f) => String(f).slice(0, 80))
        } catch { /* a malformed header only loses the fallback report */ }
        const output = url.searchParams.get('output') === 'pdf' ? 'pdf' : 'png-preview'
        const dpi = Math.min(200, Math.max(50, Number(url.searchParams.get('dpi') ?? 110) || 110))
        const result = await deps.convert(bytes, { output, dpi, documentFonts })
        // one line per job: sizes and timings only — never a file name or a word of the document
        log({ at: new Date().toISOString(), job, subject, ok: true, bytes: bytes.length, pages: result.pageCount, ms: Date.now() - started, fallback: result.fontFallback?.length ?? 0 })
        return send(res, 200, result, origin)
      } finally {
        release()
      }
    } catch (error) {
      const known = error instanceof RenderRejection
      log({ at: new Date().toISOString(), job, ok: false, code: known ? error.code : 'failed', ms: Date.now() - started })
      if (!res.headersSent) send(res, known ? error.status : 500, { error: known ? error.code : 'failed', message: known ? error.message : 'แปลงไฟล์ไม่สำเร็จ' }, origin, known && error.status === 503 ? { 'Retry-After': '5' } : {})
    }
  })
  // a stalled upload must not hold a connection open forever
  server.requestTimeout = config.timeoutMs + 30_000
  server.headersTimeout = 15_000
  return server
}
