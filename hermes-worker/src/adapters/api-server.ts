/**
 * Adapter for a runtime that serves an OpenAI-compatible chat API on
 * loopback (Hermes' optional API server).
 *
 * STATUS: NOT VERIFIED AGAINST A REAL RUNTIME. On the owner's machine the
 * local API (127.0.0.1:8642) refused the connection on 2026-11-29, i.e. the
 * API server is not switched on there. The request below uses only the
 * common fields of that API shape; `probe` (GET <base>/models) is how to
 * find out whether it fits — it starts no model call.
 *
 * SESSIONS (Hermes v0.23.0, checked by the owner on the real runtime): the
 * API keeps a conversation by the X-Hermes-Session-Id header. Every web job
 * sends "classn-web-" + the job's opaque session key (one per conversation
 * of one teacher, from the gateway), so a web conversation can never land
 * in a chat-app session or in another web conversation.
 *
 * It sends no provider model. `agentName` is the name the API server gives
 * its agent; when it is not configured the adapter uses the first id that
 * GET /models returns. The model and token counts in the result are the
 * ones the runtime reported — nothing is assumed.
 */
import { classifyProviderError, providerErrorInReply } from './runtime-errors.js'
import { AdapterError, type ProbeResult, type RunOptions, type RunResult, type RuntimeAdapter, type RuntimeJob } from './types.js'

export const SESSION_HEADER = 'X-Hermes-Session-Id'

/** the runtime session of one web conversation — namespaced, so it cannot be a chat-app session */
export function webSessionId(sessionKey: string): string {
  if (!/^[0-9a-f]{16,64}$/.test(sessionKey)) throw new AdapterError('the job carries no valid session key', 'invalid_job', false)
  return `classn-web-${sessionKey}`
}

interface ApiConfig {
  baseUrl: string
  agentName: string | null
  localKey: string | null
  /** set by the configuration only for a container name / private address on an internal network */
  allowPrivate?: boolean
}

export class ApiServerAdapter implements RuntimeAdapter {
  readonly name = 'api'
  readonly usesRuntimeTools = true
  private agent: string | null

  constructor(
    private readonly config: ApiConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    const host = new URL(config.baseUrl).hostname
    if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host) && !config.allowPrivate) throw new AdapterError('the runtime API must be on loopback', 'config', false)
    this.agent = config.agentName
  }

  private headers(): Record<string, string> {
    return { 'Content-Type': 'application/json', ...(this.config.localKey ? { Authorization: `Bearer ${this.config.localKey}` } : {}) }
  }

  private async listAgents(signal?: AbortSignal): Promise<string[]> {
    let response: Response
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}/models`, { headers: this.headers(), signal: signal ?? AbortSignal.timeout(5000) })
    } catch (err) {
      throw new AdapterError(`runtime API not reachable at ${this.config.baseUrl}: ${err instanceof Error ? err.message : String(err)}`, 'runtime_unreachable', true)
    }
    if (!response.ok) throw new AdapterError(`runtime API answered HTTP ${response.status} to GET /models`, 'runtime_refused', response.status >= 500)
    const body = (await response.json().catch(() => ({}))) as { data?: { id?: unknown }[] }
    return (body.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string')
  }

  async probe(): Promise<ProbeResult> {
    try {
      const agents = await this.listAgents()
      return { ok: true, detail: `runtime API reachable at ${this.config.baseUrl}; it lists ${agents.length} name(s)`, reported: agents[0] }
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) }
    }
  }

  async run(job: RuntimeJob, options: RunOptions): Promise<RunResult> {
    if (!this.agent) {
      const agents = await this.listAgents(options.signal)
      if (agents.length === 0) throw new AdapterError('the runtime API lists no agent name; set HERMES_API_AGENT_NAME', 'config', false)
      this.agent = agents[0]
    }
    let response: Response
    try {
      response = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { ...this.headers(), [SESSION_HEADER]: webSessionId(job.sessionKey) },
        signal: options.signal,
        body: JSON.stringify({ model: this.agent, stream: false, user: job.sessionKey, messages: [{ role: 'user', content: job.prompt }] }),
      })
    } catch (err) {
      if (options.signal.aborted) throw new AdapterError('aborted', 'aborted', false)
      throw new AdapterError(`runtime API not reachable: ${err instanceof Error ? err.message : String(err)}`, 'runtime_unreachable', true)
    }
    if (!response.ok) {
      // a provider failure passed on as an HTTP error: a spending cap must not be retried like a busy moment
      const detail = (await response.text().catch(() => '')).slice(0, 2000)
      if (response.status === 429 || response.status >= 500) {
        const failed = classifyProviderError(`HTTP ${response.status} ${detail}`)
        throw new AdapterError(`runtime API answered HTTP ${response.status}: ${failed.message}`, failed.code, failed.retryable)
      }
      throw new AdapterError(`runtime API answered HTTP ${response.status}`, 'runtime_refused', false)
    }
    const body = (await response.json().catch(() => null)) as {
      model?: unknown
      provider?: unknown
      choices?: { message?: { content?: unknown } }[]
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
    } | null
    const text = body?.choices?.[0]?.message?.content
    // HTTP 200 whose "answer" is the provider's error: a failed job, never a reply (the text itself is not kept)
    const reported = (body as { error?: unknown } | null)?.error
    if (reported) {
      const failed = classifyProviderError(typeof reported === 'string' ? reported : JSON.stringify(reported).slice(0, 2000))
      throw new AdapterError(failed.message, failed.code, failed.retryable)
    }
    if (typeof text === 'string') {
      const failed = providerErrorInReply(text)
      if (failed) throw new AdapterError(failed.message, failed.code, failed.retryable)
    }
    if (typeof text !== 'string' || text.trim() === '') throw new AdapterError('the runtime returned no text', 'empty_result', false)
    const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : undefined)
    const counted = (count(body?.usage?.prompt_tokens) ?? 0) > 0
    return {
      text,
      usage: {
        model: typeof body?.model === 'string' ? body.model : undefined,
        provider: typeof body?.provider === 'string' ? body.provider : undefined,
        // an answered call always has prompt tokens: 0 means the runtime did not count (its provider
        // sent no usage) — reported as unknown, never as zero
        input_tokens: counted ? count(body?.usage?.prompt_tokens) : undefined,
        output_tokens: counted ? count(body?.usage?.completion_tokens) : undefined,
      },
    }
  }
}
