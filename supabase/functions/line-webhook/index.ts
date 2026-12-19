// deno-lint-ignore-file no-explicit-any
// LINE webhook for the ClassN student assistant (LINE OA). Deploy with JWT verification OFF: LINE does
// not send a Supabase JWT — every request is authenticated by its X-Line-Signature instead.
//
//   POST  body = LINE webhook JSON, header X-Line-Signature
//   401   signature missing or wrong (nothing is read or written)
//   200   anything else once the signature is valid (LINE must not retry a handled delivery)
//
// Secrets (Supabase → Edge Functions → Secrets):
//   LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN   from the LINE Developers console (never in git)
//   LINE_BRIDGE_ENABLED=true                          kill switch: anything else = accept and do nothing
//   HERMES_LINE_FORWARD_URL (optional)                Hermes LINE adapter URL (…/line/webhook) of the
//                                                     student-safe Hermes profile; unset = "ถาม AI" off
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. The service role key stays in
// this function: it only calls the line_* functions of migration 0060, which find the student from the
// LINE user id themselves.
import { createAdminClient } from '../_shared/supabase-admin.ts'
import { handleWebhook, type BridgeDeps, type LineEvent } from '../_shared/line/bridge.ts'
import { lineClient } from '../_shared/line/client.ts'
import { signLineBody, verifyLineSignature } from '../_shared/line/signature.ts'

const env = (k: string) => Deno.env.get(k) ?? ''

async function forwarder(secret: string, url: string, destination: string) {
  return async (event: LineEvent): Promise<boolean> => {
    const body = JSON.stringify({ destination, events: [event] })
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Line-Signature': await signLineBody(body, secret) },
        body,
        signal: AbortSignal.timeout(5000),
      })
      await res.body?.cancel()
      return res.ok
    } catch {
      return false
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })
  const secret = env('LINE_CHANNEL_SECRET')
  const raw = await req.text()
  if (!(await verifyLineSignature(raw, req.headers.get('x-line-signature'), secret))) {
    return new Response('invalid signature', { status: 401 })
  }
  let payload: any
  try {
    payload = JSON.parse(raw)
  } catch {
    return new Response('ok', { status: 200 })
  }
  const events: LineEvent[] = Array.isArray(payload?.events) ? payload.events : []
  if (events.length === 0 || env('LINE_BRIDGE_ENABLED') !== 'true') return new Response('ok', { status: 200 })

  const admin = createAdminClient()
  const line = lineClient({ accessToken: env('LINE_CHANNEL_ACCESS_TOKEN'), apiBase: env('LINE_API_BASE') })
  const forwardUrl = env('HERMES_LINE_FORWARD_URL')
  const deps: BridgeDeps = {
    rpc: async (fn, args) => {
      const { data, error } = await admin.rpc(fn, args)
      if (error) throw Object.assign(new Error('rpc failed'), { code: error.code ?? 'rpc' })
      return data
    },
    reply: line.reply,
    // https only; LINE_ALLOW_HTTP_FORWARD exists for the local test stack
    forwardToHermes: forwardUrl && (forwardUrl.startsWith('https://') || env('LINE_ALLOW_HTTP_FORWARD') === 'true')
      ? await forwarder(secret, forwardUrl, String(payload?.destination ?? ''))
      : null,
    now: () => new Date(),
    log: (l) => console.error(`[line-webhook] ${l}`),
  }

  const work = handleWebhook(events, deps)
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) {
    runtime.waitUntil(work)
  } else {
    await work
  }
  return new Response('ok', { status: 200 })
})
