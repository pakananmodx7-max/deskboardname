import { ImageUp, Plus, Star, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

import type { DirectoryStore } from '../directory-store'
import { fullName, SIGNER_ROLES, type School, type SchoolSigner, type SignerRole, type StaffMember } from '../types'

/** ข้อมูลโรงเรียน + ผู้ลงนาม — everything editable, nothing hard-coded. */
export function SchoolProfilePanel({
  store,
  school,
  canEdit,
  staff,
  signers,
  onChanged,
  onError,
}: {
  store: DirectoryStore
  school: School
  canEdit: boolean
  staff: StaffMember[]
  signers: SchoolSigner[]
  onChanged: () => void
  onError: (message: string) => void
}) {
  const [form, setForm] = useState(() => ({
    name: school.name, shortName: school.shortName ?? '', address: school.address ?? '', affiliation: school.affiliation ?? '',
    areaOffice: school.areaOffice ?? '', phone: school.phone ?? '', email: school.email ?? '', website: school.website ?? '',
    lines: (school.letterhead.lines ?? []).join('\n'), showGaruda: school.letterhead.showGaruda ?? true, showLogo: school.letterhead.showLogo ?? true,
    year: school.currentAcademicYear ? String(school.currentAcademicYear) : '', semester: school.currentSemester ?? '',
    numerals: school.defaultNumeralStyle,
  }))
  const [logo, setLogo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [signer, setSigner] = useState<{ staffId: string; role: SignerRole; title: string }>({ staffId: '', role: 'deputy_director', title: '' })
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const byId = new Map(staff.map((s) => [s.id, s]))

  useEffect(() => {
    if (!school.logoPath) return
    let active = true
    store.logoUrl(school.logoPath).then((u) => active && setLogo(u), () => {})
    return () => {
      active = false
    }
  }, [school.logoPath, store])

  async function save() {
    setBusy(true)
    try {
      const year = form.year.trim() ? Number(form.year) : null
      await store.updateSchool(school.id, {
        name: form.name.trim(), shortName: form.shortName.trim() || null, address: form.address.trim() || null, affiliation: form.affiliation.trim() || null,
        areaOffice: form.areaOffice.trim() || null, phone: form.phone.trim() || null, email: form.email.trim() || null, website: form.website.trim() || null,
        letterhead: { lines: form.lines.split('\n').map((l) => l.trim()).filter(Boolean), showGaruda: form.showGaruda, showLogo: form.showLogo },
        currentAcademicYear: year, currentSemester: form.semester || null, defaultNumeralStyle: form.numerals,
      })
      onChanged()
    } catch (err) {
      onError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function uploadLogo(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      const path = await store.uploadLogo(school.id, file)
      await store.updateSchool(school.id, { logoPath: path })
      onChanged()
    } catch (err) {
      onError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const disabled = !canEdit || busy
  const field = (label: string, key: keyof typeof form, props: Record<string, unknown> = {}) => (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <Input value={String(form[key])} disabled={disabled} onChange={(e) => set(key, e.target.value as never)} {...props} />
    </label>
  )

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <section aria-label="ข้อมูลโรงเรียน" className="space-y-3">
        <div className="flex items-center gap-4">
          <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-border bg-muted">
            {logo || (school.logoPath?.startsWith('data:') && school.logoPath) ? (
              <img src={logo ?? school.logoPath ?? ''} alt="ตราโรงเรียน" className="size-full object-contain" />
            ) : (
              <span className="px-2 text-center text-[11px] text-muted-foreground">ยังไม่มีตราโรงเรียน</span>
            )}
          </div>
          {canEdit && (
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-input px-3 py-1.5 text-sm hover:bg-accent">
              <ImageUp className="size-4" aria-hidden="true" />อัปโหลดตราโรงเรียน
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={disabled} onChange={(e) => void uploadLogo(e.target.files?.[0])} />
            </label>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('ชื่อโรงเรียน *', 'name')}
          {field('ชื่อย่อ', 'shortName')}
          {field('สังกัด', 'affiliation', { placeholder: 'เช่น สำนักงานคณะกรรมการการศึกษาขั้นพื้นฐาน' })}
          {field('สำนักงานเขตพื้นที่', 'areaOffice', { placeholder: 'เช่น สพม.' })}
          {field('โทรศัพท์', 'phone')}
          {field('อีเมล', 'email', { type: 'email' })}
          {field('เว็บไซต์', 'website')}
          <div className="grid grid-cols-2 gap-2">
            {field('ปีการศึกษา (พ.ศ.)', 'year', { inputMode: 'numeric' })}
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">ภาคเรียน</span>
              <NativeSelect className="w-full" value={form.semester} disabled={disabled} onChange={(e) => set('semester', e.target.value)}>
                <option value="">—</option><option value="1">1</option><option value="2">2</option><option value="3">3 (ฤดูร้อน)</option>
              </NativeSelect>
            </label>
          </div>
        </div>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">ที่อยู่</span>
          <Textarea rows={2} value={form.address} disabled={disabled} onChange={(e) => set('address', e.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">ข้อความหัวกระดาษ (บรรทัดละ 1 รายการ)</span>
          <Textarea rows={3} value={form.lines} disabled={disabled} onChange={(e) => set('lines', e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.showGaruda} disabled={disabled} onChange={(e) => set('showGaruda', e.target.checked)} />แสดงตราครุฑ</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.showLogo} disabled={disabled} onChange={(e) => set('showLogo', e.target.checked)} />แสดงตราโรงเรียน</label>
          <label className="flex items-center gap-2">ตัวเลขเริ่มต้น
            <NativeSelect value={form.numerals} disabled={disabled} onChange={(e) => set('numerals', e.target.value as 'thai' | 'arabic')} className="h-8">
              <option value="thai">เลขไทย</option><option value="arabic">เลขอารบิก</option>
            </NativeSelect>
          </label>
        </div>
        {canEdit && <Button type="button" disabled={busy || !form.name.trim()} onClick={() => void save()}>บันทึกข้อมูลโรงเรียน</Button>}
      </section>

      <section aria-label="ผู้ลงนาม" className="space-y-2">
        <h3 className="text-sm font-semibold">ผู้บริหารและผู้มีอำนาจลงนาม</h3>
        <ul className="space-y-1.5">
          {signers.map((g) => {
            const s = byId.get(g.staffId)
            return (
              <li key={g.id} className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{s ? fullName(s) : '—'}</p>
                  <p className="text-xs text-muted-foreground">{SIGNER_ROLES.find((r) => r.key === g.role)?.label} · {g.signatureTitle || s?.position}</p>
                </div>
                {g.isDefault ? (
                  <span className="flex items-center gap-1 text-xs text-primary"><Star className="size-3.5 fill-current" aria-hidden="true" />ผู้ลงนามหลัก</span>
                ) : (
                  canEdit && <Button type="button" size="sm" variant="ghost" onClick={() => void store.saveSigner(school.id, { ...g, isDefault: true }).then(onChanged, (e: Error) => onError(e.message))}>ตั้งเป็นหลัก</Button>
                )}
                {canEdit && (
                  <Button type="button" size="icon" variant="ghost" className="size-7 text-destructive" aria-label="ลบผู้ลงนาม"
                    onClick={() => void store.deleteSigner(g.id).then(onChanged, (e: Error) => onError(e.message))}><Trash2 /></Button>
                )}
              </li>
            )
          })}
        </ul>
        {canEdit && (
          <div className="space-y-2 rounded-xl border border-dashed border-border p-3">
            <NativeSelect className="w-full" value={signer.staffId} onChange={(e) => setSigner((x) => ({ ...x, staffId: e.target.value, title: byId.get(e.target.value)?.position ?? x.title }))} aria-label="เลือกบุคลากร">
              <option value="">เลือกบุคลากร…</option>
              {staff.filter((s) => s.workStatus === 'active').map((s) => <option key={s.id} value={s.id}>{fullName(s)} — {s.position}</option>)}
            </NativeSelect>
            <div className="grid grid-cols-2 gap-2">
              <NativeSelect value={signer.role} onChange={(e) => setSigner((x) => ({ ...x, role: e.target.value as SignerRole }))} aria-label="บทบาท">
                {SIGNER_ROLES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </NativeSelect>
              <Input value={signer.title} onChange={(e) => setSigner((x) => ({ ...x, title: e.target.value }))} placeholder="ตำแหน่งใต้ลายเซ็น" aria-label="ตำแหน่งใต้ลายเซ็น" />
            </div>
            <Button type="button" size="sm" variant="outline" disabled={!signer.staffId}
              onClick={() => void store.saveSigner(school.id, { staffId: signer.staffId, role: signer.role, signatureTitle: signer.title, isDefault: signers.length === 0, sortOrder: signers.length + 1 })
                .then(() => { setSigner({ staffId: '', role: 'deputy_director', title: '' }); onChanged() }, (e: Error) => onError(e.message))}>
              <Plus />เพิ่มผู้ลงนาม
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
