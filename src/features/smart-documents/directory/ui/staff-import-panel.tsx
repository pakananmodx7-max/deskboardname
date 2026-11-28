import { Download, FileSpreadsheet, History, Loader2, Upload } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { downloadBlob } from '@/lib/export/download-blob'
import { cn } from '@/lib/utils'

import { sha256Hex } from '../../api/document-api.ts'
import type { DirectoryStore } from '../directory-store'
import { buildTemplateWorkbook, readSheetRows } from '../excel'
import { detectMapping, IMPORT_FIELDS, mappingProblems, rowsToImport, type ColumnMapping } from '../staff-import'
import type { DirectoryAuditEntry, ImportPlan, LearningArea, OrgUnit, StaffImportBatch, StaffImportRow } from '../types'

/** Excel import: template · column mapping · preview (dry run) · import valid rows · history · audit. */
export function StaffImportPanel({
  store,
  schoolId,
  canEdit,
  areas,
  units,
  onImported,
}: {
  store: DirectoryStore
  schoolId: string
  canEdit: boolean
  areas: LearningArea[]
  units: OrgUnit[]
  onImported: () => void
}) {
  const [file, setFile] = useState<{ name: string; sha256: string; rows: unknown[][] } | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>({})
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [history, setHistory] = useState<StaffImportBatch[]>([])
  const [audit, setAudit] = useState<DirectoryAuditEntry[]>([])
  const [refresh, setRefresh] = useState(0)
  const header = file?.rows[0] ?? []
  const rows: StaffImportRow[] = useMemo(() => (file ? rowsToImport(file.rows, mapping) : []), [file, mapping])
  const problems = file ? mappingProblems(mapping) : []

  useEffect(() => {
    let active = true
    Promise.all([store.listImports(schoolId), canEdit ? store.listAudit(schoolId, 30) : Promise.resolve([])]).then(
      ([h, a]) => {
        if (!active) return
        setHistory(h)
        setAudit(a)
      },
      () => {},
    )
    return () => {
      active = false
    }
  }, [store, schoolId, canEdit, refresh])

  async function choose(f: File | undefined) {
    if (!f) return
    setError(null)
    setDone(null)
    setPlan(null)
    setBusy(true)
    try {
      const { rows } = await readSheetRows(f)
      setFile({ name: f.name, sha256: await sha256Hex(f), rows })
      setMapping(detectMapping(rows[0]))
    } catch (err) {
      setError((err as Error).message)
      setFile(null)
    } finally {
      setBusy(false)
    }
  }

  async function preview() {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      setPlan(await store.importStaff(schoolId, file, mapping as Record<string, number>, rows, true))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function commit() {
    if (!file || !plan) return
    const valid = rows.filter((r) => plan.rows.find((p) => p.row === r.row)?.action !== 'error')
    if (!valid.length) return
    setBusy(true)
    setError(null)
    try {
      const res = await store.importStaff(schoolId, file, mapping as Record<string, number>, valid, false)
      setDone(`นำเข้าแล้ว: เพิ่ม ${res.insert} คน · อัปเดต ${res.update} คน${plan.error ? ` · ข้าม ${plan.error} แถวที่ไม่ถูกต้อง` : ''}`)
      setFile(null)
      setPlan(null)
      setRefresh((n) => n + 1)
      onImported()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function downloadTemplate() {
    const blob = await buildTemplateWorkbook({ learningAreas: areas.map((a) => a.name), units: units.map((u) => u.name) })
    downloadBlob(blob, 'แบบฟอร์มนำเข้าบุคลากร.xlsx')
  }

  return (
    <div className="space-y-5">
      <section aria-label="นำเข้า Excel" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => void downloadTemplate()}><Download />ดาวน์โหลดแบบฟอร์ม Excel เปล่า</Button>
          {canEdit && (
            <label className={cn('inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary-hover', busy && 'pointer-events-none opacity-60')}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}เลือกไฟล์ Excel
              <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => void choose(e.target.files?.[0])} />
            </label>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          ชื่อหรือเลขประจำตัวซ้ำกับคนที่มีอยู่ = อัปเดตคนเดิม · ซ้ำกันเองในไฟล์ = ข้อผิดพลาด · ฝ่ายงานและกลุ่มสาระต้องมีอยู่แล้วในระบบ · ตรวจทุกแถวที่เซิร์ฟเวอร์ก่อนนำเข้า
        </p>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {done && <p className="rounded-lg bg-success/10 px-3 py-2 text-sm text-success" role="status">{done}</p>}

        {file && (
          <div className="space-y-3 rounded-2xl border border-border bg-card p-4">
            <p className="flex items-center gap-2 text-sm font-medium"><FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />{file.name} · {file.rows.length - 1} แถว</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="จับคู่คอลัมน์">
              {IMPORT_FIELDS.map((f) => (
                <label key={f.key} className="flex items-center gap-2 text-xs">
                  <span className="w-36 shrink-0 text-muted-foreground">{f.label}</span>
                  <NativeSelect className="h-8 min-w-0 flex-1 text-xs" value={mapping[f.key] ?? -1}
                    onChange={(e) => { setPlan(null); setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) })) }}>
                    <option value={-1}>— ไม่ใช้ —</option>
                    {header.map((h, i) => <option key={i} value={i}>{String(h || `คอลัมน์ ${i + 1}`)}</option>)}
                  </NativeSelect>
                </label>
              ))}
            </div>
            {problems.map((p) => <p key={p} className="text-xs text-destructive">{p}</p>)}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={busy || problems.length > 0} onClick={() => void preview()}>ตรวจสอบข้อมูล (ตัวอย่าง)</Button>
              {plan && (
                <Button type="button" disabled={busy || plan.insert + plan.update === 0} onClick={() => void commit()}>
                  นำเข้า {plan.insert + plan.update} แถวที่ถูกต้อง
                </Button>
              )}
            </div>
            {plan && (
              <div className="space-y-2">
                <p className="text-sm">
                  <Badge variant="success">เพิ่ม {plan.insert}</Badge> <Badge variant="secondary">อัปเดต {plan.update}</Badge> <Badge variant="destructive">ผิดพลาด {plan.error}</Badge>
                </p>
                <div className="max-h-80 overflow-auto rounded-xl border border-border">
                  <table className="w-full text-xs" data-testid="import-preview">
                    <thead className="sticky top-0 bg-muted text-left"><tr><th className="px-2 py-1.5">แถว</th><th className="px-2 py-1.5">ชื่อ-นามสกุล</th><th className="px-2 py-1.5">ตำแหน่ง</th><th className="px-2 py-1.5">ผล</th></tr></thead>
                    <tbody>
                      {rows.map((r) => {
                        const p = plan.rows.find((x) => x.row === r.row)
                        return (
                          <tr key={r.row} className={cn('border-t border-border', p?.action === 'error' && 'bg-destructive/5')}>
                            <td className="px-2 py-1.5 tabular-nums">{r.row}</td>
                            <td className="px-2 py-1.5">{[r.data.prefix, r.data.firstName, r.data.lastName].filter(Boolean).join(' ')}</td>
                            <td className="px-2 py-1.5">{r.data.position}</td>
                            <td className="px-2 py-1.5">
                              {p?.action === 'insert' && <Badge variant="success">เพิ่มใหม่</Badge>}
                              {p?.action === 'update' && <Badge variant="secondary">อัปเดตคนเดิม</Badge>}
                              {p?.action === 'error' && <span className="text-destructive">{p.issues.join(' · ')}</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section aria-label="ประวัติการนำเข้า" className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><History className="size-4 text-primary" aria-hidden="true" />ประวัติการนำเข้า</h3>
        {history.length === 0 ? (
          <p className="text-xs text-muted-foreground">ยังไม่เคยนำเข้า</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5">
                <span className="truncate">{h.fileName}</span>
                <span className="text-xs text-muted-foreground">{h.rowCount} แถว · เพิ่ม {h.insertedCount} · อัปเดต {h.updatedCount} · {new Date(h.createdAt).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canEdit && audit.length > 0 && (
        <section aria-label="บันทึกการเปลี่ยนแปลง" className="space-y-2">
          <h3 className="text-sm font-semibold">บันทึกการเปลี่ยนแปลงล่าสุด</h3>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {audit.slice(0, 15).map((e) => (
              <li key={e.id}>{new Date(e.occurredAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })} · {e.action} · {String(e.details.name ?? e.details.file_name ?? '')}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
