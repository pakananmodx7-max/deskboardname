import { ArrowDown, ArrowUp, Bold, Italic, Plus, Trash2, Underline, Upload } from 'lucide-react'
import { useId, useRef, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { FONT_LABELS } from './fonts'
import { BLOCK_LABELS, MIN_MARGIN, newId, type Align, type Block, type FontFamily, type PageSetup, type QuestionBlock, type TableBlock, type WrittenDoc } from './model'

/** Right-hand panel: the properties of the selected block, or the page setup when nothing is selected. */
export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId()
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">{label}</label>
      {children(id)}
      {hint && <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Num({ label, value, onChange, min, max, step = 1, hint, testId, disabled }: { label: string; value: number | null; onChange: (n: number | null) => void; min: number; max: number; step?: number; hint?: string; testId?: string; disabled?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <Input id={id} type="number" inputMode="decimal" data-testid={testId} disabled={disabled} min={min} max={max} step={step} value={value ?? ''} className="h-9"
          onChange={(e) => {
            if (e.target.value === '') return onChange(null)
            const n = Number(e.target.value)
            if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
          }} />
      )}
    </Field>
  )
}

function Check({ label, checked, onChange, testId, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string; disabled?: boolean }) {
  return (
    <label className="flex min-h-9 items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-[var(--primary)]" data-testid={testId} disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}

function AlignSelect({ value, onChange, disabled }: { value: Align; onChange: (a: Align) => void; disabled?: boolean }) {
  return (
    <Field label="การจัดแนว">
      {(id) => (
        <NativeSelect id={id} data-testid="prop-align" disabled={disabled} value={value} onChange={(e) => onChange(e.target.value as Align)} className="h-9">
          <option value="left">ชิดซ้าย</option><option value="center">กึ่งกลาง</option><option value="right">ชิดขวา</option>
        </NativeSelect>
      )}
    </Field>
  )
}

function FontSelect({ value, onChange, allowInherit, disabled, testId }: { value: FontFamily | null; onChange: (f: FontFamily | null) => void; allowInherit?: boolean; disabled?: boolean; testId?: string }) {
  return (
    <Field label="แบบอักษร">
      {(id) => (
        <NativeSelect id={id} data-testid={testId} disabled={disabled} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as FontFamily | null)} className="h-9">
          {allowInherit && <option value="">ตามเอกสาร</option>}
          <option value="sarabun">{FONT_LABELS.sarabun}</option><option value="noto">{FONT_LABELS.noto}</option>
        </NativeSelect>
      )}
    </Field>
  )
}

const Toggle = ({ on, onClick, label, children, disabled }: { on: boolean; onClick: () => void; label: string; children: ReactNode; disabled?: boolean }) => (
  <button type="button" aria-pressed={on} aria-label={label} title={label} disabled={disabled} onClick={onClick}
    className={cn('grid size-9 place-items-center rounded-lg border text-sm transition', on ? 'border-primary bg-primary/10 text-primary' : 'border-border bg-card hover:bg-accent')}>{children}</button>
)

export interface BlockPropsProps {
  block: Block
  /** the printed number of the question, when the block is one */
  number: number | null
  disabled: boolean
  uploading: boolean
  onPatch: (patch: Partial<Block>, key?: string) => void
  onUpload: (file: File) => void
  contentWidth: number
}

function resizeCells(t: TableBlock, rows: number, cols: number): string[][] {
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => t.cells[r]?.[c] ?? ''))
}

