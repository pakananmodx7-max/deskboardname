import { Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import type { DataSourceRecord, DataSourceRegistry } from '../core/index.ts'

/**
 * Picks records from ANY source of the Data Source Registry (subjects,
 * classrooms, semester, signers …) — the same path the Template Engine and
 * Hermes use, under the signed-in user's rights. People have their own
 * dialog (staff-picker-dialog) because they need the directory filters.
 */
export function SourcePickerDialog({
  open,
  onOpenChange,
  registry,
  sourceKey,
  filters,
  multiple,
  initialSelected = [],
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  registry: DataSourceRegistry
  sourceKey: string
  filters?: Record<string, string>
  multiple?: boolean
  initialSelected?: string[]
  onPick: (records: DataSourceRecord[]) => void
}) {
  const source = registry.get(sourceKey)
  const [records, setRecords] = useState<DataSourceRecord[]>([])
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string[]>(initialSelected)
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading')

  useEffect(() => {
    if (!open || !source) return
    let active = true
    source.search({ filters, limit: 500 }).then(
      (rows) => active && (setRecords(rows), setState('ready')),
      () => active && setState('unavailable'),
    )
    return () => {
      active = false
    }
  }, [open, source, filters])

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase()
    return q ? records.filter((r) => `${r.label} ${Object.values(r.value).join(' ')}`.toLowerCase().includes(q)) : records
  }, [records, text])

  const choose = (record: DataSourceRecord) => {
    if (multiple) return setSelected((s) => (s.includes(record.id) ? s.filter((x) => x !== record.id) : [...s, record.id]))
    onPick([record])
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>เลือก{source?.label ?? 'ข้อมูล'}</DialogTitle>
          <DialogDescription>{source?.description ?? 'ข้อมูลจากระบบ Class N ตามสิทธิ์ของผู้ใช้'}</DialogDescription>
        </DialogHeader>
        {!source || state === 'unavailable' ? (
          <p className="text-sm text-muted-foreground">ยังใช้แหล่งข้อมูลนี้ไม่ได้ — กรอกข้อมูลเองได้</p>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="ค้นหา" aria-label={`ค้นหา${source.label}`} className="pl-9" />
            </div>
            <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-xl border border-border" data-testid="source-picker-list">
              {state === 'loading' && <li className="p-4 text-sm text-muted-foreground">กำลังโหลด…</li>}
              {state === 'ready' && shown.length === 0 && <li className="p-4 text-sm text-muted-foreground">ไม่พบข้อมูล</li>}
              {shown.map((r) => {
                const order = selected.indexOf(r.id)
                const detail = [r.value.positionLine, r.value.code, r.value.teacherName, r.value.level].filter(Boolean).join(' · ')
                return (
                  <li key={r.id}>
                    <button type="button" onClick={() => choose(r)} className={cn('flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60', order >= 0 && 'bg-primary/5')}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{r.label}</span>
                        {detail && <span className="block truncate text-xs text-muted-foreground">{String(detail)}</span>}
                      </span>
                      {multiple && order >= 0 && <span className="text-xs font-semibold tabular-nums text-primary">{order + 1}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          {multiple && (
            <Button
              type="button" disabled={selected.length === 0}
              onClick={() => {
                const byId = new Map(records.map((r) => [r.id, r]))
                onPick(selected.map((id) => byId.get(id)).filter((r): r is DataSourceRecord => !!r))
                onOpenChange(false)
              }}
            >
              เลือก {selected.length} รายการ
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
