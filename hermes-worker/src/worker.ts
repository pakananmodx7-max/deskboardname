/**
 * The worker loop: heartbeat → claim → run → report. One job at a time.
 *
 * While a job runs its lease is renewed; the renewal is also how the worker
 * hears "cancel" (the teacher pressed stop, or the owner threw the kill
 * switch) and "your lease is gone" — in both cases the runtime is aborted.
 * A result is reported once; if the lease was lost, nothing is reported
 * (another worker may be running the job, and the gateway would refuse).
 *
 * No timer here fires on its own to start work: the worker only ever acts
 * on a job a signed-in teacher queued. It schedules nothing and notifies
 * nobody.
 */
import type { RuntimeAdapter } from './adapters/types.js'
import { AdapterError } from './adapters/types.js'
import type { ClaimedJob, GatewayPort } from './gateway-client.js'
import { GatewayError } from './gateway-client.js'
import type { Handoff } from './handoff.js'
import { buildPrompt, type HistoryMode } from './prompt.js'

export type TickResult = 'unauthorized' | 'disabled' | 'unbound' | 'idle' | 'succeeded' | 'failed' | 'requeued' | 'cancelled' | 'lease_lost' | 'offline'

export interface WorkerDeps {
  gateway: GatewayPort
  adapter: RuntimeAdapter
  handoff: Handoff
  gatewayInfo: { url: string; publicKey: string | null }
  /** who carries the earlier turns of a conversation (prompt.ts); default 'prompt' */
  historyMode?: HistoryMode
  info: { platform: string; version: string }
  log: (line: string) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => { stop: () => void }
}

const defaultTimer = (fn: () => void, ms: number) => {
  const handle = setInterval(fn, ms)
  return { stop: () => clearInterval(handle) }
}

const HEARTBEAT_INTERVAL_MS = 60_000

export class Worker {
  private readonly now: () => number
  private readonly setTimer: (fn: () => void, ms: number) => { stop: () => void }
  private lastHeartbeatAt = Number.NEGATIVE_INFINITY
  private lastHeartbeat: Awaited<ReturnType<GatewayPort['heartbeat']>> | null = null

  constructor(private readonly deps: WorkerDeps) {
    this.now = deps.now ?? Date.now
    this.setTimer = deps.setTimer ?? defaultTimer
  }

  /** One round. Never throws for an expected failure. */
  async tick(): Promise<TickResult> {
    const { gateway, adapter, log } = this.deps
    try {
      // Keep the worker's online heartbeat fresh without repeating it for every empty queue check.
      // The gateway considers a worker online for 2 minutes; 60 seconds leaves safe margin.
      let beat = this.lastHeartbeat
      if (!beat || this.now() - this.lastHeartbeatAt >= HEARTBEAT_INTERVAL_MS) {
        beat = await gateway.heartbeat({ platform: this.deps.info.platform, version: this.deps.info.version, adapter: adapter.name })
        if (!beat.ok) {
          this.lastHeartbeat = null
          this.lastHeartbeatAt = Number.NEGATIVE_INFINITY
          log(`heartbeat refused: ${beat.code ?? 'unknown'}`)
          return beat.code === 'unauthorized' ? 'unauthorized' : 'offline'
        }
        this.lastHeartbeat = beat
        this.lastHeartbeatAt = this.now()
      }
      if (beat.enabled === false) return 'disabled'
      // a runtime that acts with its own linked identity may only serve the teacher it is linked to
      if (adapter.usesRuntimeTools && beat.scope !== 'user') {
        log('this worker is not bound to a teacher (register it with hermes_register_worker_for); it takes no job')
        return 'unbound'
      }

      const claimed = await gateway.claim()
      if (!claimed.ok) {
        if (claimed.code === 'unauthorized') return 'unauthorized'
        log(`claim refused: ${claimed.code ?? 'unknown'}`)
        return 'idle'
      }
      if (claimed.enabled === false) return 'disabled'
      if (!claimed.job) return 'idle'
      return await this.runJob(claimed.job)
    } catch (err) {
      if (err instanceof GatewayError) {
        log(`gateway: ${err.message}`)
        return 'offline'
      }
      throw err
    }
  }

