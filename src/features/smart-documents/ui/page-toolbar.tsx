import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Check, Italic, Loader2, Redo2, Settings2, Underline, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import { EDITOR_FONT_SIZES, EDITOR_FONTS, EDITOR_LINE_SPACINGS, type FieldMark, type PageFormat } from '../editor/page-format.ts'
import type { Align, LayoutStyle } from '../layouts/model.ts'

/**
 * Toolbar of the page-editing mode. Two kinds of control, kept visibly apart:
 *
 *   whole document   font, size, line spacing, first-line indent — the page
 *                    format of THIS document
 *   selected text    bold / italic / underline / alignment of the mapped
 *                    field the cursor is in; disabled until one is selected
 *
 * It is not a word processor: there is no free-form selection formatting,
 * no tables, no pictures. Those are done in Microsoft Word after export.
 */

export interface PageToolbarProps {
  style: LayoutStyle
  /** mark of the selected field, or null when no mapped field is selected */
  mark: FieldMark | null
  selectedLabel: string | null
  /** false when the template does not declare a page format (imported file, custom form) */
  formatSupported: boolean
  disabled: boolean
  canUndo: boolean
  canRedo: boolean
  saving: boolean
  revision: number
  onUndo: () => void
  onRedo: () => void
  onStyle: (change: PageFormat['style']) => void
  onMark: (change: Partial<Omit<FieldMark, 'path'>>) => void
  onSettings: () => void
}

function Tool({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={cn('inline-flex size-8 items-center justify-center rounded-lg text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-4', active && 'bg-primary/10 text-primary')}>
      {children}
    </button>
  )
}

const Divider = () => <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
const selectClass = 'h-8 rounded-lg px-2 text-xs shadow-none'

const ALIGNS: [Align, string, ReactNode][] = [
  ['left', 'ชิดซ้าย', <AlignLeft key="l" />], ['center', 'กึ่งกลาง', <AlignCenter key="c" />],
  ['right', 'ชิดขวา', <AlignRight key="r" />], ['justify', 'กระจายแบบเต็มแนว (Justify)', <AlignJustify key="j" />],
]

export function PageToolbar(props: PageToolbarProps) {
  const { style, mark, disabled, formatSupported } = props
  const page = disabled || !formatSupported
  const text = page || !mark
  const fonts = EDITOR_FONTS.includes(style.fontFamily as (typeof EDITOR_FONTS)[number]) ? EDITOR_FONTS : [style.fontFamily, ...EDITOR_FONTS]
  const sizes = EDITOR_FONT_SIZES.includes(style.fontSizePt as (typeof EDITOR_FONT_SIZES)[number]) ? EDITOR_FONT_SIZES : [...EDITOR_FONT_SIZES, style.fontSizePt].sort((a, b) => a - b)
  const spacings = EDITOR_LINE_SPACINGS.includes(style.lineSpacing as (typeof EDITOR_LINE_SPACINGS)[number]) ? EDITOR_LINE_SPACINGS : [...EDITOR_LINE_SPACINGS, style.lineSpacing].sort((a, b) => a - b)
  return (
    <div role="toolbar" aria-label="เครื่องมือแก้ไขบนหน้ากระดาษ" data-testid="page-toolbar"
      className="flex flex-wrap items-center gap-0.5 rounded-2xl border border-border bg-card px-2 py-1.5 shadow-sm">
      <Tool label="เลิกทำ (Undo)" disabled={disabled || !props.canUndo} onClick={props.onUndo}><Undo2 /></Tool>
      <Tool label="ทำซ้ำ (Redo)" disabled={disabled || !props.canRedo} onClick={props.onRedo}><Redo2 /></Tool>
      <Divider />
      <NativeSelect aria-label="แบบอักษรของทั้งเอกสาร" title="แบบอักษรของทั้งเอกสาร" className={cn(selectClass, 'w-36')} disabled={page} value={style.fontFamily} onChange={(e) => props.onStyle({ fontFamily: e.target.value })}>
        {fonts.map((f) => <option key={f} value={f}>{f}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="ขนาดอักษรของทั้งเอกสาร" title="ขนาดอักษรของทั้งเอกสาร (pt)" className={cn(selectClass, 'w-16')} disabled={page} value={style.fontSizePt} onChange={(e) => props.onStyle({ fontSizePt: Number(e.target.value) })}>
        {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
      </NativeSelect>
      <NativeSelect aria-label="ระยะบรรทัด" title="ระยะบรรทัดของทั้งเอกสาร" className={cn(selectClass, 'w-[5.5rem]')} disabled={page} value={style.lineSpacing} onChange={(e) => props.onStyle({ lineSpacing: Number(e.target.value) })}>
        {spacings.map((s) => <option key={s} value={s}>บรรทัด {s}</option>)}
      </NativeSelect>
      <label className="ml-1 flex items-center gap-1 text-[11px] text-muted-foreground" title="ย่อหน้าบรรทัดแรกของเนื้อความ (ซม.)">
        ย่อหน้า
        <input type="number" aria-label="ย่อหน้าบรรทัดแรก (ซม.)" min={0} max={5} step={0.25} disabled={page} key={style.firstLineCm} defaultValue={style.firstLineCm}
          onBlur={(e) => Number(e.target.value) !== style.firstLineCm && props.onStyle({ firstLineCm: Number(e.target.value) })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className="h-8 w-14 rounded-lg border border-input bg-background px-1.5 text-xs tabular-nums text-foreground outline-none focus-visible:border-primary disabled:opacity-40" />
        ซม.
      </label>
      <Divider />
      <Tool label="ตัวหนา" active={!!mark?.bold} disabled={text} onClick={() => props.onMark({ bold: !mark?.bold })}><Bold /></Tool>
      <Tool label="ตัวเอียง" active={!!mark?.italic} disabled={text} onClick={() => props.onMark({ italic: !mark?.italic })}><Italic /></Tool>
      <Tool label="ขีดเส้นใต้" active={!!mark?.underline} disabled={text} onClick={() => props.onMark({ underline: !mark?.underline })}><Underline /></Tool>
      {ALIGNS.map(([key, label, icon]) => (
        <Tool key={key} label={label} active={mark?.align === key} disabled={text} onClick={() => props.onMark({ align: mark?.align === key ? undefined : key })}>{icon}</Tool>
      ))}
      <span className="ml-1 max-w-[11rem] truncate text-[11px] text-muted-foreground" data-testid="page-toolbar-target">
        {!formatSupported ? 'แม่แบบนี้จัดรูปแบบในระบบไม่ได้' : mark ? `กำลังจัดรูปแบบ: ${props.selectedLabel ?? 'ข้อความที่เลือก'}` : 'คลิกข้อความที่มีเส้นใต้สีฟ้าเพื่อแก้ไข'}
      </span>
      <span className="ml-auto flex items-center gap-2">
        <span className="flex items-center gap-1 text-[11px] text-muted-foreground" data-testid="autosave-state" aria-live="polite">
          {props.saving ? <><Loader2 className="size-3 animate-spin" />กำลังบันทึก…</> : <><Check className="size-3 text-emerald-600" />บันทึกอัตโนมัติแล้ว · ฉบับที่ {props.revision}</>}
        </span>
        <button type="button" onClick={props.onSettings} disabled={disabled} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-40 [&_svg]:size-3.5">
          <Settings2 />ตั้งค่าหน้ากระดาษและแม่แบบ
        </button>
      </span>
    </div>
  )
}
