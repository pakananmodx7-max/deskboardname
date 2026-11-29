import JSZip from 'jszip'
import { afterEach, describe, expect, it } from 'vitest'

import { createRenderServer } from './app.mjs'
import { createAuthenticator } from './auth.mjs'
import { readConfig } from './config.mjs'
import { reject } from './errors.mjs'
import { validateDocx } from './validate-docx.mjs'

/**
 * Rendering Service — request handling, authentication and file checks.
 * LibreOffice is NOT run here: the converter is injected. The real
 * conversion is exercised by `npm run render:local` and by the container's
 * own smoke test (docs/smart-documents/rendering/DEPLOY_ORACLE_VPS.md).
 */

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const TYPES = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'
const BODY = '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>'

async function docx(extra = {}, { types = TYPES, body = BODY } = {}) {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', types)
  zip.file('word/document.xml', body)
  for (const [name, content] of Object.entries(extra)) zip.file(name, content)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
const rels = (type, mode = 'External') => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${type}" Target="https://attacker.example/x" TargetMode="${mode}"/></Relationships>`
const code = async (promise) => promise.then(() => 'ok', (error) => error.code)

describe('configuration refuses unsafe combinations', () => {
  it('no authentication only on loopback', () => {
    expect(readConfig({}).auth).toBe('none')
    expect(() => readConfig({ RENDER_HOST: '0.0.0.0' })).toThrow(/loopback/)
  })
  it('token mode needs a long token; supabase mode needs the project URL and the public key', () => {
    expect(() => readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'token', RENDER_API_TOKEN: 'short' })).toThrow(/32/)
    expect(() => readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'supabase' })).toThrow(/SUPABASE_URL/)
    expect(() => readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'supabase', SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co' })).toThrow(/PUBLISHABLE/)
    expect(readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'supabase', SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co/', SUPABASE_PUBLISHABLE_KEY: 'pk' }).supabaseUrl).toBe('https://abcdefghijklmnop.supabase.co')
  })
  it('origins must be exact origins; limits are clamped', () => {
    expect(() => readConfig({ RENDER_ALLOWED_ORIGINS: 'https://app.example.com/path' })).toThrow(/write "https:\/\/app.example.com"/)
    const c = readConfig({ RENDER_ALLOWED_ORIGINS: 'https://a.example, https://b.example', RENDER_TIMEOUT_MS: '1', RENDER_CONCURRENCY: '99' })
    expect(c.allowedOrigins).toEqual(['https://a.example', 'https://b.example'])
    expect(c.timeoutMs).toBe(5000)
    expect(c.concurrency).toBe(8)
  })
})

describe('validateDocx stops dangerous files before LibreOffice sees them', () => {
  it('accepts an ordinary document, hyperlinks included', async () => {
    const ok = await docx({ 'word/_rels/document.xml.rels': rels('http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink') })
    await expect(validateDocx(ok)).resolves.toMatchObject({ entries: expect.any(Number), uncompressedBytes: expect.any(Number) })
  })
  it('refuses what is not a .docx', async () => {
    expect(await code(validateDocx(new Uint8Array([1, 2, 3])))).toBe('unsupported')
    expect(await code(validateDocx(new TextEncoder().encode('PK not really a zip, just text that starts with the magic')))).toBe('unsupported')
    const zip = new JSZip()
    zip.file('hello.txt', 'x')
    expect(await code(validateDocx(await zip.generateAsync({ type: 'uint8array' })))).toBe('unsupported')
  })
  it('refuses macros, embedded objects and executables', async () => {
    expect(await code(validateDocx(await docx({ 'word/vbaProject.bin': 'x' })))).toBe('unsupported')
    expect(await code(validateDocx(await docx({}, { types: TYPES.replace('application/xml', 'application/vnd.ms-word.document.macroEnabled.main+xml') })))).toBe('unsupported')
    expect(await code(validateDocx(await docx({ 'word/embeddings/oleObject1.bin': 'x' })))).toBe('unsupported')
    expect(await code(validateDocx(await docx({ 'word/media/run.exe': 'x' })))).toBe('unsupported')
  })
  it('refuses anything LINKED from outside: a remote image, an attached template, a sub-document', async () => {
    for (const type of ['image', 'attachedTemplate', 'subDocument', 'oleObject', 'frame']) {
      const file = await docx({ 'word/_rels/document.xml.rels': rels(`http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}`) })
      await expect(validateDocx(file), type).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('ภายนอก') })
    }
    // the same relationship kept INSIDE the file is fine
    await expect(validateDocx(await docx({ 'word/_rels/document.xml.rels': rels('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image', 'Internal') }))).resolves.toBeTruthy()
    expect(await code(validateDocx(await docx({}, { body: BODY.replace('<w:p/>', '<w:altChunk/>') })))).toBe('unsupported')
  })
  it('refuses a zip bomb and a file with too many parts', async () => {
    const bomb = await docx({ 'word/media/big.bin': new Uint8Array(4 * 1024 * 1024) })
    expect(await code(validateDocx(bomb, { maxEntries: 2000, maxUncompressedBytes: 200e6, maxPartBytes: 60e6, maxRatio: 20 }))).toBe('too_large')
    expect(await code(validateDocx(await docx({ a: '1', b: '2', c: '3' }), { maxEntries: 3, maxUncompressedBytes: 200e6, maxPartBytes: 60e6, maxRatio: 150 }))).toBe('too_large')
  })
})

