import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'

/** A decision that has to carry a reason: the reason is stored with the decision, who made it and when. */
export function ReasonDialog({ open, onOpenChange, title, description, presets = [], confirmLabel, children, onConfirm, testId }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  presets?: string[]
  confirmLabel: string
  children?: ReactNode
  onConfirm: (reason: string) => Promise<void>
  testId?: string
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = reason.trim().length >= 3
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { onOpenChange(o); if (!o) setReason('') } }}>
      <DialogContent data-testid={testId ?? 'reason-dialog'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="whitespace-pre-line">{description}</DialogDescription>
        </DialogHeader>
        {children}
        <div className="space-y-2">
          {presets.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="เหตุผลที่ใช้บ่อย">
              {presets.map((p) => <button key={p} type="button" onClick={() => setReason(p)} aria-pressed={reason === p} className={`rounded-full border px-3 py-1.5 text-sm ${reason === p ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-accent'}`} data-testid="reason-preset">{p}</button>)}
            </div>
          )}
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} placeholder="เหตุผล (อย่างน้อย 3 ตัวอักษร)" aria-label="เหตุผล" data-testid="reason-text" />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>ยกเลิก</Button>
          <Button type="button" disabled={!ok || busy} data-testid="reason-confirm" onClick={async () => { setBusy(true); try { await onConfirm(reason.trim()); setReason('') } finally { setBusy(false) } }}>{busy ? 'กำลังบันทึก…' : confirmLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
