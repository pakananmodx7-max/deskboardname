import type { DataPath, DocumentCommand, JsonObject, JsonValue } from '../core/index.ts'
import { GROUP_ENTRY } from './checks/thai.ts'
import type { Finding } from './checks/types.ts'

/**
 * School Adaptation (Mode C): a form from another school becomes a template
 * of this school. Deterministic — no LLM:
 *   1. detect what belongs to the source school (name, signer, people, emblem, signature)
 *   2. propose replacements ONLY from the School Profile, the signers and the
 *      Staff Directory (Phase 2). What the database does not hold becomes
 *      "needs input" — it is never made up.
 *   3. people are never carried over: each position becomes a slot that is
 *      filled by role (director → this school's director …) or left for the
 *      user to choose from suggested candidates.
 *   4. signatures, stamps and approvals of the source school are removed.
 * The result is a proposal (commands for a Change Set); the user confirms.
 */

export interface SchoolContext {
  school: { name: string; shortName?: string; address?: string; affiliation?: string; areaOffice?: string; phone?: string; academicYear?: number; semester?: number } | null
  signers: { role: 'director' | 'deputy_director' | 'acting_director' | 'authorized_signer'; staffId: string; name: string; positionLine: string; duty?: string }[]
  staff: { id: string; name: string; positionLine: string; position: string; learningArea?: string; units: { name: string; role: string }[]; active: boolean }[]
}

export interface SourceSchool { name: string; variants: string[]; director?: string }

export type SlotRule = 'director' | 'deputy_director' | 'learning_area_head' | 'unit_head' | 'member' | 'group_entry' | 'external'

export interface StaffSlot {
  path: DataPath
  /** the role the position had in the source document (the person's name is NOT kept) */
  sourcePosition: string
  committeeRole: string
  rule: SlotRule
  /** ready = exactly one person follows from the data · choose = user picks · input = nothing in the database */
  status: 'ready' | 'choose' | 'input' | 'keep'
  candidates: { staffId: string; name: string; positionLine: string; why: string }[]
}

export interface Replacement {
  kind: 'school_name' | 'signer' | 'signer_position' | 'affiliation' | 'address' | 'academic_year' | 'logo' | 'signature' | 'header_footer'
  path: DataPath
  from: string
  /** null = the database has no value → ask the user */
  to: string | null
  source: 'school' | 'signers' | 'semester' | 'none'
  status: 'ready' | 'input' | 'remove'
}

export interface AdaptationPlan {
  sourceSchool: SourceSchool | null
  sameSchool: boolean
  replacements: Replacement[]
  slots: StaffSlot[]
  /** commands for everything that is "ready" — one Change Set for the user to review */
  commands: DocumentCommand[]
  /** what the user still has to provide or choose */
  open: string[]
}

const str = (v: JsonValue | undefined) => (typeof v === 'string' ? v.trim() : '')

