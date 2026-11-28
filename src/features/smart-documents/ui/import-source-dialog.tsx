import { FileCheck2, Loader2, Upload } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import type { SourceFile } from '../core/index.ts'

/**
 * นำเข้าเอกสารต้นฉบับ (Phase 1 scope): the original Word/Excel/PDF is
 * stored unchanged with its SHA-256, ready to become a template's source
 * artifact. Mapping its fields is Phase 3; automatic analysis is Phase 7.
 */
export function ImportSourceDialog({
  open,
  onOpenChange,
  files,
  demo,
  onImport,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  files: SourceFile[]
  demo: boolean
  onImport: (file: File) => Promise<SourceFile>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<SourceFile | null>(null)

  async function handle(file: File | undefined) {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      setLast(await onImport(file))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>นำเข้าเอกสารต้นฉบับ</DialogTitle>
          <DialogDescription>
            เก็บไฟล์ Word (.docx), Excel (.xlsx) หรือ PDF ไว้เป็นต้นฉบับของแบบฟอร์ม ไฟล์จะไม่ถูกแก้ไข (ตรวจด้วยค่า SHA-256) ขนาดไม่เกิน 20 MB
          </DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-primary/40 bg-primary/5 p-6 text-center text-sm text-primary hover:bg-primary/10">
          {busy ? <Loader2 className="size-6 animate-spin" aria-hidden="true" /> : <Upload className="size-6" aria-hidden="true" />}
          <span className="font-medium">{busy ? 'กำลังนำเข้า…' : 'เลือกไฟล์ต้นฉบับ'}</span>
          <input type="file" className="sr-only" accept=".docx,.xlsx,.pdf" disabled={busy} onChange={(e) => void handle(e.target.files?.[0])} />
        </label>
        {demo && <p className="text-xs text-muted-foreground">โหมดตัวอย่าง: ไฟล์อยู่ในหน้านี้เท่านั้น ไม่ได้อัปโหลดไปที่ใด</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
        {last && (
          <p className="flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
            <FileCheck2 className="size-4" aria-hidden="true" />
            นำเข้า {last.fileName} แล้ว (SHA-256 {last.sha256.slice(0, 12)}…)
          </p>
        )}
        {files.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold text-muted-foreground">ไฟล์ต้นฉบับของฉัน ({files.length})</p>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
              {files.map((f) => (
                <li key={f.id} className="flex justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
                  <span className="truncate">{f.fileName}</span>
                  <span className="shrink-0 uppercase text-muted-foreground">
                    {f.format} · {(f.sizeBytes / 1024).toFixed(0)} KB
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[11px] text-muted-foreground">ขั้นต่อไป: กำหนดตำแหน่งข้อมูลในไฟล์ (Phase 3) และให้ระบบช่วยวิเคราะห์แบบฟอร์มใหม่ (Phase 7)</p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            ปิด
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
