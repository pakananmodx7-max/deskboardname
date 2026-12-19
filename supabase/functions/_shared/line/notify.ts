// Score notice dispatcher: claims queued notices (line_outbox_claim re-checks that each score is still a
// LIVE published snapshot and that the student is still linked), pushes one LINE message per notice and
// records the result (line_outbox_result: sent · retry with backoff · failed after 5 attempts).
// The LINE push uses the notice id as X-Line-Retry-Key, so a retried request is never delivered twice.

import { scoreNotice, type LineTextMessage } from './messages.ts'

export interface ClaimedNotice {
  outbox_id: string
  line_user_id: string
  attempt: number
  title: string
  subject_name: string
  score: number | string
  max_score: number | string
  version: number
}

export interface PushResult {
  ok: boolean
  /** short code for the outbox, e.g. http_429 or network */
  error?: string
  retryable?: boolean
}

export interface NotifyDeps {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<unknown>
  push: (to: string, messages: LineTextMessage[], retryKey: string) => Promise<PushResult>
  includeScore: boolean
  log: (line: string) => void
}

export interface DispatchSummary {
  claimed: number
  sent: number
  retry: number
  failed: number
}

/** LINE status → outcome. 200 sent; 409 = this retry key was already accepted (sent). */
export function classifyPush(status: number): PushResult {
  if (status >= 200 && status < 300) return { ok: true }
  if (status === 409) return { ok: true }
  if (status === 429 || status >= 500) return { ok: false, error: `http_${status}`, retryable: true }
  return { ok: false, error: `http_${status}`, retryable: false }
}

/**
 * Up to `maxBatches` claims of `limit` notices per call (default 5 × 20 = 100), stopping early when the
 * queue is empty or `budgetMs` has passed, so one scheduled call handles a whole class.
 */
export async function dispatchNotices(deps: NotifyDeps, limit = 20, maxBatches = 5, budgetMs = 40_000): Promise<DispatchSummary> {
  const summary: DispatchSummary = { claimed: 0, sent: 0, retry: 0, failed: 0 }
  const started = Date.now()
  for (let batch = 0; batch < maxBatches && Date.now() - started < budgetMs; batch++) {
    const got = await dispatchBatch(deps, limit, summary)
    if (got < limit) break
  }
  if (summary.claimed) deps.log(`line notices: claimed=${summary.claimed} sent=${summary.sent} retry=${summary.retry} failed=${summary.failed}`)
  return summary
}

async function dispatchBatch(deps: NotifyDeps, limit: number, summary: DispatchSummary): Promise<number> {
  const claimed = ((await deps.rpc('line_outbox_claim', { p_limit: limit })) as ClaimedNotice[]) ?? []
  summary.claimed += claimed.length
  for (const n of claimed) {
    let result: PushResult
    try {
      result = await deps.push(n.line_user_id, [scoreNotice(n, deps.includeScore)], n.outbox_id)
    } catch {
      result = { ok: false, error: 'network', retryable: true }
    }
    const status = (await deps.rpc('line_outbox_result', {
      p_outbox_id: n.outbox_id,
      p_ok: result.ok,
      p_error: result.ok ? null : (result.error ?? 'unknown'),
      p_retryable: result.retryable ?? true,
    })) as string
    if (status === 'sent') summary.sent += 1
    else if (status === 'pending') summary.retry += 1
    else if (status === 'failed') summary.failed += 1
  }
  return claimed.length
}
