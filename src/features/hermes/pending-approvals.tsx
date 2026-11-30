import { useCallback, useEffect, useState } from 'react'
import { Check, ShieldAlert, ShieldCheck, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  approveAction,
  describeValue,
  getHermesGatewayStatus,
  listPendingActions,
  rejectAction,
  runAgentSelfTest,
  type HermesGatewayStatus,
  type PendingAction,
} from '@/services/hermes-gateway-client'

/**
 * Requests Hermes proposed and the teacher has not decided yet (Phase 6B).
 *
 * This is the ONLY place a proposed change turns into a real one: the
 * teacher reads before → after, then approves or rejects. The approval is
 * executed by the gateway as the signed-in teacher, once, and is refused if
 * the data changed after Hermes proposed it.
 *
 * Renders nothing until the gateway is installed (migration 0038 + the
 * hermes-gateway function), so the page is unchanged where it is not.
 */
export function PendingApprovals() {
  const [status, setStatus] = useState<HermesGatewayStatus | null>(null)
  const [actions, setActions] = useState<PendingAction[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(async () => {
    const next = await getHermesGatewayStatus()
    setStatus(next)
    setActions(next.available ? await listPendingActions() : [])
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (!status?.available) return null
  // nothing to decide and no Hermes worker for this account: the page stays as it was
  if (!status.workerRegistered && actions.length === 0) return null

  const selfTest = async () => {
    setBusy('selftest')
    setNotice(null)
    const reply = await runAgentSelfTest()
    setBusy(null)
    setNotice(
      reply.ok && reply.agentSession && reply.scoreWriteBlocked
        ? { tone: 'ok', text: 'ผ่าน: ผู้ช่วยอ่านข้อมูลได้ในนามคุณ แต่เขียนคะแนนเองไม่ได้ (ไม่มีข้อมูลใดถูกเปลี่ยน)' }
        : { tone: 'error', text: `ไม่ผ่าน: ${reply.ok ? 'ผู้ช่วยยังไม่ถูกจำกัดสิทธิ์อย่างถูกต้อง' : reply.message}` },
    )
  }

  const decide = async (action: PendingAction, approve: boolean) => {
    setBusy(action.id)
    setNotice(null)
    const reply = approve ? await approveAction(action.id) : await rejectAction(action.id)
    setBusy(null)
    setNotice(reply.ok ? { tone: 'ok', text: approve ? `บันทึกแล้ว: ${action.summary}` : `ปฏิเสธแล้ว: ${action.summary}` } : { tone: 'error', text: reply.message })
    await load()
  }

  return (
    <Card data-testid="hermes-pending-approvals">
      <CardHeader>
        <CardTitle>คำขอที่รออนุมัติ ({actions.length})</CardTitle>
        <CardDescription>
          {status.enabled
            ? 'สิ่งที่ Hermes เสนอให้เปลี่ยนจะยังไม่ถูกบันทึกจนกว่าคุณจะอนุมัติที่นี่'
            : 'ระบบอนุมัติคำขอของ Hermes ยังปิดอยู่ — Hermes จึงยังเสนอการเปลี่ยนแปลงไม่ได้'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {notice && (
          <p role="status" className={notice.tone === 'ok' ? 'text-sm text-success' : 'text-sm text-destructive'}>
            {notice.text}
          </p>
        )}
        {actions.length === 0 && <p className="text-sm text-muted-foreground">ไม่มีคำขอที่รออยู่</p>}
        <div>
          <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void selfTest()} data-testid="hermes-selftest">
            <ShieldCheck className="size-4" /> ตรวจการจำกัดสิทธิ์ของผู้ช่วย
          </Button>
        </div>
        {actions.map((action) => (
          <div key={action.id} className="space-y-3 rounded-md border p-3" data-testid="hermes-pending-action">
            <div>
              <p className="text-sm font-medium">{action.summary}</p>
              <p className="text-xs text-muted-foreground">
                เสนอเมื่อ {new Date(action.createdAt).toLocaleString('th-TH')} · หมดอายุ {new Date(action.expiresAt).toLocaleTimeString('th-TH')}
              </p>
            </div>
            {/* a table on wide screens; stacked on a phone so "after" is never off-screen */}
            <div className="text-sm">
              <div className="hidden border-b pb-1 text-xs text-muted-foreground sm:grid sm:grid-cols-[2fr_1fr_1.5fr] sm:gap-3">
                <span>รายการ</span>
                <span>ก่อน</span>
                <span>หลัง</span>
              </div>
              {action.items.map((item) => (
                <div key={item.key} className="border-b py-1.5 last:border-0 sm:grid sm:grid-cols-[2fr_1fr_1.5fr] sm:gap-3" data-testid="hermes-pending-item">
                  <p>{item.label}</p>
                  <p className="text-muted-foreground">
                    <span className="sm:hidden">ก่อน: </span>
                    {describeValue(item.before)}
                  </p>
                  {item.problem ? (
                    <p className="flex items-start gap-1 text-destructive">
                      <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                      <span>จะไม่บันทึก: {item.problem}</span>
                    </p>
                  ) : (
                    <p className="font-medium">
                      <span className="font-normal text-muted-foreground sm:hidden">หลัง: </span>
                      {describeValue(item.after)}
                    </p>
                  )}
                </div>
              ))}
            </div>
            {action.truncated && <p className="text-xs text-muted-foreground">แสดง {action.items.length} จาก {action.itemCount} รายการ</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy !== null || !status.enabled} onClick={() => void decide(action, true)}>
                <Check className="size-4" /> อนุมัติและบันทึก
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void decide(action, false)}>
                <X className="size-4" /> ปฏิเสธ
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
