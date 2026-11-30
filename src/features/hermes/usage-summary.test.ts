import { describe, expect, it } from 'vitest'

import { bangkokDay, HIGH_TOKEN_JOB, monthStartIso, secondsText, summariseUsage, tokensText, UNKNOWN, type UsageRow } from './usage-summary.ts'

const row = (createdAt: string, over: Partial<UsageRow> = {}): UsageRow => ({ status: 'succeeded', createdAt, inputTokens: 1000, outputTokens: 100, durationMs: 4000, ...over })
// 24 June 2026, 09:00 in Thailand
const NOW = new Date('2026-06-24T02:00:00Z')

describe('assistant usage summary', () => {
  it('days and months are Thailand\'s, not UTC\'s', () => {
    expect(bangkokDay('2026-06-23T17:30:00Z')).toBe('2026-06-24')
    expect(monthStartIso(NOW)).toBe('2026-05-31T17:00:00.000Z')
  })
  it('counts today, this month, tokens, slow average, failures and heavy jobs', () => {
    const s = summariseUsage(
      [
        row('2026-06-24T01:00:00Z'),
        row('2026-06-23T18:00:00Z', { inputTokens: HIGH_TOKEN_JOB, outputTokens: 0, durationMs: 8000 }),
        row('2026-06-10T03:00:00Z', { status: 'failed', inputTokens: null, outputTokens: null, durationMs: null }),
        row('2026-06-09T03:00:00Z', { status: 'expired', inputTokens: null, outputTokens: null, durationMs: null }),
        row('2026-06-08T03:00:00Z', { status: 'cancelled', inputTokens: null, outputTokens: null, durationMs: null }),
        row('2026-05-31T16:00:00Z', { inputTokens: 999_999 }),
      ],
      NOW,
    )
    expect(s).toEqual({ jobsToday: 2, jobsThisMonth: 5, inputTokens: 1000 + HIGH_TOKEN_JOB, outputTokens: 100, unknownTokenJobs: 0, highTokenJobs: 1, averageDurationMs: 6000, failedJobs: 2 })
  })
  it('a runtime that reports no usage gives "unknown", never zero and never a guess', () => {
    const s = summariseUsage([row('2026-06-24T01:00:00Z', { inputTokens: null, outputTokens: null, durationMs: null })], NOW)
    expect(s.inputTokens).toBeNull()
    expect(s.outputTokens).toBeNull()
    expect(s.averageDurationMs).toBeNull()
    expect(s.unknownTokenJobs).toBe(1)
    expect(tokensText(s.inputTokens)).toBe(UNKNOWN)
    expect(secondsText(s.averageDurationMs)).toBe(UNKNOWN)
    expect(tokensText(0)).toBe('0')
  })
  it('an empty month is zero jobs and unknown tokens', () => {
    expect(summariseUsage([], NOW)).toMatchObject({ jobsToday: 0, jobsThisMonth: 0, inputTokens: null, failedJobs: 0 })
  })
})
