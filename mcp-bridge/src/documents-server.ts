#!/usr/bin/env node
/**
 * classn-documents — a SECOND MCP server for Hermes, next to the existing
 * "classn" server (which is not touched). It offers the document tools of
 * hermes-agent (Phase 6D) and nothing else.
 *
 * Unlike a bridge with a fixed list, it asks hermes-agent which tools exist
 * (action "tools", answered per connection: a tool the owner has not switched
 * on in HERMES_AGENT_DOCUMENT_TOOLS is not offered) every time Hermes lists
 * tools — so switching a tool on or off on the server needs only `/reload-mcp`.
 *
 * Credentials are the runtime's OWN connection (cna_… token + the Telegram id it
 * was linked for), exactly what the existing bridge on the VPS uses:
 *   SUPABASE_URL, SUPABASE_ANON_KEY (public key only),
 *   CLASSN_AGENT_TOKEN or CLASSN_AGENT_TOKEN_FILE, CLASSN_AGENT_TELEGRAM_ID
 *   CLASSN_TOOL_GROUPS   which catalogue groups to offer (default "document")
 *
 * Every rule (owner-only, Row Level Security, approval before any write) is on
 * the server; this process only relays. Answers are sent compact (no
 * indentation) to keep the model's input small. Nothing is written to stdout
 * except the MCP transport.
 */
import { readFileSync } from 'node:fs'

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

import { logError, logInfo } from './logger.js'

export const DOCUMENTS_SERVER_VERSION = 'classn-documents-0.1.0'

export interface DocumentsConfig {
  url: string
  publicKey: string
  token: string
  telegramUserId: string
  groups: string[]
}

export interface OfferedTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  group: string
}

export class ConfigProblem extends Error {}

export function loadDocumentsConfig(env: NodeJS.ProcessEnv, readFile: (p: string) => string = (p) => readFileSync(p, 'utf8')): DocumentsConfig {
  const need = (k: string) => {
    const v = env[k]?.trim()
    if (!v) throw new ConfigProblem(`missing ${k}`)
    return v
  }
  const url = need('SUPABASE_URL').replace(/\/+$/, '')
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(url)) throw new ConfigProblem('SUPABASE_URL must be https (the connection token is sent to it)')
  const publicKey = need('SUPABASE_ANON_KEY')
  if (/^sb_secret_/.test(publicKey)) throw new ConfigProblem('SUPABASE_ANON_KEY must be the PUBLIC key, never a secret key')
  const file = env.CLASSN_AGENT_TOKEN_FILE?.trim()
  const token = env.CLASSN_AGENT_TOKEN?.trim() || (file ? readFile(file).trim() : '')
  if (!/^cna_[A-Za-z0-9_-]{20,}$/.test(token)) throw new ConfigProblem('CLASSN_AGENT_TOKEN (or _FILE) must hold the runtime connection token (cna_…)')
  const telegramUserId = need('CLASSN_AGENT_TELEGRAM_ID')
  if (!/^[1-9][0-9]{0,14}$/.test(telegramUserId)) throw new ConfigProblem('CLASSN_AGENT_TELEGRAM_ID must be the numeric Telegram id the connection was linked for')
  const groups = (env.CLASSN_TOOL_GROUPS?.trim() || 'document').split(',').map((g) => g.trim()).filter(Boolean)
  return { url, publicKey, token, telegramUserId, groups }
}

export class HermesAgentClient {
  constructor(private readonly config: DocumentsConfig, private readonly fetchImpl: typeof fetch = fetch) {}

  private async post(body: unknown): Promise<{ status: number; json: Record<string, unknown> | null }> {
    const res = await this.fetchImpl(`${this.config.url}/functions/v1/hermes-agent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: this.config.publicKey,
        Authorization: `Bearer ${this.config.token}`,
        'X-Telegram-User-Id': this.config.telegramUserId,
      },
      body: JSON.stringify(body),
    })
    let json: Record<string, unknown> | null = null
    try {
      const parsed: unknown = await res.json()
      json = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
    } catch {
      json = null
    }
    return { status: res.status, json }
  }

  /** the tools this connection may use now, limited to the configured groups */
  async tools(): Promise<OfferedTool[]> {
    const { status, json } = await this.post({ action: 'tools' })
    if (status === 401) throw new Error('the server does not accept this connection token (revoked or expired)')
    const list = Array.isArray(json?.tools) ? (json?.tools as Record<string, unknown>[]) : []
    return list
      .filter((t) => typeof t.name === 'string' && this.config.groups.includes(String(t.group)))
      .map((t) => ({
        name: String(t.name),
        description: String(t.description ?? ''),
        inputSchema: t.inputSchema && typeof t.inputSchema === 'object' ? (t.inputSchema as Record<string, unknown>) : { type: 'object', properties: {} },
        group: String(t.group),
      }))
  }

  async call(tool: string, args: Record<string, unknown>): Promise<{ ok: boolean; text: string }> {
    const { status, json } = await this.post({ action: 'call', tool, args })
    if (!json) return { ok: false, text: `hermes-agent: no answer (HTTP ${status})` }
    const error = json.error as { code?: unknown; message?: unknown } | undefined
    if (json.ok === false || error) return { ok: false, text: `${String(error?.code ?? `http_${status}`)}: ${String(error?.message ?? '')}`.trim() }
    const { ok: _ok, ...rest } = json
    void _ok
    return { ok: true, text: JSON.stringify(rest) }
  }
}

export function createDocumentsServer(client: HermesAgentClient): Server {
  const server = new Server({ name: 'classn-documents', version: DOCUMENTS_SERVER_VERSION }, { capabilities: { tools: {} } })
  let offered: OfferedTool[] = []
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      offered = await client.tools()
    } catch (err) {
      logError(`could not read the tool list: ${err instanceof Error ? err.message : String(err)}`)
    }
    return { tools: offered.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name
    if (!offered.some((t) => t.name === name)) {
      offered = await client.tools().catch(() => offered)
      if (!offered.some((t) => t.name === name)) {
        return { isError: true, content: [{ type: 'text' as const, text: `${name}: not offered by this server (switched off, or not a document tool)` }] }
      }
    }
    try {
      const result = await client.call(name, (request.params.arguments ?? {}) as Record<string, unknown>)
      // ONE compact text block: a second copy as structuredContent would put the same data in front of the model twice
      return result.ok ? { content: [{ type: 'text' as const, text: result.text }] } : { isError: true, content: [{ type: 'text' as const, text: result.text }] }
    } catch (err) {
      return { isError: true, content: [{ type: 'text' as const, text: `${name}: could not reach Class N (${err instanceof Error ? err.message : 'network error'})` }] }
    }
  })
  return server
}

async function main(): Promise<void> {
  const config = loadDocumentsConfig(process.env)
  const client = new HermesAgentClient(config)
  const server = createDocumentsServer(client)
  await server.connect(new StdioServerTransport())
  const tools = await client.tools().catch(() => [])
  logInfo(`classn-documents connected over stdio — groups ${config.groups.join(',')} — ${tools.length} tools offered now: ${tools.map((t) => t.name).join(', ') || '(none: switched off on the server)'}`)
}

// started directly (dist/documents-server.js, or the single-file bundle …documents-server.mjs) — not when imported by a test
if (process.argv[1] && /documents-server\.m?js$/.test(process.argv[1])) {
  main().catch((err: unknown) => {
    logError(err instanceof ConfigProblem ? `Configuration error: ${err.message}` : `failed to start: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  })
}
