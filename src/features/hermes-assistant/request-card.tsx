import { ArrowRight, Check, Clock, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { RequestView } from '@/services/hermes-request-view'

const TONE: Record<RequestView['tone'], string> = {
  waiting: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  ok: 'bg-success/15 text-success',
  muted: 'bg-muted text-muted-foreground',
  error: 'bg-destructive/12 text-destructive',
}

const clock = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
}

/**
 * One change Hermes proposed. Nothing is written until the teacher presses
 * อนุมัติ — and the server, not this card, decides whether that approval is
 * allowed (owner, exact arguments, expiry, unchanged data, once).
 */
export function RequestCard({ request, busy, onApprove, onReject }: { request: RequestView; busy: boolean; onApprove: () => void; onReject: () => void }) {
  const pending = request.status === 'pending'
  return (
    <section className="rounded-xl border bg-card p-3 text-sm shadow-sm" data-testid="hermes-request" data-status={request.status} aria-label={`คำขอ: ${request.kind}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">{request.kind}</span>
        <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', TONE[request.tone])} data-testid="hermes-request-status">
          {request.statusLabel}
        </span>
        {request.itemCount > 1 && <span className="text-xs text-muted-foreground">{request.itemCount} รายการ</span>}
      </div>
      <p className="mt-2 font-medium leading-snug">{request.summary}</p>

      {request.fields.length > 0 && (
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          {request.fields.map((field, i) => (
            <div key={i} className="contents">
              <dt className="text-muted-foreground">{field.label}</dt>
              <dd className="break-words">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {request.items.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs">
          {request.items.map((item, i) => (
            <li key={i} className="rounded-md bg-muted/50 px-2 py-1.5">
              <span className="block break-words font-medium">{item.title}</span>
              <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                {item.before !== null && (
                  <>
                    <span className="text-muted-foreground">เดิม: {item.before}</span>
                    <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                  </>
                )}
                <span>ใหม่: {item.after}</span>
              </span>
              {item.note && <span className="mt-0.5 block text-muted-foreground">{item.note}</span>}
            </li>
          ))}
          {request.moreItems > 0 && <li className="px-2 text-muted-foreground">… และอีก {request.moreItems} รายการ</li>}
        </ul>
      )}

      {request.errorMessage && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {request.errorMessage}
        </p>
      )}

      {pending && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy} onClick={onApprove} data-testid="hermes-request-approve">
            <Check className="size-4" aria-hidden /> อนุมัติและบันทึก
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={onReject} data-testid="hermes-request-reject">
            <X className="size-4" aria-hidden /> ปฏิเสธ
          </Button>
          {clock(request.expiresAt) && (
            <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
              <Clock className="size-3" aria-hidden /> หมดอายุ {clock(request.expiresAt)}
            </span>
          )}
        </div>
      )}
    </section>
  )
}
