/**
 * Usage of the assistant, summed from the teacher's own job rows.
 *
 * Only what was recorded is reported. A job whose runtime did not report
 * tokens is counted as "unknown" — never as zero and never estimated — and
 * nothing here is converted to money: no price is recorded anywhere.
 */

export interface UsageRow {
  status: string
  createdAt: string
  inputTokens: number | null
  outputTokens: number | null
  durationMs: number | null
}

export interface UsageSummary {
  jobsToday: number
  jobsThisMonth: number
  /** null = no job this month reported the number */
  inputTokens: number | null
  outputTokens: number | null
  /** jobs this month that finished without a token count */
  unknownTokenJobs: number
  highTokenJobs: number
  /** null = no job this month recorded how long it took */
  averageDurationMs: number | null
  failedJobs: number
}

/** A job that used this many tokens (in + out) is worth a look. */
export const HIGH_TOKEN_JOB = 20_000

const BANGKOK_MS = 7 * 3600_000
/** the calendar day in Thailand, where the school is: "2026-06-24" */
export const bangkokDay = (iso: string | Date): string => new Date(new Date(iso).getTime() + BANGKOK_MS).toISOString().slice(0, 10)

/** UTC instant at which the current month began in Thailand — the lower bound of the query */
export function monthStartIso(now: Date): string {
  const day = bangkokDay(now)
  return new Date(Date.parse(`${day.slice(0, 7)}-01T00:00:00Z`) - BANGKOK_MS).toISOString()
}

const FAILED = new Set(['failed', 'expired'])

export function summariseUsage(rows: UsageRow[], now: Date): UsageSummary {
  const today = bangkokDay(now)
  const month = rows.filter((r) => bangkokDay(r.createdAt).slice(0, 7) === today.slice(0, 7))
  const counted = month.filter((r) => r.inputTokens !== null && r.outputTokens !== null)
  const timed = month.filter((r) => r.status === 'succeeded' && r.durationMs !== null)
  const sum = (pick: (r: UsageRow) => number) => (counted.length ? counted.reduce((n, r) => n + pick(r), 0) : null)
  return {
    jobsToday: month.filter((r) => bangkokDay(r.createdAt) === today).length,
    jobsThisMonth: month.length,
    inputTokens: sum((r) => r.inputTokens ?? 0),
    outputTokens: sum((r) => r.outputTokens ?? 0),
    unknownTokenJobs: month.filter((r) => r.status === 'succeeded' && (r.inputTokens === null || r.outputTokens === null)).length,
    highTokenJobs: counted.filter((r) => (r.inputTokens ?? 0) + (r.outputTokens ?? 0) >= HIGH_TOKEN_JOB).length,
    averageDurationMs: timed.length ? Math.round(timed.reduce((n, r) => n + (r.durationMs ?? 0), 0) / timed.length) : null,
    failedJobs: month.filter((r) => FAILED.has(r.status)).length,
  }
}

export const UNKNOWN = 'ไม่ทราบ'
export const tokensText = (n: number | null): string => (n === null ? UNKNOWN : n.toLocaleString('th-TH'))
export const secondsText = (ms: number | null): string => (ms === null ? UNKNOWN : `${(ms / 1000).toFixed(1)} วินาที`)
