import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'

import type { DocumentApi } from '../api/document-api.ts'
import type { VerificationRecord } from '../api/store.ts'
import type { SourceFormat, TemplateVersion } from '../core/index.ts'
import { CAPABILITY_LABELS, STATUS_LABELS, type CapabilityKey, type TemplateCapabilities, type VerificationEvidence } from '../fidelity/capabilities.ts'
import { detectDocumentProfile } from '../fidelity/analysis/profile.ts'
import { VerificationBadge } from './document-center'

/**
 * Template verification: what the template can do, what has actually been
 * tested, and — for someone with the right to do it — recording a result.
 *
 * The rules this screen must not break (ADR-0018 §4, migration 0036):
 *   • a test on an invented file never raises a status
 *   • "ตรวจสอบแล้ว" needs both a real-file test and a person's sign-off
 *   • the sign-off button only appears for a user the server accepts as a
 *     reviewer; the server checks again anyway
 */

const KIND_LABELS: Record<VerificationEvidence['kind'], string> = {
  synthetic_test: 'ทดสอบด้วยไฟล์จำลอง (ไม่เลื่อนสถานะ)',
  real_file_test: 'ทดสอบด้วยไฟล์จริงของโรงเรียน',
  visual_regression: 'เทียบภาพก่อน/หลัง',
  word_comparison: 'เทียบกับผลที่เปิดใน Microsoft Word',
  human_review: 'ผู้มีสิทธิ์ยืนยันผลลัพธ์',
}
const RENDERERS: { id: string; label: string }[] = [
  { id: 'none', label: 'ไม่ได้ใช้ตัวแปลงไฟล์' },
  { id: 'user-word', label: 'Microsoft Word ของผู้ใช้ (ถือเป็นผลจริง)' },
  { id: 'pdf-direct', label: 'PDF ที่ระบบสร้างเอง (ถือเป็นผลจริง)' },
  { id: 'libreoffice-service', label: 'LibreOffice (ยังไม่ถือเป็นผลจริง)' },
]

