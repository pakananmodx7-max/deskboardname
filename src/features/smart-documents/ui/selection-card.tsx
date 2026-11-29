import { TextSelect } from 'lucide-react'

import { HERMES_EDIT_INTENTS, type EditorSelectionContext } from '../editor/adapter.ts'

/**
 * What Hermes will be given when the user asks for help with a selection
 * (Phase 6). The buttons are disabled on purpose: no model is called from
 * this page yet, and nothing here pretends otherwise.
 */
export function SelectionCard({ selection }: { selection: EditorSelectionContext | null }) {
  return (
    <section aria-label="ข้อความที่เลือก" className="space-y-2 rounded-2xl border border-border bg-card p-3" data-testid="selection-card">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold"><TextSelect className="size-3.5 text-primary" />ข้อความที่เลือกบนหน้ากระดาษ</h3>
      {selection ? (
        <>
          <blockquote className="max-h-28 overflow-y-auto rounded-lg bg-muted px-2.5 py-1.5 text-sm" data-testid="selection-text">{selection.text}</blockquote>
          <p className="text-[11px] text-muted-foreground">
            {selection.fieldLabel ? <>ช่องในแบบฟอร์ม: <span className="font-medium text-foreground">{selection.fieldLabel}</span></> : 'ข้อความคงที่ของแม่แบบ (ไม่ผูกกับช่องในแบบฟอร์ม)'} · ฉบับที่ {selection.revision}
          </p>
        </>
      ) : (
        <p className="text-xs text-muted-foreground">ลากเลือกข้อความ หรือคลิกข้อความที่แก้ไขได้บนหน้ากระดาษ เพื่อส่งให้ Hermes ช่วย</p>
      )}
      <div className="flex flex-wrap gap-1.5">
        {HERMES_EDIT_INTENTS.map((intent) => (
          <button key={intent.key} type="button" disabled className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted-foreground opacity-60">{intent.label}</button>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">Hermes ยังไม่เชื่อมต่อ (Phase 6) — เมื่อเชื่อมแล้ว ข้อเสนอจะมาเป็นรายการแก้ไขให้ท่านยอมรับหรือปฏิเสธ ระบบไม่แก้เอกสารเองโดยอัตโนมัติ</p>
    </section>
  )
}
