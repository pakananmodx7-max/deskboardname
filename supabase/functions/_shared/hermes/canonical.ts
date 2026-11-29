/**
 * Canonical JSON and SHA-256 (Phase 6B) — one stable text for a value, so
 * the same arguments always give the same idempotency key and the same
 * rows always give the same guard. Pure; WebCrypto exists in Deno and Node.
 */

export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort()
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`).join(',')}}`
  }
  return 'null'
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** 32 random bytes as hex — worker tokens and job tool tokens. */
export function randomToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The key that makes a repeated proposal the SAME pending request: who, by
 * which channel, which tool and exactly which arguments. 40 hex characters.
 */
export async function proposalKey(parts: { teacherId: string; channel: string; tool: string; args: unknown; scope?: string | null }): Promise<string> {
  const text = canonicalJson([parts.teacherId, parts.channel, parts.scope ?? '', parts.tool, parts.args])
  return (await sha256Hex(text)).slice(0, 40)
}
