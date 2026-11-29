import { Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import type { DataSourceRecord, DataSourceRegistry } from '../core/index.ts'

/**
 * Pick several people for a document. Reads ONLY through the Data Source
 * Registry (sources staff / org_units / learning_areas), i.e. the same path
 * the Template Engine and Hermes use, under the signed-in user's rights.
 */
export function StaffPickerDialog({
  open,
  onOpenChange,
  registry,
  initialSelected = [],
  asOf,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  registry: DataSourceRegistry
  initialSelected?: string[]
  /** Document date: positions as of this date. */
  asOf?: string
  onPick: (records: DataSourceRecord[]) => void
}) {
  const [records, setRecords] = useState<DataSourceRecord[]>([])
  /** every record seen so far, so a selection survives changing the filters */
  const [seen, setSeen] = useState<Map<string, DataSourceRecord>>(new Map())
  const [units, setUnits] = useState<DataSourceRecord[]>([])
  const [areas, setAreas] = useState<DataSourceRecord[]>([])
  const [text, setText] = useState('')
  const [unit, setUnit] = useState('')
  const [area, setArea] = useState('')
  const [selected, setSelected] = useState<string[]>(initialSelected)
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading')

  useEffect(() => {
    if (!open) return
    const staff = registry.get('staff')
    if (!staff) return
    let active = true
    Promise.all([
      staff.search({ filters: { ...(unit ? { orgUnitId: unit } : {}), ...(area ? { learningAreaId: area } : {}), ...(asOf ? { asOf } : {}) }, limit: 500 }),
      registry.get('org_units')?.search({}) ?? Promise.resolve([]),
      registry.get('learning_areas')?.search({}) ?? Promise.resolve([]),
    ]).then(
      ([s, u, a]) => {
        if (!active) return
        setRecords(s)
        setSeen((current) => new Map([...current, ...s.map((r) => [r.id, r] as const)]))
        setUnits(u)
        setAreas(a)
        setState('ready')
      },
      () => active && setState('unavailable'),
    )
    return () => {
      active = false
    }
  }, [open, registry, unit, area, asOf])

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase()
    return q ? records.filter((r) => `${r.label} ${String(r.value.position ?? '')}`.toLowerCase().includes(q)) : records
  }, [records, text])
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const noDirectory = !registry.get('staff')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>เพิ่มจากทะเบียนบุคลากร</DialogTitle>
          <DialogDescription>เลือกได้หลายคนหรือทั้งฝ่าย · ตำแหน่ง คศ. วิทยฐานะ ฝ่ายงาน และกลุ่มสาระถูกเติมให้อัตโนมัติ · ลำดับในเอกสารเป็นไปตามลำดับที่เลือก · ตำแหน่ง ณ วันที่ของเอกสาร</DialogDescription>
        </DialogHeader>
        {noDirectory || state === 'unavailable' ? (
          <p className="text-sm text-muted-foreground">ยังใช้ทะเบียนบุคลากรไม่ได้ (ต้องติดตั้ง migration 0035 และเป็นสมาชิกของโรงเรียน)</p>
        ) : (
          <>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="ค้นหาชื่อหรือตำแหน่ง" aria-label="ค้นหาบุคลากร" className="pl-9" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NativeSelect aria-label="ฝ่ายงาน" value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="">ทุกฝ่ายงาน</option>
                {units.map((u) => <option key={u.id} value={u.id}>{'— '.repeat(Number(u.value.depth ?? 0))}{u.label}</option>)}
              </NativeSelect>
              <NativeSelect aria-label="กลุ่มสาระ" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">ทุกกลุ่มสาระ</option>
                {areas.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </NativeSelect>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>แสดง {shown.length} คน{unit ? ' ในฝ่ายที่เลือก' : ''} · เลือกแล้ว {selected.length} คน</span>
              <span className="flex gap-1.5">
                <Button type="button" variant="outline" size="sm" disabled={shown.length === 0} data-testid="staff-picker-select-all"
                  onClick={() => setSelected((current) => [...current, ...shown.map((r) => r.id).filter((id) => !current.includes(id))])}>
                  {unit ? 'เลือกทั้งฝ่าย' : area ? 'เลือกทั้งกลุ่มสาระ' : 'เลือกทั้งหมดที่แสดง'}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={selected.length === 0} onClick={() => setSelected([])}>ล้าง</Button>
              </span>
            </div>
            <ul className="max-h-[45vh] divide-y divide-border overflow-y-auto rounded-xl border border-border" data-testid="staff-picker-list">
              {state === 'loading' && <li className="p-4 text-sm text-muted-foreground">กำลังโหลด…</li>}
              {state === 'ready' && shown.length === 0 && <li className="p-4 text-sm text-muted-foreground">ไม่พบบุคลากร</li>}
              {shown.map((r) => {
                const order = selected.indexOf(r.id)
                return (
                  <li key={r.id}>
                    <label className={cn('flex cursor-pointer items-center gap-3 px-3 py-2', order >= 0 && 'bg-primary/5')}>
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={order >= 0} onChange={() => toggle(r.id)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{r.label}</span>
                        <span className="block truncate text-xs text-muted-foreground">{String(r.value.positionLine ?? '')}</span>
                      </span>
                      {order >= 0 && <span className="text-xs font-semibold tabular-nums text-primary">{order + 1}</span>}
                    </label>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button
            type="button"
            disabled={selected.length === 0}
            onClick={() => {
              onPick(selected.map((id) => seen.get(id)).filter((r): r is DataSourceRecord => !!r))
              onOpenChange(false)
            }}
          >
            เพิ่ม {selected.length} คน
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
