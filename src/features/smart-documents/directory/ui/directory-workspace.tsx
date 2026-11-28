import { ArrowLeft, Building2, FileSpreadsheet, Network, Users } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { useToast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

import type { DirectoryStore } from '../directory-store'
import type { LearningArea, OrgUnit, School, SchoolRole, SchoolSigner, StaffAssignment, StaffMember } from '../types'
import { OrgStructurePanel } from './org-structure-panel'
import { SchoolProfilePanel } from './school-profile-panel'
import { saveStaffSelection } from './selection'
import { StaffFormDialog } from './staff-form-dialog'
import { StaffImportPanel } from './staff-import-panel'
import { StaffPanel } from './staff-panel'

type Tab = 'staff' | 'org' | 'school' | 'import'

interface Loaded {
  school: School
  role: SchoolRole
  areas: LearningArea[]
  units: OrgUnit[]
  staff: StaffMember[]
  assignments: StaffAssignment[]
  signers: SchoolSigner[]
}

/** ทะเบียนบุคลากร (Staff Directory) · ฝ่ายงาน · ข้อมูลโรงเรียน · นำเข้า Excel */
export function DirectoryWorkspace({ store, demo }: { store: DirectoryStore; demo: boolean }) {
  const { toast } = useToast()
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('staff')
  const [data, setData] = useState<Loaded | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'no-school' | 'error'>('loading')
  const [message, setMessage] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ key: string; staff: StaffMember | null } | null>(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let active = true
    store
      .listMySchools()
      .then(async (schools) => {
        if (!schools.length) return null
        const { school, role } = schools[0]
        const [areas, units, staff, assignments, signers] = await Promise.all([
          store.listLearningAreas(school.id), store.listOrgUnits(school.id), store.listStaff(school.id), store.listAssignments(school.id), store.listSigners(school.id),
        ])
        return { school, role, areas, units, staff, assignments, signers }
      })
      .then(
        (loaded) => {
          if (!active) return
          setData(loaded)
          setState(loaded ? 'ready' : 'no-school')
        },
        (err: Error) => {
          if (!active) return
          setMessage(err.message)
          setState('error')
        },
      )
    return () => {
      active = false
    }
  }, [store, version])

  const onError = (m: string) => toast(m, 'error')
  const canEdit = data?.role === 'school_admin' || data?.role === 'editor'

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="icon" aria-label="กลับไป Document Studio">
            <Link to="/teacher/documents/studio"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-xl font-bold tracking-tight">ทะเบียนบุคลากร</h1>
            <p className="text-xs text-muted-foreground">
              {data ? data.school.name : 'ข้อมูลโรงเรียน ฝ่ายงาน และบุคลากร'} · ใช้ร่วมกับแม่แบบเอกสารทุกประเภท{demo ? ' · ข้อมูลจำลอง' : ''}
              {data && !canEdit && ' · ดูอย่างเดียว'}
            </p>
          </div>
        </div>
      </header>

      {state === 'loading' && <p className="text-sm text-muted-foreground">กำลังโหลด…</p>}
      {state === 'error' && <p className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">โหลดทะเบียนบุคลากรไม่สำเร็จ: {message}</p>}
      {state === 'no-school' && (
        <div className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          บัญชีนี้ยังไม่ได้เป็นสมาชิกของโรงเรียนใด — ผู้ดูแลโรงเรียนต้องเพิ่มคุณก่อน (ครั้งแรก: ใช้คำสั่ง SQL ใน PRODUCTION_RUNBOOK_0035)
        </div>
      )}

      {data && (
        <>
          <div role="tablist" aria-label="ส่วนของทะเบียน" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
            {(
              [
                ['staff', 'บุคลากร', Users, data.staff.length],
                ['org', 'ฝ่ายงาน', Network, data.units.length],
                ['school', 'ข้อมูลโรงเรียน', Building2, null],
                ['import', 'นำเข้า Excel', FileSpreadsheet, null],
              ] as const
            ).map(([key, label, Icon, count]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                className={cn('flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition-colors', tab === key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-accent hover:text-foreground')}>
                <Icon className="size-4" aria-hidden="true" />{label}
                {count !== null && <span className="text-xs tabular-nums opacity-80">{count}</span>}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-border bg-card p-4">
            {tab === 'staff' && (
              <StaffPanel
                staff={data.staff}
                areas={data.areas}
                units={data.units}
                assignments={data.assignments}
                canEdit={canEdit}
                onOpen={(s) => setDialog({ key: s.id + s.updatedAt, staff: s })}
                onAdd={() => setDialog({ key: `new-${Date.now()}`, staff: null })}
                onUseInDocument={(selected) => {
                  saveStaffSelection(selected.map((s) => s.id))
                  toast(`เลือก ${selected.length} คนแล้ว — กด "เพิ่มจากทะเบียนบุคลากร" ในรายการของเอกสาร`, 'info')
                  navigate('/teacher/documents/studio')
                }}
              />
            )}
            {tab === 'org' && (
              <OrgStructurePanel store={store} schoolId={data.school.id} canEdit={canEdit} units={data.units} areas={data.areas} assignments={data.assignments} onChanged={reload} onError={onError} />
            )}
            {tab === 'school' && (
              <SchoolProfilePanel key={data.school.name + data.school.logoPath} store={store} school={data.school} canEdit={canEdit} staff={data.staff} signers={data.signers}
                onChanged={() => { reload(); toast('บันทึกแล้ว') }} onError={onError} />
            )}
            {tab === 'import' && (
              <StaffImportPanel store={store} schoolId={data.school.id} canEdit={canEdit} areas={data.areas} units={data.units} onImported={reload} />
            )}
          </div>

          {dialog && (
            <StaffFormDialog
              key={dialog.key}
              open
              onOpenChange={(open) => !open && setDialog(null)}
              store={store}
              schoolId={data.school.id}
              canEdit={canEdit}
              staff={dialog.staff ? (data.staff.find((s) => s.id === dialog.staff!.id) ?? dialog.staff) : null}
              areas={data.areas}
              units={data.units}
              assignments={data.assignments}
              onSaved={() => { reload(); toast('บันทึกแล้ว') }}
            />
          )}
        </>
      )}
    </div>
  )
}