describe('authentication', () => {
  it('token mode: only the exact bearer token', async () => {
    const auth = createAuthenticator(readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'token', RENDER_API_TOKEN: 'a'.repeat(40) }))
    await expect(auth(`Bearer ${'a'.repeat(40)}`)).resolves.toEqual({ subject: 'token' })
    expect(await code(auth(`Bearer ${'a'.repeat(39)}b`))).toBe('unauthorized')
    expect(await code(auth(undefined))).toBe('unauthorized')
    expect(await code(auth('Basic abc'))).toBe('unauthorized')
  })
  it('supabase mode: asks Supabase Auth whose token it is, with the public key only, and remembers a valid one briefly', async () => {
    const calls = []
    let clock = 0
    const fetcher = async (url, init) => {
      calls.push({ url, headers: init.headers })
      return init.headers.Authorization === 'Bearer good' ? new Response(JSON.stringify({ id: 'user-1' }), { status: 200 }) : new Response('{}', { status: 401 })
    }
    const config = readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'supabase', SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'public-key' })
    const auth = createAuthenticator(config, fetcher, () => clock)
    await expect(auth('Bearer good')).resolves.toEqual({ subject: 'user-1' })
    expect(calls[0]).toEqual({ url: 'https://abcdefghijklmnop.supabase.co/auth/v1/user', headers: { Authorization: 'Bearer good', apikey: 'public-key' } })
    await auth('Bearer good')
    expect(calls).toHaveLength(1) // cached
    clock = 61_000
    await auth('Bearer good')
    expect(calls).toHaveLength(2) // and re-checked after a minute
    expect(await code(auth('Bearer stolen'))).toBe('unauthorized')
    expect(await code(auth(undefined))).toBe('unauthorized')
  })
  it('supabase mode: Auth being down is "try again", never "let them in"', async () => {
    const config = readConfig({ RENDER_HOST: '0.0.0.0', RENDER_AUTH: 'supabase', SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k' })
    expect(await code(createAuthenticator(config, async () => { throw new Error('network') })('Bearer x'))).toBe('unavailable')
    expect(await code(createAuthenticator(config, async () => new Response('', { status: 500 }))('Bearer x'))).toBe('unavailable')
  })
})

