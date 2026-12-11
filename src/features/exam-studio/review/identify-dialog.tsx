import { useMemo, useState } from 'react'
import { AlertTriangle, Search, UserCheck } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { learningErrorMessage } from '@/features/learning/errors'
import { ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { formatScore } from '@/features/exam-studio/model'
import { identifyStudent, templateVersionLabels, type IdentifyConflict } from '@/services/exam-review-service'
import { getRoster } from '@/services/exam-sheet-service'
import type { ExamSession } from '@/services/exam-studio-service'
import { stateLabel } from './model'

interface Candidate { id: string; classroomId: string; classroomName: string; name: string; number: number | null; code: string | null }
const MAX_SHOWN = 40

/**
 * Naming the student of a sheet by hand. The teacher picks one person from the rooms of this exam
 * (student code, room and seat number are always shown; a name alone never decides) and the server
 * checks the rest: the room belongs to the exam, the sheet is not someone else's, and a student
 * who already has a result is never matched twice without an explicit choice.
 */
export function IdentifyDialog({ open, onOpenChange, exam, resultId, current, onDone }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  exam: ExamSession
  resultId: string
  /** the student this sheet is matched to now, if any */
  current: string | null
  onDone: (out: { needsReread: boolean }) => void
}) {
  const { toast } = useToast()
  const roster = useLoad(() => (open ? getRoster(exam.rooms.map((r) => r.classroomId)) : Promise.resolve(null)), [open, exam.id])
  const [room, setRoom] = useState('')
  const [text, setText] = useState('')
  const [seat, setSeat] = useState('')
  const [picked, setPicked] = useState<Candidate | null>(null)
  const [reason, setReason] = useState('')
  const [conflict, setConflict] = useState<IdentifyConflict[] | null>(null)
  const [sheets, setSheets] = useState<{ sheetId: string; label: string }[] | null>(null)
  const [sheetId, setSheetId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const all = useMemo<Candidate[]>(() => (roster.data ?? []).flatMap((r) => {
    const name = exam.rooms.find((x) => x.classroomId === r.classroomId)?.classroomName ?? ''
    return r.students.map((s) => ({ id: s.id, classroomId: r.classroomId, classroomName: name, name: s.name, number: s.number, code: s.studentCode }))
  }), [roster.data, exam.rooms])
  const matches = useMemo(() => {
    const q = text.trim().toLocaleLowerCase('th')
    const n = seat.trim() === '' ? null : Number(seat)
    return all.filter((c) => (!room || c.classroomId === room) && (n === null || c.number === n) && (!q || `${c.code ?? ''} ${c.name}`.toLocaleLowerCase('th').includes(q)))
  }, [all, room, text, seat])
  const searching = room !== '' || text.trim() !== '' || seat.trim() !== ''

  const reset = () => { setPicked(null); setReason(''); setConflict(null); setSheets(null); setSheetId(null) }
  const close = (o: boolean) => { if (busy) return; onOpenChange(o); if (!o) { reset(); setText(''); setSeat(''); setRoom('') } }

  const submit = async (replace: boolean) => {
    if (!picked || busy) return
    setBusy(true)
    try {
      const out = await identifyStudent({ resultId, studentId: picked.id, classroomId: picked.classroomId, sheetId, reason: reason.trim() || null, replace })
      if (out.status === 'conflict') { setConflict(out.existing); return }
      if (out.status === 'choose_sheet') {
        const labels = await templateVersionLabels(out.sheets.map((s) => s.templateVersionId))
        setSheets(out.sheets.map((s) => ({ sheetId: s.sheetId, label: labels.get(s.templateVersionId) ?? 'แม่แบบกระดาษคำตอบ' })))
        return
      }
      toast(`จับคู่กระดาษใบนี้กับ ${picked.name} แล้ว`, 'success')
      onOpenChange(false); reset()
      onDone({ needsReread: out.needsReread })
    } catch (e) {
      toast(learningErrorMessage(e, 'จับคู่นักเรียนไม่สำเร็จ'), 'error')
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-xl" data-testid="identify-dialog">
        <DialogHeader>
          <DialogTitle>ระบุตัวนักเรียนของกระดาษใบนี้</DialogTitle>
          <DialogDescription>เลือกนักเรียนหนึ่งคนจากห้องเรียนของรายการสอบนี้ ระบบจะบันทึกว่าใครเป็นผู้จับคู่และเมื่อใด</DialogDescription>
        </DialogHeader>

        {roster.loading && !roster.data ? <SkeletonRows rows={3} /> : roster.error ? <ErrorState message={roster.error} onRetry={roster.reload} /> : !picked ? (
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_6rem]">
              <NativeSelect value={room} onChange={(e) => setRoom(e.target.value)} aria-label="ห้องเรียน" data-testid="identify-room">
                <option value="">ทุกห้องของรายการสอบ</option>
                {exam.rooms.map((r) => <option key={r.classroomId} value={r.classroomId}>{r.classroomName}</option>)}
              </NativeSelect>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="รหัสนักเรียน หรือชื่อ" aria-label="ค้นหาด้วยรหัสนักเรียนหรือชื่อ" className="pl-9" data-testid="identify-search" />
              </div>
              <Input value={seat} onChange={(e) => setSeat(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" placeholder="เลขที่" aria-label="เลขที่" data-testid="identify-seat" />
            </div>
            {!searching ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">เลือกห้อง หรือพิมพ์รหัสนักเรียน ชื่อ หรือเลขที่ เพื่อค้นหา</p>
              : matches.length === 0 ? <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground" data-testid="identify-none">ไม่พบนักเรียนในห้องเรียนของรายการสอบนี้</p>
              : (
                <>
                  {matches.length > 1 && <p className="text-xs text-muted-foreground" data-testid="identify-count">พบ {matches.length} คน เลือกคนที่ถูกต้องด้วยตนเอง ตรวจรหัสนักเรียน ห้อง และเลขที่ให้ตรงกับกระดาษ</p>}
                  <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                    {matches.slice(0, MAX_SHOWN).map((c) => (
                      <li key={`${c.classroomId}-${c.id}`}>
                        <button type="button" onClick={() => setPicked(c)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50" data-testid="identify-option">
                          <span className="min-w-0"><span className="block truncate font-medium">{c.name}{c.id === current ? ' (จับคู่อยู่ตอนนี้)' : ''}</span><span className="block text-xs text-muted-foreground">รหัส {c.code ?? '–'} · {c.classroomName} · เลขที่ {c.number ?? '–'}</span></span>
                          <span className="shrink-0 text-xs font-medium text-primary">เลือก</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {matches.length > MAX_SHOWN && <p className="text-xs text-muted-foreground">แสดง {MAX_SHOWN} คนแรก พิมพ์เพิ่มเพื่อค้นให้แคบลง</p>}
                </>
              )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-primary/40 bg-primary/5 p-3" data-testid="identify-preview">
              <p className="flex items-center gap-2 font-semibold"><UserCheck className="size-4 text-primary" aria-hidden />{picked.name}</p>
              <dl className="mt-1 grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-xs text-muted-foreground">รหัสนักเรียน</dt><dd className="tabular-nums">{picked.code ?? '–'}</dd></div>
                <div><dt className="text-xs text-muted-foreground">ห้องเรียน</dt><dd>{picked.classroomName}</dd></div>
                <div><dt className="text-xs text-muted-foreground">เลขที่</dt><dd className="tabular-nums">{picked.number ?? '–'}</dd></div>
              </dl>
            </div>
            {sheets && (
              <div className="space-y-1.5" data-testid="identify-sheets">
                <p className="text-sm font-medium">รายการสอบนี้มีกระดาษไม่ระบุชื่อมากกว่าหนึ่งแบบ เลือกแบบที่ตรงกับกระดาษใบนี้</p>
                {sheets.map((s) => <label key={s.sheetId} className="flex items-center gap-2 rounded-lg border border-border p-2 text-sm"><input type="radio" name="sheet" checked={sheetId === s.sheetId} onChange={() => setSheetId(s.sheetId)} />{s.label}</label>)}
              </div>
            )}
            {conflict && (
              <div className="space-y-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm" role="alert" data-testid="identify-conflict">
                <p className="flex items-start gap-2 font-medium"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />นักเรียนคนนี้มีผลสแกนอยู่แล้ว {conflict.length} ใบ ระบบไม่จับคู่ซ้ำให้เอง</p>
                <ul className="list-disc space-y-0.5 pl-6">
                  {conflict.map((c) => <li key={c.id}>{c.sourceName}{c.sourcePage > 1 ? ` หน้า ${c.sourcePage}` : ''} · {stateLabel({ reviewState: c.reviewState, issues: [] }).label}{c.reviewedScore !== null ? ` · ${formatScore(c.reviewedScore)} คะแนน` : ''}</li>)}
                </ul>
                <p>ถ้ากระดาษใบนี้คือใบที่ต้องการใช้ ให้ระบุเหตุผลแล้วกด "ใช้กระดาษใบนี้แทนผลเดิม" ผลเดิมจะถูกเก็บไว้เป็นประวัติ ไม่ถูกลบ</p>
              </div>
            )}
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={300} placeholder={conflict ? 'เหตุผลที่ใช้กระดาษใบนี้แทนผลเดิม (จำเป็น)' : 'หมายเหตุ เช่น อ่านชื่อจากหัวกระดาษ (ไม่บังคับ)'} aria-label="เหตุผลหรือหมายเหตุ" data-testid="identify-reason" />
          </div>
        )}

        <DialogFooter>
          {picked && <Button type="button" variant="outline" onClick={reset} disabled={busy} data-testid="identify-back">เลือกคนอื่น</Button>}
          <Button type="button" variant="outline" onClick={() => close(false)} disabled={busy}>ยกเลิก</Button>
          {picked && (conflict
            ? <Button type="button" onClick={() => submit(true)} disabled={busy || reason.trim().length < 3} data-testid="identify-replace">ใช้กระดาษใบนี้แทนผลเดิม</Button>
            : <Button type="button" onClick={() => submit(false)} disabled={busy || (!!sheets && !sheetId)} data-testid="identify-confirm">{busy ? 'กำลังตรวจสอบ…' : 'ยืนยันการจับคู่'}</Button>)}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
