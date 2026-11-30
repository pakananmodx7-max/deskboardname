import { ArrowDown, ArrowUp, ArrowUpDown, BookCopy, ChevronDown, GripVertical, History, ListPlus, Plus, RefreshCw, Search, Trash2, UserPlus, Users, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import {
  addDutyCommand, addPeopleCommand, addUnitCommand, autoRolesCommand, builderFindings, committeeUnits, copyMemberCommand, directoryIndex, loadOf, moveMemberCommand,
  memberItemSchema, moveUnitCommand, personKey, recordSummary, refreshPositions, removeDutyCommand, removeUnitCommand, renameUnitCommand, replaceDutiesCommand,
  setDutyCommand, setRoleCommand, SORT_MODES, sortMembersCommand, staffLoad, unitTitle, type CommitteeUnit, type PositionChange, type SortMode,
} from '../committee/model.ts'
import { dutySuggestions, orderSummary, previousOrders, reusePlan, unitNameSuggestions, type OrderDocument, type ReusePlan } from '../committee/reuse.ts'
import type { DataSourceRecord, DataSourceRegistry, DocumentCommand, FieldSchema, JsonObject } from '../core/index.ts'
import { personPositionLine } from '../layouts/helpers.ts'
import { COMMITTEE_ROLES } from '../templates/shared.ts'

/**
 * Smart Committee Builder (Phase 5A). Staff on one side, the divisions of
 * the order on the other. Every action is ALSO possible without dragging —
 * tick people and press "เพิ่ม", or use "ย้ายไป…" on a row — so a phone or a
 * keyboard does everything a mouse does.
 *
 * The builder never writes data itself: each action is a function of the
 * LATEST document data that returns a Document Command, handed to the
 * workspace, which saves it as a revision (undo, history, export as usual).
 */

export type BuildCommand = (data: JsonObject) => DocumentCommand | null

export interface CommitteeBuilderProps {
  data: JsonObject
  schema: FieldSchema
  disabled: boolean
  /** the order's date: positions and คศ. are taken as of this day */
  asOf: string
  registry: DataSourceRegistry | null
  /** the user's other documents, for duties and structures of earlier orders */
  documents: OrderDocument[]
  documentId: string
  onCommand: (build: BuildCommand, success?: string) => void
  onNotice: (message: string) => void
}

const STAFF_DRAG = 'application/x-classn-staff'
const MEMBER_DRAG = 'application/x-classn-member'

const unitOf = (data: JsonObject, key: string) => committeeUnits(data).find((u) => u.key === key) ?? null

export function CommitteeBuilder({ data, schema, disabled, asOf, registry, documents, documentId, onCommand, onNotice }: CommitteeBuilderProps) {
  const item = memberItemSchema(schema)
  const units = committeeUnits(data)
  const load = useMemo(() => staffLoad(data), [data])
  const findings = useMemo(() => builderFindings(data), [data])
  const [staffOpen, setStaffOpen] = useState(true)
  const [reuseOpen, setReuseOpen] = useState(false)
  const [report, setReport] = useState<{ kind: 'reuse' | 'refresh'; title: string; plan: Pick<ReusePlan, 'changes' | 'missing'>; command: DocumentCommand | null; confirm: string } | null>(null)
  /** the people being dragged from the staff panel (a drop reads them; the drag data itself carries only ids) */
  const dragged = useRef<DataSourceRecord[]>([])
  const [newUnit, setNewUnit] = useState('')
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  if (!item) return <p className="text-sm text-muted-foreground">แม่แบบนี้ไม่มีรายชื่อคณะกรรมการในรูปแบบที่ตัวจัดคณะกรรมการรองรับ — ใช้แบบฟอร์มแทน</p>

  const placePeople = (key: string, records: DataSourceRecord[], at?: number) => {
    if (!records.length) return
    onCommand((latest) => {
      const unit = unitOf(latest, key)
      if (!unit) return null
      const { command, added, skipped } = addPeopleCommand(unit, item, records, asOf, at)
      if (skipped.length) onNotice(`${skipped.join(', ')} อยู่ใน "${unitTitle(unit)}" แล้ว — ไม่เพิ่มซ้ำ`)
      return added.length ? command : null
    }, records.length > 1 ? `เพิ่ม ${records.length} คนแล้ว` : undefined)
  }

  const moveMember = (fromKey: string, index: number, toKey: string, at?: number, copy = false) =>
    onCommand((latest) => {
      const from = unitOf(latest, fromKey)
      const to = unitOf(latest, toKey)
      if (!from || !to) return null
      const command = copy ? copyMemberCommand(from, index, to) : moveMemberCommand(from, index, to, at)
      if (!command && from.key !== to.key) onNotice(`ผู้นี้อยู่ใน "${unitTitle(to)}" แล้ว`)
      return command
    })

  const unitAction = (key: string, build: (unit: CommitteeUnit) => DocumentCommand | null, success?: string) =>
    onCommand((latest) => {
      const unit = unitOf(latest, key)
      return unit ? build(unit) : null
    }, success)

  /** the whole directory as of the order's date — people who left included, so they can be reported */
  const directory = async () => directoryIndex((await registry?.get('staff')?.search({ filters: { asOf, status: 'all' }, limit: 2000 })) ?? [])

  const refresh = async () => {
    if (!registry?.get('staff')) return onNotice('ยังไม่ได้เชื่อมทะเบียนบุคลากร')
    if (!units.some((u) => u.members.length)) return onNotice('ยังไม่มีรายชื่อในคำสั่งนี้')
    const plan = refreshPositions(data, item, await directory(), asOf)
    setReport({ kind: 'refresh', title: `ตำแหน่งและ คศ. ณ วันที่ ${asOf}`, plan, command: plan.command, confirm: 'ปรับตามทะเบียน' })
  }

  const suggestions = unitNameSuggestions(documents, documentId, data)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="committee-builder">
      {/* ── tools ── */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2">
        <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(e) => {
          e.preventDefault()
          const name = newUnit.trim()
          if (!name) return
          onCommand(() => addUnitCommand(null, name), `เพิ่ม "${name}" แล้ว`)
          setNewUnit('')
        }}>
          <Input aria-label="ชื่อฝ่ายใหม่" placeholder="ชื่อฝ่ายใหม่ เช่น ฝ่ายสถานที่" list="committee-unit-names" value={newUnit} disabled={disabled} onChange={(e) => setNewUnit(e.target.value)} className="h-8 min-w-[10rem] flex-1 text-sm" />
          <datalist id="committee-unit-names">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
          <Button type="submit" size="sm" variant="outline" disabled={disabled || !newUnit.trim()}><Plus />เพิ่มฝ่าย</Button>
        </form>
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setReuseOpen(true)} data-testid="reuse-order"><History />นำคำสั่งเดิมมาใช้</Button>
        <Button type="button" size="sm" variant="outline" disabled={disabled || !registry} onClick={() => void refresh()} data-testid="refresh-positions"><RefreshCw />ปรับตำแหน่งตามทะเบียน</Button>
      </div>

      {/* on a desktop each column scrolls on its own, so the staff list stays in view while the divisions scroll */}
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(16rem,20rem)_1fr] lg:grid-rows-1">
        {/* ── staff ── */}
        <section aria-label="บุคลากร" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card">
          <button type="button" className="flex items-center gap-2 px-3 py-2 text-left text-sm font-semibold lg:pointer-events-none" onClick={() => setStaffOpen((v) => !v)} aria-expanded={staffOpen}>
            <Users className="size-4 text-primary" />บุคลากร
            <ChevronDown className={cn('ml-auto size-4 transition-transform lg:hidden', staffOpen && 'rotate-180')} />
          </button>
          <div className={cn('min-h-0 flex-1 flex-col', staffOpen ? 'flex' : 'hidden lg:flex')}>
            <StaffPanel registry={registry} asOf={asOf} load={load} units={units} disabled={disabled} onPlace={placePeople} onDragRecords={(records) => { dragged.current = records }} />
          </div>
        </section>

        {/* ── divisions ── */}
        <section aria-label="ฝ่ายในคำสั่ง" className="min-h-0 space-y-3 overflow-y-auto pr-1" data-testid="committee-units">
          {units.length === 0 && <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">ยังไม่มีฝ่าย — เพิ่มฝ่ายด้านบน หรือนำคำสั่งเดิมมาใช้</p>}
          {units.map((unit) => (
            <UnitCard
              key={unit.key} unit={unit} units={units} load={load} disabled={disabled} highlighted={dropTarget === unit.key}
              findings={findings.filter((f) => f.unit === unitTitle(unit)).map((f) => f.message)}
              dutyOffers={() => dutySuggestions(documents, documentId, unit.name)}
              onDragState={(over) => setDropTarget(over ? unit.key : null)}
              onDropStaff={(at) => placePeople(unit.key, dragged.current, at)}
              onDropMember={(fromKey, index, at, copy) => moveMember(fromKey, index, unit.key, at, copy)}
              onMove={(fromIndex, toKey, copy) => moveMember(unit.key, fromIndex, toKey, undefined, copy)}
              onAction={(build, success) => unitAction(unit.key, build, success)}
            />
          ))}
          {findings.length === 0 && units.length > 0 && <p className="text-center text-xs text-emerald-700 dark:text-emerald-400" data-testid="committee-ok">ทุกฝ่ายมีประธาน รายชื่อ และหน้าที่ครบ</p>}
        </section>
      </div>

      {reuseOpen && (
        <ReuseDialog
          documents={documents} documentId={documentId}
          onClose={() => setReuseOpen(false)}
          onChoose={async (source, mode) => {
            const plan = reusePlan(data, schema, source.data, mode, item, mode === 'with-people' ? await directory() : directoryIndex([]), asOf)
            setReuseOpen(false)
            setReport({
              kind: 'reuse', title: `นำ "${source.title}" มาใช้`, plan, command: plan.command,
              confirm: `แทนที่คณะกรรมการปัจจุบัน (${plan.units} ฝ่าย · ${plan.people} รายชื่อ)`,
            })
          }}
        />
      )}
      {report && (
        <ChangeReportDialog
          title={report.title} changes={report.plan.changes} missing={report.plan.missing} confirm={report.command ? report.confirm : null}
          note={units.length && report.kind === 'reuse' ? `คณะกรรมการที่มีอยู่ ${units.length} ฝ่ายจะถูกแทนที่ — ย้อนกลับได้ด้วยปุ่มเลิกทำ` : null}
          onClose={() => setReport(null)}
          onConfirm={() => {
            const command = report.command
            setReport(null)
            if (command) onCommand(() => command, report.kind === 'reuse' ? 'นำคำสั่งเดิมมาใช้แล้ว' : 'ปรับตำแหน่งตามทะเบียนแล้ว')
          }}
        />
      )}
    </div>
  )
}

