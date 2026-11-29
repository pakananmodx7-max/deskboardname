import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import { RichText } from './field-inputs'

/**
 * "เลือกจากเอกสารเดิม": the text of the same field in the user's own earlier
 * documents. A plain lookup — nothing is generated, and the list only ever
 * contains what the user (or their school) already wrote.
 */
export interface PreviousText {
  documentId: string
  documentTitle: string
  text: string
}

export function PreviousTextDialog({ open, onOpenChange, label, items, onPick }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  label: string
  items: PreviousText[]
  onPick: (text: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>เลือก “{label}” จากเอกสารเดิม</DialogTitle>
          <DialogDescription>ข้อความจากเอกสารที่ท่านเคยจัดทำ — เลือกแล้วแก้ไขต่อได้ ระบบไม่ได้แต่งข้อความขึ้นเอง</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground" data-testid="previous-text-empty">
            ยังไม่มีเอกสารเดิมที่มีข้อความในช่องนี้ — กรอกเองได้ในฟอร์ม
          </p>
        ) : (
          <ul className="space-y-2" data-testid="previous-text-list">
            {items.map((item) => (
              <li key={`${item.documentId}-${item.text.slice(0, 24)}`} className="rounded-xl border border-border p-3">
                <p className="mb-1 truncate text-xs font-medium text-muted-foreground">{item.documentTitle}</p>
                <div className="max-h-32 overflow-y-auto text-sm"><RichText value={item.text} /></div>
                <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => { onPick(item.text); onOpenChange(false) }}>ใช้ข้อความนี้</Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>ปิด</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
