#!/usr/bin/env node
// Local Rendering Service — for DEVELOPMENT AND TESTING ONLY.
//
// Implements the HTTP contract of
// src/features/smart-documents/fidelity/rendering/http-renderer.ts with the
// LibreOffice that is installed on this machine:
//
//   .docx  →  soffice --headless --convert-to pdf  →  pdftoppm (PNG per page)
//
// Run:   node scripts/local-renderer.mjs            (listens on 127.0.0.1:8787)
// Use:   VITE_RENDER_SERVICE_URL=http://127.0.0.1:8787 npm run dev
//
// Safety, by construction:
//   • binds to 127.0.0.1 only and answers CORS for localhost origins only
//   • one job at a time; a second request waits, a third is refused (queue_full)
//   • 20 MB input limit, 60 s per job, the converter is killed on timeout
//   • every job runs in its own temporary directory, deleted afterwards —
//     nothing a teacher uploads is kept
//   • the document's fonts are checked against the PDF's embedded fonts and
//     any substitute is reported in `fontFallback`; nothing is hidden
//
// This is NOT the production rendering service (docs/smart-documents/
// phase3/RENDERING_ARCHITECTURE.md). LibreOffice is not Microsoft Word: the
// result is a close preview, the authoritative page is the user's Word.

import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const PORT = Number(process.env.RENDER_PORT ?? 8787)
const MAX_BYTES = 20 * 1024 * 1024
const JOB_TIMEOUT_MS = 60_000
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

let running = false
let waiting = 0

const json = (res, status, body, origin) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(origin && LOCAL_ORIGIN.test(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
  })
  res.end(JSON.stringify(body))
}

async function installedFamilies() {
  try {
    const { stdout } = await run('fc-list', [':', 'family'])
    return [...new Set(stdout.split('\n').flatMap((l) => l.split(',')).map((s) => s.trim()).filter(Boolean))].sort()
  } catch {
    return []
  }
}

/** family names embedded in a PDF ("BAAAAA+THSarabunPSK-Bold" → "THSarabunPSK") */
async function pdfFonts(pdf) {
  try {
    const { stdout } = await run('pdffonts', [pdf])
    return [...new Set(stdout.split('\n').slice(2).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean).map((n) => n.replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|BoldItalic|Regular|Oblique).*$/i, '')))]
  } catch {
    return []
  }
}

const norm = (s) => s.replace(/[\s-]/g, '').toLowerCase()

async function render(bytes, output, dpi, documentFonts) {
  const dir = await mkdtemp(join(tmpdir(), 'classn-render-'))
  const started = Date.now()
  try {
    await writeFile(join(dir, 'in.docx'), bytes)
    // a private profile per job: no state leaks between jobs, and no macro security prompt
    await run('soffice', [`-env:UserInstallation=file://${dir}/profile`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, 'in.docx')], { timeout: JOB_TIMEOUT_MS, killSignal: 'SIGKILL' })
    const pdfPath = join(dir, 'in.pdf')
    const pdf = await readFile(pdfPath)
    const pages = []
    if (output === 'png-preview') {
      await run('pdftoppm', ['-png', '-r', String(dpi), pdfPath, join(dir, 'page')], { timeout: JOB_TIMEOUT_MS, killSignal: 'SIGKILL' })
      const files = (await readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
      for (const f of files) pages.push((await readFile(join(dir, f))).toString('base64'))
    }
    let pageSizes = []
    try {
      const { stdout } = await run('pdfinfo', ['-l', '9999', pdfPath])
      pageSizes = [...stdout.matchAll(/Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/g)].map((m) => ({ width: Number(m[1]), height: Number(m[2]) }))
    } catch { /* sizes are optional */ }
    const fonts = await pdfFonts(pdfPath)
    const wanted = documentFonts.map(norm)
    return {
      renderer: 'libreoffice-service',
      engine: 'LibreOffice (local test renderer)',
      pdf: pdf.toString('base64'),
      pages,
      pageCount: pageSizes.length || pages.length,
      pageSizes,
      fonts,
      // a font in the PDF that the document did not name is a substitution — always reported
      fontFallback: wanted.length ? fonts.filter((f) => !wanted.some((w) => norm(f).includes(w) || w.includes(norm(f)))) : [],
      seconds: (Date.now() - started) / 1000,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const server = createServer(async (req, res) => {
  const origin = req.headers.origin
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...(origin && LOCAL_ORIGIN.test(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Document-Fonts',
      'Access-Control-Max-Age': '600',
    })
    return res.end()
  }
  if (req.method === 'GET' && url.pathname === '/health') {
    return json(res, 200, { ok: true, renderer: 'libreoffice-service', engine: 'LibreOffice (local test renderer)', fonts: await installedFamilies() }, origin)
  }
  if (req.method !== 'POST' || url.pathname !== '/render') return json(res, 404, { error: 'unsupported', message: 'not found' }, origin)
  if (running && waiting >= 1) return json(res, 503, { error: 'queue_full', message: 'บริการแปลงไฟล์กำลังทำงานอยู่ กรุณาลองใหม่อีกครั้ง' }, origin)

  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BYTES) return json(res, 413, { error: 'too_large', message: 'ไฟล์ใหญ่เกิน 20 MB' }, origin)
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks)
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return json(res, 400, { error: 'unsupported', message: 'ไม่ใช่ไฟล์ .docx' }, origin)

  let documentFonts = []
  try {
    documentFonts = JSON.parse(decodeURIComponent(String(req.headers['x-document-fonts'] ?? '%5B%5D')))
  } catch { /* ignore a malformed header */ }

  waiting += 1
  while (running) await new Promise((r) => setTimeout(r, 100))
  waiting -= 1
  running = true
  try {
    const output = url.searchParams.get('output') === 'pdf' ? 'pdf' : 'png-preview'
    const dpi = Math.min(200, Math.max(50, Number(url.searchParams.get('dpi') ?? 110) || 110))
    json(res, 200, await render(bytes, output, dpi, Array.isArray(documentFonts) ? documentFonts.map(String) : []), origin)
  } catch (err) {
    const timedOut = err && (err.killed || err.signal === 'SIGKILL')
    json(res, timedOut ? 504 : 500, { error: timedOut ? 'timeout' : 'failed', message: timedOut ? 'แปลงไฟล์นานเกินกำหนด' : 'แปลงไฟล์ไม่สำเร็จ' }, origin)
  } finally {
    running = false
  }
})

server.listen(PORT, '127.0.0.1', () => console.log(`[local-renderer] http://127.0.0.1:${PORT}  (development only — LibreOffice, not Microsoft Word)`))
