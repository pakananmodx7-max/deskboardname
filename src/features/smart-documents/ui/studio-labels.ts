import type { DocumentCommand, DocumentStatus } from '../core/index.ts'

export function statusLabel(status: DocumentStatus): string {
  return status === 'draft' ? 'ฉบับร่าง' : status === 'final' ? 'ฉบับจริง' : 'ยกเลิก'
}

/** Human description of a command for the history list. */
export function commandLabel(command: DocumentCommand): string {
  switch (command.type) {
    case 'create_from_template':
      return 'สร้างจากแบบฟอร์ม'
    case 'clone_from_document':
      return 'คัดลอกจากเอกสารเดิม'
    case 'set_field':
      return `แก้ไข ${command.path.filter((p) => typeof p === 'string').join(' › ')}`
    case 'clear_field':
      return `ล้างค่า ${command.path.filter((p) => typeof p === 'string').join(' › ')}`
    case 'add_block_item':
      return 'เพิ่มรายการ'
    case 'update_block_item':
      return 'แก้ไขรายการ'
    case 'move_block_item':
      return 'เลื่อนลำดับรายการ'
    case 'transfer_block_item':
      return 'ย้ายรายการ'
    case 'remove_block_item':
      return 'ลบรายการ'
    case 'apply_source':
      return 'เติมข้อมูลจากระบบ'
    case 'shift_year':
      return `เลื่อนปี ${command.delta > 0 ? '+' : ''}${command.delta}`
    case 'restore_revision':
      return `กู้คืนจากฉบับ #${command.seq}`
    case 'apply_change_set':
      return 'ยอมรับข้อเสนอการแก้ไข'
    case 'batch':
      return `แก้ไข ${command.commands.length} จุด`
    default:
      return 'แก้ไข'
  }
}
