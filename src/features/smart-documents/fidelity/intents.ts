import type { DataPath, DocumentCommand, JsonObject } from '../core/index.ts'
import { planSchoolAdaptation, walkStrings, type SchoolContext } from './adaptation.ts'
import type { ChangeCategory, Finding } from './checks/types.ts'

/**
 * Document Intents — the interface Hermes (Phase 6) and the Manual Editor
 * share above raw Document Commands. An intent is compiled, by plain code,
 * into a PROPOSAL: commands + summary + category. Nothing is applied here;
 * the proposal becomes a Change Set the user accepts or rejects.
 *
 * Hermes therefore never edits a file and never needs a model call for:
 * changing a year or date, replacing a person everywhere, adding/removing/
 * moving items, renumbering, switching school data, validating, or finding
 * leftovers. A model is only needed for the intents marked `llm: true`.
 */

export interface Proposal {
  intent: string
  summary: string
  category: ChangeCategory
  commands: DocumentCommand[]
  /** what could not be decided from data and needs the user (never guessed) */
  open: string[]
}

export interface IntentSpec { name: string; summary: string; llm: boolean; parameters: Record<string, string>; example: string }

export const INTENT_CATALOG: IntentSpec[] = [
  { name: 'change_year', summary: 'เลื่อนปี พ.ศ./ปีการศึกษาและวันที่ทุกช่อง โดยไม่แตะส่วนอื่น', llm: false, parameters: { delta: 'integer' }, example: 'เปลี่ยนปีการศึกษาโดยไม่แก้ส่วนอื่น' },
  { name: 'set_field', summary: 'เปลี่ยนค่าช่องใดช่องหนึ่ง (วันที่ เลขที่ เรื่อง ฯลฯ)', llm: false, parameters: { path: 'DataPath', value: 'any' }, example: 'เปลี่ยนวันที่สั่งเป็น 1 ธ.ค. 2569' },
  { name: 'replace_person', summary: 'แทนที่บุคลากรคนหนึ่งด้วยอีกคนทุกตำแหน่งในเอกสาร', llm: false, parameters: { from: 'ชื่อเดิม', to: 'record จาก staff source' }, example: 'เปลี่ยนครู ก เป็นครู ข ทั้งฉบับ' },
  { name: 'add_member', summary: 'เพิ่มบุคลากรในฝ่าย', llm: false, parameters: { groupIndex: 'integer', person: 'record จาก staff source', role: 'string' }, example: 'เพิ่มครู ค ในฝ่ายสถานที่' },
  { name: 'remove_member', summary: 'ลบบุคลากรออกจากฝ่าย', llm: false, parameters: { groupIndex: 'integer', memberIndex: 'integer' }, example: 'เอาครู ง ออกจากฝ่ายพิธีการ' },
  { name: 'move_member', summary: 'ย้ายบุคลากรข้ามฝ่ายหรือสลับลำดับ', llm: false, parameters: { from: '{group, member}', to: '{group, index?}' }, example: 'ย้ายครู จ ไปฝ่ายประเมินผล' },
  { name: 'renumber', summary: 'จัดเลขลำดับทั้งหมดใหม่ (ตัดเลขที่พิมพ์ติดมากับต้นฉบับ ระบบคำนวณเลขเองตอนสร้างไฟล์)', llm: false, parameters: {}, example: 'จัดเลขลำดับทั้งหมดใหม่' },
  { name: 'apply_fixes', summary: 'นำข้อแก้ไขที่ตัวตรวจเสนอ (เฉพาะที่แก้ได้แน่นอน) ไปใช้', llm: false, parameters: { rules: 'string[]?' }, example: 'แก้จุดที่ตรวจพบทั้งหมด' },
  { name: 'adapt_to_school', summary: 'เปลี่ยนข้อมูลโรงเรียนเดิมเป็นของโรงเรียนเรา และจัดตำแหน่งบุคลากรตามบทบาท', llm: false, parameters: {}, example: 'ใช้คำสั่งนี้แต่เปลี่ยนเป็นโรงเรียนของเรา' },
  { name: 'find_residual_school_data', summary: 'ตรวจว่ามีชื่อ/ข้อมูลโรงเรียนเดิมหลงเหลือหรือไม่', llm: false, parameters: {}, example: 'ยังมีชื่อโรงเรียนเดิมเหลืออยู่ไหม' },
  { name: 'validate', summary: 'ตรวจความสมบูรณ์ก่อนสร้างเอกสาร', llm: false, parameters: {}, example: 'ตรวจความสมบูรณ์ก่อนสร้างเอกสาร' },
  { name: 'arrange_staff_by_units', summary: 'จัดรายชื่อตามฝ่ายงานปัจจุบันจากทะเบียนบุคลากร', llm: false, parameters: { mapping: 'ฝ่ายในเอกสาร → org unit' }, example: 'จัดรายชื่อครูตามฝ่ายงานปัจจุบัน' },
  { name: 'save_as_template', summary: 'บันทึกเอกสารที่ยืนยันแล้วเป็นแม่แบบ/เวอร์ชันใหม่ พร้อมการจับคู่ที่อนุมัติ', llm: false, parameters: { name: 'string' }, example: 'บันทึกเป็นแม่แบบใหม่' },
  { name: 'propose_duties', summary: 'ร่างหน้าที่ของฝ่ายที่ยังไม่ครบตามวัตถุประสงค์ของกิจกรรม', llm: true, parameters: { groupIndex: 'integer?' }, example: 'เติมหน้าที่ของคณะกรรมการที่ยังไม่ครบ' },
  { name: 'improve_language', summary: 'ปรับภาษาราชการและคำสะกด', llm: true, parameters: { paths: 'DataPath[]?' }, example: 'ปรับภาษาให้เป็นทางการ' },
  { name: 'suggest_staff', summary: 'เสนอบุคลากรที่เหมาะกับตำแหน่งที่กฎตัดสินไม่ได้', llm: true, parameters: { slot: 'DataPath' }, example: 'เสนอกรรมการฝ่ายพิธีการ' },
]

