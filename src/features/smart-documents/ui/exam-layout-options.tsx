import { NativeSelect } from '@/components/ui/select'

import type { JsonObject, JsonValue } from '../core/index.ts'
import { examLayoutOf, examSpacing, leftColumnShare } from '../exam/model.ts'
import { EXAM_DENSITIES, EXAM_DENSITY_LABELS, EXAM_LAYOUT_LABELS, EXAM_LAYOUTS } from '../templates/exam-template.ts'

const DENSITY_NOTES = { compact: 'ไม่เว้นระหว่างข้อ ขอบเซลล์แคบ ตัวเลือกสั้นสองตัวต่อบรรทัด', standard: 'ไม่เว้นระหว่างข้อ ตัวเลือกหนึ่งตัวต่อบรรทัด', spacious: 'เว้นระหว่างข้อ ขอบเซลล์กว้าง บรรทัดตอบอัตนัยเพิ่มขึ้น' } as const

/**
 * How the questions sit on the paper (Phase 5B.1) — shown in the Exam
 * Builder and in Template Settings, the same three controls in both:
 * layout, density, borders of the school table, width of its left column,
 * the indent of questions and the margin inside the cells. Line spacing is the
 * page format's own setting; the font size is never changed here.
 *
 * "รักษารูปแบบแม่แบบที่นำเข้า" is listed but unavailable here: it belongs to
 * an exam imported from a Word file, which keeps its own file's layout.
 */
export function ExamLayoutOptions({ data, disabled, onSet }: { data: JsonObject; disabled: boolean; onSet: (key: string, value: JsonValue) => void }) {
  const kind = examLayoutOf(data)
  const school = kind === 'school-table'
  const spacing = examSpacing(data, kind)
  const number = (key: string, value: string) => {
    const n = Number(value)
    onSet(key, value.trim() === '' || !Number.isFinite(n) ? null : n)
  }
  return (
    <div className="space-y-2" data-testid="exam-layout-options">
      <label className="grid items-center gap-1 text-sm sm:grid-cols-[9rem_1fr]">
        <span className="text-xs text-muted-foreground">รูปแบบข้อสอบ</span>
        <NativeSelect aria-label="รูปแบบข้อสอบ" className="h-8 text-sm" disabled={disabled} value={kind} onChange={(e) => onSet('examLayout', e.target.value)}>
          {EXAM_LAYOUTS.map((k) => <option key={k} value={k}>{EXAM_LAYOUT_LABELS[k]}{k === 'school-table' ? ' (ค่าเริ่มต้น)' : ''}</option>)}
          <option value="original" disabled>รักษารูปแบบแม่แบบที่นำเข้า — ใช้กับแม่แบบที่นำเข้าจากไฟล์ Word</option>
        </NativeSelect>
      </label>
      <label className="grid items-center gap-1 text-sm sm:grid-cols-[9rem_1fr]">
        <span className="text-xs text-muted-foreground">ความหนาแน่น</span>
        <NativeSelect aria-label="ความหนาแน่นของข้อสอบ" className="h-8 text-sm" disabled={disabled} value={spacing.density} onChange={(e) => onSet('examDensity', e.target.value)}>
          {EXAM_DENSITIES.map((k) => <option key={k} value={k}>{EXAM_DENSITY_LABELS[k]} — {DENSITY_NOTES[k]}</option>)}
        </NativeSelect>
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-xs text-muted-foreground">ระยะเยื้อง (ซม.)</span>
          <input type="number" aria-label="ระยะเยื้องของข้อสอบ (ซม.)" min={0.3} max={1.5} step={0.1} disabled={disabled} className="h-8 w-20 rounded border px-2 text-sm"
            key={`indent-${String(data.questionIndentCm ?? '')}-${kind}`} defaultValue={typeof data.questionIndentCm === 'number' ? data.questionIndentCm : ''} placeholder={String(spacing.indentCm)}
            onBlur={(e) => number('questionIndentCm', e.currentTarget.value)} />
        </label>
        {school && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-xs text-muted-foreground">ขอบในเซลล์ (pt)</span>
            <input type="number" aria-label="ระยะขอบในเซลล์ (pt)" min={1} max={12} step={1} disabled={disabled} className="h-8 w-20 rounded border px-2 text-sm"
              key={`pad-${String(data.cellPaddingPt ?? '')}`} defaultValue={typeof data.cellPaddingPt === 'number' ? data.cellPaddingPt : ''} placeholder={String(spacing.cellPaddingPt.left)}
              onBlur={(e) => number('cellPaddingPt', e.currentTarget.value)} />
          </label>
        )}
      </div>
      {school && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" aria-label="เส้นขอบตารางข้อสอบ" checked={data.tableBorders !== false} disabled={disabled} onChange={(e) => onSet('tableBorders', e.target.checked)} />
            เส้นขอบและเส้นแบ่งกลาง
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-xs text-muted-foreground">คอลัมน์ซ้าย</span>
            <input type="range" aria-label="ความกว้างคอลัมน์ซ้าย (%)" min={30} max={70} step={5} disabled={disabled} className="flex-1"
              key={String(data.leftColumnPercent ?? 50)} defaultValue={Math.round(leftColumnShare(data) * 100)}
              onPointerUp={(e) => onSet('leftColumnPercent', Number(e.currentTarget.value))}
              onKeyUp={(e) => onSet('leftColumnPercent', Number(e.currentTarget.value))} />
            <span className="w-14 text-xs tabular-nums">{Math.round(leftColumnShare(data) * 100)}:{100 - Math.round(leftColumnShare(data) * 100)}</span>
          </label>
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        {school
          ? 'ตาราง Word จริงหนึ่งตารางต่อหน้า อ่านคอลัมน์ซ้ายก่อนแล้วจึงคอลัมน์ขวา ระบบประมาณความยาวของแต่ละข้อเพื่อไม่ให้ตารางล้นหน้า และไม่แยกโจทย์กับตัวเลือก'
          : kind === 'columns' ? 'สองคอลัมน์แบบหนังสือพิมพ์ (Word section columns) ใต้หัวกระดาษเต็มความกว้าง' : 'ข้อสอบเต็มความกว้างหน้า'}
        {' '}ขนาดตัวอักษรคงที่ตามแม่แบบ — ระยะบรรทัดปรับได้ที่ "รูปแบบหน้า" ใน Template Settings ปล่อยช่องว่างไว้เพื่อใช้ค่าของความหนาแน่นที่เลือก
      </p>
    </div>
  )
}
