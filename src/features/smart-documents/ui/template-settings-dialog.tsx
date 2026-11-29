import { RotateCcw, Save } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'

import type { JsonObject, JsonValue } from '../core/index.ts'
import type { PageFormat } from '../editor/page-format.ts'
import { ExamLayoutOptions } from './exam-layout-options'
import type { LayoutStyle } from '../layouts/model.ts'

/**
 * Template Settings of the page-editing mode: page margins, paragraph
 * spacing and the justification of body text — for THIS document — and two
 * actions on the format as a whole:
 *
 *   คืนค่าต้นฉบับ          removes every page change of this document (the
 *                          text stays); the template is untouched
 *   บันทึกเป็นแม่แบบใหม่    saves the format as a NEW draft template; the
 *                          original template is never modified
 */

export interface TemplateSettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  style: LayoutStyle
  /** the template's own style, for showing what "คืนค่าต้นฉบับ" goes back to */
  templateStyle: LayoutStyle
  changed: boolean
  templateName: string
  busy: boolean
  onStyle: (change: PageFormat['style']) => void
  onReset: () => void
  onSaveAsTemplate: (name: string) => void
  /** an exam: its layout options, edited here as well as in the Exam Builder */
  exam?: { data: JsonObject; onSet: (key: string, value: JsonValue) => void }
}

const SIDES: [keyof LayoutStyle['marginsCm'], string][] = [['top', 'บน'], ['bottom', 'ล่าง'], ['left', 'ซ้าย'], ['right', 'ขวา']]

function NumberField({ label, unit, value, min, max, step, disabled, onCommit }: { label: string; unit: string; value: number; min: number; max: number; step: number; disabled: boolean; onCommit: (n: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Input type="number" aria-label={`${label} (${unit})`} className="h-8 w-20 px-2 text-right tabular-nums" min={min} max={max} step={step} disabled={disabled}
          key={value} defaultValue={value}
          onBlur={(e) => {
            const n = Number(e.target.value)
            if (Number.isFinite(n) && n !== value) onCommit(Math.min(max, Math.max(min, n)))
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        {unit}
      </span>
    </label>
  )
}

export function TemplateSettingsDialog({ open, onOpenChange, style, templateStyle, changed, templateName, busy, onStyle, onReset, onSaveAsTemplate, exam }: TemplateSettingsDialogProps) {
  const [name, setName] = useState(`${templateName} (รูปแบบของฉัน)`)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" data-testid="template-settings">
        <DialogHeader>
          <DialogTitle>ตั้งค่าหน้ากระดาษและแม่แบบ</DialogTitle>
          <DialogDescription>การตั้งค่านี้มีผลกับเอกสารฉบับนี้เท่านั้น แม่แบบต้นฉบับไม่ถูกแก้ไข — กระดาษ A4 แนวตั้ง</DialogDescription>
        </DialogHeader>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted-foreground">ขอบกระดาษ</h3>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2">
            {SIDES.map(([side, label]) => (
              <NumberField key={side} label={label} unit="ซม." value={style.marginsCm[side]} min={0.5} max={6} step={0.25} disabled={busy} onCommit={(n) => onStyle({ marginsCm: { [side]: n } })} />
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted-foreground">ย่อหน้า</h3>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2">
            <NumberField label="ระยะก่อนย่อหน้า" unit="pt" value={style.paragraphBeforePt} min={0} max={48} step={1} disabled={busy} onCommit={(n) => onStyle({ paragraphBeforePt: n })} />
            <NumberField label="ระยะหลังย่อหน้า" unit="pt" value={style.paragraphAfterPt} min={0} max={48} step={1} disabled={busy} onCommit={(n) => onStyle({ paragraphAfterPt: n })} />
            <NumberField label="ย่อหน้าบรรทัดแรก" unit="ซม." value={style.firstLineCm} min={0} max={5} step={0.25} disabled={busy} onCommit={(n) => onStyle({ firstLineCm: n })} />
            <NumberField label="ระยะบรรทัด" unit="เท่า" value={style.lineSpacing} min={0.8} max={3} step={0.05} disabled={busy} onCommit={(n) => onStyle({ lineSpacing: n })} />
          </div>
          <label className="flex items-center justify-between gap-2 text-sm">
            <span>การจัดเนื้อความ</span>
            <NativeSelect aria-label="การจัดเนื้อความ" className="h-8 w-56 text-xs" disabled={busy} value={style.justify} onChange={(e) => onStyle({ justify: e.target.value as LayoutStyle['justify'] })}>
              <option value="both">กระจายแบบเต็มแนว (Justify) — ค่าเริ่มต้น</option>
              <option value="left">ชิดซ้าย</option>
              <option value="thai-distribute">กระจายแบบไทย (Thai Distributed)</option>
            </NativeSelect>
          </label>
        </section>

        {exam && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-muted-foreground">รูปแบบข้อสอบ</h3>
            <ExamLayoutOptions data={exam.data} disabled={busy} onSet={exam.onSet} />
          </section>
        )}

        <section className="space-y-2 rounded-xl border border-border p-3">
          <h3 className="text-xs font-semibold text-muted-foreground">คืนค่าต้นฉบับ</h3>
          <p className="text-xs text-muted-foreground">
            กลับไปใช้รูปแบบของแม่แบบ ({templateStyle.fontFamily} {templateStyle.fontSizePt} pt · บรรทัด {templateStyle.lineSpacing} · ขอบซ้าย {templateStyle.marginsCm.left} ซม.) — ข้อความที่แก้ไว้ไม่หาย และย้อนกลับได้ด้วยปุ่มเลิกทำ
          </p>
          <Button type="button" variant="outline" size="sm" disabled={busy || !changed} onClick={onReset} data-testid="reset-format"><RotateCcw />คืนค่ารูปแบบของแม่แบบ</Button>
        </section>

        <section className="space-y-2 rounded-xl border border-border p-3">
          <h3 className="text-xs font-semibold text-muted-foreground">บันทึกรูปแบบเป็นแม่แบบใหม่</h3>
          <p className="text-xs text-muted-foreground">สร้างแม่แบบฉบับร่างที่ใช้รูปแบบหน้ากระดาษนี้เป็นค่าเริ่มต้น แม่แบบเดิมยังอยู่ตามเดิม (แม่แบบใหม่ต้องผ่านการตรวจก่อนเผยแพร่ให้ผู้อื่นใช้)</p>
          <div className="flex gap-2">
            <Input aria-label="ชื่อแม่แบบใหม่" value={name} onChange={(e) => setName(e.target.value)} className="h-9" />
            <Button type="button" size="sm" disabled={busy || name.trim() === ''} onClick={() => onSaveAsTemplate(name.trim())} data-testid="save-as-template"><Save />บันทึก</Button>
          </div>
        </section>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