const members = (data: JsonObject): { g: number; m: number; name: string }[] => {
  const out: { g: number; m: number; name: string }[] = []
  const groups = Array.isArray(data.groups) ? data.groups : []
  groups.forEach((group, g) => {
    const list = group && typeof group === 'object' && !Array.isArray(group) && Array.isArray(group.members) ? group.members : []
    list.forEach((x, m) => {
      if (x && typeof x === 'object' && !Array.isArray(x) && typeof x.name === 'string') out.push({ g, m, name: x.name })
    })
  })
  return out
}
const norm = (s: string) => s.replace(/\s+/g, '')

export function changeYear(delta: number): Proposal {
  return { intent: 'change_year', summary: `เลื่อนปีและวันที่ ${delta > 0 ? '+' : ''}${delta} ปี`, category: 'content_correction', commands: [{ type: 'shift_year', delta }], open: [] }
}

/** the same person in every list; other text mentioning the name is reported, not rewritten blindly */
export function replacePerson(data: JsonObject, fromName: string, to: { id: string; name: string; positionLine: string }): Proposal {
  const hits = members(data).filter((x) => norm(x.name) === norm(fromName))
  const commands: DocumentCommand[] = hits.map((h) => ({ type: 'update_block_item', path: ['groups', h.g, 'members'], index: h.m, patch: { name: to.name, position: to.positionLine, staffId: to.id } }))
  const open: string[] = []
  const signer = (data.signer ?? {}) as JsonObject
  if (typeof signer.name === 'string' && norm(signer.name) === norm(fromName)) open.push('บุคคลนี้เป็นผู้ลงนามด้วย — การเปลี่ยนผู้ลงนามต้องยืนยันแยกต่างหาก')
  const elsewhere = walkStrings(data).filter((s) => s.path[0] !== 'groups' && s.path[0] !== 'signer' && norm(s.text).includes(norm(fromName)))
  if (elsewhere.length) open.push(`ชื่อนี้ปรากฏในข้อความอีก ${elsewhere.length} แห่ง (ไม่ได้แก้อัตโนมัติ)`)
  return { intent: 'replace_person', summary: `แทนที่ ${fromName} ด้วย ${to.name} ${hits.length} ตำแหน่ง`, category: 'content_correction', commands: commands.length ? [{ type: 'batch', commands }] : [], open: hits.length ? open : [`ไม่พบ "${fromName}" ในรายชื่อ`] }
}

