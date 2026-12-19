// deno-lint-ignore-file no-explicit-any
// Sends queued LINE score notices (migration 0060 outbox). Deploy with JWT verification OFF and call it
// on a schedule (e.g. every minute with pg_cron + pg_net, see docs/line-student-bot/SETUP.md):
//
//   POST  Authorization: Bearer <LINE_NOTIFY_SECRET>    →  { ok, claimed, sent, retry, failed }
//
// Secrets: LINE_CHANNEL_ACCESS_TOKEN, LINE_NOTIFY_SECRET (≥ 32 random characters),
//          LINE_BRIDGE_ENABLED=true, LINE_NOTIFY_INCLUDE_SCORE (default true; false = notice without score)
// No AI is involved: the notice is built from the live published snapshot only.
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { lineClient } from '../_shared/line/client.ts'
import { dispatchNotices } from '../_shared/line/notify.ts'
import { safeEqual } from '../_shared/line/signature.ts'

const env = (k: string) => Deno.env.get(k) ?? ''
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)
  const secret = env('LINE_NOTIFY_SECRET')
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (secret.length < 32 || !safeEqual(given, secret)) return json({ ok: false, error: 'unauthorized' }, 401)
  if (env('LINE_BRIDGE_ENABLED') !== 'true') return json({ ok: true, disabled: true, claimed: 0, sent: 0, retry: 0, failed: 0 })

  const admin = createAdminClient()
  const line = lineClient({ accessToken: env('LINE_CHANNEL_ACCESS_TOKEN'), apiBase: env('LINE_API_BASE') })
  try {
    const summary = await dispatchNotices({
      rpc: async (fn, args) => {
        const { data, error } = await admin.rpc(fn, args)
        if (error) throw Object.assign(new Error('rpc failed'), { code: error.code ?? 'rpc' })
        return data
      },
      push: line.push,
      includeScore: env('LINE_NOTIFY_INCLUDE_SCORE') !== 'false',
      log: (l) => console.error(`[line-notify] ${l}`),
    })
    return json({ ok: true, ...summary })
  } catch (err) {
    console.error(`[line-notify] dispatch failed: ${(err as any)?.code ?? 'unknown'}`)
    return json({ ok: false, error: 'dispatch_failed' }, 500)
  }
})
