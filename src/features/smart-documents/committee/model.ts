import { isObject, type DataPath, type DataSourceRecord, type DocumentCommand, type FieldSchema, type JsonObject, type JsonValue } from '../core/index.ts'
import { checkCommitteeDocument } from '../fidelity/checks/committee.ts'
import { GROUP_ENTRY, nameKey, splitPersonName } from '../fidelity/checks/thai.ts'
import type { Finding } from '../fidelity/checks/types.ts'
import { personPositionLine } from '../layouts/helpers.ts'
import { applyPerson, boundKeys, personFromRecord } from '../ui/people-items.ts'

/**
 * Smart Committee Builder (Phase 5A, ADR-0023) — the logic, without any
 * screen. It reads the data of an appointment order in the shape of the
 * built-in template (`groups[].members / duties / subs[]`) and answers in
 * Document Commands only: the builder adds no command type, no engine and
 * no migration, so every change is a revision that undo, history, Hermes
 * change sets and the Word export already understand.
 *
 * Facts about people (position, คศ., วิทยฐานะ, unit) come from the Staff
 * Directory as of the date of the order, through `applyPerson`. Roles,
 * divisions and duties are what the user decides; nothing is guessed.
 */

/** a division or a sub-division of the order */
export interface CommitteeUnit {
  /** dotted key, e.g. "groups.1" or "groups.1.subs.0" */
  key: string
  path: DataPath
  /** number as printed: "2" or "2.1" (arabic digits; the page converts them) */
  label: string
  depth: 1 | 2
  name: string
  members: JsonObject[]
  duties: JsonObject[]
  /** the list this unit is an item of, and its place in it */
  listPath: DataPath
  index: number
  siblings: number
}

const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])
const text = (v: JsonValue | undefined): string => (typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : String(v).trim())

export function committeeUnits(data: JsonObject): CommitteeUnit[] {
  const out: CommitteeUnit[] = []
  const groups = list(data.groups)
  groups.forEach((group, gi) => {
    const path: DataPath = ['groups', gi]
    out.push({ key: `groups.${gi}`, path, label: String(gi + 1), depth: 1, name: text(group.name), members: list(group.members), duties: list(group.duties), listPath: ['groups'], index: gi, siblings: groups.length })
    const subs = list(group.subs)
    subs.forEach((sub, si) => {
      out.push({ key: `groups.${gi}.subs.${si}`, path: [...path, 'subs', si], label: `${gi + 1}.${si + 1}`, depth: 2, name: text(sub.name), members: list(sub.members), duties: list(sub.duties), listPath: [...path, 'subs'], index: si, siblings: subs.length })
    })
  })
  return out
}

/** the person item of the order's committee lists, or null when the template has none in this shape */
export function memberItemSchema(schema: FieldSchema): FieldSchema | null {
  const item = schema.properties?.groups?.items?.properties?.members?.items
  return item?.type === 'object' ? item : null
}

export const unitTitle = (unit: Pick<CommitteeUnit, 'label' | 'name'>): string => `${unit.label}. ${unit.name || 'ยังไม่ได้ตั้งชื่อฝ่าย'}`

/** who a member is, across divisions: the directory id when bound, else the name without spaces */
export function personKey(member: JsonObject): string {
  const id = text(member.staffId)
  return id ? `id:${id}` : `name:${text(member.name).replace(/\s+/g, '')}`
}

export interface PersonLoad {
  name: string
  /** titles of the units the person is in, in page order */
  units: string[]
}

/** how many divisions each person is in — the load the builder shows next to every name */
export function staffLoad(data: JsonObject): Map<string, PersonLoad> {
  const load = new Map<string, PersonLoad>()
  for (const unit of committeeUnits(data)) {
    for (const member of unit.members) {
      if (!text(member.name)) continue
      const key = personKey(member)
      const entry = load.get(key) ?? { name: text(member.name), units: [] }
      const title = unitTitle(unit)
      if (!entry.units.includes(title)) entry.units.push(title)
      load.set(key, entry)
    }
  }
  return load
}

