import { describe, expect, it } from 'vitest'

import { describeValue, parseAgentRequest, parseConnection, parseInvoke, parsePendingAction, parseStatus } from './hermes-gateway-client'

describe('hermes gateway client (browser side)', () => {
  it('reads the status the database reports and treats anything else as not available', () => {
    expect(parseStatus({ enabled: true, web_jobs_enabled: false, worker_online: true, write_tools: ['set_assignment_scores_bulk', 7] })).toEqual({
      available: true,
      enabled: true,
      webJobsEnabled: false,
      workerOnline: true,
      // before migration 0040 the database does not report it: the assistant is then not offered
      workerRegistered: false,
      writeTools: ['set_assignment_scores_bulk'],
    })
    expect(parseStatus({ worker_registered: true }).workerRegistered).toBe(true)
    for (const bad of [null, undefined, 'on', [], 5]) expect(parseStatus(bad).available).toBe(false)
    expect(parseStatus({}).enabled).toBe(false)
  })

  it('turns a request row into an approval card and bounds what it shows', () => {
    const action = parsePendingAction({
      id: 'req-1',
      tool_name: 'set_assignment_scores_bulk',
      summary: 'ให้คะแนน 2 รายการ ใน 1 งาน',
      channel: 'agent',
      created_at: '2026-11-29T09:00:00Z',
      expires_at: '2026-11-29T09:30:00Z',
      preview: {
        title: 'ให้คะแนน',
        itemCount: 2,
        problemCount: 1,
        truncated: false,
        items: [
          { key: 'a:s1', label: 'นักเรียน หนึ่ง — งานที่ 1', before: { score: 6, status: 'submitted' }, after: { score: 8, status: 'submitted', maxScore: 10 } },
          { key: 'a:s2', label: 'x'.repeat(500), before: null, after: { score: 99 }, problem: 'คะแนนต้องไม่เกิน 10' },
          'not an item',
        ],
      },
    })
    expect(action).toMatchObject({ id: 'req-1', title: 'ให้คะแนน', itemCount: 2, problemCount: 1, channel: 'agent' })
    expect(action?.items).toHaveLength(2)
    expect(action?.items[1].label).toHaveLength(200)
    expect(action?.items[1].problem).toBe('คะแนนต้องไม่เกิน 10')
    expect(parsePendingAction({})).toBeNull()
    expect(parsePendingAction({ id: 'req-2', preview: 'broken' })).toMatchObject({ id: 'req-2', items: [], itemCount: 0 })
  })

  it('describes before and after values in plain Thai', () => {
    expect(describeValue(null)).toBe('—')
    expect(describeValue({ score: 8, status: 'submitted', maxScore: 10 })).toBe('8/10 · ส่งแล้ว')
    expect(describeValue({ score: null, status: 'not_submitted' })).toBe('ยังไม่มีคะแนน · ยังไม่ส่ง')
    expect(describeValue({ status: 'absent' })).toBe('ขาด')
    expect(describeValue({ title: 'ใบงานที่ 3', maxScore: 15, dueDate: '2026-12-01' })).toBe('ใบงานที่ 3 · เต็ม 15 · ส่งภายใน 2026-12-01')
  })

  it('normalises a function reply: success, a refusal carried in an HTTP error, and a broken connection', async () => {
    expect(await parseInvoke({ data: { ok: true, status: 'rejected' }, error: null })).toEqual({ ok: true, status: 'rejected' })
    const refusal = { context: new Response(JSON.stringify({ ok: false, error: { code: 'stale_revision', message: 'ข้อมูลเปลี่ยนไป' } }), { status: 409 }) }
    expect(await parseInvoke({ data: null, error: refusal })).toEqual({ ok: false, code: 'stale_revision', message: 'ข้อมูลเปลี่ยนไป' })
    expect(await parseInvoke({ data: null, error: { message: 'Failed to fetch' } })).toMatchObject({ ok: false, code: 'network_error' })
  })

  it('never shows a token that came back inside an error message', async () => {
    const leaky = { context: new Response(JSON.stringify({ ok: false, error: { code: 'x', message: 'bad eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl here' } }), { status: 500 }) }
    const reply = await parseInvoke({ data: null, error: leaky })
    expect(reply).toMatchObject({ ok: false, message: 'bad [redacted] here' })
  })

  it('shows a connection without its token or full Telegram id', () => {
    const c = parseConnection({ id: 'c1', label: 'Hermes bridge', status: 'active', telegram_user_id: 1234567890, token_hash: 'a'.repeat(64), created_at: 'x', last_heartbeat_at: null, bridge_version: 'bridge-0.2.0', expires_at: 'y' })
    expect(c).toMatchObject({ id: 'c1', status: 'active', telegramSuffix: '890', bridgeVersion: 'bridge-0.2.0', lastHeartbeatAt: null })
    expect(JSON.stringify(c)).not.toContain('aaaa')
    expect(JSON.stringify(c)).not.toContain('1234567890')
    expect(parseConnection({ id: 'c2', status: 'weird' })?.status).toBe('revoked')
    expect(parseConnection(null)).toBeNull()
  })

  it('reads a hermes-agent request: needs its args_hash, shows the stored preview with Thai labels (no raw field names)', () => {
    const r = parseAgentRequest({
      id: 'r1', tool_name: 'set_assignment_scores_bulk', summary: 'ให้คะแนน 2 คน', args_hash: 'a'.repeat(64), created_at: 'x', expires_at: 'y',
      preview: { _guard: 'f'.repeat(64), _rev: { a: 'b' }, items: [{ student: 'นักเรียน ก', assignment: 'งานที่ 1', score: 8, scoreBefore: 6 }, { student: 'นักเรียน ข', assignment: 'งานที่ 1', score: 9, scoreBefore: null }] },
    })
    expect(r).toMatchObject({ id: 'r1', argsHash: 'a'.repeat(64) })
    expect(r?.details).toContainEqual({ label: 'นักเรียน ก · งานที่ 1', value: '6 → 8' })
    expect(r?.details).toContainEqual({ label: 'นักเรียน ข · งานที่ 1', value: '— → 9' })
    expect(JSON.stringify(r?.details)).not.toMatch(/items\[|scoreBefore|_guard|_rev|ffff/)
    // no hash = cannot be approved safely = not listed
    expect(parseAgentRequest({ id: 'r2', args_hash: 'nope' })).toBeNull()
    const many = parseAgentRequest({ id: 'r3', tool_name: 'mark_submission_status_bulk', args_hash: 'b'.repeat(64), preview: { items: Array.from({ length: 40 }, (_, i) => ({ student: `s${i}`, status: 'ส่งแล้ว' })) } })
    expect(many!.details.length).toBeLessThanOrEqual(8)
  })
})
