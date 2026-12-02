import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import type { StaffCandidate } from '../school-templates/staff-from-file.ts'

/**
 * People named in a school template's file, against the existing staff directory. Who is already
 * there is shown and left alone; outside advisers are not offered as staff; the rest are offered
 * ticked, and nothing is added until the teacher confirms.
 */
export function StaffCandidatesDialog({ candidates, busy, onAdd, onClose }: {
  candidates: StaffCandidate[]
  busy: boolean
  onAdd: (chosen: StaffCandidate[]) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(candidates.filter((c) => c.status === 'new').map((c) => c.key)))
  const count = (s: StaffCandidate['status']) => candidates.filter((c) => c.status === s).length
  const toggle = (key: string) => setChosen((now) => {
    const next = new Set(now)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })
  const label = { new: 'ยังไม่มีในทะเบียน', exists: 'มีในทะเบียนแล้ว — ไม่เพิ่มซ้ำ', similar: 'ชื่อคล้ายคนในทะเบียน — ตรวจก่อน อาจเป็นคนเดียวกัน', external: 'บุคคลภายนอก / ไม่ใช่ชื่อบุคลากร — ไม่เพิ่ม' } as const
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl" data-testid="staff-candidates">
        <DialogHeader>
          <DialogTitle>นำรายชื่อจากไฟล์เข้าทะเบียนบุคลากร</DialogTitle>
          <DialogDescription>ตรวจชื่อซ้ำกับทะเบียนเดิมแล้ว: ใหม่ {count('new')} · มีอยู่แล้ว {count('exists')} · ชื่อคล้าย {count('similar')} · บุคคลภายนอก {count('external')} — เพิ่มเฉพาะคนที่เลือก ข้อมูลเดิมในทะเบียนไม่ถูกแก้</DialogDescription>
        </DialogHeader>
        <ul className="max-h-[55vh] space-y-1 overflow-y-auto pr-1 text-sm">
          {candidates.map((c) => (
            <li key={c.key} className="flex items-start gap-2 rounded-lg border border-border px-2.5 py-1.5" data-testid="staff-candidate" data-status={c.status}>
              <input type="checkbox" className="mt-1" aria-label={c.name} disabled={c.status === 'exists' || c.status === 'external' || busy} checked={chosen.has(c.key)} onChange={() => toggle(c.key)} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{c.name}</span>
                <span className="block text-xs text-muted-foreground">{c.positions.join(' · ') || '—'} · {label[c.status]}{c.similarTo ? ` (${c.similarTo})` : ''}</span>
              </span>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>ข้าม</Button>
          <Button type="button" disabled={busy || chosen.size === 0} onClick={() => onAdd(candidates.filter((c) => chosen.has(c.key)))} data-testid="staff-candidates-add">เพิ่ม {chosen.size} คนเข้าทะเบียน</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
