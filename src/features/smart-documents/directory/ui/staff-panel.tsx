import { Copy, FileText, Search, UserPlus, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import { orderedUnits } from '../directory-store'
import { fullName, positionLine, WORK_STATUSES, workStatusLabel, type LearningArea, type OrgUnit, type StaffAssignment, type StaffMember } from '../types'
import { DEFAULT_FILTERS, filterStaff, type StaffFilters } from './staff-filters'

export function StaffPanel({
  staff,
  areas,
  units,
  assignments,
  canEdit,
  onOpen,
  onAdd,
  onUseInDocument,
}: {
  staff: StaffMember[]
  areas: LearningArea[]
  units: OrgUnit[]
  assignments: StaffAssignment[]
  canEdit: boolean
  onOpen: (s: StaffMember) => void
  onAdd: () => void
  onUseInDocument: (selected: StaffMember[]) => void
}) {
  const [filters, setFilters] = useState<StaffFilters>(DEFAULT_FILTERS)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [copied, setCopied] = useState(false)
  const shown = useMemo(() => filterStaff(staff, filters, assignments, units), [staff, filters, assignments, units])
  const positions = useMemo(() => [...new Set(staff.map((s) => s.position).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')), [staff])
  const areaName = new Map(areas.map((a) => [a.id, a.name]))
  const unitName = new Map(units.map((u) => [u.id, u.name]))
  const set = (patch: Partial<StaffFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const toggle = (id: string) => setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])))
  const picked = staff.filter((s) => selected.has(s.id))

  async function copyNames() {
    const text = picked.map((s, i) => `${i + 1}. ${fullName(s)}  ${positionLine(s)}`).join('\n')
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable */
    }
  }

  return (
    <section aria-label="บุคลากร" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={filters.text} onChange={(e) => set({ text: e.target.value })} placeholder="ค้นหาชื่อ ตำแหน่ง เลขประจำตัว" aria-label="ค้นหาบุคลากร" className="pl-9" />
        </div>
        {canEdit && <Button type="button" onClick={onAdd}><UserPlus />เพิ่มบุคลากร</Button>}
      </div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <NativeSelect aria-label="กรองตามฝ่ายงาน" value={filters.orgUnitId} onChange={(e) => set({ orgUnitId: e.target.value })}>
          <option value="">ทุกฝ่ายงาน</option>
          {orderedUnits(units).map(({ unit, depth }) => <option key={unit.id} value={unit.id}>{'— '.repeat(depth)}{unit.name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="กรองตามกลุ่มสาระ" value={filters.learningAreaId} onChange={(e) => set({ learningAreaId: e.target.value })}>
          <option value="">ทุกกลุ่มสาระ</option>
          {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="กรองตามตำแหน่ง" value={filters.position} onChange={(e) => set({ position: e.target.value })}>
          <option value="">ทุกตำแหน่ง</option>
          {positions.map((p) => <option key={p} value={p}>{p}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="กรองตามสถานะ" value={filters.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="all">ทุกสถานะ</option>
          {WORK_STATUSES.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
        </NativeSelect>
      </div>

      {selected.size > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span className="font-medium">เลือก {selected.size} คน</span>
          <Button type="button" size="sm" onClick={() => onUseInDocument(picked)}><FileText />ใช้กับเอกสาร</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void copyNames()}><Copy />{copied ? 'คัดลอกแล้ว' : 'คัดลอกรายชื่อ'}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())}><X />ยกเลิก</Button>
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>แสดง {shown.length} จาก {staff.length} คน</span>
        <button type="button" className="font-medium text-primary hover:underline" onClick={() => setSelected(new Set(shown.map((s) => s.id)))}>เลือกทั้งหมดที่แสดง</button>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card" data-testid="staff-list">
        {shown.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">ไม่พบบุคลากรตามเงื่อนไข</li>}
        {shown.map((s) => {
          const mine = assignments.filter((a) => a.staffId === s.id)
          return (
            <li key={s.id} className={cn('flex items-start gap-3 px-3 py-2.5', selected.has(s.id) && 'bg-primary/5')}>
              <input type="checkbox" className="mt-1.5 size-4 accent-[var(--primary)]" checked={selected.has(s.id)} onChange={() => toggle(s.id)} aria-label={`เลือก ${fullName(s)}`} />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onOpen(s)}>
                <span className="block truncate text-sm font-medium">{fullName(s)}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {positionLine(s) || '—'}
                  {s.learningAreaId && ` · ${areaName.get(s.learningAreaId)}`}
                </span>
                {mine.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {mine.map((a) => (
                      <Badge key={a.id} variant={a.isPrimary ? 'secondary' : 'outline'} className="font-normal">
                        {unitName.get(a.orgUnitId)}{a.roleInUnit ? ` · ${a.roleInUnit}` : ''}
                      </Badge>
                    ))}
                  </span>
                )}
              </button>
              {s.workStatus !== 'active' && <Badge variant="warning">{workStatusLabel(s.workStatus)}</Badge>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
