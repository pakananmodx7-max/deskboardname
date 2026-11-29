import { ListPlus } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

import type { DocumentCommand, JsonObject } from '../core/index.ts'
import { addToListCommand, CURRICULUM_KIND_LABELS, curriculumOf, parseCurriculumList, pickCommand, type CurriculumEntry } from '../lesson/curriculum.ts'

/**
 * "เลือกจากรายการหลักสูตร" (Phase 5C, ADR-0026 §3). The teacher picks
 * standards, indicators, local competencies, behaviours and careers from:
 *   - the list imported into this plan (paste the school's list here)
 *   - entries used in the teacher's other lesson plans
 * Codes are what the list says — never generated. Until the Local
 * Curriculum Registry exists (migration awaiting approval), the imported
 * list is kept inside this plan.
 */

export function LessonCurriculumDialog({ data, previous, onClose, onApply }: {
  data: JsonObject
  previous: CurriculumEntry[]
  onClose: () => void
  onApply: (build: (data: JsonObject) => DocumentCommand | null, summary: string) => void
}) {
  const [paste, setPaste] = useState('')
  const parsed = useMemo(() => (paste.trim() ? parseCurriculumList(paste) : null), [paste])
  const listed = curriculumOf(data)
  const entries = useMemo(() => {
    const all = [...(parsed?.entries ?? []), ...listed, ...previous]
    const seen = new Set<string>()
    return all.filter((e) => {
      const key = `${e.kind}|${e.code}|${e.text.replace(/\s+/g, '')}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [parsed, listed, previous])
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const kinds = Object.keys(CURRICULUM_KIND_LABELS) as (keyof typeof CURRICULUM_KIND_LABELS)[]

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="lesson-curriculum">
        <DialogHeader>
          <DialogTitle>เลือกจากรายการหลักสูตร</DialogTitle>
          <DialogDescription>
            วางรายการมาตรฐาน ตัวชี้วัด สมรรถนะท้องถิ่น พฤติกรรมบ่งชี้ หรืออาชีพจากหลักสูตรของโรงเรียน หรือเลือกจากแผนเดิมของคุณ — รหัสเป็นไปตามที่รายการเขียนไว้ ระบบไม่สร้างรหัสเอง
          </DialogDescription>
        </DialogHeader>
        <textarea aria-label="รายการหลักสูตรที่จะนำเข้า" value={paste} onChange={(e) => setPaste(e.target.value)} rows={4}
          placeholder={'มาตรฐาน ส 4.2 …\nส 4.2 ม.4–6/1 …\nสมรรถนะท้องถิ่น\n…\nพฤติกรรมบ่งชี้\n…'}
          className="w-full resize-y rounded-xl border border-input bg-background p-3 font-mono text-xs outline-none focus-visible:border-primary" data-testid="curriculum-paste" />
        {parsed && parsed.skipped.length > 0 && <p className="text-xs text-amber-800">{parsed.skipped.length} บรรทัดไม่รู้ว่าเป็นรายการชนิดใด — ใส่หัวข้อ เช่น "ตัวชี้วัด" ไว้ด้านบน</p>}
        <div className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-border p-2" data-testid="curriculum-entries">
          {entries.length === 0 && <p className="p-2 text-xs text-muted-foreground">ยังไม่มีรายการ — วางรายการจากหลักสูตรของโรงเรียนด้านบน</p>}
          {kinds.map((kind) => {
            const rows = entries.map((e, i) => ({ e, i })).filter((x) => x.e.kind === kind)
            if (!rows.length) return null
            return (
              <div key={kind}>
                <p className="text-xs font-semibold">{CURRICULUM_KIND_LABELS[kind]}</p>
                {rows.map(({ e, i }) => (
                  <label key={i} className={cn('flex items-start gap-2 rounded-lg px-2 py-1 text-xs hover:bg-muted/60', picked.has(i) && 'bg-primary/10')}>
                    <input type="checkbox" className="mt-0.5" checked={picked.has(i)} onChange={(ev) => setPicked((s) => { const n = new Set(s); if (ev.target.checked) n.add(i); else n.delete(i); return n })} />
                    <span className="min-w-0 flex-1">{e.code && <b className="mr-1">{e.code}</b>}{e.text}<span className="ml-1 text-muted-foreground">· {e.source}</span></span>
                  </label>
                ))}
              </div>
            )
          })}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>ปิด</Button>
          {parsed && parsed.entries.length > 0 && (
            <Button type="button" variant="outline" data-testid="curriculum-keep"
              onClick={() => onApply((d) => addToListCommand(d, parsed.entries), `เก็บรายการหลักสูตร ${parsed.entries.length} รายการไว้ในแผนนี้แล้ว`)}>เก็บรายการไว้ในแผน</Button>
          )}
          <Button type="button" disabled={!picked.size} data-testid="curriculum-pick"
            onClick={() => {
              const chosen = entries.filter((_, i) => picked.has(i))
              const fresh = parsed?.entries.filter((e) => chosen.includes(e)) ?? []
              onApply((d) => {
                const keep = fresh.length ? addToListCommand(d, fresh) : null
                const pick = pickCommand(d, chosen)
                const commands = [keep, pick].filter((c): c is DocumentCommand => !!c)
                return commands.length === 0 ? null : commands.length === 1 ? commands[0] : { type: 'batch', commands: commands.flatMap((c) => (c.type === 'batch' ? c.commands : [c])) }
              }, `เพิ่ม ${chosen.length} รายการลงในแผนแล้ว`)
            }}><ListPlus />เพิ่ม {picked.size} รายการที่เลือก</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
