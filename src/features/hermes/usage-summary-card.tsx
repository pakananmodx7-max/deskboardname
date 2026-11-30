import { useEffect, useState } from 'react'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { dataMode } from '@/lib/data-mode'
import { getSupabaseClient } from '@/lib/supabase'

import { HIGH_TOKEN_JOB, monthStartIso, secondsText, summariseUsage, tokensText, type UsageRow, type UsageSummary } from './usage-summary.ts'

/** this month's own job rows (RLS: a teacher sees only their own) */
async function fetchUsageRows(now: Date): Promise<UsageRow[]> {
  const { data, error } = await getSupabaseClient()
    .from('hermes_jobs')
    .select('status, created_at, input_tokens, output_tokens, duration_ms')
    .gte('created_at', monthStartIso(now))
    .order('created_at', { ascending: false })
    .limit(2000)
  if (error) throw error
  return ((data ?? []) as { status: string; created_at: string; input_tokens: number | null; output_tokens: number | null; duration_ms: number | null }[]).map((r) => ({
    status: r.status, createdAt: r.created_at, inputTokens: r.input_tokens, outputTokens: r.output_tokens, durationMs: r.duration_ms,
  }))
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold tabular-nums" data-testid={testId}>{value}</dd>
    </div>
  )
}

export function UsageSummaryView({ summary }: { summary: UsageSummary }) {
  const n = (value: number) => value.toLocaleString('th-TH')
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="hermes-usage-summary">
        <Stat label="งานวันนี้" value={n(summary.jobsToday)} testId="usage-jobs-today" />
        <Stat label="งานเดือนนี้" value={n(summary.jobsThisMonth)} testId="usage-jobs-month" />
        <Stat label="โทเคนขาเข้า (เดือนนี้)" value={tokensText(summary.inputTokens)} testId="usage-input-tokens" />
        <Stat label="โทเคนขาออก (เดือนนี้)" value={tokensText(summary.outputTokens)} testId="usage-output-tokens" />
        <Stat label={`งานที่ใช้โทเคนสูง (≥ ${n(HIGH_TOKEN_JOB)})`} value={summary.inputTokens === null ? tokensText(null) : n(summary.highTokenJobs)} testId="usage-high-token-jobs" />
        <Stat label="เวลาเฉลี่ยต่องาน" value={secondsText(summary.averageDurationMs)} testId="usage-average-time" />
        <Stat label="งานที่ล้มเหลว" value={n(summary.failedJobs)} testId="usage-failed-jobs" />
      </dl>
      {summary.unknownTokenJobs > 0 && (
        <p className="mt-2 text-xs text-muted-foreground" data-testid="usage-unknown-note">
          มี {n(summary.unknownTokenJobs)} งานที่ระบบ AI ไม่ได้รายงานจำนวนโทเคน — ไม่นับรวมในยอดข้างบน และไม่ประมาณแทน
        </p>
      )}
    </>
  )
}

export function UsageSummaryCard() {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error' } | { status: 'ready'; summary: UsageSummary }>({ status: 'loading' })
  useEffect(() => {
    let active = true
    const now = new Date()
    // demo mode has no queue: an honest empty month, not invented numbers
    const rows = dataMode === 'supabase' ? fetchUsageRows(now) : Promise.resolve([])
    rows.then(
      (list) => active && setState({ status: 'ready', summary: summariseUsage(list, now) }),
      () => active && setState({ status: 'error' }),
    )
    return () => {
      active = false
    }
  }, [])
  return (
    <Card>
      <CardHeader>
        <CardTitle>การใช้งานผู้ช่วย</CardTitle>
        <CardDescription>นับจากงานของคุณที่บันทึกไว้จริงในเดือนนี้ — ไม่แสดงค่าใช้จ่ายเป็นเงิน เพราะระบบไม่มีข้อมูลราคา</CardDescription>
      </CardHeader>
      <CardContent>
        {state.status === 'loading' && <p className="text-sm text-muted-foreground">กำลังโหลด…</p>}
        {state.status === 'error' && <p className="text-sm text-muted-foreground" data-testid="usage-unavailable">ยังอ่านสรุปการใช้งานไม่ได้ (ไม่ทราบ)</p>}
        {state.status === 'ready' && <UsageSummaryView summary={state.summary} />}
      </CardContent>
    </Card>
  )
}