export function VerificationDialog({
  open,
  onOpenChange,
  api,
  version,
  templateName,
  sourceFormat,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  api: DocumentApi
  version: TemplateVersion
  templateName: string
  sourceFormat: SourceFormat | 'native'
}) {
  const { toast } = useToast()
  const [report, setReport] = useState<TemplateCapabilities | null>(null)
  const [records, setRecords] = useState<VerificationRecord[]>([])
  const [canReview, setCanReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [capability, setCapability] = useState<CapabilityKey>('edit_text')
  const [kind, setKind] = useState<VerificationEvidence['kind']>('real_file_test')
  const [result, setResult] = useState<'pass' | 'fail'>('pass')
  const [renderer, setRenderer] = useState('user-word')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    const profile = detectDocumentProfile([templateName])
    const [next, rows, review] = await Promise.all([
      api.capabilityReport(version.id, { sourceFormat, profile: profile.profile }),
      api.listVerifications(version.id),
      api.canReviewTemplate(version.id).catch(() => false),
    ])
    return { next, rows, review }
  }, [api, version.id, sourceFormat, templateName])

  useEffect(() => {
    if (!open) return
    let alive = true
    load().then(
      ({ next, rows, review }) => {
        if (!alive) return
        setReport(next)
        setRecords(rows)
        setCanReview(review)
      },
      (err: unknown) => toast((err as Error).message, 'error'),
    )
    return () => {
      alive = false
    }
  }, [open, load, toast])

  const submit = () => {
    setBusy(true)
    api
      .recordVerification({
        versionId: version.id, capability, kind, result,
        renderer: kind === 'visual_regression' || kind === 'word_comparison' ? renderer : kind === 'human_review' ? renderer : 'none',
        fonts: [], evidence: {}, sourceFileId: version.sourceFileId, note: note.trim(),
      })
      .then(async () => {
        const { next, rows } = await load()
        setReport(next)
        setRecords(rows)
        setNote('')
        toast('บันทึกผลการตรวจสอบแล้ว')
      }, (err: unknown) => toast((err as Error).message, 'error'))
      .finally(() => setBusy(false))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>สถานะการตรวจสอบแม่แบบ</DialogTitle>
          <DialogDescription>
            {templateName} · เวอร์ชัน {version.version} — สถานะจะเลื่อนขึ้นเมื่อมีผลการทดสอบกับไฟล์จริง และผู้มีสิทธิ์ยืนยันผลลัพธ์แล้ว
          </DialogDescription>
        </DialogHeader>

        {report && (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm">
              สถานะรวม: <VerificationBadge status={report.fidelity} />
            </p>
            <ul className="divide-y divide-border rounded-xl border border-border text-sm" data-testid="capability-report">
              {report.entries.map((entry) => (
                <li key={entry.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    {CAPABILITY_LABELS[entry.key]}
                    {entry.reason && <span className="block text-xs text-muted-foreground">{entry.reason}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {entry.status === 'not_applicable' ? 'ไม่เกี่ยวกับแม่แบบนี้' : STATUS_LABELS[entry.status]}
                  </span>
                </li>
              ))}
            </ul>

            {report.pending.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                {report.pending.map((p, i) => <li key={i}>• {p}</li>)}
              </ul>
            )}

            <section aria-label="บันทึกผลการตรวจสอบ" className="space-y-2 rounded-xl border border-border p-3">
              <h3 className="text-sm font-semibold">บันทึกผลการตรวจสอบ</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="text-xs text-muted-foreground">
                  ความสามารถ
                  <NativeSelect className="mt-1" aria-label="ความสามารถ" value={capability} onChange={(e) => setCapability(e.target.value as CapabilityKey)}>
                    {report.entries.map((e) => <option key={e.key} value={e.key}>{CAPABILITY_LABELS[e.key]}</option>)}
                  </NativeSelect>
                </label>
                <label className="text-xs text-muted-foreground">
                  ประเภทการทดสอบ
                  <NativeSelect className="mt-1" aria-label="ประเภทการทดสอบ" value={kind} onChange={(e) => setKind(e.target.value as VerificationEvidence['kind'])}>
                    {(Object.keys(KIND_LABELS) as VerificationEvidence['kind'][])
                      .filter((k) => k !== 'human_review' || canReview)
                      .map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
                  </NativeSelect>
                </label>
                <label className="text-xs text-muted-foreground">
                  ผล
                  <NativeSelect className="mt-1" aria-label="ผล" value={result} onChange={(e) => setResult(e.target.value as 'pass' | 'fail')}>
                    <option value="pass">ผ่าน</option>
                    <option value="fail">ไม่ผ่าน</option>
                  </NativeSelect>
                </label>
                <label className="text-xs text-muted-foreground">
                  ตัวแปลงไฟล์ที่ใช้
                  <NativeSelect className="mt-1" aria-label="ตัวแปลงไฟล์ที่ใช้" value={renderer} onChange={(e) => setRenderer(e.target.value)}>
                    {RENDERERS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </NativeSelect>
                </label>
              </div>
              <label className="block text-xs text-muted-foreground">
                บันทึกเพิ่มเติม (ห้ามใส่ชื่อบุคคลหรือข้อมูลส่วนบุคคล)
                <Input className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} aria-label="บันทึกเพิ่มเติม" placeholder="เช่น FID-07 ไม่พบความต่าง 5 หน้า" />
              </label>
              {!canReview && (
                <p className="text-xs text-muted-foreground">
                  บัญชีนี้บันทึกผลการทดสอบได้ แต่ยังยืนยันผลลัพธ์ (ทำให้สถานะเป็น “{STATUS_LABELS.verified}”) ไม่ได้ — ต้องเป็นผู้มีสิทธิ์ของโรงเรียน
                </p>
              )}
              <Button type="button" size="sm" disabled={busy} onClick={submit}>บันทึกผล</Button>
            </section>

            <section aria-label="ประวัติการตรวจสอบ" className="space-y-1">
              <h3 className="text-sm font-semibold">ประวัติการตรวจสอบ ({records.length})</h3>
              {records.length === 0 && <p className="text-xs text-muted-foreground">ยังไม่มีการบันทึกผล</p>}
              <ul className="divide-y divide-border rounded-xl border border-border text-xs" data-testid="verification-history">
                {records.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                    <span className={r.result === 'pass' ? 'text-emerald-700' : 'text-destructive'}>{r.result === 'pass' ? 'ผ่าน' : 'ไม่ผ่าน'}</span>
                    <span className="min-w-0 flex-1">
                      {CAPABILITY_LABELS[r.capability]} · {KIND_LABELS[r.kind]}
                      {r.note && <span className="block text-muted-foreground">{r.note}</span>}
                    </span>
                    <span className="text-muted-foreground">{new Date(r.reviewedAt).toLocaleDateString('th-TH')}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
