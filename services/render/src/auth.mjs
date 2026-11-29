import { createHash, timingSafeEqual } from 'node:crypto'

import { reject } from './errors.mjs'

/**
 * Who may ask for a render.
 *
 *   none      nobody is asked — allowed only on a loopback address
 *             (development; scripts/local-renderer.mjs)
 *   token     one shared secret, for server-to-server callers and tests.
 *             NEVER put this token in a browser build: every visitor could
 *             read it.
 *   supabase  the caller sends the Supabase access token of the signed-in
 *             Class N user; the service asks Supabase Auth whose token it
 *             is. No secret lives in the browser, and no service-role key
 *             lives here — only the project's public key.
 *
 * A verified Supabase token is remembered for a minute (by its SHA-256, the
 * token itself is not stored) so a burst of renders does not hammer Auth.
 */

const bearer = (header) => (typeof header === 'string' && /^Bearer\s+\S+$/i.test(header) ? header.replace(/^Bearer\s+/i, '') : null)
const sha = (text) => createHash('sha256').update(text).digest()

/**
 * @param {import('./config.mjs').RenderConfig} config
 * @param {typeof fetch} fetcher
 * @returns {(authorization: string | undefined) => Promise<{ subject: string }>}
 */
export function createAuthenticator(config, fetcher = (...args) => globalThis.fetch(...args), now = () => Date.now()) {
  if (config.auth === 'none') return async () => ({ subject: 'local' })

  if (config.auth === 'token') {
    const expected = sha(config.token)
    return async (authorization) => {
      const token = bearer(authorization)
      if (!token || !timingSafeEqual(sha(token), expected)) throw reject(401, 'unauthorized', 'ไม่ได้รับอนุญาตให้ใช้บริการแปลงไฟล์')
      return { subject: 'token' }
    }
  }

  const cache = new Map()
  return async (authorization) => {
    const token = bearer(authorization)
    if (!token) throw reject(401, 'unauthorized', 'กรุณาเข้าสู่ระบบ Class N ก่อนใช้บริการแปลงไฟล์')
    const key = sha(token).toString('hex')
    const hit = cache.get(key)
    if (hit && hit.until > now()) return { subject: hit.subject }
    let response
    try {
      response = await fetcher(`${config.supabaseUrl}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: config.supabaseKey } })
    } catch {
      throw reject(503, 'unavailable', 'ตรวจสอบสิทธิ์ไม่ได้ในขณะนี้ กรุณาลองใหม่')
    }
    if (response.status === 401 || response.status === 403) throw reject(401, 'unauthorized', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบ Class N ใหม่')
    if (!response.ok) throw reject(503, 'unavailable', 'ตรวจสอบสิทธิ์ไม่ได้ในขณะนี้ กรุณาลองใหม่')
    const user = await response.json().catch(() => null)
    if (!user || typeof user.id !== 'string') throw reject(401, 'unauthorized', 'เซสชันไม่ถูกต้อง')
    if (cache.size > 500) cache.clear()
    cache.set(key, { subject: user.id, until: now() + 60_000 })
    return { subject: user.id }
  }
}
