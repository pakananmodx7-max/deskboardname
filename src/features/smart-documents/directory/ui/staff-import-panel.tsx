import { Download, FileSpreadsheet, History, Loader2, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { downloadBlob } from '@/lib/export/download-blob'
import { cn } from '@/lib/utils'

import { sha256Hex } from '../../api/document-api.ts'
import type { DirectoryStore } from '../directory-store'
import { buildTemplateWorkbook, readSheetRows } from '../excel'
import { ambiguityNotes, autoMap, HEADER_SCAN_ROWS, IMPORT_FIELDS, keepExistingValues, mappingProblems, planCounts, rowsToImport, type AutoMapResult, type ColumnMapping } from '../staff-import'
import type { DirectoryAuditEntry, ImportPlan, LearningArea, OrgUnit, StaffImportBatch, StaffImportRow } from '../types'

/**
 * Excel import in three steps: choose a file → columns are matched and every row is checked at
 * once (server dry run, nothing is written) → confirm. Manual column matching lives under
 * "ตั้งค่าขั้นสูง". History and audit below.
 */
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
  const [auto, setAuto] = useState<AutoMapResult | null>(null)
  const [headerIndex, setHeaderIndex] = useState(0)
  const [mapping, setMapping] = useState<ColumnMapping>({})
  /** Rows as they will be sent (blanks of matched people filled from the directory) + their plan. */
  const [checked, setChecked] = useState<{ rows: StaffImportRow[]; plan: ImportPlan } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [history, setHistory] = useState<StaffImportBatch[]>([])
  const [audit, setAudit] = useState<DirectoryAuditEntry[]>([])
  const [refresh, setRefresh] = useState(0)
  const header = file?.rows[headerIndex] ?? []
  const problems = file ? (headerIndex < 0 ? auto?.problems ?? [] : mappingProblems(mapping)) : []
  const plan = checked?.plan ?? null
  const counts = plan ? planCounts(plan) : null
  const matched = IMPORT_FIELDS.filter((f) => mapping[f.key] !== undefined && mapping[f.key]! >= 0)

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

  /** Dry run only: the server validates and plans every row and writes nothing. */
  async function check(f: { name: string; sha256: string; rows: unknown[][] }, map: ColumnMapping, headerAt: number) {
    setChecked(null)
    const raw = rowsToImport(f.rows, map, headerAt)
    if (!raw.length) throw new Error('ไม่พบแถวข้อมูลใต้หัวตาราง')
    if (raw.length > 2000) throw new Error('นำเข้าได้ครั้งละไม่เกิน 2,000 แถว')
    const first = await store.importStaff(schoolId, f, map as Record<string, number>, raw, true)
    if (first.update === 0) return setChecked({ rows: raw, plan: first })
    // matched people keep what the file does not give; the plan shown is the plan of what will be sent
    const rows = keepExistingValues(raw, first, await store.listStaff(schoolId), areas)
    setChecked({ rows, plan: await store.importStaff(schoolId, f, map as Record<string, number>, rows, true) })
  }

  async function run(work: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function choose(f: File | undefined) {
    if (!f) return
    setDone(null)
    setChecked(null)
    setFile(null)
    await run(async () => {
      const { rows } = await readSheetRows(f)
      const next = { name: f.name, sha256: await sha256Hex(f), rows }
      const found = autoMap(rows)
      setFile(next)
      setAuto(found)
      setHeaderIndex(found.headerIndex)
      setMapping(found.mapping)
      if (found.headerIndex >= 0) await check(next, found.mapping, found.headerIndex)
    })
  }

  const recheck = () => run(async () => { if (file) await check(file, mapping, headerIndex) })

  async function commit() {
    if (!file || !checked) return
    const valid = checked.rows.filter((r) => checked.plan.rows.find((p) => p.row === r.row)?.action !== 'error')
    if (!valid.length) return
    await run(async () => {
      const res = await store.importStaff(schoolId, file, mapping as Record<string, number>, valid, false)
      const skipped = checked.plan.error
      setDone(`นำเข้าแล้ว: เพิ่ม ${res.insert} คน · อัปเดต ${res.update} คน${skipped ? ` · ข้าม ${skipped} แถวที่ซ้ำหรือไม่ถูกต้อง` : ''}`)
      setFile(null)
      setChecked(null)
      setRefresh((n) => n + 1)
      onImported()
    })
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
            <p className="flex items-center gap-2 text-sm font-medium"><FileSpreadsheet className="size-4 text-primary" aria-hidden="true" />{file.name}</p>
            {headerIndex >= 0 && (
              <p className="text-xs text-muted-foreground" data-testid="import-mapping-summary">
                จับคู่อัตโนมัติจากหัวตารางแถวที่ {headerIndex + 1}: {matched.map((f) => f.label.replace(/ \(.*\)$/, '')).join(' · ') || '—'}
                {auto && auto.unusedHeaders.length > 0 && <> · ไม่ได้ใช้: {auto.unusedHeaders.join(', ')}</>}
              </p>
            )}
            {auto && ambiguityNotes(auto.ambiguous).map((n) => <p key={n} className="text-xs text-foreground">{n}</p>)}
            {problems.map((p) => <p key={p} className="text-xs text-destructive">{p}</p>)}

            <details className="rounded-xl border border-border px-3 py-2 text-xs" open={problems.length > 0 || undefined}>
              <summary className="cursor-pointer select-none font-medium">ตั้งค่าขั้นสูง: จับคู่คอลัมน์เอง</summary>
              <div className="mt-3 space-y-3">
                <label className="flex items-center gap-2">
                  <span className="w-36 shrink-0 text-muted-foreground">แถวหัวตาราง</span>
                  <NativeSelect className="h-8 min-w-0 flex-1 text-xs" value={headerIndex}
                    onChange={(e) => { setChecked(null); setHeaderIndex(Number(e.target.value)) }}>
                    {headerIndex < 0 && <option value={-1}>— เลือกแถว —</option>}
                    {file.rows.slice(0, HEADER_SCAN_ROWS).map((r, i) => <option key={i} value={i}>แถว {i + 1}: {r.map((c) => String(c ?? '').trim()).filter(Boolean).slice(0, 4).join(' | ') || '(ว่าง)'}</option>)}
                  </NativeSelect>
                </label>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="จับคู่คอลัมน์">
                  {IMPORT_FIELDS.map((f) => (
                    <label key={f.key} className="flex items-center gap-2">
                      <span className="w-36 shrink-0 text-muted-foreground">{f.label}</span>
                      <NativeSelect className="h-8 min-w-0 flex-1 text-xs" value={mapping[f.key] ?? -1}
                        onChange={(e) => { setChecked(null); setMapping((m) => ({ ...m, [f.key]: Number(e.target.value) })) }}>
                        <option value={-1}>— ไม่ใช้ —</option>
                        {header.map((h, i) => <option key={i} value={i}>{String(h || `คอลัมน์ ${i + 1}`)}</option>)}
                      </NativeSelect>
                    </label>
                  ))}
                </div>
                <Button type="button" variant="outline" size="sm" disabled={busy || headerIndex < 0 || problems.length > 0} onClick={() => void recheck()}>ตรวจสอบข้อมูลอีกครั้ง</Button>
              </div>
            </details>

            {busy && !plan && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />กำลังตรวจสอบข้อมูล…</p>}
            {plan && counts && checked && (
              <div className="space-y-2">
                <p className="flex flex-wrap items-center gap-1.5 text-sm" data-testid="import-counts">
                  <Badge variant="success">เพิ่มใหม่ {counts.insert}</Badge> <Badge variant="secondary">อัปเดต {counts.update}</Badge>{' '}
                  <Badge variant="outline">ซ้ำในไฟล์ {counts.duplicate}</Badge> <Badge variant="destructive">ผิดพลาด {counts.error}</Badge>
                </p>
                <p className="text-xs text-muted-foreground">ยังไม่มีการบันทึก — ตรวจรายการด้านล่างแล้วกดยืนยัน · แถวที่ซ้ำหรือผิดพลาดจะถูกข้าม · คนเดิมที่อัปเดตจะคงข้อมูลเดิมในช่องที่ไฟล์ไม่ได้ระบุ</p>
                <Button type="button" disabled={busy || plan.insert + plan.update === 0} onClick={() => void commit()}>
                  ยืนยันนำเข้า {plan.insert + plan.update} คน
                </Button>
                <div className="max-h-80 overflow-auto rounded-xl border border-border">
                  <table className="w-full text-xs" data-testid="import-preview">
                    <thead className="sticky top-0 bg-muted text-left"><tr><th className="px-2 py-1.5">แถว</th><th className="px-2 py-1.5">ชื่อ-นามสกุล</th><th className="px-2 py-1.5">ตำแหน่ง</th><th className="px-2 py-1.5">ผล</th></tr></thead>
                    <tbody>
                      {checked.rows.map((r) => {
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
