import type { AgentToolFailure, AgentToolResult } from './edge-function-client.js'

/**
 * Phase 6B.2 — the token-mode counterpart of EdgeFunctionClient. It holds
 * an AGENT connection token, never a teacher session:
 *
 *   apikey: <the project's PUBLIC key>                  (and as Authorization only if it is a legacy JWT key)
 *   x-agent-token: <this bridge's connection token>     (who is calling: an agent of one teacher)
 *   x-agent-telegram-id: <the Telegram account it was linked for>
 *
 * The server (teacher-agent-tools, Phase 6B.1+) verifies the token against
 * its stored hash and runs a read as that teacher; a write is stored as a
 * request the teacher approves in Class N — nothing in this client can make
 * it otherwise. A refused token is NOT retried and never falls back to any
 * other credential: the teacher revoked it, or it expired.
 */
export interface AgentCredentials {
  token: string
  telegramUserId: string
}

const REVOKED_MESSAGE =
  'This bridge\'s connection to Class N was revoked or has expired. Ask the teacher to create a new link code in Class N and run "link" again. Nothing was read or changed.'

export class AgentEdgeFunctionClient {
  private readonly base: string

  constructor(
    private readonly credentials: AgentCredentials,
    supabaseUrl: string,
    private readonly publicKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.base = `${supabaseUrl.replace(/\/+$/, '')}/functions/v1`
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      apikey: this.publicKey,
      // a legacy anon key is a JWT and may go in Authorization; a new sb_publishable_ key is not and goes in apikey only
      ...(isJwt(this.publicKey) ? { Authorization: `Bearer ${this.publicKey}` } : {}),
      'x-agent-token': this.credentials.token,
      'x-agent-telegram-id': this.credentials.telegramUserId,
    }
  }

  private async post(fn: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
    const response = await this.fetchImpl(`${this.base}/${fn}`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body) })
    let json: Record<string, unknown> | null = null
    try {
      const parsed: unknown = await response.json()
      json = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null
    } catch {
      json = null
    }
    return { status: response.status, json }
  }

  async callTool(tool: string, args: Record<string, unknown>): Promise<AgentToolResult> {
    let reply: { status: number; json: Record<string, unknown> | null }
    try {
      reply = await this.post('teacher-agent-tools', { tool, args })
    } catch (err) {
      return failure(tool, 'network_error', `Could not reach teacher-agent-tools. (${err instanceof Error ? err.message : String(err)})`)
    }
    if (reply.status === 401) return failure(tool, 'unauthorized', REVOKED_MESSAGE)
    const json = reply.json
    if (json && json.ok === true && 'data' in json) return { ok: true, tool, data: json.data }
    const error = (json?.error ?? {}) as { code?: unknown; message?: unknown }
    if (typeof error.code === 'string' && typeof error.message === 'string') return failure(tool, error.code, error.message)
    return failure(tool, 'invalid_response', `Unexpected response from teacher-agent-tools (HTTP ${reply.status}).`)
  }

  /** Tells the server this bridge is running (updates the connection's heartbeat). No data is read. */
  async heartbeat(version: string): Promise<{ ok: boolean; code?: string; hermesEnabled?: boolean | null }> {
    const reply = await this.post('hermes-gateway', { action: 'agent_heartbeat', version })
    if (reply.json?.ok === true) return { ok: true, hermesEnabled: (reply.json.hermesEnabled as boolean | null | undefined) ?? null }
    const error = (reply.json?.error ?? {}) as { code?: unknown }
    return { ok: false, code: typeof error.code === 'string' ? error.code : `http_${reply.status}` }
  }

  /** Trades a one-time link code (made by the teacher) for the connection this token belongs to. */
  async link(code: string): Promise<{ ok: boolean; code?: string }> {
    const reply = await this.post('hermes-gateway', { action: 'agent_link', code })
    if (reply.json?.ok === true) return { ok: true }
    const error = (reply.json?.error ?? {}) as { code?: unknown }
    return { ok: false, code: typeof error.code === 'string' ? error.code : `http_${reply.status}` }
  }
}

const isJwt = (key: string): boolean => key.split('.').length === 3

function failure(tool: string, code: string, message: string): AgentToolFailure {
  return { ok: false, tool, error: { code, message } }
}
