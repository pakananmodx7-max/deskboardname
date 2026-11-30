import { ArrowRight, Bot, FileInput, FileStack } from 'lucide-react'
import { Link } from 'react-router-dom'

/**
 * Entry card in the existing Document Center (only rendered when the flag
 * is on). It is the only way into the module: the sidebar keeps its single
 * "ระบบเอกสาร" item, so no new main menu entry is added.
 */
export function StudioEntryCard() {
  return (
    <div className="space-y-2" data-testid="smart-documents-entry-block">
    <Link
      to="/teacher/documents/studio"
      data-testid="smart-documents-entry"
      className="group flex items-center gap-4 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3.5 transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden="true">
        <FileStack className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          Document Studio
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">ทดลอง</span>
        </span>
        <span className="mt-0.5 block text-xs text-muted-foreground">
          สร้างคำสั่ง บันทึกข้อความ ข้อสอบ ใบงาน จากแบบฟอร์ม ใช้เอกสารปีที่แล้วซ้ำ และดูประวัติทุกการแก้ไข
          <Bot className="ml-1 inline size-3.5 align-[-2px] text-primary" aria-label="รองรับ เมนเนม" />
        </span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
      <Link to="/teacher/documents/import" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" data-testid="smart-documents-import-link">
        <FileInput className="size-3.5" aria-hidden="true" />
        นำเข้าแบบฟอร์ม (Word / Excel / PDF)
      </Link>
      <Link to="/teacher/documents/directory" className="font-medium text-primary hover:underline">ทะเบียนบุคลากร</Link>
    </p>
    </div>
  )
}
