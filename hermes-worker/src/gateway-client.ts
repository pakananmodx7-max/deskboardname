/**
 * The worker's ONLY network client: outbound HTTPS POSTs to the
 * hermes-gateway Edge Function. No listener, no database driver, no
 * Supabase SDK. Every call carries the worker token in one header; a tool
 * call made on behalf of a job carries that job's own token instead.
 */
import type { WorkerConfig } from './config.js'

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message)
  }
}

export interface ClaimedJob {
  id: string
  kind: string
  prompt: string
  context: Record<string, unknown>
  allowed_tools: string[]
  attempt: number
  deadline_at: string
  lease_seconds: number
  max_tool_calls: number
  /** opaque: keeps one user's conversation apart from another's inside the runtime */
  session_key: string
  /** the last finished turns of this conversation, oldest first (already cut short by the gateway) */
  history?: { prompt: string; reply: string }[]
  /** this job's own tool token; dies with the job */
  tool_token: string
}

export interface GatewayPort {
  heartbeat(info: { platform: string; version: string; adapter: string }): Promise<{ ok: boolean; code?: string; enabled?: boolean; lease_seconds?: number; scope?: string }>
  claim(): Promise<{ ok: boolean; code?: string; enabled?: boolean; job: ClaimedJob | null }>
  renew(jobId: string): Promise<{ ok: boolean; code?: string; cancel?: boolean }>
  complete(jobId: string, result: { text: string }, usage: Record<string, unknown>): Promise<{ ok: boolean; code?: string; status?: string }>
  fail(jobId: string, code: string, message: string, retryable: boolean): Promise<{ ok: boolean; code?: string; status?: string }>
  tool(toolToken: string, tool: string, args: unknown): Promise<unknown>
}

const REQUEST_TIMEOUT_MS = 20_000

export class GatewayClient implements GatewayPort {
  constructor(
    private readonly config: Pick<WorkerConfig, 'gatewayUrl' | 'publicKey' | 'workerToken'>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async post(body: Record<string, unknown>, auth: { worker: true } | { jobToken: string }): Promise<Record<string, unknown>> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (this.config.publicKey) {
      headers.apikey = this.config.publicKey
      // only a legacy (JWT) anon key may go in Authorization; a new sb_publishable_ key goes in apikey only
      if (this.config.publicKey.split('.').length === 3) headers.Authorization = `Bearer ${this.config.publicKey}`
    }
    if ('worker' in auth) headers['x-hermes-worker-token'] = this.config.workerToken
    else headers['x-hermes-job-token'] = auth.jobToken

    let response: Response
    try {
      response = await this.fetchImpl(this.config.gatewayUrl, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
    } catch (err) {
      throw new GatewayError(`gateway unreachable: ${err instanceof Error ? err.message : String(err)}`, 'network_error', true)
    }
    let parsed: unknown
    try {
      parsed = await response.json()
    } catch {
      throw new GatewayError(`gateway answered HTTP ${response.status} without JSON`, 'invalid_response', response.status >= 500)
    }
    if (typeof parsed !== 'object' || parsed === null) throw new GatewayError('gateway answered with an unexpected shape', 'invalid_response', false)
    const record = parsed as Record<string, unknown>
    if (record.ok === false) {
      const error = (record.error ?? {}) as { code?: unknown }
      return { ...record, code: typeof error.code === 'string' ? error.code : 'failed' }
    }
    return record
  }

  heartbeat(info: { platform: string; version: string; adapter: string }) {
    return this.post({ action: 'worker_heartbeat', ...info }, { worker: true }) as ReturnType<GatewayPort['heartbeat']>
  }
  claim() {
    return this.post({ action: 'worker_claim' }, { worker: true }) as ReturnType<GatewayPort['claim']>
  }
  renew(jobId: string) {
    return this.post({ action: 'worker_renew', jobId }, { worker: true }) as ReturnType<GatewayPort['renew']>
  }
  complete(jobId: string, result: { text: string }, usage: Record<string, unknown>) {
    return this.post({ action: 'worker_complete', jobId, result, usage }, { worker: true }) as ReturnType<GatewayPort['complete']>
  }
  fail(jobId: string, code: string, message: string, retryable: boolean) {
    return this.post({ action: 'worker_fail', jobId, code, message, retryable }, { worker: true }) as ReturnType<GatewayPort['fail']>
  }
  tool(toolToken: string, tool: string, args: unknown) {
    return this.post({ action: 'tool', tool, args }, { jobToken: toolToken })
  }
}