export const recordKey = (record: DataSourceRecord): string => `id:${text(record.value.staffId) || record.id}`

/** a person's load, whether the order links them to the directory or only names them */
export const loadOf = (load: Map<string, PersonLoad>, record: DataSourceRecord): PersonLoad | undefined =>
  load.get(recordKey(record)) ?? load.get(`name:${text(record.value.name || record.label).replace(/\s+/g, '')}`)

/** first + last name without prefix or spaces — the key names are compared by (as the committee checks do) */
const personNameKey = (first: string, last: string) => (first && last ? nameKey(first, last) : '')

export interface DirectoryIndex {
  byId: Map<string, DataSourceRecord>
  /** first+last → records; a name shared by two people matches nobody */
  byName: Map<string, DataSourceRecord[]>
}

export function directoryIndex(records: DataSourceRecord[]): DirectoryIndex {
  const byId = new Map<string, DataSourceRecord>()
  const byName = new Map<string, DataSourceRecord[]>()
  for (const r of records) {
    byId.set(text(r.value.staffId) || r.id, r)
    const split = splitPersonName(text(r.value.name) || r.label)
    const key = personNameKey(text(r.value.firstName) || split.first, text(r.value.lastName) || split.last)
    if (key) byName.set(key, [...(byName.get(key) ?? []), r])
  }
  return { byId, byName }
}

// ── people ───────────────────────────────────────────────────────────

/** the role a newly placed person gets until the user decides otherwise */
export const DEFAULT_ROLE = 'กรรมการ'

/**
 * Commands that place picked people in a unit, each bound to the directory
 * as of the order's date. A person already in that unit is skipped (and
 * reported), never doubled.
 */
export function addPeopleCommand(unit: CommitteeUnit, item: FieldSchema, records: DataSourceRecord[], asOf: string, at?: number): { command: DocumentCommand | null; added: string[]; skipped: string[] } {
  const present = new Set(unit.members.map(personKey))
  const added: string[] = []
  const skipped: string[] = []
  const commands: DocumentCommand[] = []
  for (const record of records) {
    const key = recordKey(record)
    if (present.has(key)) {
      skipped.push(record.label)
      continue
    }
    present.add(key)
    added.push(record.label)
    const value = { ...applyPerson(item, undefined, record, asOf), role: DEFAULT_ROLE }
    commands.push({ type: 'add_block_item', path: [...unit.path, 'members'], item: value, ...(at === undefined ? {} : { index: at + commands.length }) })
  }
  if (commands.length === 0) return { command: null, added, skipped }
  return { command: commands.length === 1 ? commands[0] : { type: 'batch', commands }, added, skipped }
}

/** move a member to another unit (or to another place in the same one); refused when the person is already there */
export function moveMemberCommand(from: CommitteeUnit, index: number, to: CommitteeUnit, at?: number): DocumentCommand | null {
  const member = from.members[index]
  if (!member) return null
  if (from.key === to.key) {
    const target = Math.max(0, Math.min(at ?? from.members.length - 1, from.members.length - 1))
    return target === index ? null : { type: 'move_block_item', path: [...from.path, 'members'], from: index, to: target }
  }
  if (to.members.some((m) => personKey(m) === personKey(member))) return null
  return { type: 'transfer_block_item', from: { path: [...from.path, 'members'], index }, to: { path: [...to.path, 'members'], ...(at === undefined ? {} : { index: Math.min(at, to.members.length) }) } }
}

/** copy (not move) a member into another unit — the same person may serve in several */
export function copyMemberCommand(from: CommitteeUnit, index: number, to: CommitteeUnit): DocumentCommand | null {
  const member = from.members[index]
  if (!member || to.members.some((m) => personKey(m) === personKey(member))) return null
  return { type: 'add_block_item', path: [...to.path, 'members'], item: { ...member, role: DEFAULT_ROLE } }
}

