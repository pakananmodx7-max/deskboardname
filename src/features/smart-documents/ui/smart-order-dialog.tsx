import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

import type { OrderMapping } from '../import/auto-map.ts'
import { OrderReport } from './order-report'

/**
 * A stored Word original read again as a committee order: the result is shown first; the document is
 * made only when the teacher says so. The stored file is read, never changed.
 */
export function SmartOrderDialog({ name, mapping, busy, onCreate, onClose }: { name: string; mapping: OrderMapping; busy: boolean; onCreate: () => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent data-testid="smart-order-dialog">
        <DialogHeader>
          <DialogTitle>แปลงเป็นเอกสารอัจฉริยะ</DialogTitle>
          <DialogDescription>ผลการอ่าน “{name}” — ตรวจก่อนสร้างเอกสาร ไฟล์ต้นฉบับจะไม่ถูกแก้ไข</DialogDescription>
        </DialogHeader>
        {mapping.usable ? (
          <>
            <OrderReport mapping={mapping} />
            <p className="text-xs text-muted-foreground">เอกสารใหม่ใช้รูปแบบคำสั่งมาตรฐานของ Class N (ไม่ใช่หน้าตาของไฟล์เดิม) แก้ไขได้ครบด้วยตัวจัดคณะกรรมการและเมนเนม · ถ้าต้องการหน้าตาเดิมของไฟล์ ให้ใช้ “ใช้ต้นฉบับนี้”</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">ระบบยังอ่านไฟล์นี้เป็นคำสั่งแต่งตั้งคณะกรรมการไม่ได้ (ไม่พบฝ่ายงานและรายชื่อในรูปแบบที่รู้จัก) — ใช้โหมดรักษาต้นฉบับเพื่อแก้ข้อความทีละย่อหน้าแทนได้</p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>ปิด</Button>
          {mapping.usable && <Button type="button" disabled={busy} onClick={onCreate} data-testid="smart-order-create">สร้างเอกสารจากผลการอ่านนี้</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
