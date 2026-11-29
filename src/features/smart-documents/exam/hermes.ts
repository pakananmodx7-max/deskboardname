import { isObject, type DocumentCommand, type JsonObject, type JsonValue } from '../core/index.ts'
import type { IntentSpec, Proposal } from '../fidelity/intents.ts'
import { ITEM_KINDS, type ItemKind } from '../templates/exam-template.ts'
import { addItemCommand, addPartCommand, examItems, newItem, partsOf } from './model.ts'
import { validateExam } from './validate.ts'
import { addVariantCommand } from './variants.ts'

/**
 * Exam intents for Hermes (Phase 6) — prepared now, NO model is called.
 *
 * Each intent compiles, by plain code, into a Proposal: Document Commands
 * plus what could not be decided from data. The proposal becomes a Change
 * Set the teacher accepts or rejects; Hermes never writes into an exam by
 * itself. Intents marked `llm: true` need Gemini Flash in Phase 6 for the
 * WORDING (new questions, a harder version); until then they only do the
 * part that data can decide and list the rest under `open`.
 */

export const EXAM_INTENTS: IntentSpec[] = [
  { name: 'exam.create', summary: 'สร้างโครงข้อสอบ: ตอน ประเภท และจำนวนข้อ (ข้อความโจทย์ให้ Hermes ร่างใน Phase 6)', llm: false, parameters: { parts: '[{ title, kind, count }]' }, example: 'สร้างข้อสอบปรนัย 20 ข้อ และอัตนัย 2 ข้อ' },
  { name: 'exam.add_question', summary: 'เพิ่มข้อสอบในตอนที่กำหนด — มีข้อความมาด้วยหรือเว้นไว้ให้ร่าง', llm: false, parameters: { part: 'integer', kind: ITEM_KINDS.join('|'), question: 'item?' }, example: 'เพิ่มข้อสอบถูกผิดในตอนที่ 2' },
  { name: 'exam.edit_question', summary: 'แก้โจทย์ ตัวเลือก หรือเฉลยของข้อที่ระบุ', llm: false, parameters: { number: 'integer', text: 'string?', choices: 'string[]?', answer: 'integer?' }, example: 'แก้ตัวเลือก ค ของข้อ 5' },
  { name: 'exam.adjust_difficulty', summary: 'ปรับระดับความยากของข้อ (เขียนโจทย์ใหม่ด้วย Hermes ใน Phase 6)', llm: true, parameters: { number: 'integer', level: 'ง่าย|ปานกลาง|ยาก' }, example: 'ทำข้อ 3 ให้ยากขึ้น' },
  { name: 'exam.check_answers', summary: 'ตรวจเฉลย ตัวเลือก คะแนน และเลขข้อทั้งฉบับ', llm: false, parameters: {}, example: 'ตรวจเฉลยให้หน่อย' },
  { name: 'exam.create_variant', summary: 'สร้างข้อสอบชุดใหม่ (สลับข้อ/ตัวเลือก รักษาบทอ่านร่วมและเฉลย)', llm: false, parameters: { shuffleQuestions: 'boolean?', shuffleChoices: 'boolean?' }, example: 'สร้างข้อสอบชุด B' },
]

const isKind = (k: unknown): k is ItemKind => typeof k === 'string' && (ITEM_KINDS as readonly string[]).includes(k)
const choiceCountOf = (data: JsonObject) => (typeof data.choiceCount === 'number' ? data.choiceCount : 4)

