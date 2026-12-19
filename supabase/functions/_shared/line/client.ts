// Minimal LINE Messaging API client (reply + push). LINE_API_BASE exists only for local tests.
import type { LineTextMessage } from './messages.ts'
import { classifyPush, type PushResult } from './notify.ts'

export interface LineClientOptions {
  accessToken: string
  apiBase?: string
  timeoutMs?: number
}

export function lineClient(opts: LineClientOptions) {
  const base = (opts.apiBase || 'https://api.line.me').replace(/\/+$/, '')
  const timeoutMs = opts.timeoutMs ?? 8000
  async function post(path: string, body: unknown, extra: Record<string, string> = {}): Promise<number> {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${opts.accessToken}`, ...extra },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    await res.body?.cancel()
    return res.status
  }
  return {
    async reply(replyToken: string, messages: LineTextMessage[]): Promise<void> {
      const status = await post('/v2/bot/message/reply', { replyToken, messages: messages.slice(0, 5) })
      if (status < 200 || status >= 300) throw Object.assign(new Error('LINE reply failed'), { code: `line_${status}` })
    },
    async push(to: string, messages: LineTextMessage[], retryKey: string): Promise<PushResult> {
      return classifyPush(await post('/v2/bot/message/push', { to, messages: messages.slice(0, 5) }, { 'X-Line-Retry-Key': retryKey }))
    },
  }
}