export const setRoleCommand = (unit: CommitteeUnit, index: number, role: string): DocumentCommand => ({ type: 'update_block_item', path: [...unit.path, 'members'], index, patch: { role } })

/**
 * Roles in the usual order of a Thai committee, given its size:
 * ประธาน first; รองประธาน second from five people; เลขานุการ last from three;
 * ผู้ช่วยเลขานุการ after the secretary from six. Everyone else กรรมการ.
 * Used only when the user presses the button — never on its own.
 */
export function rolesBySize(n: number): string[] {
  if (n === 0) return []
  if (n === 1) return ['ประธานกรรมการ']
  const roles = Array.from({ length: n }, () => 'กรรมการ')
  roles[0] = 'ประธานกรรมการ'
  if (n >= 5) roles[1] = 'รองประธานกรรมการ'
  if (n >= 6) {
    roles[n - 2] = 'กรรมการและเลขานุการ'
    roles[n - 1] = 'กรรมการและผู้ช่วยเลขานุการ'
  } else roles[n - 1] = 'กรรมการและเลขานุการ'
  return roles
}

export function autoRolesCommand(unit: CommitteeUnit): DocumentCommand | null {
  const roles = rolesBySize(unit.members.length)
  const commands: DocumentCommand[] = unit.members.flatMap((m, i) => (text(m.role) === roles[i] ? [] : [setRoleCommand(unit, i, roles[i])]))
  return commands.length ? { type: 'batch', commands } : null
}

/** where a role stands in the list of an order */
const ROLE_ORDER: [RegExp, number][] = [[/^ที่ปรึกษา/, 0], [/^ประธาน/, 1], [/^รองประธาน/, 2], [/ผู้ช่วยเลขานุการ/, 5], [/เลขานุการ/, 4]]
const roleRank = (role: string): number => ROLE_ORDER.find(([re]) => re.test(role))?.[1] ?? 3

/** seniority of a person's position — the order names are usually listed in */
export function positionRank(member: JsonObject): number {
  const position = text(member.position)
  const standing = text(member.standing).replace(/^วิทยฐานะ/, '').replace(/^ครู/, '')
  if (/^ผู้อำนวยการ/.test(position)) return 0
  if (/^รองผู้อำนวยการ/.test(position)) return 1
  if (/^ผู้ช่วยผู้อำนวยการ/.test(position)) return 2
  if (/^ครูผู้ช่วย/.test(position)) return 9
  if (position === 'ครู' || /^ครู\s*คศ/.test(position)) {
    if (/^เชี่ยวชาญพิเศษ/.test(standing)) return 3
    if (/^เชี่ยวชาญ/.test(standing)) return 4
    if (/^ชำนาญการพิเศษ/.test(standing)) return 5
    if (/^ชำนาญการ/.test(standing)) return 6
    return 7
  }
  if (/พนักงานราชการ/.test(position)) return 10
  if (/อัตราจ้าง/.test(position)) return 11
  if (text(member.personSource) === 'external') return 13
  return position ? 12 : 14
}

/** members ordered by role, then by seniority of position; equal people keep their order */
/**
 * How a division's names are ordered. The appointed ROLE always comes
 * first (ที่ปรึกษา → ประธาน → รองประธาน → กรรมการ → เลขานุการ → ผู้ช่วย
 * เลขานุการ): a high คศ. or วิทยฐานะ never moves a กรรมการ above the
 * ประธาน. The mode only orders people who hold the SAME role:
 *   role      keep their current order (the user's own order)
 *   position  by official position, then วิทยฐานะ — คศ. is not used
 *   name      by first name, then last name, Thai alphabetical order
 * Manual order is always possible on top (drag, เลื่อนขึ้น/ลง).
 */
export type SortMode = 'role' | 'position' | 'name'

export const SORT_MODES: { key: SortMode; label: string }[] = [
  { key: 'role', label: 'ตามบทบาท' },
  { key: 'position', label: 'ตามบทบาท แล้วตำแหน่งทางราชการ' },
  { key: 'name', label: 'ตามบทบาท แล้วชื่อ (ก–ฮ)' },
]

