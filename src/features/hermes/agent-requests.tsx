import { useCallback, useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Link } from 'react-router-dom'

import { draftFollowUp } from '@/features/hermes-assistant/draft-follow-up'
import { approveAgentRequest, listAgentRequests, rejectAgentRequest, type AgentRequest } from '@/services/hermes-gateway-client'

/**
 * Requests Hermes proposed through Telegram (hermes-agent) — the one place
 * they become real. Approving sends the request id AND its args_hash, so
 * hermes-agent executes exactly what is shown here, once, as the teacher.
 * Rendering needs nothing beyond what Production already has.
 */
export function AgentRequests() {
  const [requests, setRequests] = useState<AgentRequest[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string; href?: string } | null>(null)

  const load = useCallback(async () => setRequests(await listAgentRequests()), [])
  useEffect(() => {
    void load()
  }, [load])

  // an account Hermes never proposed anything for sees no card at all
  if (requests === null || (requests.length === 0 && !notice)) return null

  const decide = async (request: AgentRequest, approve: boolean) => {
    setBusy(request.id)
    setNotice(null)
    if (approve) {
      const reply = await approveAgentRequest(request)
      const follow = reply.ok ? await draftFollowUp(request.toolName, reply.result) : null
      setNotice(reply.ok ? { tone: 'ok', text: follow?.text ?? `บันทึกแล้ว: ${request.summary}`, href: follow?.href } : { tone: 'error', text: reply.message })
    } else {
      const done = await rejectAgentRequest(request.id)
      setNotice(done ? { tone: 'ok', text: `ปฏิเสธแล้ว: ${request.summary}` } : { tone: 'error', text: 'ปฏิเสธไม่สำเร็จ' })
    }
    setBusy(null)
    await load()
  }

  return (
    <Card data-testid="hermes-agent-requests">
      <CardHeader>
        <CardTitle>คำขอจาก Hermes ทาง Telegram ({requests.length})</CardTitle>
        <CardDescription>Hermes เสนอได้แต่บันทึกเองไม่ได้ — ข้อมูลจะเปลี่ยนเมื่อคุณกดอนุมัติที่นี่เท่านั้น</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {notice && (
          <p role="status" className={notice.tone === 'ok' ? 'text-success' : 'text-destructive'}>
            {notice.text}
            {notice.href && (
              <>
                {' '}
                <Link to={notice.href} className="font-medium underline underline-offset-2">เปิดใน Studio</Link>
              </>
            )}
          </p>
        )}
        {requests.length === 0 && <p className="text-muted-foreground">ไม่มีคำขอที่รออยู่</p>}
        {requests.map((r) => (
          <div key={r.id} className="space-y-2 rounded-md border p-3" data-testid="hermes-agent-request">
            <div>
              <p className="font-medium">{r.summary || r.toolName}</p>
              <p className="text-xs text-muted-foreground">
                เสนอเมื่อ {new Date(r.createdAt).toLocaleString('th-TH')} · หมดอายุ {new Date(r.expiresAt).toLocaleTimeString('th-TH')}
              </p>
            </div>
            {r.details.length > 0 && (
              <dl className="grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                {r.details.map((d, i) => (
                  <div key={i} className="contents">
                    <dt className="truncate text-muted-foreground">{d.label}</dt>
                    <dd className="break-words">{d.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy !== null} onClick={() => void decide(r, true)}>
                <Check className="size-4" /> อนุมัติและบันทึก
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void decide(r, false)}>
                <X className="size-4" /> ปฏิเสธ
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