export function compileExamIntent(name: string, params: JsonObject, data: JsonObject): Proposal {
  const items = examItems(data)
  const find = (n: unknown) => items.find((q) => q.number === n)
  const proposal = (summary: string, commands: DocumentCommand[], open: string[] = [], category: Proposal['category'] = 'content_correction'): Proposal => ({ intent: name, summary, category, commands, open })

  switch (name) {
    case 'exam.create': {
      const parts = Array.isArray(params.parts) ? params.parts.filter(isObject) : []
      const commands: DocumentCommand[] = []
      const existing = partsOf(data).length
      parts.forEach((p, i) => {
        const kind = isKind(p.kind) ? p.kind : 'choice'
        const count = Math.max(0, Math.min(100, Number(p.count) || 0))
        commands.push(addPartCommand(typeof p.title === 'string' ? p.title : `ตอนที่ ${existing + i + 1}`))
        for (let n = 0; n < count; n++) commands.push({ type: 'add_block_item', path: ['parts', existing + i, 'items'], item: newItem(kind, choiceCountOf(data)) })
      })
      const total = commands.length - parts.length
      return proposal(`สร้าง ${parts.length} ตอน ${total} ข้อ`, commands, total ? [`โจทย์ ตัวเลือก และเฉลย ${total} ข้อยังว่าง — ร่างด้วย Hermes (Phase 6) หรือกรอกเอง`] : [], 'structural_change')
    }
    case 'exam.add_question': {
      const part = Number(params.part ?? 0)
      if (!partsOf(data)[part]) return proposal('ไม่พบตอนที่ระบุ', [], [`ไม่มีตอนที่ ${part + 1}`])
      const kind = isKind(params.kind) ? params.kind : 'choice'
      if (isObject(params.question as JsonValue)) {
        return proposal('เพิ่มข้อสอบ', [{ type: 'add_block_item', path: ['parts', part, 'items'], item: { ...newItem(kind, choiceCountOf(data)), ...(params.question as JsonObject), kind } }], [], 'structural_change')
      }
      return proposal('เพิ่มข้อสอบเปล่า', [addItemCommand(part, kind, choiceCountOf(data))], ['โจทย์ยังว่าง — ร่างด้วย Hermes (Phase 6) หรือกรอกเอง'], 'structural_change')
    }
    case 'exam.edit_question': {
      const q = find(params.number)
      if (!q) return proposal('ไม่พบข้อที่ระบุ', [], [`ไม่มีข้อ ${String(params.number)}`])
      const commands: DocumentCommand[] = []
      if (typeof params.text === 'string') commands.push({ type: 'set_field', path: [...q.path, 'text'], value: params.text })
      if (Array.isArray(params.choices)) commands.push({ type: 'set_field', path: [...q.path, 'choices'], value: params.choices.map((c) => ({ text: String(c ?? '') })) })
      if (typeof params.answer === 'number') commands.push({ type: 'set_field', path: [...q.path, 'answer'], value: params.answer })
      return proposal(`แก้ข้อ ${q.number}`, commands)
    }
    case 'exam.adjust_difficulty': {
      const q = find(params.number)
      if (!q) return proposal('ไม่พบข้อที่ระบุ', [], [`ไม่มีข้อ ${String(params.number)}`])
      const level = typeof params.level === 'string' ? params.level : 'ปานกลาง'
      return proposal(`ตั้งระดับความยากของข้อ ${q.number} เป็น "${level}"`, [{ type: 'set_field', path: [...q.path, 'difficulty'], value: level }], ['การเขียนโจทย์ใหม่ให้ตรงระดับความยากต้องใช้ Hermes (Phase 6) — ยังไม่เปลี่ยนข้อความ'])
    }
    case 'exam.check_answers': {
      const findings = validateExam(data)
      return proposal(findings.length ? `พบ ${findings.length} จุดที่ควรตรวจ` : 'เฉลย ตัวเลือก คะแนน และเลขข้อครบถ้วน', [], findings.map((f) => f.message))
    }
    case 'exam.create_variant': {
      const command = addVariantCommand(data)
      if (command.type === 'add_block_item' && isObject(command.item)) {
        if (params.shuffleQuestions === false) command.item.shuffleQuestions = false
        if (params.shuffleChoices === false) command.item.shuffleChoices = false
      }
      return proposal('สร้างข้อสอบชุดใหม่', [command], [], 'structural_change')
    }
    default:
      return proposal('ไม่รู้จักคำสั่งนี้', [], [`intent "${name}" ไม่อยู่ในรายการของข้อสอบ`])
  }
}
