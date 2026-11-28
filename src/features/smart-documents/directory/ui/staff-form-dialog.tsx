import { Link2, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import type { DirectoryStore } from '../directory-store'
import { orderedUnits } from '../directory-store'
import { validateStaff } from '../staff-validation'
import {
  ACADEMIC_STANDINGS,
  POSITION_SUGGESTIONS,
  PREFIX_SUGGESTIONS,
  STAFF_TYPES,
  WORK_STATUSES,
  workStatusLabel,
  type LearningArea,
  type OrgUnit,
  type StaffAssignment,
  type StaffHistoryEntry,
  type StaffInput,
  type StaffMember,
} from '../types'

export interface StaffFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  store: DirectoryStore
  schoolId: string
  canEdit: boolean
  staff: StaffMember | null
  areas: LearningArea[]
  units: OrgUnit[]
  assignments: StaffAssignment[]
  onSaved: () => void
}

const empty: StaffInput = { prefix: 'นาย', firstName: '', lastName: '', position: 'ครู', staffType: 'civil_servant', workStatus: 'active' }

const fromStaff = (staff: StaffMember | null): StaffInput =>
  staff
    ? {
        prefix: staff.prefix, firstName: staff.firstName, lastName: staff.lastName, position: staff.position, civilGrade: staff.civilGrade,
        academicStanding: staff.academicStanding, staffType: staff.staffType, learningAreaId: staff.learningAreaId, workStatus: staff.workStatus,
        employeeCode: staff.employeeCode, profileId: staff.profileId, note: staff.note, sortOrder: staff.sortOrder,
      }
    : empty

