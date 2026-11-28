import { CLIENT_COMMAND_TYPES, type DocumentCommandType } from './types.ts'

/**
 * Machine-readable description of the client commands, for future Hermes
 * tools (ADR-0005). A later Edge Function can expose
 * propose_document_changes({ documentId, baseSeq, commands }) whose
 * `commands` items follow these shapes — the same vocabulary the Manual
 * Editor uses. Nothing here calls an LLM.
 */

export interface CommandSpec {
  type: DocumentCommandType
  summary: string
  /** JSON-Schema-shaped parameters (besides "type"). */
  parameters: Record<string, unknown>
  /** Deterministic helpers that never need a language model. */
  deterministic: true
  /** Allowed for an agent? (always as a change set awaiting approval) */
  agentAllowed: boolean
}

const path = { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'integer', minimum: 0 }] }, minItems: 1 }

export const COMMAND_CATALOG: CommandSpec[] = [
  { type: 'set_field', summary: 'กำหนดค่าช่องข้อมูล', parameters: { path, value: {} }, deterministic: true, agentAllowed: true },
  { type: 'clear_field', summary: 'ล้างค่าช่องข้อมูล', parameters: { path }, deterministic: true, agentAllowed: true },
  { type: 'add_block_item', summary: 'เพิ่มรายการในส่วนที่เพิ่ม/ลดได้', parameters: { path, item: {}, index: { type: 'integer', minimum: 0 } }, deterministic: true, agentAllowed: true },
  { type: 'update_block_item', summary: 'แก้ไขรายการ', parameters: { path, index: { type: 'integer', minimum: 0 }, patch: { type: 'object' } }, deterministic: true, agentAllowed: true },
  { type: 'move_block_item', summary: 'เลื่อนลำดับรายการ', parameters: { path, from: { type: 'integer' }, to: { type: 'integer' } }, deterministic: true, agentAllowed: true },
  {
    type: 'transfer_block_item',
    summary: 'ย้ายรายการไปอีกรายการ (เช่น ย้ายบุคลากรข้ามฝ่าย)',
    parameters: { from: { type: 'object', properties: { path, index: { type: 'integer' } } }, to: { type: 'object', properties: { path, index: { type: 'integer' } } } },
    deterministic: true,
    agentAllowed: true,
  },
  { type: 'remove_block_item', summary: 'ลบรายการ', parameters: { path, index: { type: 'integer', minimum: 0 } }, deterministic: true, agentAllowed: true },
  {
    type: 'apply_source',
    summary: 'เติมข้อมูลจากแหล่งข้อมูลของระบบ (ครู นักเรียน รายวิชา ภาคเรียน)',
    parameters: { path, value: {}, source: { type: 'object', properties: { key: { type: 'string' }, id: { type: ['string', 'null'] }, asOf: { type: 'string' } } } },
    deterministic: true,
    agentAllowed: true,
  },
  { type: 'shift_year', summary: 'เลื่อนปี พ.ศ. และวันที่ทุกช่องที่เป็นปี/วันที่ (ไม่แตะข้อความอิสระ)', parameters: { delta: { type: 'integer', minimum: -100, maximum: 100 } }, deterministic: true, agentAllowed: true },
  { type: 'restore_revision', summary: 'กู้คืนข้อมูลจากฉบับก่อนหน้า', parameters: { seq: { type: 'integer' }, data: { type: 'object' } }, deterministic: true, agentAllowed: false },
  { type: 'batch', summary: 'หลายคำสั่งในการบันทึกครั้งเดียว', parameters: { commands: { type: 'array', maxItems: 200 } }, deterministic: true, agentAllowed: true },
]

// Every client command is described exactly once.
const described = new Set(COMMAND_CATALOG.map((c) => c.type))
for (const type of CLIENT_COMMAND_TYPES) {
  if (!described.has(type)) throw new Error(`command ${type} missing from COMMAND_CATALOG`)
}