  private async runJob(job: ClaimedJob): Promise<TickResult> {
    const { gateway, adapter, handoff, log } = this.deps
    const started = this.now()
    const abort = new AbortController()
    let stopReason: 'cancel' | 'lease_lost' | 'deadline' | null = null
    const stop = (reason: 'cancel' | 'lease_lost' | 'deadline') => {
      if (!stopReason) stopReason = reason
      abort.abort()
    }

    let renewing = false
    const renewEvery = Math.max(1000, Math.floor((job.lease_seconds * 1000) / 3))
    const timer = this.setTimer(() => {
      if (renewing || abort.signal.aborted) return
      if (this.now() >= Date.parse(job.deadline_at)) return stop('deadline')
      renewing = true
      gateway
        .renew(job.id)
        .then((r) => {
          if (!r.ok) stop(r.code === 'timeout' ? 'deadline' : 'lease_lost')
          else if (r.cancel) stop('cancel')
        })
        .catch(() => undefined) // a missed renewal is retried at the next interval; the lease has slack for two
        .finally(() => {
          renewing = false
        })
    }, renewEvery)

    log(`job ${job.id} (${job.kind}, attempt ${job.attempt}) started on adapter ${adapter.name}`)
    try {
      handoff.write(job, this.deps.gatewayInfo)
      const result = await adapter.run(
        { id: job.id, kind: job.kind, prompt: buildPrompt(job, new Date(this.now()), this.deps.historyMode ?? 'prompt'), allowedTools: job.allowed_tools, sessionKey: job.session_key },
        { signal: abort.signal, callTool: (tool, args) => gateway.tool(job.tool_token, tool, args) },
      )
      if (stopReason === 'lease_lost') return 'lease_lost'
      const reported = await gateway.complete(job.id, { text: result.text }, { ...result.usage, duration_ms: this.now() - started })
      if (!reported.ok) {
        log(`job ${job.id}: result refused (${reported.code ?? 'unknown'})`)
        return reported.code === 'lease_lost' ? 'lease_lost' : 'failed'
      }
      log(`job ${job.id}: ${reported.status ?? 'succeeded'}`)
      return reported.status === 'cancelled' ? 'cancelled' : 'succeeded'
    } catch (err) {
      if (stopReason === 'lease_lost') {
        log(`job ${job.id}: lease lost, nothing reported`)
        return 'lease_lost'
      }
      const cancelled = stopReason === 'cancel'
      const code = cancelled ? 'cancelled' : stopReason === 'deadline' ? 'timeout' : err instanceof AdapterError ? err.code : 'worker_error'
      const retryable = !stopReason && err instanceof AdapterError && err.retryable
      const message = err instanceof Error ? err.message.slice(0, 400) : 'unknown error'
      const reported = await gateway.fail(job.id, code, message, retryable).catch(() => ({ ok: false, status: undefined }))
      log(`job ${job.id}: ${code}${retryable ? ' (will be retried)' : ''}`)
      if (cancelled || reported.status === 'cancelled') return 'cancelled'
      return reported.status === 'queued' ? 'requeued' : 'failed'
    } finally {
      timer.stop()
      handoff.clear()
    }
  }

  /** Idle polling is deliberately bounded to one check every 10 seconds to reduce empty gateway traffic while keeping job pickup responsive. */
  /** Runs until the signal aborts or the gateway says this worker is not known. */
  async runForever(signal: AbortSignal, sleep: (ms: number) => Promise<void>): Promise<TickResult> {
    let offlineStreak = 0
    while (!signal.aborted) {
      const result = await this.tick()
      if (result === 'unauthorized') return result
      offlineStreak = result === 'offline' ? offlineStreak + 1 : 0
      const wait = result === 'offline' ? Math.min(60_000, 2000 * 2 ** Math.min(offlineStreak, 5)) : result === 'disabled' || result === 'unbound' ? 30_000 : result === 'idle' ? 10_000 : 250
      await sleep(wait)
    }
    return 'idle'
  }
}
