import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2, UserPlus, Users } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { activityGroupIndex, FIELD_LABELS, readActivity, type ActivityDocxMap, type ActivityMember, type FieldKey } from '../school-templates/activity-docx.ts'

/**
 * The form of an activity-order school template (002 …): the order's own fields, each committee
 * (its name, people and duties), the schedule and the notes. Every change is one document command;
 * duty numbers follow the order of the list.
 */

const YELLOW = 'bg-[#fff7c9] dark:bg-amber-950/40'

/** a list of paragraphs edited as text: change, add, remove, move */
function TextList({ label, items, path, disabled, onCommand, numbered, testId }: {
  label: string; items: string[]; path: (string | number)[]; disabled: boolean; numbered?: boolean; testId: string
  onCommand: (command: DocumentCommand, success?: string) => void
}) {
  return (
    <div className="space-y-1.5" data-testid={testId}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      {items.map((text, i) => (
        <div key={`${i}:${text}`} className="flex items-start gap-1.5">
          {numbered && <span className="mt-2 w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>}
          <Textarea defaultValue={text} disabled={disabled} rows={Math.min(5, Math.max(1, text.split('\n').length))} className={`min-h-9 text-sm ${YELLOW}`} aria-label={`${label} ${i + 1}`}
            onBlur={(e) => e.target.value !== text && onCommand({ type: 'set_field', path: [...path, i], value: e.target.value })} />
          <span className="flex shrink-0 flex-col gap-1">
            <Button type="button" size="icon" variant="outline" className="size-6" aria-label="เลื่อนขึ้น" disabled={disabled || i === 0} onClick={() => onCommand({ type: 'move_block_item', path, from: i, to: i - 1 })}><ArrowUp /></Button>
            <Button type="button" size="icon" variant="outline" className="size-6" aria-label="ลบ" disabled={disabled} onClick={() => onCommand({ type: 'remove_block_item', path, index: i })}><Trash2 /></Button>
          </span>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" className="h-7" disabled={disabled} onClick={() => onCommand({ type: 'add_block_item', path, item: '' })}><Plus />เพิ่ม{label}</Button>
    </div>
  )
}

export function ActivityDocxForm({ map, data, disabled, onCommand, onPickStaff }: {
  map: ActivityDocxMap
  data: JsonObject
  disabled: boolean
  onCommand: (command: DocumentCommand, success?: string) => void
  onPickStaff?: (add: (people: { name: string; position: string; staffId: string }[]) => void) => void
}) {
  const d = readActivity(data, map)
  const [selected, setSelected] = useState(0)
  const g = Math.min(selected, map.groups.length - 1)
  const group = map.groups[g]
  const current = d.groups[g]
  const at = activityGroupIndex(data, group.table)
  const members = current?.members ?? []
  const path = ['groups', at, 'members'] as (string | number)[]
  const set = (i: number, key: keyof ActivityMember, value: string) => onCommand({ type: 'set_field', path: [...path, i, key], value })
  const add = (people: { name: string; position: string; staffId?: string }[]) => {
    if (at < 0 || !people.length) return
    const items = people.map((p) => ({ name: p.name, position: p.position, role: 'กรรมการ', ...(p.staffId ? { staffId: p.staffId } : {}) }))
    onCommand(items.length === 1 ? { type: 'add_block_item', path, item: items[0] } : { type: 'batch', commands: items.map((item) => ({ type: 'add_block_item', path, item }) as DocumentCommand) }, `เพิ่ม ${items.length} คนใน “${current?.name || group.label}” แล้ว`)
  }
  const fields = (Object.keys(FIELD_LABELS) as FieldKey[]).filter((k) => map.fields[k] !== undefined)

  return (
    <div className="space-y-5 text-sm" data-testid="activity-docx-form">
      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">สีเหลือง = ส่วนที่แก้ไขได้ (แสดงเฉพาะในระบบ ไม่ปรากฏในไฟล์ Word/PDF) · ข้อความส่วนอื่นคงตามไฟล์ต้นฉบับ · วันที่และสถานที่เปลี่ยนทุกจุดที่ต้นฉบับใช้ข้อความเดียวกัน</p>

      <section aria-label="ข้อมูลคำสั่ง" className="grid gap-2 sm:grid-cols-2">
        {fields.map((k) => (
          <label key={k} className={`grid gap-1 text-xs ${k === 'venue' || k === 'activityDate' ? 'sm:col-span-2' : ''}`}>{FIELD_LABELS[k]}
            <Input key={`${k}:${d.fields[k]}`} defaultValue={d.fields[k]} disabled={disabled} className={YELLOW} data-testid={`field-${k}`}
              onBlur={(e) => e.target.value !== d.fields[k] && onCommand({ type: 'set_field', path: ['fields', k], value: e.target.value })} />
          </label>
        ))}
      </section>

      <section aria-label="คณะกรรมการ" className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Users className="size-4" />คณะกรรมการ {map.groups.length} ฝ่าย</h3>
        <NativeSelect aria-label="เลือกฝ่าย" value={String(g)} onChange={(e) => setSelected(Number(e.target.value))} data-testid="group-select">
          {map.groups.map((x, xi) => <option key={x.table} value={xi}>{x.label.split(' · ').pop()} ({d.groups[xi]?.members.length ?? 0} คน)</option>)}
        </NativeSelect>
        {group.heading && (
          <label className="grid gap-1 text-xs">ชื่อฝ่าย
            <Input key={`name:${group.table}:${current?.name}`} defaultValue={current?.name} disabled={disabled} className={YELLOW} data-testid="group-name"
              onBlur={(e) => at >= 0 && e.target.value !== current?.name && onCommand({ type: 'set_field', path: ['groups', at, 'name'], value: e.target.value })} />
          </label>
        )}
        <ul className="space-y-2" data-testid="member-list">
          {members.length === 0 && <li className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">ยังไม่มีรายชื่อในฝ่ายนี้ — ตารางของฝ่ายนี้จะไม่แสดงในเอกสารจนกว่าจะเพิ่มรายชื่อ</li>}
          {members.map((m, i) => (
            <li key={`${group.table}:${i}:${m.name}`} className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-2.5" data-testid="member">
              <p className="flex items-center gap-2 text-xs font-semibold"><span className="tabular-nums">{i + 1}.</span><span className="truncate">{m.name || '(ยังไม่ระบุชื่อ)'}</span>{m.staffId && <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-normal text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">จากทะเบียน</span>}</p>
              <Input aria-label="ชื่อ - สกุล" defaultValue={m.name} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value.trim() !== m.name && set(i, 'name', e.target.value.trim())} />
              <div className="grid gap-1.5 sm:grid-cols-2">
                <Input aria-label="ตำแหน่ง" defaultValue={m.position} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value !== m.position && set(i, 'position', e.target.value)} />
                <Input aria-label="หน้าที่" defaultValue={m.role} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value !== m.role && set(i, 'role', e.target.value)} />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="icon" variant="outline" className="size-7" aria-label="เลื่อนขึ้น" disabled={disabled || i === 0} onClick={() => onCommand({ type: 'move_block_item', path, from: i, to: i - 1 })}><ArrowUp /></Button>
                <Button type="button" size="icon" variant="outline" className="size-7" aria-label="เลื่อนลง" disabled={disabled || i === members.length - 1} onClick={() => onCommand({ type: 'move_block_item', path, from: i, to: i + 1 })}><ArrowDown /></Button>
                <Button type="button" size="sm" variant="outline" className="h-7" disabled={disabled} onClick={() => onCommand({ type: 'remove_block_item', path, index: i }, `นำ ${m.name} ออกแล้ว`)}><Trash2 />ลบ</Button>
                <NativeSelect aria-label="ย้ายไปฝ่าย" value="" disabled={disabled} className="h-7 min-w-0 flex-1 text-xs"
                  onChange={(e) => {
                    const to = Number(e.target.value)
                    const target = activityGroupIndex(data, map.groups[to].table)
                    if (target >= 0) onCommand({ type: 'transfer_block_item', from: { path, index: i }, to: { path: ['groups', target, 'members'] } }, `ย้าย ${m.name} ไป “${d.groups[to]?.name || map.groups[to].label}” แล้ว`)
                  }}>
                  <option value="">ย้ายไปฝ่าย…</option>
                  {map.groups.map((x, xi) => xi !== g && <option key={x.table} value={xi}>{d.groups[xi]?.name || x.label}</option>)}
                </NativeSelect>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {onPickStaff && <Button type="button" size="sm" disabled={disabled} onClick={() => onPickStaff((people) => add(people))}><UserPlus />เพิ่มจากทะเบียนบุคลากร</Button>}
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => add([{ name: '', position: '' }])} data-testid="add-blank-member">+ เพิ่มรายชื่อ (พิมพ์เอง)</Button>
        </div>
        {group.dutiesHead && at >= 0 && <TextList label="หน้าที่" items={current?.duties ?? []} path={['groups', at, 'duties']} disabled={disabled} onCommand={onCommand} numbered testId="duty-list" />}
      </section>

      {map.schedule.length > 0 && <TextList label="กำหนดการ" items={d.schedule} path={['schedule']} disabled={disabled} onCommand={onCommand} testId="schedule-list" />}
      {map.notes.length > 0 && <TextList label="หมายเหตุ" items={d.notes} path={['notes']} disabled={disabled} onCommand={onCommand} testId="note-list" />}
    </div>
  )
}