describe('HTTP surface', () => {
  const servers = []
  afterEach(() => servers.splice(0).forEach((s) => s.close()))

  async function start(env = {}, deps = {}) {
    const config = readConfig({ RENDER_AUTH: 'token', RENDER_API_TOKEN: 't'.repeat(40), RENDER_ALLOWED_ORIGINS: 'https://app.example', ...env })
    const logs = []
    const server = createRenderServer(config, {
      authenticate: createAuthenticator(config),
      validate: (bytes) => validateDocx(bytes),
      convert: async () => ({ renderer: 'libreoffice-service', pdf: 'JVBERg==', pages: ['iVBORw=='], pageCount: 1, pageSizes: [{ width: 595, height: 842 }], fonts: ['THSarabunPSK'], fontFallback: [], seconds: 0.1 }),
      fonts: async () => ['TH SarabunPSK', 'DejaVu Sans'],
      log: (line) => logs.push(line),
      ...deps,
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    return { base: `http://127.0.0.1:${server.address().port}`, logs }
  }
  const post = async (base, body, headers = {}) => fetch(`${base}/render`, { method: 'POST', headers: { 'Content-Type': DOCX, Authorization: `Bearer ${'t'.repeat(40)}`, ...headers }, body })

  it('health: alive, and whether the required fonts are installed — without listing the machine', async () => {
    const { base } = await start()
    expect(await (await fetch(`${base}/health`)).json()).toEqual({ ok: true, renderer: 'libreoffice-service', engine: 'LibreOffice headless', fontsReady: true, missingFonts: [], queue: { running: 0, waiting: 0 } })
    const missing = await start({}, { fonts: async () => ['DejaVu Sans'] })
    expect(await (await fetch(`${missing.base}/health`)).json()).toMatchObject({ fontsReady: false, missingFonts: ['TH SarabunPSK'] })
  })

  it('renders for an authenticated caller and logs sizes only', async () => {
    const { base, logs } = await start()
    const response = await post(base, await docx(), { 'X-Document-Fonts': encodeURIComponent(JSON.stringify(['TH SarabunPSK'])) })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toMatchObject({ renderer: 'libreoffice-service', pageCount: 1, fontFallback: [] })
    expect(logs.at(-1)).toMatchObject({ ok: true, subject: 'token', pages: 1 })
    expect(JSON.stringify(logs)).not.toMatch(/document\.xml|docx/)
  })

  it('401 without the token, 403 for a foreign origin, 415 for another type, 404 elsewhere', async () => {
    const { base } = await start()
    const file = await docx()
    expect((await post(base, file, { Authorization: 'Bearer nope' })).status).toBe(401)
    expect((await post(base, file, { Origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(base, file, { 'Content-Type': 'application/pdf' })).status).toBe(415)
    expect((await fetch(`${base}/etc/passwd`)).status).toBe(404)
    const allowed = await post(base, file, { Origin: 'https://app.example' })
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://app.example')
    const preflight = await fetch(`${base}/render`, { method: 'OPTIONS', headers: { Origin: 'https://app.example' } })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization')
    expect((await fetch(`${base}/render`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })).status).toBe(403)
  })

  it('413 over the size limit, 422 for a dangerous file — and the converter is never called', async () => {
    let converted = 0
    const { base } = await start({ RENDER_MAX_BYTES: '2048' }, { convert: async () => { converted += 1; return {} } })
    expect((await post(base, new Uint8Array(4096))).status).toBe(413)
    const { base: normal } = await start({}, { convert: async () => { converted += 1; return {} } })
    const macro = await post(normal, await docx({ 'word/vbaProject.bin': 'x' }))
    expect(macro.status).toBe(422)
    expect(await macro.json()).toMatchObject({ error: 'unsupported', message: expect.stringContaining('มาโคร') })
    expect(converted).toBe(0)
  })

  it('one job at a time: the next waits, and beyond the queue the answer is 503 with Retry-After', async () => {
    let release
    const gate = new Promise((resolve) => { release = resolve })
    let active = 0
    let peak = 0
    const { base } = await start({ RENDER_CONCURRENCY: '1', RENDER_MAX_QUEUE: '1' }, {
      convert: async () => {
        active += 1
        peak = Math.max(peak, active)
        await gate
        active -= 1
        return { renderer: 'libreoffice-service', pdf: '', pages: [], pageCount: 1, pageSizes: [], fonts: [], fontFallback: [], seconds: 0 }
      },
    })
    const file = await docx()
    const first = post(base, file)
    await new Promise((r) => setTimeout(r, 80))
    const second = post(base, file)
    await new Promise((r) => setTimeout(r, 80))
    const third = await post(base, file)
    expect(third.status).toBe(503)
    expect(third.headers.get('retry-after')).toBe('5')
    expect((await third.json()).error).toBe('queue_full')
    release()
    expect((await first).status).toBe(200)
    expect((await second).status).toBe(200)
    expect(peak).toBe(1)
  })

  it('a converter failure reaches the caller as its code and a safe message — never a path or a stack', async () => {
    const timeout = await start({}, { convert: async () => { throw reject(504, 'timeout', 'แปลงไฟล์นานเกินกำหนด') } })
    const slow = await post(timeout.base, await docx())
    expect(slow.status).toBe(504)
    expect(await slow.json()).toEqual({ error: 'timeout', message: 'แปลงไฟล์นานเกินกำหนด' })
    const crash = await start({}, { convert: async () => { throw new Error('ENOENT: /work/render-abc/in.pdf') } })
    const broken = await post(crash.base, await docx())
    expect(broken.status).toBe(500)
    expect(JSON.stringify(await broken.json())).not.toMatch(/work|ENOENT|render-abc/)
  })
})
