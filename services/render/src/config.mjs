import { tmpdir } from 'node:os'

import { reject } from './errors.mjs'

/**
 * Configuration, read once from the environment. The service refuses to
 * start on an unsafe combination instead of running open:
 *   • no authentication is allowed only on a loopback address
 *   • token mode needs a long random token
 *   • supabase mode needs the project URL and its publishable key
 */

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost'])
const int = (value, fallback, min, max) => {
  const n = Number(value)
  return Number.isFinite(n) && value !== undefined && value !== '' ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}
const list = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean)

/** @param {Record<string, string | undefined>} env */
export function readConfig(env = process.env) {
  const host = env.RENDER_HOST?.trim() || '127.0.0.1'
  const auth = (env.RENDER_AUTH?.trim() || 'none').toLowerCase()
  if (!['none', 'token', 'supabase'].includes(auth)) throw new Error(`RENDER_AUTH must be none, token or supabase (got "${auth}")`)
  if (auth === 'none' && !LOOPBACK.has(host)) throw new Error('RENDER_AUTH=none is only allowed when RENDER_HOST is a loopback address')
  const token = env.RENDER_API_TOKEN ?? ''
  if (auth === 'token' && token.length < 32) throw new Error('RENDER_AUTH=token needs RENDER_API_TOKEN of at least 32 characters')
  const supabaseUrl = (env.SUPABASE_URL ?? '').replace(/\/+$/, '')
  const supabaseKey = env.SUPABASE_PUBLISHABLE_KEY ?? ''
  if (auth === 'supabase') {
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(supabaseUrl)) throw new Error('RENDER_AUTH=supabase needs SUPABASE_URL (https://<ref>.supabase.co)')
    if (!supabaseKey) throw new Error('RENDER_AUTH=supabase needs SUPABASE_PUBLISHABLE_KEY (the public key, never the service key)')
  }
  const origins = list(env.RENDER_ALLOWED_ORIGINS)
  for (const origin of origins) {
    let url
    try {
      url = new URL(origin)
    } catch {
      throw new Error(`RENDER_ALLOWED_ORIGINS: "${origin}" is not an origin`)
    }
    if (url.origin !== origin) throw new Error(`RENDER_ALLOWED_ORIGINS: write "${url.origin}", not "${origin}"`)
  }
  return {
    host,
    port: int(env.RENDER_PORT, 8787, 1, 65535),
    auth,
    token,
    supabaseUrl,
    supabaseKey,
    /** exact origins allowed by CORS; loopback origins are added when the service itself is on loopback */
    allowedOrigins: origins,
    allowLoopbackOrigins: LOOPBACK.has(host),
    maxBytes: int(env.RENDER_MAX_BYTES, 20 * 1024 * 1024, 1024, 100 * 1024 * 1024),
    timeoutMs: int(env.RENDER_TIMEOUT_MS, 60_000, 5_000, 300_000),
    concurrency: int(env.RENDER_CONCURRENCY, 1, 1, 8),
    maxQueue: int(env.RENDER_MAX_QUEUE, 4, 0, 100),
    maxPages: int(env.RENDER_MAX_PAGES, 60, 1, 500),
    requiredFonts: list(env.RENDER_REQUIRED_FONTS ?? 'TH SarabunPSK'),
    tmpDir: env.RENDER_TMP_DIR?.trim() || tmpdir(),
  }
}

/** @typedef {ReturnType<typeof readConfig>} RenderConfig */

export { reject }
