import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Unplug } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { createLinkCode, getHermesGatewayStatus, listAgentConnections, revokeAgentConnection, type AgentConnection } from '@/services/hermes-gateway-client'

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH') : '—')

/**
 * The teacher's own agent connections (Phase 6B.2): which bridges may act
 * as their assistant, when each was last seen, and a way to cut one off.
 * Also makes the one-time code a bridge trades for its own token — so no
 * teacher password ever has to sit on the machine that runs Hermes.
 *
 * Uses only what Production already has; renders nothing in Demo Mode.
 */
export function AgentConnections() {
  const [connections, setConnections] = useState<AgentConnection[] | null>(null)
  const [telegram, setTelegram] = useState('')
  const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // owner-only release: the server refuses linking for an account without a Hermes worker of its own,
  // so the card is not shown there either (an account that already has a connection still sees it)
  const [offered, setOffered] = useState<boolean | null>(null)
  const load = useCallback(async () => {
    const [list, status] = await Promise.all([listAgentConnections(), getHermesGatewayStatus()])
    setConnections(list)
    setOffered(!status.available || status.workerRegistered)
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  if (connections === null || offered === null) return null
  if (!offered && connections.length === 0) return null
  const active = connections.filter((c) => c.status === 'active')

  const issue = async () => {
    setBusy(true)
    setMessage(null)
    const reply = await createLinkCode(telegram, 'Hermes bridge')
    setBusy(false)
    if (reply.ok) setIssued({ code: reply.code, expiresAt: reply.expiresAt })
    else setMessage(reply.message)
  }

  const revoke = async (c: AgentConnection) => {
    setBusy(true)
    const ok = await revokeAgentConnection(c.id)
    setBusy(false)
    setMessage(ok ? `ยกเลิกการเชื่อมต่อ "${c.label}" แล้ว — ผู้ช่วยตัวนั้นใช้งานไม่ได้ตั้งแต่คำขอถัดไป` : 'ยกเลิกไม่สำเร็จ')
    await load()
  }

  return (
    <Card data-testid="hermes-agent-connections">
      <CardHeader>
        <CardTitle>การเชื่อมต่อ Hermes</CardTitle>
        <CardDescription>ผู้ช่วยที่เชื่อมด้วยรหัสของตัวเอง อ่านข้อมูลได้ในนามคุณ แต่บันทึกอะไรเองไม่ได้ — ทุกการเปลี่ยนแปลงต้องรอคุณอนุมัติ</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {active.length === 0 && <p className="text-muted-foreground">ยังไม่มีการเชื่อมต่อที่ใช้งานอยู่</p>}
        {active.map((c) => (
          <div key={c.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-3" data-testid="hermes-agent-connection">
            <div>
              <p className="font-medium">{c.label}</p>
              <p className="text-xs text-muted-foreground">
                Telegram …{c.telegramSuffix} · {c.bridgeVersion ?? 'ไม่ทราบรุ่น'} · ติดต่อล่าสุด {when(c.lastHeartbeatAt ?? c.lastUsedAt)} · หมดอายุ {when(c.expiresAt)}
              </p>
            </div>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void revoke(c)}>
              <Unplug className="size-4" /> ยกเลิกการเชื่อมต่อ
            </Button>
          </div>
        ))}
        <div className="space-y-2 rounded-md border border-dashed p-3">
          <p className="font-medium">เชื่อมผู้ช่วยด้วยรหัสใช้ครั้งเดียว</p>
          <p className="text-xs text-muted-foreground">
            รหัสใช้ได้ 10 นาที และผูกกับบัญชี Telegram ที่ระบุ — การเชื่อมใหม่จะ<strong>แทนที่</strong>การเชื่อมต่อเดิมของบัญชี Telegram เดียวกัน
          </p>
          <div className="flex flex-wrap gap-2">
            <Input className="w-48" inputMode="numeric" placeholder="Telegram user id" value={telegram} onChange={(e) => setTelegram(e.target.value)} />
            <Button size="sm" disabled={busy || telegram.trim() === ''} onClick={() => void issue()}>
              <KeyRound className="size-4" /> สร้างรหัสเชื่อม
            </Button>
          </div>
          {issued && (
            <p data-testid="hermes-link-code">
              รหัส: <span className="font-mono text-base font-semibold">{issued.code}</span> · ใช้ได้ถึง {new Date(issued.expiresAt).toLocaleTimeString('th-TH')}
            </p>
          )}
        </div>
        {message && <p role="status">{message}</p>}
      </CardContent>
    </Card>
  )
}