export function BlockProps({ block: b, number, disabled, uploading, onPatch, onUpload, contentWidth }: BlockPropsProps) {
  const file = useRef<HTMLInputElement>(null)
  const set = (patch: Record<string, unknown>, key?: string) => onPatch(patch as Partial<Block>, key ? `${b.id}:${key}` : undefined)
  const text = (label: string, k: string, rows = 3, hint?: string) => (
    <Field label={label} hint={hint}>
      {(id) => <Textarea id={id} data-testid={`prop-${k}`} disabled={disabled} rows={rows} value={(b as unknown as Record<string, string>)[k] ?? ''} onChange={(e) => set({ [k]: e.target.value }, k)} />}
    </Field>
  )
  const line = (label: string, k: string) => (
    <Field label={label}>
      {(id) => <Input id={id} data-testid={`prop-${k}`} disabled={disabled} className="h-9" value={(b as unknown as Record<string, string>)[k] ?? ''} onChange={(e) => set({ [k]: e.target.value }, k)} />}
    </Field>
  )

  return (
    <div className="space-y-3" data-testid="written-block-props" data-block-type={b.type}>
      <p className="text-sm font-semibold">{BLOCK_LABELS[b.type]}{b.type === 'question' && number !== null ? ` ข้อ ${number}` : ''}</p>

      {b.type === 'text' && (
        <>
          {text('ข้อความ', 'text', 5)}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="รูปแบบตัวอักษร">
            <Toggle on={b.bold} disabled={disabled} label="ตัวหนา" onClick={() => set({ bold: !b.bold })}><Bold className="size-4" /></Toggle>
            <Toggle on={b.italic} disabled={disabled} label="ตัวเอียง" onClick={() => set({ italic: !b.italic })}><Italic className="size-4" /></Toggle>
            <Toggle on={b.underline} disabled={disabled} label="ขีดเส้นใต้" onClick={() => set({ underline: !b.underline })}><Underline className="size-4" /></Toggle>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FontSelect allowInherit disabled={disabled} testId="prop-font" value={b.font} onChange={(f) => set({ font: f })} />
            <Num label="ขนาดอักษร (pt)" hint="0 = ตามเอกสาร" disabled={disabled} testId="prop-size" value={b.size} min={0} max={48} onChange={(n) => set({ size: n ?? 0 }, 'size')} />
            <AlignSelect disabled={disabled} value={b.align} onChange={(a) => set({ align: a })} />
            <Num label="ระยะบรรทัด (เท่า)" disabled={disabled} value={b.lineHeight} min={1} max={3} step={0.05} onChange={(n) => set({ lineHeight: n ?? 1.45 }, 'lh')} />
            <Num label="ระยะระหว่างย่อหน้า (มม.)" disabled={disabled} value={b.paraGap} min={0} max={20} step={0.5} onChange={(n) => set({ paraGap: n ?? 0 }, 'pg')} />
            <Num label="ระยะขอบใน (มม.)" disabled={disabled} value={b.pad} min={0} max={15} step={0.5} onChange={(n) => set({ pad: n ?? 0 }, 'pad')} />
          </div>
          <div className="flex items-center gap-3">
            <Field label="สีตัวอักษร">{(id) => <input id={id} type="color" disabled={disabled} className="h-9 w-14 rounded-lg border border-border bg-card" value={b.color} onChange={(e) => set({ color: e.target.value }, 'color')} />}</Field>
            <Check label="มีกรอบ" disabled={disabled} checked={b.border} onChange={(v) => set({ border: v })} />
          </div>
        </>
      )}

      {b.type === 'heading' && (
        <>
          {text('ข้อความหัวข้อ', 'text', 2)}
          <div className="grid grid-cols-2 gap-2">
            <Field label="ระดับหัวข้อ">
              {(id) => <NativeSelect id={id} data-testid="prop-level" disabled={disabled} className="h-9 w-full min-w-0" value={String(b.level)} onChange={(e) => set({ level: Number(e.target.value) })}><option value="1">ระดับ 1 (ใหญ่)</option><option value="2">ระดับ 2</option><option value="3">ระดับ 3</option></NativeSelect>}
            </Field>
            <AlignSelect disabled={disabled} value={b.align} onChange={(a) => set({ align: a })} />
          </div>
        </>
      )}

      {b.type === 'instructions' && <>{line('หัวข้อ', 'title')}{text('คำชี้แจง', 'text', 5)}</>}

      {b.type === 'question' && <QuestionProps b={b} disabled={disabled} set={set} text={text} />}

      {b.type === 'lines' && (
        <div className="grid grid-cols-2 gap-2">
          <Num label="จำนวนเส้น" disabled={disabled} testId="prop-lines" value={b.lines} min={1} max={60} onChange={(n) => set({ lines: n ?? 1 }, 'lines')} />
          <Num label="ระยะห่างเส้น (มม.)" disabled={disabled} value={b.lineGap} min={5} max={20} step={0.5} onChange={(n) => set({ lineGap: n ?? 8 }, 'lg')} />
        </div>
      )}

      {b.type === 'box' && <>{line('ข้อความกำกับ (ไม่บังคับ)', 'label')}<Num label="ความสูง (มม.)" disabled={disabled} testId="prop-h" value={b.h} min={10} max={250} onChange={(n) => set({ h: n ?? 40 }, 'h')} /></>}

      {b.type === 'table' && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Num label="แถว" disabled={disabled} testId="prop-rows" value={b.rows} min={1} max={30} onChange={(n) => { const rows = Math.round(n ?? 1); set({ rows, cells: resizeCells(b, rows, b.cols) }) }} />
            <Num label="คอลัมน์" disabled={disabled} testId="prop-cols" value={b.cols} min={1} max={8} onChange={(n) => { const cols = Math.round(n ?? 1); set({ cols, cells: resizeCells(b, b.rows, cols) }) }} />
            <Num label="สูงแถว (มม.)" disabled={disabled} value={b.rowHeight} min={5} max={40} onChange={(n) => set({ rowHeight: n ?? 8 }, 'rh')} />
          </div>
          <Check label="แถวแรกเป็นหัวตาราง" disabled={disabled} checked={b.headerRow} onChange={(v) => set({ headerRow: v })} />
          <div className="overflow-x-auto">
            <table className="w-full border-collapse" aria-label="ข้อความในตาราง">
              <tbody>
                {Array.from({ length: b.rows }, (_, r) => (
                  <tr key={r}>
                    {Array.from({ length: b.cols }, (_, c) => (
                      <td key={c} className="p-0.5">
                        <input aria-label={`แถว ${r + 1} คอลัมน์ ${c + 1}`} data-testid={`prop-cell-${r}-${c}`} disabled={disabled} className="h-8 w-full min-w-14 rounded border border-border bg-card px-1.5 text-xs" value={b.cells[r]?.[c] ?? ''}
                          onChange={(e) => { const cells = resizeCells(b, b.rows, b.cols); cells[r][c] = e.target.value; set({ cells }, `cell${r}-${c}`) }} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {(b.type === 'image' || b.type === 'map') && (
        <>
          <input ref={file} type="file" accept="image/png,image/jpeg" className="sr-only" data-testid="prop-image-file" aria-label="เลือกไฟล์รูปภาพ" onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = '' }} />
          <Button type="button" variant="outline" size="sm" disabled={disabled || uploading} onClick={() => file.current?.click()}><Upload className="size-4" />{uploading ? 'กำลังอัปโหลด…' : b.path ? 'เปลี่ยนรูปภาพ' : 'อัปโหลดรูปภาพ'}</Button>
          <p className="text-[11px] leading-snug text-muted-foreground">ไฟล์ PNG หรือ JPG ไม่เกิน 2 MB เก็บในพื้นที่ส่วนตัวของคุณครู นักเรียนเปิดไม่ได้</p>
          {line('คำบรรยายใต้ภาพ', 'caption')}
          <div className="grid grid-cols-2 gap-2">
            <Num label="ความสูง (มม.)" disabled={disabled} testId="prop-h" value={b.h} min={10} max={250} onChange={(n) => set({ h: n ?? 50 }, 'h')} />
            <AlignSelect disabled={disabled} value={b.align} onChange={(a) => set({ align: a })} />
          </div>
        </>
      )}

      {b.type === 'drawing' && (
        <>
          {line('ข้อความกำกับ', 'label')}
          <Num label="ความสูง (มม.)" disabled={disabled} testId="prop-h" value={b.h} min={10} max={250} onChange={(n) => set({ h: n ?? 60 }, 'h')} />
          <Check label="แสดงตารางกริด (สำหรับกราฟ)" disabled={disabled} checked={b.grid} onChange={(v) => set({ grid: v })} />
        </>
      )}

      {b.type === 'score' && <>{line('หัวข้อช่องคะแนน', 'label')}<p className="text-[11px] leading-snug text-muted-foreground">ช่องคะแนนรายข้อและคะแนนรวมสร้างจากคำถามในเอกสารโดยอัตโนมัติ สำหรับครูผู้ตรวจกรอกเท่านั้น</p></>}
      {b.type === 'signature' && <>{line('ข้อความใต้เส้น', 'label')}<AlignSelect disabled={disabled} value={b.align} onChange={(a) => set({ align: a })} /></>}
      {b.type === 'divider' && (
        <>
          <Num label="ความหนาเส้น (มม.)" disabled={disabled} value={b.thickness} min={0.1} max={2} step={0.1} onChange={(n) => set({ thickness: n ?? 0.3 }, 'th')} />
          <Check label="เส้นประ" disabled={disabled} checked={b.dashed} onChange={(v) => set({ dashed: v })} />
        </>
      )}
      {b.type === 'break' && <p className="text-sm text-muted-foreground">เนื้อหาถัดจากนี้จะเริ่มที่หน้าใหม่</p>}

      {b.type !== 'break' && (
        <fieldset className="space-y-2 border-t border-border pt-3">
          <legend className="sr-only">ตำแหน่งและขนาด</legend>
          <p className="text-xs font-semibold text-muted-foreground">ตำแหน่งและขนาด</p>
          <div className="grid grid-cols-3 gap-2">
            <Num label="ห่างขอบซ้าย" disabled={disabled} testId="prop-x" value={b.x} min={0} max={Math.max(0, contentWidth - 20)} onChange={(n) => set({ x: n ?? 0 }, 'x')} />
            <Num label="กว้าง (มม.)" disabled={disabled} testId="prop-w" value={b.w} min={0} max={contentWidth} onChange={(n) => set({ w: n ?? 0 }, 'w')} />
            <Num label="เว้นด้านบน" disabled={disabled} testId="prop-gap" value={b.gap} min={0} max={60} step={0.5} onChange={(n) => set({ gap: n ?? 0 }, 'gap')} />
          </div>
          <p className="text-[11px] leading-snug text-muted-foreground">หน่วยเป็นมิลลิเมตร ความกว้าง 0 = เต็มถึงขอบขวา</p>
        </fieldset>
      )}
    </div>
  )
}

function QuestionProps({ b, disabled, set, text }: { b: QuestionBlock; disabled: boolean; set: (patch: Record<string, unknown>, key?: string) => void; text: (label: string, k: string, rows?: number, hint?: string) => ReactNode }) {
  const subs = b.subs
  const patchSub = (i: number, patch: Record<string, unknown>, key: string) => set({ subs: subs.map((s, j) => (j === i ? { ...s, ...patch } : s)) }, `sub${i}${key}`)
  const moveSub = (i: number, d: number) => { const next = [...subs]; const [s] = next.splice(i, 1); next.splice(i + d, 0, s); set({ subs: next }) }
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Num label="เลขข้อ" hint="เว้นว่าง = เรียงอัตโนมัติ" disabled={disabled} testId="prop-number" value={b.number} min={1} max={999} onChange={(n) => set({ number: n === null ? null : Math.round(n) }, 'number')} />
        <Num label="คะแนนเต็ม" disabled={disabled} testId="prop-score" value={b.score} min={0} max={1000} step={0.5} onChange={(n) => set({ score: n }, 'score')} />
      </div>
      {text('โจทย์', 'text', 4, 'กระดาษคำตอบ (ไม่มีโจทย์) จะไม่พิมพ์ข้อความนี้')}
      {text('คำชี้แจงของข้อ (ไม่บังคับ)', 'note', 2)}
      <div className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">ข้อย่อย</p>
        {subs.map((s, i) => (
          <div key={s.id} className="space-y-1.5 rounded-lg border border-border p-2" data-testid="prop-sub">
            <Textarea aria-label={`โจทย์ข้อย่อยที่ ${i + 1}`} disabled={disabled} rows={2} value={s.text} onChange={(e) => patchSub(i, { text: e.target.value }, 't')} />
            <div className="flex items-end gap-1.5">
              <div className="w-24"><Num label="คะแนน" disabled={disabled} value={s.score} min={0} max={1000} step={0.5} onChange={(n) => patchSub(i, { score: n }, 's')} /></div>
              <Button type="button" variant="outline" size="icon" className="size-9" disabled={disabled || i === 0} aria-label="เลื่อนข้อย่อยขึ้น" onClick={() => moveSub(i, -1)}><ArrowUp className="size-4" /></Button>
              <Button type="button" variant="outline" size="icon" className="size-9" disabled={disabled || i === subs.length - 1} aria-label="เลื่อนข้อย่อยลง" onClick={() => moveSub(i, 1)}><ArrowDown className="size-4" /></Button>
              <Button type="button" variant="outline" size="icon" className="size-9" disabled={disabled} aria-label="ลบข้อย่อย" onClick={() => set({ subs: subs.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></Button>
            </div>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" data-testid="prop-add-sub" disabled={disabled || subs.length >= 10} onClick={() => set({ subs: [...subs, { id: newId('s'), text: '', score: null }] })}><Plus className="size-4" />เพิ่มข้อย่อย</Button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="พื้นที่คำตอบ">
          {(id) => <NativeSelect id={id} data-testid="prop-answer" disabled={disabled} className="h-9 w-full min-w-0" value={b.answer} onChange={(e) => set({ answer: e.target.value })}><option value="lines">เส้นบรรทัด</option><option value="box">กรอบว่าง</option><option value="none">ไม่มี (ใช้บล็อกแยก)</option></NativeSelect>}
        </Field>
        <Num label="สูงพื้นที่คำตอบ (มม.)" disabled={disabled || b.answer === 'none'} testId="prop-answer-height" value={b.answerHeight} min={8} max={250} onChange={(n) => set({ answerHeight: n ?? 40 }, 'ah')} />
        {b.answer === 'lines' && <Num label="ระยะห่างเส้น (มม.)" disabled={disabled} value={b.lineGap} min={5} max={20} step={0.5} onChange={(n) => set({ lineGap: n ?? 8 }, 'lg')} />}
      </div>
      <Check label="มีช่องคะแนนของครูประจำข้อ" disabled={disabled} testId="prop-score-cell" checked={b.scoreCell} onChange={(v) => set({ scoreCell: v })} />
      {text('แนวการให้คะแนน (สำหรับครู ไม่พิมพ์ลงกระดาษ)', 'rubric', 3)}
    </>
  )
}

export function PageProps({ doc, disabled, onChange }: { doc: WrittenDoc; disabled: boolean; onChange: (next: WrittenDoc, key?: string) => void }) {
  const p = doc.page
  const page = (patch: Partial<PageSetup>, key?: string) => onChange({ ...doc, page: { ...p, ...patch } }, key ? `page:${key}` : undefined)
  const margin = (k: keyof PageSetup['margin'], n: number | null) => page({ margin: { ...p.margin, [k]: n ?? MIN_MARGIN } }, `m-${k}`)
  return (
    <div className="space-y-3" data-testid="written-page-props">
      <p className="text-sm font-semibold">ตั้งค่าหน้ากระดาษ</p>
      <Field label="รูปแบบเอกสาร" hint="กระดาษคำตอบพิมพ์เฉพาะเลขข้อ คะแนน และพื้นที่เขียนตอบ">
        {(id) => <NativeSelect id={id} data-testid="page-kind" disabled={disabled} className="h-9 w-full min-w-0" value={doc.kind} onChange={(e) => onChange({ ...doc, kind: e.target.value as WrittenDoc['kind'] })}><option value="exam">ข้อสอบพร้อมพื้นที่เขียนตอบ</option><option value="answer">กระดาษคำตอบ (ไม่มีโจทย์)</option></NativeSelect>}
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="ขนาดกระดาษ">{(id) => <NativeSelect id={id} data-testid="page-size" disabled={disabled} className="h-9 w-full min-w-0" value={p.size} onChange={(e) => page({ size: e.target.value as PageSetup['size'] })}><option value="a4">A4</option><option value="a5">A5</option></NativeSelect>}</Field>
        <Field label="การวางแนว">{(id) => <NativeSelect id={id} data-testid="page-orientation" disabled={disabled} className="h-9 w-full min-w-0" value={p.orientation} onChange={(e) => page({ orientation: e.target.value as PageSetup['orientation'] })}><option value="portrait">แนวตั้ง</option><option value="landscape">แนวนอน</option></NativeSelect>}</Field>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-xs font-medium text-muted-foreground">ระยะขอบ (มม.) อย่างน้อย {MIN_MARGIN}</legend>
        <div className="grid grid-cols-4 gap-1.5">
          <Num label="บน" disabled={disabled} testId="page-margin-top" value={p.margin.top} min={MIN_MARGIN} max={50} onChange={(n) => margin('top', n)} />
          <Num label="ล่าง" disabled={disabled} value={p.margin.bottom} min={MIN_MARGIN} max={50} onChange={(n) => margin('bottom', n)} />
          <Num label="ซ้าย" disabled={disabled} testId="page-margin-left" value={p.margin.left} min={MIN_MARGIN} max={50} onChange={(n) => margin('left', n)} />
          <Num label="ขวา" disabled={disabled} value={p.margin.right} min={MIN_MARGIN} max={50} onChange={(n) => margin('right', n)} />
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-2">
        <FontSelect disabled={disabled} testId="page-font" value={p.font} onChange={(f) => page({ font: f ?? 'sarabun' })} />
        <Num label="ขนาดอักษรหลัก (pt)" disabled={disabled} testId="page-font-size" value={p.fontSize} min={10} max={24} onChange={(n) => page({ fontSize: n ?? 14 }, 'fs')} />
      </div>
      <Field label="หัวกระดาษ">{(id) => <Input id={id} data-testid="page-header" disabled={disabled} className="h-9" value={p.header} onChange={(e) => page({ header: e.target.value }, 'header')} />}</Field>
      <Field label="ท้ายกระดาษ">{(id) => <Input id={id} data-testid="page-footer" disabled={disabled} className="h-9" value={p.footer} onChange={(e) => page({ footer: e.target.value }, 'footer')} />}</Field>
      <Check label="แสดงเลขหน้า" disabled={disabled} testId="page-numbers" checked={p.pageNumbers} onChange={(v) => page({ pageNumbers: v })} />
      <Check label="แถบข้อมูลนักเรียนทุกหน้า (ชื่อ ห้อง เลขที่ รหัส)" disabled={disabled} testId="page-strip" checked={p.studentStrip} onChange={(v) => page({ studentStrip: v })} />
      <Check label="QR และเครื่องหมายมุมทุกหน้า" disabled={disabled} testId="page-qr" checked={p.qr} onChange={(v) => page({ qr: v })} />
      <p className="text-[11px] leading-snug text-muted-foreground">QR เก็บเฉพาะรหัสกระดาษและเลขหน้า ไม่มีชื่อหรือรหัสนักเรียน ใช้ผูกทุกหน้าเข้ากับนักเรียนและรายการสอบเดียวกันตอนตรวจ</p>
      <Num label="เลขข้อเริ่มต้น" disabled={disabled} testId="page-start-number" value={doc.startNumber} min={1} max={900} onChange={(n) => onChange({ ...doc, startNumber: Math.round(n ?? 1) }, 'start')} />
    </div>
  )
}