export function addMember(groupIndex: number, person: { id: string; name: string; positionLine: string }, role: string, index?: number): Proposal {
  return { intent: 'add_member', summary: `เพิ่ม ${person.name} (${role})`, category: 'structural_change', commands: [{ type: 'add_block_item', path: ['groups', groupIndex, 'members'], item: { name: person.name, position: person.positionLine, role, staffId: person.id }, ...(index === undefined ? {} : { index }) }], open: [] }
}

export function removeMember(data: JsonObject, groupIndex: number, memberIndex: number): Proposal {
  const who = members(data).find((x) => x.g === groupIndex && x.m === memberIndex)
  return { intent: 'remove_member', summary: `ลบ ${who?.name ?? 'รายการ'} ออกจากฝ่ายที่ ${groupIndex + 1}`, category: 'structural_change', commands: who ? [{ type: 'remove_block_item', path: ['groups', groupIndex, 'members'], index: memberIndex }] : [], open: who ? [] : ['ไม่พบรายการที่ระบุ'] }
}

export function moveMember(from: { group: number; member: number }, to: { group: number; index?: number }): Proposal {
  const command: DocumentCommand = from.group === to.group
    ? { type: 'move_block_item', path: ['groups', from.group, 'members'], from: from.member, to: to.index ?? 0 }
    : { type: 'transfer_block_item', from: { path: ['groups', from.group, 'members'], index: from.member }, to: { path: ['groups', to.group, 'members'], ...(to.index === undefined ? {} : { index: to.index }) } }
  return { intent: 'move_member', summary: `ย้ายลำดับที่ ${from.member + 1} ของฝ่ายที่ ${from.group + 1} ไปฝ่ายที่ ${to.group + 1}`, category: 'structural_change', commands: [command], open: [] }
}

/** Drop the numbers typed in the source: from then on numbers are computed, so they are always continuous. */
export function renumber(data: JsonObject): Proposal {
  const commands: DocumentCommand[] = []
  const visit = (value: unknown, path: DataPath) => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          if ('label' in item) commands.push({ type: 'clear_field', path: [...path, i, 'label'] })
          for (const [k, v] of Object.entries(item)) visit(v, [...path, i, k])
        }
      })
    } else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) visit(v, [...path, k])
  }
  visit(data, [])
  return { intent: 'renumber', summary: `จัดเลขลำดับใหม่ทั้งฉบับ (${commands.length} รายการใช้เลขที่ระบบคำนวณ)`, category: 'content_correction', commands: commands.length ? [{ type: 'batch', commands }] : [], open: [] }
}

export function applyFixes(findings: Finding[], rules?: string[]): Proposal {
  const chosen = findings.filter((f) => f.fix && (!rules || rules.includes(f.rule)))
  const rest = findings.filter((f) => !f.fix && f.severity !== 'info')
  return {
    intent: 'apply_fixes', summary: `แก้ไขอัตโนมัติ ${chosen.length} จุด`, category: 'content_correction',
    commands: chosen.length ? [{ type: 'batch', commands: chosen.map((f) => f.fix as DocumentCommand) }] : [],
    open: rest.map((f) => `${f.needs === 'hermes' ? '[Hermes]' : '[ผู้ใช้]'} ${f.message}`),
  }
}

export function adaptToSchool(data: JsonObject, ctx: SchoolContext): Proposal {
  const plan = planSchoolAdaptation(data, ctx)
  const ready = plan.slots.filter((s) => s.status === 'ready').length
  return {
    intent: 'adapt_to_school',
    summary: plan.sameSchool ? 'เอกสารเป็นของโรงเรียนนี้อยู่แล้ว' : `เปลี่ยนข้อมูลโรงเรียน ${plan.replacements.filter((r) => r.status === 'ready').length} จุด · จัดบุคลากรตามบทบาท ${ready}/${plan.slots.filter((s) => s.status !== 'keep').length} ตำแหน่ง`,
    category: 'school_data_replacement',
    commands: plan.commands.length ? [{ type: 'batch', commands: plan.commands }] : [],
    open: plan.open,
  }
}