const collator = new Intl.Collator('th')
const sortName = (m: JsonObject): string => {
  const first = text(m.firstName)
  const last = text(m.lastName)
  if (first || last) return `${first} ${last}`
  const split = splitPersonName(text(m.name))
  return `${split.first} ${split.last}`
}

/** members ordered by role first, then by the chosen mode; equal people keep their order */
export function sortedMembers(members: JsonObject[], mode: SortMode = 'position'): JsonObject[] {
  const within = (a: JsonObject, b: JsonObject) => (mode === 'position' ? positionRank(a) - positionRank(b) : mode === 'name' ? collator.compare(sortName(a), sortName(b)) : 0)
  return members
    .map((m, i) => ({ m, i }))
    .sort((a, b) => roleRank(text(a.m.role)) - roleRank(text(b.m.role)) || within(a.m, b.m) || a.i - b.i)
    .map(({ m }) => m)
}

export function sortMembersCommand(unit: CommitteeUnit, mode: SortMode = 'position'): DocumentCommand | null {
  const sorted = sortedMembers(unit.members, mode)
  return sorted.every((m, i) => m === unit.members[i]) ? null : { type: 'set_field', path: [...unit.path, 'members'], value: sorted }
}

// ── divisions ────────────────────────────────────────────────────────

/** a new division (top level) or sub-division (inside `parent`) */
export function addUnitCommand(parent: CommitteeUnit | null, name: string): DocumentCommand {
  return parent
    ? { type: 'add_block_item', path: [...parent.path, 'subs'], item: { name, members: [], duties: [] } }
    : { type: 'add_block_item', path: ['groups'], item: { name, members: [], duties: [], subs: [] } }
}

export const renameUnitCommand = (unit: CommitteeUnit, name: string): DocumentCommand => ({ type: 'set_field', path: [...unit.path, 'name'], value: name })
export const removeUnitCommand = (unit: CommitteeUnit): DocumentCommand => ({ type: 'remove_block_item', path: unit.listPath, index: unit.index })
export const moveUnitCommand = (unit: CommitteeUnit, to: number): DocumentCommand | null =>
  to < 0 || to >= unit.siblings || to === unit.index ? null : { type: 'move_block_item', path: unit.listPath, from: unit.index, to }

// ── duties ───────────────────────────────────────────────────────────

export const addDutyCommand = (unit: CommitteeUnit, dutyText = ''): DocumentCommand => ({ type: 'add_block_item', path: [...unit.path, 'duties'], item: { text: dutyText } })
export const setDutyCommand = (unit: CommitteeUnit, index: number, dutyText: string): DocumentCommand => ({ type: 'set_field', path: [...unit.path, 'duties', index, 'text'], value: dutyText })
export const removeDutyCommand = (unit: CommitteeUnit, index: number): DocumentCommand => ({ type: 'remove_block_item', path: [...unit.path, 'duties'], index })

/** duties of a unit replaced by a chosen set (from an earlier order) — one command, so one undo */
export const replaceDutiesCommand = (unit: CommitteeUnit, duties: string[]): DocumentCommand => ({ type: 'set_field', path: [...unit.path, 'duties'], value: duties.map((d) => ({ text: d })) })

// ── positions as of the order's date ─────────────────────────────────

export interface PositionChange {
  unit: string
  name: string
  field: string
  from: string
  to: string
}

/**
 * Re-binds every directory member to the directory AS OF `asOf` (the
 * order's date). Used when an order is reused for a new year and whenever
 * the date changes: a promotion or a new คศ. since the earlier order shows
 * up, and is listed so the user sees what changed. Members the directory
 * no longer has, or who have left, are reported — not removed.
 */
