import { AlertTriangle, CheckCircle2, Info, Type, XCircle } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { pathLabel, type ValidationIssue } from '../core/index.ts'
import type { Finding, Severity } from '../fidelity/checks/types.ts'
import type { LayoutFinding } from '../fidelity/layout/types.ts'
import { OPTION_LABELS } from '../fidelity/layout/types.ts'
import type { WorkspaceValidation } from '../validation/build-report.ts'

/**
 * Validation Report: missing fields, content checks of the document's
 * profile (numbering, roles, dates …), layout warnings and font warnings,
 * each with what the user may do about it. Fixes that are certain are
 * offered as a Change Set — this panel never changes the document itself.
 */

const CATEGORY_LABEL: Record<string, string> = {
  layout_fidelity: 'การจัดหน้า',
  content_correction: 'ความถูกต้องของเนื้อหา',
  school_data_replacement: 'ข้อมูลโรงเรียน',
  structural_change: 'โครงสร้างเอกสาร',
}

const ICON: Record<Severity, typeof AlertTriangle> = { error: XCircle, warning: AlertTriangle, info: Info }
const TONE: Record<Severity, string> = { error: 'text-destructive', warning: 'text-amber-600', info: 'text-muted-foreground' }

function FindingRow({ finding }: { finding: Finding | LayoutFinding }) {
  const Icon = ICON[finding.severity]
  const options = 'options' in finding ? finding.options : []
  return (
    <li className="flex gap-2 px-3 py-2">
      <Icon className={cn('mt-0.5 size-4 shrink-0', TONE[finding.severity])} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm text-foreground">{finding.message}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span>{CATEGORY_LABEL[finding.category] ?? finding.category}</span>
          {finding.fix && <Badge variant="secondary">แก้อัตโนมัติได้</Badge>}
          {finding.needs === 'user' && <span>ต้องกรอกเอง</span>}
          {finding.needs === 'hermes' && <span>รอ เมนเนม (Phase 6)</span>}
          {options.length > 0 && <span>ทางเลือก: {options.map((o) => OPTION_LABELS[o]).join(' · ')}</span>}
        </p>
      </div>
    </li>
  )
}

export function ValidationPanel({
  validation,
  measurementNote,
  busy,
  onApplyFixes,
  onFocusField,
}: {
  validation: WorkspaceValidation
  /** set when the browser could not measure with the document's real fonts */
  measurementNote?: string | null
  busy?: boolean
  onApplyFixes?: () => void
  onFocusField?: (issue: ValidationIssue) => void
}) {
  const fixable = validation.content.findings.filter((f) => f.fix).length
  const everything = [...validation.content.findings, ...validation.layout]
  const errors = everything.filter((f) => f.severity === 'error')
  const warnings = everything.filter((f) => f.severity === 'warning')
  const infos = everything.filter((f) => f.severity === 'info')
  const fontIssues = validation.fonts?.requirements.filter((r) => r.status !== 'available') ?? []

  return (
    <section aria-label="ผลการตรวจเอกสาร" className="space-y-3" data-testid="validation-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          {validation.ok ? <CheckCircle2 className="size-4 text-emerald-600" /> : <AlertTriangle className="size-4 text-amber-600" />}
          ผลการตรวจเอกสาร
        </h3>
        {fixable > 0 && onApplyFixes && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onApplyFixes}>
            แก้ที่แก้ได้แน่นอน ({fixable})
          </Button>
        )}
      </div>

      {validation.schema.length > 0 && (
        <div className="rounded-xl border border-border">
          <h4 className="border-b border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground">ช่องที่ยังไม่ครบ ({validation.schema.length})</h4>
          <ul className="divide-y divide-border" data-testid="missing-fields">
            {validation.schema.slice(0, 12).map((issue, i) => (
              <li key={i}>
                <button type="button" className="flex w-full gap-2 px-3 py-2 text-left hover:bg-muted/60" onClick={() => onFocusField?.(issue)}>
                  <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{issue.message}</span>
                    <span className="block text-[11px] text-muted-foreground">{pathLabel(issue.path) || 'ทั้งเอกสาร'}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {fontIssues.length > 0 && (
        <div className="rounded-xl border border-amber-300/60 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20">
          <p className="flex items-center gap-2 font-medium"><Type className="size-4" aria-hidden="true" />ฟอนต์</p>
          <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
            {fontIssues.map((f) => <li key={f.family}>{f.message}</li>)}
          </ul>
        </div>
      )}
      {measurementNote && <p className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">{measurementNote}</p>}

      {everything.length === 0 && validation.schema.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">ไม่พบปัญหาจากการตรวจอัตโนมัติ — ยังควรอ่านทวนก่อนออกเอกสารจริง</p>
      ) : (
        [
          ['ต้องแก้', errors],
          ['ควรตรวจ', warnings],
          ['ข้อสังเกต', infos],
        ] as const
      ).filter(([, items]) => items.length > 0).map(([title, items]) => (
        <div key={title} className="rounded-xl border border-border">
          <h4 className="border-b border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground">{title} ({items.length})</h4>
          <ul className="max-h-[40vh] divide-y divide-border overflow-y-auto">
            {items.slice(0, 40).map((f, i) => <FindingRow key={i} finding={f} />)}
          </ul>
        </div>
      ))}
    </section>
  )
}
