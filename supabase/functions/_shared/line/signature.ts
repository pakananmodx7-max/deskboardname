// LINE webhook signature: base64(HMAC-SHA256(channel secret, raw request body)), header X-Line-Signature.
// Pure Web Crypto — runs in Deno (Edge Functions) and Node (tests).

const enc = new TextEncoder()

async function hmacBase64(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(body)))
  let bin = ''
  for (const b of mac) bin += String.fromCharCode(b)
  return btoa(bin)
}

/** Constant-time string comparison (length is not secret here: a LINE signature is always 44 chars). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function verifyLineSignature(rawBody: string, signature: string | null, channelSecret: string): Promise<boolean> {
  if (!signature || !channelSecret) return false
  return safeEqual(await hmacBase64(channelSecret, rawBody), signature.trim())
}

/** Used to re-sign one event forwarded to the Hermes LINE adapter (same channel secret). */
export function signLineBody(rawBody: string, channelSecret: string): Promise<string> {
  return hmacBase64(channelSecret, rawBody)
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}
