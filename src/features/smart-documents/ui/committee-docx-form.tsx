import { useState } from 'react'
import { ArrowDown, ArrowUp, Trash2, UserPlus, Users } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { groupIndex, memberNumber, readData, type CommitteeDocxMap, type CommitteeMember } from '../school-templates/committee-docx.ts'

/**
 * The form of a committee-order school template (001 …). Only the yellow parts of the page are
 * here: each order's number and date, and the people of every committee. Every change is one
 * document command, so the page, the history, undo and the Word export all follow it. Numbers are
 * not typed: they follow the order of the list.
 */

const YELLOW = 'bg-[#fff7c9] dark:bg-amber-950/40'

export function CommitteeDocxForm({ map, data, disabled, onCommand, onPickStaff }: {
  map: CommitteeDocxMap
  data: JsonObject
  disabled: boolean
  onCommand: (command: DocumentCommand, success?: string) => void
  /** opens the staff directory; the people picked are added to the group */
  onPickStaff?: (add: (people: { name: string; position: string; staffId: string }[]) => void) => void
}) {
  const { orders, groups } = readData(data, map)
  const [selected, setSelected] = useState(0)
  const g = Math.min(selected, map.groups.length - 1)
  const group = map.groups[g]
  const members = groups[g]?.members ?? []
  const at = groupIndex(data, group.table)
  const path = ['groups', at, 'members'] as (string | number)[]
  const set = (i: number, key: keyof CommitteeMember, value: string) => onCommand({ type: 'set_field', path: [...path, i, key], value })

  const add = (people: { name: string; position: string; staffId?: string }[]) => {
    if (at < 0 || !people.length) return
    onCommand(
      people.length === 1
        ? { type: 'add_block_item', path, item: { name: people[0].name, position: people[0].position, role: 'กรรมการ', ...(people[0].staffId ? { staffId: people[0].staffId } : {}) } }
        : { type: 'batch', commands: people.map((p) => ({ type: 'add_block_item', path, item: { name: p.name, position: p.position, role: 'กรรมการ', ...(p.staffId ? { staffId: p.staffId } : {}) } }) as DocumentCommand) },
      `เพิ่ม ${people.length} คนใน “${group.label}” แล้ว — เลขลำดับจัดใหม่อัตโนมัติ`,
    )
  }

  return (
    <div className="space-y-5 text-sm" data-testid="committee-docx-form">
      <p className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">สีเหลือง = ส่วนที่แก้ไขได้ (แสดงเฉพาะในระบบ ไม่ปรากฏในไฟล์ Word/PDF) · ส่วนอื่นคงตามไฟล์ต้นฉบับ · เลขลำดับรายชื่อจัดใหม่อัตโนมัติ</p>

      <section aria-label="เลขที่และวันที่ของคำสั่ง" className="space-y-3">
        {map.orders.map((o, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-border p-3" data-testid="order-fields">
            <p className="text-xs font-semibold text-muted-foreground">คำสั่งฉบับที่ {i + 1} — {o.subject}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {o.number && (
                <label className="grid gap-1 text-xs">เลขที่คำสั่ง (ข้อความหลัง “ที่”)
                  <Input key={`n${i}:${orders[i].number}`} defaultValue={orders[i].number} disabled={disabled} className={YELLOW} data-testid={`order-${i}-number`}
                    onBlur={(e) => e.target.value !== orders[i].number && onCommand({ type: 'set_field', path: ['orders', i, 'number'], value: e.target.value })} />
                </label>
              )}
              {o.date && (
                <label className="grid gap-1 text-xs">วันที่สั่ง (วัน เดือน พ.ศ.)
                  <Input key={`d${i}:${orders[i].date}`} defaultValue={orders[i].date} disabled={disabled} className={YELLOW} data-testid={`order-${i}-date`}
                    onBlur={(e) => e.target.value !== orders[i].date && onCommand({ type: 'set_field', path: ['orders', i, 'date'], value: e.target.value })} />
                </label>
              )}
            </div>
          </div>
        ))}
      </section>

      <section aria-label="คณะกรรมการ" className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold"><Users className="size-4" />คณะกรรมการ / กลุ่มงาน</h3>
        <NativeSelect aria-label="เลือกกลุ่ม" value={String(g)} onChange={(e) => setSelected(Number(e.target.value))} data-testid="group-select">
          {map.orders.map((o, oi) => (
            <optgroup key={oi} label={`ฉบับที่ ${oi + 1} — ${o.subject}`}>
              {map.groups.map((x, xi) => x.order === oi && <option key={x.table} value={xi}>{x.label} ({groups[xi]?.members.length ?? 0} คน)</option>)}
            </optgroup>
          ))}
        </NativeSelect>

        <ul className="space-y-2" data-testid="member-list">
          {members.length === 0 && <li className="rounded-lg border border-dashed border-border p-3 text-center text-xs text-muted-foreground">ยังไม่มีรายชื่อในกลุ่มนี้ — ตารางของกลุ่มนี้จะไม่แสดงในเอกสารจนกว่าจะเพิ่มรายชื่อ</li>}
          {members.map((m, i) => (
            <li key={`${group.table}:${i}:${m.name}`} className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-2.5" data-testid="member">
              <p className="flex items-center gap-2 text-xs font-semibold"><span className="tabular-nums">{memberNumber(group, i)}</span><span className="truncate">{m.name || '(ยังไม่ระบุชื่อ)'}</span>{m.staffId && <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-normal text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">จากทะเบียน</span>}</p>
              <Input aria-label="ชื่อ - สกุล" defaultValue={m.name} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value.trim() !== m.name && set(i, 'name', e.target.value.trim())} />
              <div className="grid gap-1.5 sm:grid-cols-2">
                <Input aria-label="ตำแหน่ง" defaultValue={m.position} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value !== m.position && set(i, 'position', e.target.value)} />
                <Input aria-label="หน้าที่" defaultValue={m.role} disabled={disabled} className={YELLOW} onBlur={(e) => e.target.value !== m.role && set(i, 'role', e.target.value)} />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button type="button" size="icon" variant="outline" className="size-7" aria-label="เลื่อนขึ้น" disabled={disabled || i === 0} onClick={() => onCommand({ type: 'move_block_item', path, from: i, to: i - 1 })}><ArrowUp /></Button>
                <Button type="button" size="icon" variant="outline" className="size-7" aria-label="เลื่อนลง" disabled={disabled || i === members.length - 1} onClick={() => onCommand({ type: 'move_block_item', path, from: i, to: i + 1 })}><ArrowDown /></Button>
                <Button type="button" size="sm" variant="outline" className="h-7" disabled={disabled} onClick={() => onCommand({ type: 'remove_block_item', path, index: i }, `นำ ${m.name} ออกจาก “${group.label}” แล้ว`)}><Trash2 />ลบ</Button>
                <NativeSelect aria-label="ย้ายไปกลุ่ม" value="" disabled={disabled} className="h-7 min-w-0 flex-1 text-xs"
                  onChange={(e) => {
                    const to = Number(e.target.value)
                    const target = groupIndex(data, map.groups[to].table)
                    if (target >= 0) onCommand({ type: 'transfer_block_item', from: { path, index: i }, to: { path: ['groups', target, 'members'] } }, `ย้าย ${m.name} ไป “${map.groups[to].label}” แล้ว`)
                  }}>
                  <option value="">ย้ายไปกลุ่ม…</option>
                  {map.groups.map((x, xi) => xi !== g && <option key={x.table} value={xi}>ฉบับที่ {x.order + 1} · {x.label}</option>)}
                </NativeSelect>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap gap-2">
          {onPickStaff && <Button type="button" size="sm" disabled={disabled} onClick={() => onPickStaff((people) => add(people))}><UserPlus />เพิ่มจากทะเบียนบุคลากร</Button>}
          <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => add([{ name: '', position: '' }])} data-testid="add-blank-member">+ เพิ่มรายชื่อ (พิมพ์เอง)</Button>
        </div>
      </section>
    </div>
  )
}