/** every string of the data with its path */
export function walkStrings(value: JsonValue | undefined, path: DataPath = [], out: { path: DataPath; text: string }[] = []): { path: DataPath; text: string }[] {
  if (typeof value === 'string') out.push({ path, text: value })
  else if (Array.isArray(value)) value.forEach((v, i) => walkStrings(v, [...path, i], out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walkStrings(v, [...path, k], out)
  return out
}

const SCHOOL_RE = /โรงเรียน[ก-๙A-Za-z0-9]+(?:\s*[“"«'‘][^”"»'’]{1,40}[”"»'’])?/g

/** the school a document belongs to = the most frequent "โรงเรียน…" name (header and signer block count double) */
export function detectSourceSchool(data: JsonObject): SourceSchool | null {
  const score = new Map<string, number>()
  for (const { path, text } of walkStrings(data)) {
    for (const m of text.matchAll(SCHOOL_RE)) {
      const name = m[0].replace(/\s+/g, ' ').trim()
      const weight = path[0] === 'school' || path[0] === 'signer' || path[0] === 'title' ? 3 : 1
      score.set(name, (score.get(name) ?? 0) + weight)
    }
  }
  // strongest evidence: the title line ("คำสั่ง<โรงเรียน…>") and the signer's position ("ผู้อำนวยการ<โรงเรียน…>")
  const fromTitle = /^(?:คำสั่ง|ประกาศ)\s*(โรงเรียน.+)$/.exec(str(data.title))?.[1]
  const fromSigner = /ผู้อำนวยการ\s*(โรงเรียน.+)$/.exec(str(((data.signer ?? {}) as JsonObject).position))?.[1]
  const names = [...score.keys()]
  let name = (fromTitle ?? '').replace(/\s+/g, ' ').trim()
  if (!name && fromSigner) name = fromSigner.replace(/\s+/g, ' ').trim()
  if (!name) {
    if (names.length === 0) return null
    // Thai has no word spaces, so a match may run on into the sentence: take the most frequent candidate
    name = names.sort((x, y) => (score.get(y) ?? 0) - (score.get(x) ?? 0) || x.length - y.length)[0]
  }
  const plain = name.replace(/\s*[“"«'‘].*$/, '')
  // shorter spellings of the same name used in the text (a short form, a truncated name) are variants too
  const shorter = names.filter((n) => n !== name && n !== plain && n.length >= 11 && plain.startsWith(n) && plain.length - n.length <= 6)
  const variants = [...new Set([name, plain, ...shorter])].sort((x, y) => y.length - x.length)
  const signer = (data.signer ?? {}) as JsonObject
  return { name, variants, director: /ผู้อำนวยการ/.test(str(signer.position)) ? str(signer.name) : undefined }
}

const norm = (s: string) => s.replace(/[\s“”"'‘’]/g, '')

function slotFor(position: string, committeeRole: string, name: string, ctx: SchoolContext, source: SourceSchool | null): Omit<StaffSlot, 'path'> {
  const base = { sourcePosition: position, committeeRole }
  const active = ctx.staff.filter((s) => s.active)
  const cand = (list: SchoolContext['staff'], why: string) => list.map((s) => ({ staffId: s.id, name: s.name, positionLine: s.positionLine, why }))
  if (GROUP_ENTRY.test(name)) return { ...base, rule: 'group_entry', status: 'keep', candidates: [] }
  if (/^รองผู้อำนวยการ/.test(position)) {
    const deputies = ctx.signers.filter((s) => s.role === 'deputy_director')
    return { ...base, rule: 'deputy_director', status: deputies.length === 1 ? 'ready' : deputies.length ? 'choose' : 'input', candidates: deputies.map((d) => ({ staffId: d.staffId, name: d.name, positionLine: d.positionLine, why: d.duty ? `รองผู้อำนวยการ (${d.duty})` : 'รองผู้อำนวยการ' })) }
  }
  if (/^ผู้อำนวยการ/.test(position) || (source?.director && norm(name) === norm(source.director))) {
    const d = ctx.signers.filter((s) => s.role === 'director')
    return { ...base, rule: 'director', status: d.length === 1 ? 'ready' : 'input', candidates: d.map((x) => ({ staffId: x.staffId, name: x.name, positionLine: x.positionLine, why: 'ผู้อำนวยการโรงเรียน' })) }
  }
  const area = /หัวหน้ากลุ่มสาระ(?:การเรียนรู้)?\s*(.+)$/.exec(position)?.[1]?.replace(/[ฯ\s]+$/, '')
  if (area) {
    const inArea = active.filter((s) => s.learningArea && (norm(s.learningArea).includes(norm(area)) || norm(area).includes(norm(s.learningArea))))
    const heads = inArea.filter((s) => s.units.some((u) => /หัวหน้า/.test(u.role)) || /หัวหน้ากลุ่มสาระ/.test(s.position))
    const list = heads.length ? heads : inArea
    return { ...base, rule: 'learning_area_head', status: heads.length === 1 ? 'ready' : list.length ? 'choose' : 'input', candidates: cand(list, heads.length ? `หัวหน้ากลุ่มสาระ${area}` : `ครูกลุ่มสาระ${area}`) }
  }
  const unit = /หัวหน้า(?:ฝ่าย|งาน|กลุ่มงาน|กลุ่มบริหาร)\s*(.+)$/.exec(position)?.[1]
  if (unit) {
    const inUnit = active.filter((s) => s.units.some((u) => norm(u.name).includes(norm(unit)) || norm(unit).includes(norm(u.name).replace(/^(ฝ่าย|งาน|กลุ่ม)(บริหาร)?/, ''))))
    const heads = inUnit.filter((s) => s.units.some((u) => /หัวหน้า/.test(u.role)))
    const list = heads.length ? heads : inUnit
    return { ...base, rule: 'unit_head', status: heads.length === 1 ? 'ready' : list.length ? 'choose' : 'input', candidates: cand(list, heads.length ? `หัวหน้า${unit}` : `บุคลากร${unit}`) }
  }
  if (/ผู้ทรงคุณวุฒิ|ผู้แทน|กรรมการสถานศึกษา|ผู้ปกครอง|ศิษย์เก่า|พระ/.test(position)) return { ...base, rule: 'external', status: 'input', candidates: [] }
  // an ordinary member: no rule can decide who it should be — the user chooses (candidates are only a convenience)
  return { ...base, rule: 'member', status: active.length ? 'choose' : 'input', candidates: [] }
}

export function planSchoolAdaptation(data: JsonObject, ctx: SchoolContext): AdaptationPlan {
  const source = detectSourceSchool(data)
  const target = ctx.school
  const plan: AdaptationPlan = { sourceSchool: source, sameSchool: false, replacements: [], slots: [], commands: [], open: [] }
  if (!target) {
    plan.open.push('ยังไม่มีข้อมูลโรงเรียนใน School Profile — กรอกข้อมูลโรงเรียนก่อน')
    return plan
  }
  plan.sameSchool = !!source && source.variants.some((v) => norm(v) === norm(target.name))
  if (plan.sameSchool || !source) return plan

  // 1) school name wherever it appears (longest variant first so partial names do not leave fragments)
  for (const { path, text } of walkStrings(data)) {
    let next = text
    for (const v of source.variants) next = next.split(v).join(target.name)
    if (next !== text) {
      plan.replacements.push({ kind: path[0] === 'signer' ? 'signer_position' : 'school_name', path, from: text, to: next, source: 'school', status: 'ready' })
      plan.commands.push({ type: 'set_field', path, value: next })
    }
  }
  // 2) signer: this school's director, never the source's
  const signer = (data.signer ?? {}) as JsonObject
  const director = ctx.signers.find((s) => s.role === 'director')
  if (str(signer.name)) {
    plan.replacements.push({ kind: 'signer', path: ['signer', 'name'], from: str(signer.name), to: director?.name ?? null, source: director ? 'signers' : 'none', status: director ? 'ready' : 'input' })
    if (director) plan.commands.push({ type: 'apply_source', path: ['signer', 'name'], value: director.name, source: { key: 'signers', id: director.staffId } })
    else plan.open.push('ยังไม่ได้กำหนดผู้อำนวยการ/ผู้ลงนามใน School Profile')
  }
  // 3) signature image, stamp, emblem of the source school
  for (const key of ['signatureImage', 'stampImage']) {
    if (data[key] !== undefined && data[key] !== null) {
      plan.replacements.push({ kind: 'signature', path: [key], from: '(รูปภาพของโรงเรียนเดิม)', to: null, source: 'none', status: 'remove' })
      plan.commands.push({ type: 'clear_field', path: [key] })
    }
  }
  if (data.schoolLogo !== undefined && data.schoolLogo !== null) {
    plan.replacements.push({ kind: 'logo', path: ['schoolLogo'], from: '(ตราโรงเรียนเดิม)', to: null, source: 'school', status: 'input' })
    plan.open.push('ตราโรงเรียน: ใช้ตราจาก School Profile (ยืนยันก่อนแทนที่)')
  }
  // 4) affiliation / address: only from the profile
  for (const [key, kind, value] of [['affiliation', 'affiliation', target.affiliation ?? target.areaOffice], ['address', 'address', target.address]] as const) {
    if (!str(data[key])) continue
    plan.replacements.push({ kind, path: [key], from: str(data[key]), to: value || null, source: value ? 'school' : 'none', status: value ? 'ready' : 'input' })
    if (value) plan.commands.push({ type: 'apply_source', path: [key], value, source: { key: 'school', id: null } })
    else plan.open.push(`School Profile ยังไม่มี${kind === 'address' ? 'ที่อยู่' : 'สังกัด/เขตพื้นที่'} — กรอกก่อนใช้แทนของโรงเรียนเดิม`)
  }
  // 5) people → slots
  const groups = Array.isArray(data.groups) ? data.groups : []
  groups.forEach((g, gi) => {
    const members = g && typeof g === 'object' && !Array.isArray(g) && Array.isArray(g.members) ? g.members : []
    members.forEach((m, mi) => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return
      const slot: StaffSlot = { path: ['groups', gi, 'members', mi], ...slotFor(str(m.position), str(m.role), str(m.name), ctx, source) }
      plan.slots.push(slot)
      if (slot.status === 'keep') return
      if (slot.status === 'ready') {
        const c = slot.candidates[0]
        plan.commands.push({ type: 'update_block_item', path: ['groups', gi, 'members'], index: mi, patch: { name: c.name, position: c.positionLine, staffId: c.staffId } })
      } else {
        // the source person is cleared — an empty slot is honest, a foreign name is not
        plan.commands.push({ type: 'update_block_item', path: ['groups', gi, 'members'], index: mi, patch: { name: '', position: '', staffId: null } })
      }
    })
  })
  const waiting = plan.slots.filter((s) => s.status === 'choose' || s.status === 'input').length
  if (waiting) plan.open.push(`รายชื่อ ${waiting} ตำแหน่งรอผู้ใช้เลือกบุคลากรจากทะเบียน`)
  return plan
}

/**
 * Leftovers check: after adapting (or before generating), is anything of the
 * source school still in the document? Names of the source's people are
 * passed in by the caller (from the import analysis) — they are never stored
 * in the template.
 */
export function findResidualSchoolData(data: JsonObject, source: { schoolVariants: string[]; people?: string[]; other?: string[] }, targetSchoolName?: string): Finding[] {
  const out: Finding[] = []
  const needles = [
    ...source.schoolVariants.map((t) => ({ t, what: 'ชื่อโรงเรียนเดิม' })),
    ...(source.people ?? []).map((t) => ({ t, what: 'ชื่อบุคลากรของโรงเรียนเดิม' })),
    ...(source.other ?? []).map((t) => ({ t, what: 'ข้อมูลของโรงเรียนเดิม' })),
  ].filter((n) => n.t.trim().length >= 3)
  for (const { path, text } of walkStrings(data)) {
    for (const n of needles) {
      if (norm(text).includes(norm(n.t))) out.push({ rule: 'residual_school_data', severity: 'error', category: 'school_data_replacement', path, message: `ยังมี${n.what} "${n.t}" หลงเหลืออยู่`, needs: 'user' })
    }
    if (targetSchoolName) {
      for (const m of text.matchAll(SCHOOL_RE)) {
        const name = m[0].replace(/\s+/g, ' ').trim()
        if (!norm(name).startsWith(norm(targetSchoolName)) && !source.schoolVariants.some((v) => norm(v) === norm(name))) {
          out.push({ rule: 'residual_school_data', severity: 'warning', category: 'school_data_replacement', path, message: `พบชื่อโรงเรียนอื่น "${name}" — ตรวจสอบว่าตั้งใจอ้างถึงหรือไม่`, needs: 'user' })
        }
      }
    }
  }
  return out
}
