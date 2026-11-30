/**
 * Token, link-code and JWT helpers for the hermes-agent Edge Function.
 * Plain Web Crypto only (no Deno.* and no npm: imports) so the same file
 * runs in Deno and is unit-tested under Vitest/Node.
 */

const TOKEN_PREFIX = 'cna_'
const TOKEN_RE = /^cna_[A-Za-z0-9_-]{43}$/
const LINK_CODE_RE = /^CN-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/

function base64Url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const encoder = new TextEncoder()

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** A new connection token: "cna_" + 256 random bits (base64url). Shown once, stored only as SHA-256. */
export function generateConnectionToken(): string {
  return TOKEN_PREFIX + base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

export function isConnectionToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value)
}

/** Last 4 characters, for recognising a token in the UI. */
export function tokenHint(token: string): string {
  return token.slice(-4)
}

/** "cn-abcde-fghjk " → "CN-ABCDE-FGHJK", or null if it cannot be a link code. */
export function normalizeLinkCode(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const v = value.trim().toUpperCase().replace(/\s+/g, '')
  const withDashes = /^CN[A-Z0-9]{10}$/.test(v) ? `CN-${v.slice(2, 7)}-${v.slice(7)}` : v
  return LINK_CODE_RE.test(withDashes) ? withDashes : null
}

/** Telegram numeric user ids are positive integers (up to 13 digits here). */
export function parseTelegramUserId(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^[1-9]\d{0,12}$/.test(text)) return null
  return Number(text)
}

/** Constant-time string comparison (equal length strings). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export interface AgentJwtClaims {
  sub: string
  connectionId: string
  /** Seconds since epoch; default now. */
  now?: number
  ttlSeconds?: number
}

/**
 * A short-lived (default 60 s) Supabase-compatible user JWT for the linked
 * teacher, signed HS256 with the project's JWT secret. It never leaves
 * the Edge Function: it only lets the function query PostgREST AS that
 * teacher, so Row Level Security decides what the agent can read.
 */
export async function signAgentJwt(claims: AgentJwtClaims, secret: string): Promise<string> {
  const iat = claims.now ?? Math.floor(Date.now() / 1000)
  const payload = {
    sub: claims.sub,
    role: 'authenticated',
    aud: 'authenticated',
    iss: 'classn-hermes-agent',
    iat,
    exp: iat + (claims.ttlSeconds ?? 60),
    classn_agent_connection: claims.connectionId,
    // Smart Documents (0034): the database treats this session as an AGENT's — it may read and propose,
    // and is refused when it tries to accept, commit, finalise, cancel, delete or restore
    smart_doc_actor: 'agent',
  }
  const header = { alg: 'HS256', typ: 'JWT' }
  const part = (o: unknown) => base64Url(encoder.encode(JSON.stringify(o)))
  const unsigned = `${part(header)}.${part(payload)}`
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(unsigned)))
  return `${unsigned}.${base64Url(sig)}`
}
