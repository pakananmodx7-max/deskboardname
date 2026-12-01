import { AlertTriangle, CheckCircle2 } from 'lucide-react'

import { REVIEW_LABELS, type OrderMapping } from '../import/auto-map.ts'

/**
 * What the automatic reading of a Word order found — shown BEFORE anything is created. The list of
 * things to check is complete: a person not confirmed by the staff directory, a role or a date that
 * could not be read, and every line that was not put into the new document.
 */
export function OrderReport({ mapping }: { mapping: OrderMapping }) {
  return (
    <div className="space-y-2 text-sm" data-testid="order-report">
      <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
        {mapping.found.map((f) => (
          <div key={f.label} className="flex gap-2 text-xs">
            <dt className="w-28 shrink-0 text-muted-foreground">{f.label}</dt>
            <dd className="min-w-0 break-words">{f.value}</dd>
          </div>
        ))}
      </dl>
      {mapping.review.length === 0 ? (
        <p className="flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="size-3.5" aria-hidden="true" />อ่านได้ครบ ไม่มีรายการที่ต้องตรวจสอบเพิ่ม</p>
      ) : (
        <details className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" open data-testid="order-review">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium"><AlertTriangle className="size-3.5" aria-hidden="true" />มี {mapping.review.length} รายการที่ต้องตรวจสอบ</summary>
          <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto">
            {mapping.review.map((r, i) => (
              <li key={i}><span className="font-medium">{REVIEW_LABELS[r.kind]}</span> · {r.where}: {r.text}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
