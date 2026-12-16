import { FileText } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

import type { ReportPdfOptions } from './report-pdf-options'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial: ReportPdfOptions
  allRooms: { classroomId: string; name: string }[]
  /** จำนวนนักเรียนในห้องที่เลือก ตามตัวกรองสถานะและคำค้นปัจจุบัน */
  countFor: (roomIds: string[]) => number
  busy: boolean
  onSubmit: (o: ReportPdfOptions) => void
}

/** Mounted only while open, so the form starts from `initial` each time. */
export function ReportPdfDialog({ open, onOpenChange, initial, allRooms, countFor, busy, onSubmit }: Props) {
  const [o, setO] = useState(initial)
  const set = (patch: Partial<ReportPdfOptions>) => setO((x) => ({ ...x, ...patch }))
  const picked = allRooms.filter((r) => r.classroomId in o.rooms).map((r) => r.classroomId)
  const n = countFor(picked)
  const toggle = (id: string, name: string) => {
    const rooms = { ...o.rooms }
    if (id in rooms) delete rooms[id]
    else rooms[id] = name
    set({ rooms })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-testid="pdf-dialog">
        <DialogHeader>
          <DialogTitle>รายงานคะแนน PDF</DialogTitle>
          <DialogDescription>กรอกหัวรายงานและเลือกห้องเอง ใช้ได้กับวิชาที่ไม่ได้อยู่ในรายวิชาของคุณในระบบ ข้อมูลนี้ใช้พิมพ์รายงานเท่านั้น ไม่เปลี่ยนคะแนน</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <Field label="ชื่อวิชา">
              <Input value={o.subjectName} onChange={(e) => set({ subjectName: e.target.value })} placeholder="เช่น คณิตศาสตร์พื้นฐาน" data-testid="pdf-subject" />
            </Field>
            <Field label="รหัสวิชา (ถ้ามี)">
              <Input value={o.subjectCode} onChange={(e) => set({ subjectCode: e.target.value })} placeholder="ค31101" data-testid="pdf-subject-code" />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ครูผู้สอน (ลงชื่อท้ายรายงาน)">
              <Input value={o.teacherName} onChange={(e) => set({ teacherName: e.target.value })} data-testid="pdf-teacher" />
            </Field>
            <Field label="ภาคเรียน (ถ้ามี)">
              <Input value={o.termLabel} onChange={(e) => set({ termLabel: e.target.value })} placeholder="ภาคเรียนที่ 2/2569" data-testid="pdf-term" />
            </Field>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">ห้องที่จะพิมพ์ <span className="font-normal text-muted-foreground">(ห้องละหน้า แก้ชื่อห้องที่พิมพ์ได้)</span></legend>
            {allRooms.length === 0 && <p className="text-sm text-muted-foreground">รายการสอบนี้ยังไม่มีห้องเรียน</p>}
            <ul className="space-y-2">
              {allRooms.map((r) => {
                const on = r.classroomId in o.rooms
                return (
                  <li key={r.classroomId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label className="flex min-h-10 shrink-0 items-center gap-2 text-sm">
                      <input type="checkbox" className="size-4 accent-[var(--cn-primary,#2563eb)]" checked={on} onChange={() => toggle(r.classroomId, r.name)} data-testid={`pdf-room-${r.classroomId}`} />
                      <span>{r.name}</span>
                    </label>
                    {on && (
                      <Input aria-label={`ชื่อห้องที่พิมพ์แทน ${r.name}`} value={o.rooms[r.classroomId]} onChange={(e) => set({ rooms: { ...o.rooms, [r.classroomId]: e.target.value } })} className="h-9 min-w-[12rem] flex-1" data-testid={`pdf-room-name-${r.classroomId}`} />
                    )}
                  </li>
                )
              })}
            </ul>
          </fieldset>
          <p className="text-xs text-muted-foreground">รายงานใช้ตัวกรองสถานะและคำค้นที่เลือกอยู่ในหน้านี้ · คะแนนรวมพิมพ์เฉพาะคนที่ครบทุกส่วน</p>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>ยกเลิก</Button>
          <Button onClick={() => onSubmit(o)} disabled={busy || picked.length === 0 || n === 0} data-testid="pdf-download">
            <FileText className="size-4" />ดาวน์โหลด PDF ({n} คน)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block space-y-1 text-sm"><span className="text-muted-foreground">{label}</span>{children}</label>
}