/** Mount with a `key` per person (the parent does), so the form starts from that person's data. */
export function StaffFormDialog({ open, onOpenChange, store, schoolId, canEdit, staff, areas, units, assignments, onSaved }: StaffFormDialogProps) {
  const [form, setForm] = useState<StaffInput>(() => fromStaff(staff))
  const [effectiveOn, setEffectiveOn] = useState(() => new Date().toISOString().slice(0, 10))
  const [history, setHistory] = useState<StaffHistoryEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newUnit, setNewUnit] = useState({ orgUnitId: '', roleInUnit: '', isPrimary: false })
  const [email, setEmail] = useState('')
  const [linkNote, setLinkNote] = useState<string | null>(null)
  const mine = staff ? assignments.filter((a) => a.staffId === staff.id) : []
  const unitName = new Map(units.map((u) => [u.id, u.name]))

  useEffect(() => {
    if (!staff) return
    let active = true
    store.listHistory([staff.id]).then(
      (h) => active && setHistory(h.sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))),
      () => {},
    )
    return () => {
      active = false
    }
  }, [staff, store])

  const set = <K extends keyof StaffInput>(k: K, v: StaffInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const civil = (form.staffType ?? 'civil_servant') === 'civil_servant'

  async function save() {
    const input: StaffInput = { ...form, civilGrade: civil ? (form.civilGrade ?? null) : null, academicStanding: civil ? (form.academicStanding ?? null) : null }
    const issues = validateStaff(Object.fromEntries(Object.entries(input).filter(([, v]) => v !== null && v !== undefined && v !== '')))
    if (issues.length) return setError(issues[0])
    setBusy(true)
    setError(null)
    try {
      await store.saveStaff(schoolId, staff?.id ?? null, input, effectiveOn)
      onSaved()
      onOpenChange(false)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function addAssignment() {
    if (!staff || !newUnit.orgUnitId) return
    setBusy(true)
    try {
      await store.saveAssignment({ staffId: staff.id, ...newUnit })
      setNewUnit({ orgUnitId: '', roleInUnit: '', isPrimary: false })
      onSaved()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function findAccount() {
    setLinkNote(null)
    try {
      const p = await store.findProfile(schoolId, email)
      if (!p) return setLinkNote('ไม่พบบัญชีครูที่ใช้อีเมลนี้')
      set('profileId', p.id)
      setLinkNote(`จะเชื่อมกับบัญชี ${p.displayName ?? p.email} เมื่อบันทึก`)
    } catch (err) {
      setLinkNote((err as Error).message)
    }
  }

  const disabled = !canEdit || busy
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{staff ? 'ข้อมูลบุคลากร' : 'เพิ่มบุคลากร'}</DialogTitle>
          <DialogDescription>ไม่จำเป็นต้องมีบัญชี Class N · คศ. และวิทยฐานะใช้กับข้าราชการครูเท่านั้น</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3 sm:grid-cols-[9rem_1fr_1fr]">
          <Field label="คำนำหน้า/ยศ">
            <Input list="sd-prefixes" value={form.prefix ?? ''} disabled={disabled} onChange={(e) => set('prefix', e.target.value)} />
          </Field>
          <Field label="ชื่อ *">
            <Input value={form.firstName} disabled={disabled} onChange={(e) => set('firstName', e.target.value)} />
          </Field>
          <Field label="นามสกุล *">
            <Input value={form.lastName} disabled={disabled} onChange={(e) => set('lastName', e.target.value)} />
          </Field>
        </div>
        <datalist id="sd-prefixes">{PREFIX_SUGGESTIONS.map((p) => <option key={p} value={p} />)}</datalist>
        <datalist id="sd-positions">{POSITION_SUGGESTIONS.map((p) => <option key={p} value={p} />)}</datalist>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="ตำแหน่งทางราชการ">
            <Input list="sd-positions" value={form.position ?? ''} disabled={disabled} onChange={(e) => set('position', e.target.value)} />
          </Field>
          <Field label="ประเภทบุคลากร">
            <NativeSelect className="w-full" value={form.staffType} disabled={disabled} onChange={(e) => set('staffType', e.target.value as StaffInput['staffType'])}>
              {STAFF_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </NativeSelect>
          </Field>
          <Field label="ระดับ คศ.">
            <NativeSelect className="w-full" value={form.civilGrade ?? ''} disabled={disabled || !civil} onChange={(e) => set('civilGrade', e.target.value ? Number(e.target.value) : null)}>
              <option value="">—</option>
              {[1, 2, 3, 4, 5].map((g) => <option key={g} value={g}>คศ.{g}</option>)}
            </NativeSelect>
          </Field>
          <Field label="วิทยฐานะ">
            <NativeSelect className="w-full" value={form.academicStanding ?? ''} disabled={disabled || !civil} onChange={(e) => set('academicStanding', (e.target.value || null) as StaffInput['academicStanding'])}>
              <option value="">—</option>
              {ACADEMIC_STANDINGS.map((a) => <option key={a} value={a}>{a}</option>)}
            </NativeSelect>
          </Field>
          <Field label="กลุ่มสาระการเรียนรู้">
            <NativeSelect className="w-full" value={form.learningAreaId ?? ''} disabled={disabled} onChange={(e) => set('learningAreaId', e.target.value || null)}>
              <option value="">—</option>
              {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="สถานะการปฏิบัติงาน">
            <NativeSelect className="w-full" value={form.workStatus} disabled={disabled} onChange={(e) => set('workStatus', e.target.value as StaffInput['workStatus'])}>
              {WORK_STATUSES.map((w) => <option key={w.key} value={w.key}>{w.label}</option>)}
            </NativeSelect>
          </Field>
          <Field label="เลขประจำตัว (ถ้ามี)">
            <Input value={form.employeeCode ?? ''} disabled={disabled} onChange={(e) => set('employeeCode', e.target.value || null)} />
          </Field>
          {staff && (
            <Field label="มีผลตั้งแต่ (เมื่อเปลี่ยนตำแหน่ง/วิทยฐานะ)">
              <Input type="date" value={effectiveOn} disabled={disabled} onChange={(e) => setEffectiveOn(e.target.value)} />
            </Field>
          )}
        </div>
        <Field label="หมายเหตุ">
          <Textarea rows={2} value={form.note ?? ''} disabled={disabled} onChange={(e) => set('note', e.target.value)} />
        </Field>

        {store.mode === 'supabase' && canEdit && (
          <div className="rounded-xl border border-border p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold"><Link2 className="size-3.5 text-primary" aria-hidden="true" />เชื่อมบัญชี Class N (ไม่บังคับ)</p>
            <div className="mt-2 flex gap-2">
              <Input type="email" placeholder="อีเมลบัญชีครู" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Button type="button" variant="outline" size="sm" onClick={() => void findAccount()} disabled={!email.trim()}>ค้นหา</Button>
              {form.profileId && <Button type="button" variant="ghost" size="sm" onClick={() => set('profileId', null)}>เลิกเชื่อม</Button>}
            </div>
            {(linkNote || form.profileId) && <p className="mt-1 text-xs text-muted-foreground">{linkNote ?? 'เชื่อมกับบัญชีแล้ว'}</p>}
          </div>
        )}

        {staff && (
          <section className="space-y-2 rounded-xl border border-border p-3" aria-label="ฝ่ายงาน">
            <p className="text-xs font-semibold">ฝ่ายงาน ({mine.length})</p>
            {mine.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  {unitName.get(a.orgUnitId)}
                  {a.roleInUnit && <span className="text-muted-foreground"> · {a.roleInUnit}</span>}
                  {a.isPrimary && <Badge variant="secondary" className="ml-1.5">ฝ่ายงานประจำ</Badge>}
                </span>
                {canEdit && (
                  <Button type="button" variant="ghost" size="icon" className="size-7 text-destructive" aria-label="ลบออกจากฝ่าย" disabled={busy}
                    onClick={() => void store.deleteAssignment(a.id).then(onSaved, (err: Error) => setError(err.message))}>
                    <Trash2 />
                  </Button>
                )}
              </div>
            ))}
            {canEdit && (
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                <NativeSelect value={newUnit.orgUnitId} onChange={(e) => setNewUnit((n) => ({ ...n, orgUnitId: e.target.value }))} aria-label="ฝ่ายงาน">
                  <option value="">เลือกฝ่ายงาน…</option>
                  {orderedUnits(units).map(({ unit, depth }) => <option key={unit.id} value={unit.id}>{'— '.repeat(depth)}{unit.name}</option>)}
                </NativeSelect>
                <Input placeholder="ตำแหน่งในฝ่าย เช่น หัวหน้างาน" value={newUnit.roleInUnit} onChange={(e) => setNewUnit((n) => ({ ...n, roleInUnit: e.target.value }))} />
                <label className="flex items-center gap-1.5 text-xs">
                  <input type="checkbox" checked={newUnit.isPrimary} onChange={(e) => setNewUnit((n) => ({ ...n, isPrimary: e.target.checked }))} />ฝ่ายประจำ
                </label>
                <Button type="button" size="sm" variant="outline" disabled={!newUnit.orgUnitId || busy} onClick={() => void addAssignment()}><Plus />เพิ่ม</Button>
              </div>
            )}
          </section>
        )}

        {staff && history.length > 0 && (
          <section className="space-y-1 rounded-xl border border-border p-3" aria-label="ประวัติการเปลี่ยนตำแหน่ง">
            <p className="text-xs font-semibold">ประวัติการเปลี่ยนตำแหน่ง</p>
            <ol className="space-y-1 text-xs">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap gap-x-2">
                  <span className="tabular-nums text-muted-foreground">{new Date(h.effectiveOn).toLocaleDateString('th-TH', { dateStyle: 'medium' })}</span>
                  <span>{h.prefix} · {h.position}{h.civilGrade ? ` คศ.${h.civilGrade}` : ''}{h.academicStanding ? ` วิทยฐานะ${h.academicStanding}` : ''} · {workStatusLabel(h.workStatus)}</span>
                  {h.note && <span className="text-muted-foreground">({h.note})</span>}
                </li>
              ))}
            </ol>
          </section>
        )}

        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button>
          {canEdit && <Button type="button" disabled={busy} onClick={() => void save()}>บันทึก</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}