// ── staff panel ──────────────────────────────────────────────────────

function StaffPanel({ registry, asOf, load, units, disabled, onPlace, onDragRecords }: {
  registry: DataSourceRegistry | null; asOf: string; load: ReturnType<typeof staffLoad>; units: CommitteeUnit[]; disabled: boolean
  onPlace: (unitKey: string, records: DataSourceRecord[]) => void
  onDragRecords: (records: DataSourceRecord[]) => void
}) {
  const [records, setRecords] = useState<DataSourceRecord[]>([])
  const [orgUnits, setOrgUnits] = useState<DataSourceRecord[]>([])
  const [areas, setAreas] = useState<DataSourceRecord[]>([])
  const [text, setText] = useState('')
  const [orgUnit, setOrgUnit] = useState('')
  const [area, setArea] = useState('')
  const [onlyFree, setOnlyFree] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [target, setTarget] = useState('')
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading')

  useEffect(() => {
    const staff = registry?.get('staff')
    if (!staff) return
    let active = true
    Promise.all([
      staff.search({ filters: { ...(orgUnit ? { orgUnitId: orgUnit } : {}), ...(area ? { learningAreaId: area } : {}), asOf }, limit: 500 }),
      registry?.get('org_units')?.search({}) ?? Promise.resolve([]),
      registry?.get('learning_areas')?.search({}) ?? Promise.resolve([]),
    ]).then(([s, u, a]) => {
      if (!active) return
      setRecords(s)
      setOrgUnits(u)
      setAreas(a)
      setState('ready')
    }, () => active && setState('none'))
    return () => {
      active = false
    }
  }, [registry, orgUnit, area, asOf])

  const shown = useMemo(() => {
    const q = text.trim().toLowerCase()
    return records
      .filter((r) => !q || `${r.label} ${String(r.value.position ?? '')}`.toLowerCase().includes(q))
      .filter((r) => !onlyFree || !loadOf(load, r))
  }, [records, text, onlyFree, load])
  const targetKey = target || units[0]?.key || ''
  const picked = records.filter((r) => selected.includes(r.id))

  if (state === 'none' || !registry?.get('staff')) return <p className="p-3 text-xs text-muted-foreground">ยังไม่ได้เชื่อมทะเบียนบุคลากร — เพิ่มรายชื่อได้จากแบบฟอร์ม</p>

  const dragStart = (event: DragEvent, record: DataSourceRecord) => {
    // dragging a ticked person drags everyone ticked
    const ids = selected.includes(record.id) ? selected : [record.id]
    event.dataTransfer.setData(STAFF_DRAG, JSON.stringify(ids))
    event.dataTransfer.effectAllowed = 'copy'
    onDragRecords(records.filter((r) => ids.includes(r.id)))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3" data-testid="staff-panel">
      <label className="relative block">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="ค้นหาบุคลากร" placeholder="ค้นหาชื่อหรือตำแหน่ง" value={text} onChange={(e) => setText(e.target.value)} className="h-8 pl-8 text-sm" />
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        <NativeSelect aria-label="กรองตามฝ่ายงาน" className="h-8 text-xs" value={orgUnit} onChange={(e) => setOrgUnit(e.target.value)}>
          <option value="">ทุกฝ่ายงาน</option>
          {orgUnits.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="กรองตามกลุ่มสาระ" className="h-8 text-xs" value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">ทุกกลุ่มสาระ</option>
          {areas.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </NativeSelect>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />แสดงเฉพาะผู้ที่ยังไม่มีฝ่าย
      </label>
      <ul className="min-h-[8rem] flex-1 space-y-1 overflow-y-auto" aria-label="รายชื่อบุคลากร">
        {state === 'loading' && <li className="p-2 text-xs text-muted-foreground">กำลังโหลด…</li>}
        {shown.map((record) => {
          const where = loadOf(load, record)?.units ?? []
          return (
            <li key={record.id} draggable={!disabled} onDragStart={(e) => dragStart(e, record)}
              className="group flex cursor-grab items-start gap-2 rounded-lg border border-transparent px-1.5 py-1 hover:border-border hover:bg-muted/50 active:cursor-grabbing" data-testid="staff-row">
              <input type="checkbox" className="mt-1" aria-label={`เลือก ${record.label}`} checked={selected.includes(record.id)} disabled={disabled}
                onChange={() => setSelected((s) => (s.includes(record.id) ? s.filter((x) => x !== record.id) : [...s, record.id]))} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{record.label}</span>
                <span className="block truncate text-[11px] text-muted-foreground">{recordSummary(record, asOf) || 'ไม่มีข้อมูลตำแหน่งในทะเบียน'}</span>
              </span>
              <span title={where.join('\n') || 'ยังไม่มีฝ่ายในคำสั่งนี้'}
                className={cn('mt-0.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums', where.length === 0 ? 'bg-muted text-muted-foreground' : where.length >= 3 ? 'bg-amber-100 text-amber-800' : 'bg-primary/10 text-primary')}>
                {where.length === 0 ? 'ว่าง' : `${where.length} ฝ่าย`}
              </span>
              <GripVertical className="mt-1 hidden size-3.5 shrink-0 text-muted-foreground lg:block" aria-hidden />
            </li>
          )
        })}
        {state === 'ready' && shown.length === 0 && <li className="p-2 text-xs text-muted-foreground">ไม่พบบุคลากรตามตัวกรอง</li>}
      </ul>
      {/* the non-drag way: tick, choose the division, add */}
      <div className="space-y-1.5 border-t border-border pt-2">
        <NativeSelect aria-label="เพิ่มไปที่ฝ่าย" className="h-8 w-full text-xs" value={targetKey} disabled={disabled || !units.length} onChange={(e) => setTarget(e.target.value)}>
          {units.map((u) => <option key={u.key} value={u.key}>{u.depth === 2 ? '　' : ''}{unitTitle(u)}</option>)}
        </NativeSelect>
        <Button type="button" size="sm" className="w-full" disabled={disabled || !picked.length || !targetKey} data-testid="place-selected"
          onClick={() => {
            onPlace(targetKey, picked)
            setSelected([])
          }}>
          <UserPlus />{picked.length ? `เพิ่ม ${picked.length} คนไปที่ฝ่ายนี้` : 'เลือกบุคลากรก่อน'}
        </Button>
        <p className="text-[11px] text-muted-foreground">หรือลากชื่อไปวางบนฝ่าย (เดสก์ท็อป) · ตำแหน่งและ คศ. ใช้ข้อมูล ณ วันที่ {asOf}</p>
      </div>
    </div>
  )
}

// ── one division ─────────────────────────────────────────────────────

function UnitCard({ unit, units, load, disabled, highlighted, findings, dutyOffers, onDragState, onDropStaff, onDropMember, onMove, onAction }: {
  unit: CommitteeUnit; units: CommitteeUnit[]; load: ReturnType<typeof staffLoad>; disabled: boolean; highlighted: boolean; findings: string[]
  dutyOffers: () => ReturnType<typeof dutySuggestions>
  onDragState: (over: boolean) => void
  onDropStaff: (at?: number) => void
  onDropMember: (fromKey: string, index: number, at: number | undefined, copy: boolean) => void
  onMove: (index: number, toKey: string, copy: boolean) => void
  onAction: (build: (unit: CommitteeUnit) => DocumentCommand | null, success?: string) => void
}) {
  const [offersOpen, setOffersOpen] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const accepts = (e: DragEvent) => e.dataTransfer.types.includes(STAFF_DRAG) || e.dataTransfer.types.includes(MEMBER_DRAG)
  const drop = (e: DragEvent, at?: number) => {
    e.preventDefault()
    e.stopPropagation()
    onDragState(false)
    const member = e.dataTransfer.getData(MEMBER_DRAG)
    if (member) {
      const { key, index } = JSON.parse(member) as { key: string; index: number }
      return onDropMember(key, index, at, e.altKey || e.ctrlKey)
    }
    if (e.dataTransfer.types.includes(STAFF_DRAG)) onDropStaff(at)
  }
  const others = units.filter((u) => u.key !== unit.key)

  return (
    <article
      aria-label={unitTitle(unit)} data-testid="committee-unit" data-unit={unit.key}
      onDragOver={(e) => { if (!disabled && accepts(e)) { e.preventDefault(); onDragState(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) onDragState(false) }}
      onDrop={(e) => !disabled && drop(e)}
      className={cn('rounded-2xl border bg-card p-3 transition-colors', unit.depth === 2 ? 'ml-4 border-dashed sm:ml-8' : 'border-border', highlighted && 'border-primary bg-primary/5 ring-2 ring-primary/30')}
    >
      <header className="flex flex-wrap items-center gap-1.5">
        <span className="text-sm font-semibold tabular-nums">{unit.label}.</span>
        <Input aria-label={`ชื่อฝ่าย ${unit.label}`} key={unit.name} defaultValue={unit.name} disabled={disabled} placeholder="ชื่อฝ่าย"
          onBlur={(e) => e.target.value.trim() !== unit.name && onAction((u) => renameUnitCommand(u, e.target.value.trim()))}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-8 min-w-[10rem] flex-1 text-sm font-semibold" />
        <IconButton label="เลื่อนฝ่ายขึ้น" disabled={disabled || unit.index === 0} onClick={() => onAction((u) => moveUnitCommand(u, u.index - 1))}><ArrowUp /></IconButton>
        <IconButton label="เลื่อนฝ่ายลง" disabled={disabled || unit.index === unit.siblings - 1} onClick={() => onAction((u) => moveUnitCommand(u, u.index + 1))}><ArrowDown /></IconButton>
        {unit.depth === 1 && <IconButton label="เพิ่มฝ่ายย่อย" disabled={disabled} onClick={() => onAction((u) => addUnitCommand(u, ''), 'เพิ่มฝ่ายย่อยแล้ว — ตั้งชื่อได้ที่ช่องชื่อฝ่าย')}><ListPlus /></IconButton>}
        <IconButton label="ลบฝ่าย" danger disabled={disabled} onClick={() => (unit.members.length || unit.duties.length ? setConfirmRemove(true) : onAction(removeUnitCommand))}><Trash2 /></IconButton>
      </header>

      {findings.length > 0 && (
        <ul className="mt-2 space-y-0.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="unit-findings">
          {findings.map((f) => <li key={f}>• {f.replace(/^"[^"]*"\s*/, '')}</li>)}
        </ul>
      )}

      {/* ── people ── */}
      <div className="mt-2 flex items-center gap-1.5">
        <h4 className="text-xs font-semibold text-muted-foreground">รายชื่อ ({unit.members.length})</h4>
        <span className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled || unit.members.length === 0} onClick={() => onAction(autoRolesCommand, 'จัดบทบาทตามลำดับแล้ว')} title="ประธานคนแรก เลขานุการคนท้าย ตามจำนวนคน"><Wand2 />จัดบทบาท</Button>
          {/* role always first; the mode orders people of the same role — manual order stays possible with ย้ายไป… / drag */}
          <label className="flex items-center gap-1 text-xs text-muted-foreground" title="บทบาทมาก่อนเสมอ (ประธาน → กรรมการ → เลขานุการ) — ระดับ คศ. ไม่อยู่เหนือบทบาท">
            <ArrowUpDown className="size-3.5" />
            <NativeSelect aria-label={`เรียงรายชื่อของ ${unitTitle(unit)}`} className="h-7 w-[8.5rem] px-2 text-xs" disabled={disabled || unit.members.length < 2} value=""
              onChange={(e) => e.target.value && onAction((u) => sortMembersCommand(u, e.target.value as SortMode), 'เรียงรายชื่อแล้ว — ย้อนกลับได้ด้วยเลิกทำ')}>
              <option value="">เรียงรายชื่อ…</option>
              {SORT_MODES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </NativeSelect>
          </label>
        </span>
      </div>
      <ol className="mt-1 space-y-1" data-testid="unit-members">
        {unit.members.map((member, index) => {
          const where = load.get(personKey(member))?.units.length ?? 1
          return (
            <li key={`${String(member.staffId ?? member.name)}-${index}`} draggable={!disabled}
              onDragStart={(e) => {
                e.dataTransfer.setData(MEMBER_DRAG, JSON.stringify({ key: unit.key, index }))
                e.dataTransfer.effectAllowed = 'copyMove'
              }}
              onDragOver={(e) => { if (!disabled && accepts(e)) e.preventDefault() }}
              onDrop={(e) => !disabled && drop(e, index)}
              className="flex flex-wrap items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-1" data-testid="member-row">
              <GripVertical className="hidden size-3.5 shrink-0 cursor-grab text-muted-foreground lg:block" aria-hidden />
              <span className="w-8 shrink-0 text-xs tabular-nums text-muted-foreground">{unit.label}.{index + 1}</span>
              <span className="min-w-[8.5rem] flex-1">
                <span className="block text-sm" data-testid="member-name">{String(member.name ?? '')}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {personPositionLine(member) || <span className="text-amber-700">ไม่มีตำแหน่งในทะเบียน</span>}
                  {where > 1 && <span className="ml-1.5 rounded-full bg-primary/10 px-1.5 text-primary">อยู่ {where} ฝ่าย</span>}
                  {member.personSource === 'external' && <span className="ml-1.5 rounded-full bg-muted px-1.5">บุคคลภายนอก</span>}
                  {!member.staffId && member.personSource !== 'external' && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-amber-800" title="ชื่อนี้ไม่ได้มาจากทะเบียนบุคลากร ตำแหน่งจึงไม่ถูกปรับอัตโนมัติ" data-testid="unlinked">ไม่ได้ผูกกับทะเบียน</span>}
                </span>
              </span>
              <NativeSelect aria-label={`บทบาทของ ${String(member.name ?? '')}`} className="h-7 w-[9.75rem] px-2 text-xs" disabled={disabled} value={String(member.role ?? '')}
                onChange={(e) => onAction((u) => setRoleCommand(u, index, e.target.value))}>
                {!member.role && <option value="">— เลือกบทบาท —</option>}
                {[...new Set([...COMMITTEE_ROLES, ...(member.role ? [String(member.role)] : [])])].map((r) => <option key={r} value={r}>{r}</option>)}
              </NativeSelect>
              {/* every way to move a person without dragging: up / down in this division, or to another one */}
              <NativeSelect aria-label={`ย้ายหรือคัดลอก ${String(member.name ?? '')}`} className="h-7 w-[5.75rem] px-2 text-xs" disabled={disabled} value=""
                onChange={(e) => {
                  const [how, key] = e.target.value.split('|')
                  if (how === 'up' || how === 'down') onAction((u) => moveMemberCommand(u, index, u, index + (how === 'up' ? -1 : 1)))
                  else if (key) onMove(index, key, how === 'copy')
                }}>
                <option value="">ย้ายไป…</option>
                <optgroup label="ในฝ่ายนี้">
                  <option value="up" disabled={index === 0}>เลื่อนขึ้น</option>
                  <option value="down" disabled={index === unit.members.length - 1}>เลื่อนลง</option>
                </optgroup>
                {others.length > 0 && <optgroup label="ย้ายไป">{others.map((u) => <option key={`m${u.key}`} value={`move|${u.key}`}>{unitTitle(u)}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="คัดลอกไป (อยู่ทั้งสองฝ่าย)">{others.map((u) => <option key={`c${u.key}`} value={`copy|${u.key}`}>{unitTitle(u)}</option>)}</optgroup>}
              </NativeSelect>
              <IconButton label={`นำ ${String(member.name ?? '')} ออกจากฝ่าย`} danger disabled={disabled} onClick={() => onAction((u) => ({ type: 'remove_block_item', path: [...u.path, 'members'], index }))}><Trash2 /></IconButton>
            </li>
          )
        })}
        {unit.members.length === 0 && (
          <li className="rounded-lg border border-dashed border-border px-2 py-3 text-center text-xs text-muted-foreground">ลากชื่อมาวางที่นี่ หรือเลือกจากรายชื่อบุคลากรแล้วกด "เพิ่ม"</li>
        )}
      </ol>

      {/* ── duties ── */}
      <div className="mt-3 flex items-center gap-1.5">
        <h4 className="text-xs font-semibold text-muted-foreground">หน้าที่ ({unit.duties.length})</h4>
        <span className="ml-auto flex gap-1">
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={() => setOffersOpen((v) => !v)} aria-expanded={offersOpen} data-testid="duty-offers-toggle"><BookCopy />หน้าที่จากคำสั่งเดิม</Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={disabled} onClick={() => onAction((u) => addDutyCommand(u))}><Plus />เพิ่มหน้าที่</Button>
        </span>
      </div>
      {offersOpen && <DutyOffers offers={dutyOffers()} disabled={disabled} hasDuties={unit.duties.length > 0}
        onUse={(duties, mode) => {
          setOffersOpen(false)
          onAction((u) => (mode === 'replace' ? replaceDutiesCommand(u, duties) : replaceDutiesCommand(u, [...u.duties.map((d) => String(d.text ?? '')).filter(Boolean), ...duties])), 'ใส่หน้าที่จากคำสั่งเดิมแล้ว — แก้ไขต่อได้')
        }} />}
      <ol className="mt-1 space-y-1">
        {unit.duties.map((duty, index) => (
          <li key={`${index}-${String(duty.text ?? '').slice(0, 12)}`} className="flex items-start gap-1.5">
            <span className="mt-1.5 w-5 shrink-0 text-xs tabular-nums text-muted-foreground">{index + 1})</span>
            <textarea aria-label={`หน้าที่ข้อ ${index + 1} ของ ${unitTitle(unit)}`} rows={1} key={String(duty.text ?? '')} defaultValue={String(duty.text ?? '')} disabled={disabled}
              onBlur={(e) => e.target.value.trim() !== String(duty.text ?? '') && onAction((u) => setDutyCommand(u, index, e.target.value.trim()))}
              className="min-h-[2rem] flex-1 resize-y rounded-lg border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:border-primary" />
            <IconButton label={`ลบหน้าที่ข้อ ${index + 1}`} danger disabled={disabled} onClick={() => onAction((u) => removeDutyCommand(u, index))}><Trash2 /></IconButton>
          </li>
        ))}
      </ol>

      {confirmRemove && (
        <Dialog open onOpenChange={(open) => !open && setConfirmRemove(false)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>ลบ “{unitTitle(unit)}”</DialogTitle>
              <DialogDescription>ฝ่ายนี้มี {unit.members.length} รายชื่อ และ {unit.duties.length} หน้าที่{unit.depth === 1 ? ' รวมฝ่ายย่อยทั้งหมด' : ''} — ย้อนกลับได้ด้วยปุ่มเลิกทำ</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirmRemove(false)}>ยกเลิก</Button>
              <Button type="button" variant="destructive" onClick={() => { setConfirmRemove(false); onAction(removeUnitCommand, 'ลบฝ่ายแล้ว') }}>ลบฝ่าย</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </article>
  )
}

function IconButton({ label, disabled, danger, onClick, children }: { label: string; disabled?: boolean; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="ghost" size="icon" className={cn('size-7 [&_svg]:size-3.5', danger && 'text-destructive')} aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  )
}

function DutyOffers({ offers, disabled, hasDuties, onUse }: { offers: ReturnType<typeof dutySuggestions>; disabled: boolean; hasDuties: boolean; onUse: (duties: string[], mode: 'replace' | 'append') => void }) {
  if (!offers.length) return <p className="mt-1 rounded-lg bg-muted px-2.5 py-2 text-xs text-muted-foreground" data-testid="duty-offers-empty">ยังไม่มีคำสั่งเดิมที่มีฝ่ายชื่อนี้ — พิมพ์หน้าที่เอง หรือให้ เมนเนม ช่วยร่างใน Phase 6</p>
  return (
    <ul className="mt-1 space-y-1.5" data-testid="duty-offers">
      {offers.map((offer) => (
        <li key={`${offer.documentId}-${offer.unitName}`} className="rounded-lg border border-border bg-muted/40 p-2">
          <p className="text-[11px] text-muted-foreground">จาก “{offer.documentTitle}” · {offer.unitName}</p>
          <ol className="mt-1 list-inside list-decimal text-xs">{offer.duties.map((d) => <li key={d}>{d}</li>)}</ol>
          <div className="mt-1.5 flex gap-1.5">
            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={disabled} onClick={() => onUse(offer.duties, 'replace')}>{hasDuties ? 'ใช้แทนหน้าที่เดิม' : 'ใช้หน้าที่ชุดนี้'}</Button>
            {hasDuties && <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={disabled} onClick={() => onUse(offer.duties, 'append')}>เพิ่มต่อท้าย</Button>}
          </div>
        </li>
      ))}
    </ul>
  )
}

// ── dialogs ──────────────────────────────────────────────────────────

function ReuseDialog({ documents, documentId, onClose, onChoose }: { documents: OrderDocument[]; documentId: string; onClose: () => void; onChoose: (doc: OrderDocument, mode: 'structure' | 'with-people') => void }) {
  const orders = previousOrders(documents, documentId)
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="reuse-dialog">
        <DialogHeader>
          <DialogTitle>นำคำสั่งเดิมมาใช้</DialogTitle>
          <DialogDescription>เลือกคำสั่งที่เคยทำไว้ ระบบจะนำฝ่าย ฝ่ายย่อย และหน้าที่มาใส่ — เลือกได้ว่าจะนำรายชื่อมาด้วยหรือไม่ รายชื่อที่นำมาจะปรับตำแหน่งและ คศ. ตามทะเบียน ณ วันที่ของคำสั่งนี้</DialogDescription>
        </DialogHeader>
        {orders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">ยังไม่มีคำสั่งเดิมที่มีคณะกรรมการ</p>
        ) : (
          <ul className="space-y-2">
            {orders.map((doc) => (
              <li key={doc.id} className="rounded-xl border border-border p-3" data-testid="reuse-candidate">
                <p className="text-sm font-medium">{doc.title}</p>
                <p className="text-xs text-muted-foreground">{orderSummary(doc)}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => onChoose(doc, 'structure')}>ใช้ฝ่ายและหน้าที่</Button>
                  <Button type="button" size="sm" onClick={() => onChoose(doc, 'with-people')}>ใช้ทั้งรายชื่อ</Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>ปิด</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ChangeReportDialog({ title, changes, missing, confirm, note, onClose, onConfirm }: {
  title: string; changes: PositionChange[]; missing: { unit: string; name: string; reason: string }[]; confirm: string | null; note: string | null
  onClose: () => void; onConfirm: () => void
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl" data-testid="change-report">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>ข้อมูลตำแหน่ง คศ. และวิทยฐานะมาจากทะเบียนบุคลากรเท่านั้น ระบบไม่เดาข้อมูลที่ทะเบียนไม่มี</DialogDescription>
        </DialogHeader>
        {changes.length > 0 ? (
          <section>
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">ข้อมูลที่เปลี่ยนตามทะเบียน ({changes.length})</h3>
            <ul className="space-y-0.5 text-sm" data-testid="report-changes">
              {changes.map((c) => <li key={`${c.unit}-${c.name}-${c.field}`}>{c.name} · {c.field}: <span className="text-muted-foreground line-through">{c.from}</span> → <span className="font-medium">{c.to}</span></li>)}
            </ul>
          </section>
        ) : (
          <p className="text-sm text-muted-foreground" data-testid="report-no-changes">
            {missing.length ? 'ไม่มีข้อมูลที่ต้องเปลี่ยนสำหรับรายชื่อที่ผูกกับทะเบียน — รายชื่อด้านล่างยังตรวจกับทะเบียนไม่ได้' : 'ตำแหน่งและ คศ. ของทุกคนตรงกับทะเบียนแล้ว'}
          </p>
        )}
        {missing.length > 0 && (
          <section className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 dark:bg-amber-950/30">
            <h3 className="mb-1 text-xs font-semibold text-amber-900 dark:text-amber-200">ต้องตัดสินใจเอง ({missing.length})</h3>
            <ul className="space-y-0.5 text-xs text-amber-900 dark:text-amber-200" data-testid="report-missing">
              {missing.map((m) => <li key={`${m.unit}-${m.name}`}>{m.name} ({m.unit}) — {m.reason} · ยังคงอยู่ในรายชื่อ นำออกหรือเปลี่ยนคนได้ในตัวจัดคณะกรรมการ</li>)}
            </ul>
          </section>
        )}
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{confirm ? 'ยกเลิก' : 'ปิด'}</Button>
          {confirm && <Button type="button" onClick={onConfirm} data-testid="report-confirm">{confirm}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
