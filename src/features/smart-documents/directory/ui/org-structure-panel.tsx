import { ArrowDown, ArrowUp, Check, CornerDownRight, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { orderedUnits, type DirectoryStore } from '../directory-store'
import type { LearningArea, OrgUnit, StaffAssignment } from '../types'

/** ฝ่ายงาน (hierarchical) + กลุ่มสาระการเรียนรู้: add, rename, reorder, delete. */
export function OrgStructurePanel({
  store,
  schoolId,
  canEdit,
  units,
  areas,
  assignments,
  onChanged,
  onError,
}: {
  store: DirectoryStore
  schoolId: string
  canEdit: boolean
  units: OrgUnit[]
  areas: LearningArea[]
  assignments: StaffAssignment[]
  onChanged: () => void
  onError: (message: string) => void
}) {
  const [editing, setEditing] = useState<{ id: string | null; parentId: string | null; name: string } | null>(null)
  const [newArea, setNewArea] = useState('')
  const run = (p: Promise<unknown>) => p.then(onChanged, (err: Error) => onError(err.message))
  const count = (unitId: string) => new Set(assignments.filter((a) => a.orgUnitId === unitId).map((a) => a.staffId)).size

  function move(unit: OrgUnit, dir: -1 | 1) {
    const siblings = units.filter((u) => u.parentId === unit.parentId).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'th'))
    const i = siblings.findIndex((u) => u.id === unit.id)
    const other = siblings[i + dir]
    if (!other) return
    // renumber the siblings so equal sort orders cannot block the swap
    const order = [...siblings]
    order.splice(i, 1)
    order.splice(i + dir, 0, unit)
    void run(Promise.all(order.map((u, idx) => (u.sortOrder !== (idx + 1) * 10 ? store.saveOrgUnit(schoolId, { ...u, sortOrder: (idx + 1) * 10 }) : null))))
  }

  function save() {
    if (!editing || !editing.name.trim()) return
    const existing = editing.id ? units.find((u) => u.id === editing.id) : undefined
    const siblings = units.filter((u) => u.parentId === editing.parentId)
    void run(
      store.saveOrgUnit(schoolId, existing ? { ...existing, name: editing.name } : { parentId: editing.parentId, name: editing.name, sortOrder: (siblings.length + 1) * 10 }),
    ).then(() => setEditing(null))
  }

  const editor = (
    <div className="flex items-center gap-2">
      <Input autoFocus value={editing?.name ?? ''} onChange={(e) => setEditing((s) => (s ? { ...s, name: e.target.value } : s))}
        onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(null) }} placeholder="ชื่อฝ่ายงาน" aria-label="ชื่อฝ่ายงาน" />
      <Button type="button" size="icon" aria-label="บันทึก" onClick={save}><Check /></Button>
      <Button type="button" size="icon" variant="ghost" aria-label="ยกเลิก" onClick={() => setEditing(null)}><X /></Button>
    </div>
  )

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section aria-label="ฝ่ายงาน" className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">ฝ่ายงาน</h3>
          {canEdit && <Button type="button" size="sm" variant="outline" onClick={() => setEditing({ id: null, parentId: null, name: '' })}><Plus />ฝ่ายงานหลัก</Button>}
        </div>
        {editing && editing.id === null && editing.parentId === null && editor}
        <ul className="space-y-1" data-testid="org-tree">
          {orderedUnits(units).map(({ unit, depth }) => (
            <li key={unit.id} style={{ paddingLeft: depth * 20 }}>
              {editing?.id === unit.id ? (
                editor
              ) : (
                <div className="group flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
                  {depth > 0 && <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate text-sm">{unit.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{count(unit.id)} คน</span>
                  {canEdit && (
                    <span className="flex items-center">
                      <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={`เลื่อน ${unit.name} ขึ้น`} onClick={() => move(unit, -1)}><ArrowUp /></Button>
                      <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={`เลื่อน ${unit.name} ลง`} onClick={() => move(unit, 1)}><ArrowDown /></Button>
                      <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={`เพิ่มฝ่ายย่อยใน ${unit.name}`} onClick={() => setEditing({ id: null, parentId: unit.id, name: '' })}><Plus /></Button>
                      <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={`แก้ชื่อ ${unit.name}`} onClick={() => setEditing({ id: unit.id, parentId: unit.parentId, name: unit.name })}><Pencil /></Button>
                      <Button type="button" size="icon" variant="ghost" className="size-7 text-destructive" aria-label={`ลบ ${unit.name}`}
                        onClick={() => window.confirm(`ลบ "${unit.name}"? บุคลากรจะถูกนำออกจากฝ่ายนี้ (ข้อมูลบุคลากรไม่ถูกลบ)`) && void run(store.deleteOrgUnit(unit.id))}>
                        <Trash2 />
                      </Button>
                    </span>
                  )}
                </div>
              )}
              {editing && editing.id === null && editing.parentId === unit.id && <div className="mt-1 pl-5">{editor}</div>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="กลุ่มสาระการเรียนรู้" className="space-y-2">
        <h3 className="text-sm font-semibold">กลุ่มสาระการเรียนรู้</h3>
        <ul className="space-y-1">
          {areas.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm">
              <span className="truncate">{a.name}</span>
              {canEdit && (
                <Button type="button" size="icon" variant="ghost" className="size-7 text-destructive" aria-label={`ลบ ${a.name}`}
                  onClick={() => window.confirm(`ลบกลุ่มสาระ "${a.name}"?`) && void run(store.deleteLearningArea(a.id))}>
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="flex gap-2">
            <Input value={newArea} onChange={(e) => setNewArea(e.target.value)} placeholder="เพิ่มกลุ่มสาระ" aria-label="ชื่อกลุ่มสาระใหม่" />
            <Button type="button" variant="outline" disabled={!newArea.trim()}
              onClick={() => void run(store.saveLearningArea(schoolId, { name: newArea, sortOrder: (areas.length + 1) * 10 })).then(() => setNewArea(''))}>
              <Plus />เพิ่ม
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