export function refreshPositions(data: JsonObject, item: FieldSchema, directory: DirectoryIndex, asOf: string): { command: DocumentCommand | null; changes: PositionChange[]; missing: { unit: string; name: string; reason: string }[] } {
  const commands: DocumentCommand[] = []
  const changes: PositionChange[] = []
  const missing: { unit: string; name: string; reason: string }[] = []
  const keys = boundKeys(item).filter((k) => k !== 'asOf')
  const titles = (key: string) => item.properties?.[key]?.title ?? key
  for (const unit of committeeUnits(data)) {
    unit.members.forEach((member, index) => {
      if (text(member.personSource) === 'external') return
      const name = text(member.name)
      if (!name || GROUP_ENTRY.test(name)) return
      const id = text(member.staffId)
      let record = id ? directory.byId.get(id) : undefined
      if (id && !record) return void missing.push({ unit: unitTitle(unit), name, reason: 'ไม่พบในทะเบียนบุคลากร' })
      if (!id) {
        // typed by hand in an earlier order: linked only when exactly one person in the directory has this first and last name
        const split = splitPersonName(name)
        const matches = directory.byName.get(personNameKey(split.first, split.last)) ?? []
        if (matches.length !== 1) {
          return void missing.push({ unit: unitTitle(unit), name, reason: matches.length > 1 ? 'ทะเบียนมีชื่อนี้มากกว่าหนึ่งคน — เลือกคนให้ถูกต้อง' : 'ไม่ได้ผูกกับทะเบียนบุคลากร — ตำแหน่งยังเป็นข้อความเดิม' })
        }
        record = matches[0]
        changes.push({ unit: unitTitle(unit), name, field: 'ทะเบียนบุคลากร', from: 'ไม่ได้ผูก', to: 'ผูกตามชื่อ-นามสกุล' })
      }
      if (!record) return
      const status = text(record.value.workStatus)
      if (status && status !== 'active') missing.push({ unit: unitTitle(unit), name, reason: 'ไม่ได้ปฏิบัติงานแล้วตามทะเบียน' })
      const next = applyPerson(item, member, record, asOf)
      const patch: JsonObject = {}
      for (const key of keys) {
        const before = text(member[key])
        const after = text(next[key])
        if (before === after) continue
        patch[key] = next[key] ?? null
        // hidden bookkeeping (staffId, name parts) changes silently; what the page shows is listed
        if (!item.properties?.[key]?.['x-hidden']) changes.push({ unit: unitTitle(unit), name, field: titles(key), from: before || '—', to: after || '—' })
      }
      if (Object.keys(patch).length) commands.push({ type: 'update_block_item', path: [...unit.path, 'members'], index, patch: { ...patch, asOf } })
    })
  }
  return { command: commands.length ? { type: 'batch', commands } : null, changes, missing }
}

/** ids of every directory member of the order, for one registry lookup */
export const boundStaffIds = (data: JsonObject): string[] =>
  [...new Set(committeeUnits(data).flatMap((u) => u.members.filter((m) => text(m.personSource) !== 'external').map((m) => text(m.staffId)).filter(Boolean)))]

// ── checks while building ────────────────────────────────────────────

/**
 * The Phase 3 committee checks, run on every division AND sub-division
 * (the checker itself only knows flat groups), keeping only what concerns
 * the arrangement: chair, secretary, duplicates, a division without people
 * or duties, a person without a role.
 */
export function builderFindings(data: JsonObject): (Finding & { unit: string })[] {
  const units = committeeUnits(data)
  const flat = { groups: units.map((u) => ({ name: unitTitle(u), members: u.members, duties: u.duties })) }
  const wanted = new Set(['group_without_duties', 'group_without_members', 'roles', 'duplicate_member'])
  return checkCommitteeDocument(flat as unknown as JsonObject)
    .filter((f) => wanted.has(f.rule))
    .map((f) => ({ ...f, unit: typeof f.path[1] === 'number' ? unitTitle(units[f.path[1]]) : '' }))
}

/** what the directory says about a person, for the staff panel */
export const recordSummary = (record: DataSourceRecord, asOf: string): string => {
  const p = personFromRecord(record, asOf)
  // the same wording the order prints in its position column
  return [personPositionLine(p), p.unit || p.learningArea].filter(Boolean).join(' · ')
}
