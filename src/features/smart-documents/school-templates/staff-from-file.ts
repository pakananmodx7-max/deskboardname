import type { DirectoryStore } from '../directory/directory-store.ts'
import type { AcademicStanding, StaffInput, StaffMember, StaffType } from '../directory/types.ts'
import type { CommitteeMember } from './committee-docx.ts'

/**
 * The people named in a school template's Word file, checked against the school's EXISTING staff
 * directory before anything is added:
 *
 *   exists    already in the directory (same first name and last name; the prefix may be
 *             written differently) — nothing is added or changed
 *   external  named only as an outside adviser (ผู้ทรงคุณวุฒิ, ผู้แทน…, a monk) — not school staff,
 *             offered unticked
 *   new       not in the directory — offered ticked; the teacher decides
 *
 * Two people with the same first name and different last names are two people.
 */

export type CandidateStatus = 'new' | 'exists' | 'external'

export interface StaffCandidate {
  key: string
  name: string
  input: StaffInput
  /** every position the file gives this person */
  positions: string[]
  status: CandidateStatus
  existingId?: string
}

const PREFIXES: [RegExp, string][] = [
  [/^ว่าที่\s*ร\.?\s*ต\.?\s*หญิง/, 'ว่าที่ร้อยตรีหญิง'],
  [/^ว่าที่\s*ร้อยตรีหญิง/, 'ว่าที่ร้อยตรีหญิง'],
  [/^ว่าที่\s*ร\.?\s*ต\.?/, 'ว่าที่ร้อยตรี'],
  [/^ว่าที่\s*ร้อยตรี/, 'ว่าที่ร้อยตรี'],
  [/^นางสาว/, 'นางสาว'],
  [/^นาง/, 'นาง'],
  [/^นาย/, 'นาย'],
  [/^ดร\./, 'ดร.'],
  [/^พระ/, 'พระ'],
]

export function splitName(full: string): { prefix: string; firstName: string; lastName: string } {
  let rest = full.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim()
  let prefix = ''
  for (const [re, name] of PREFIXES) {
    const m = re.exec(rest)
    if (m) {
      prefix = name
      rest = rest.slice(m[0].length).trim()
      break
    }
  }
  const [firstName = '', ...last] = rest.split(' ')
  return { prefix, firstName, lastName: last.join(' ') }
}

/** first + last name, without spaces — the identity used for "already in the directory" */
export const nameKey = (firstName: string, lastName: string) => `${firstName}${lastName}`.replace(/\s+/g, '').normalize('NFC')

const EXTERNAL = /^(ผู้ทรงคุณวุฒิ|ผู้แทน)/
const STANDING: Record<string, { position: string; standing: AcademicStanding | null; type: StaffType }> = {
  'ผู้อำนวยการโรงเรียน': { position: 'ผู้อำนวยการโรงเรียน', standing: null, type: 'civil_servant' },
  'รองผู้อำนวยการโรงเรียน': { position: 'รองผู้อำนวยการโรงเรียน', standing: null, type: 'civil_servant' },
  'ครูเชี่ยวชาญพิเศษ': { position: 'ครู', standing: 'เชี่ยวชาญพิเศษ', type: 'civil_servant' },
  'ครูเชี่ยวชาญ': { position: 'ครู', standing: 'เชี่ยวชาญ', type: 'civil_servant' },
  'ครูชำนาญการพิเศษ': { position: 'ครู', standing: 'ชำนาญการพิเศษ', type: 'civil_servant' },
  'ครูชำนาญการ': { position: 'ครู', standing: 'ชำนาญการ', type: 'civil_servant' },
  'ครูผู้ช่วย': { position: 'ครูผู้ช่วย', standing: null, type: 'civil_servant' },
  'ครู': { position: 'ครู', standing: null, type: 'civil_servant' },
  'ครูอัตราจ้าง': { position: 'ครูอัตราจ้าง', standing: null, type: 'contract_teacher' },
  'พนักงานราชการ': { position: 'พนักงานราชการ', standing: null, type: 'government_employee' },
}

function staffInput(name: string, positions: string[]): StaffInput {
  const { prefix, firstName, lastName } = splitName(name)
  // the position that says what the person IS (a standing), not their duty in a committee
  const known = positions.map((p) => STANDING[p.trim()]).find(Boolean)
  const input: StaffInput = { prefix, firstName, lastName, position: (known?.position ?? positions[0] ?? '').slice(0, 120), staffType: known?.type ?? 'civil_servant' }
  if (known?.standing) input.academicStanding = known.standing
  return input
}

export function staffCandidates(members: CommitteeMember[], existing: Pick<StaffMember, 'id' | 'firstName' | 'lastName'>[]): StaffCandidate[] {
  const byKey = new Map<string, { name: string; positions: string[] }>()
  for (const m of members) {
    const { firstName, lastName } = splitName(m.name)
    if (!firstName) continue
    const key = nameKey(firstName, lastName)
    const entry = byKey.get(key) ?? { name: m.name.replace(/\s+/g, ' ').trim(), positions: [] }
    if (m.position && !entry.positions.includes(m.position)) entry.positions.push(m.position)
    byKey.set(key, entry)
  }
  const directory = new Map(existing.map((s) => [nameKey(s.firstName, s.lastName), s.id]))
  return [...byKey.entries()].map(([key, { name, positions }]) => {
    const existingId = directory.get(key)
    const outside = /^พระ/.test(name) || (positions.length > 0 && positions.every((p) => EXTERNAL.test(p)))
    return { key, name, positions, input: staffInput(name, positions), status: existingId ? 'exists' : outside ? 'external' : 'new', ...(existingId ? { existingId } : {}) }
  })
}

export interface StaffImportResult { added: number; skipped: string[] }

/**
 * Adds the chosen people to the existing directory through its own import (the same rules and
 * audit as the Excel import). The directory is read again just before: anyone who appeared in the
 * meantime is skipped, never doubled.
 */
export async function addCandidates(store: DirectoryStore, schoolId: string, chosen: StaffCandidate[], fileName: string): Promise<StaffImportResult> {
  const now = new Map((await store.listStaff(schoolId)).map((s) => [nameKey(s.firstName, s.lastName), s.id]))
  const fresh = chosen.filter((c) => c.status !== 'exists' && !now.has(c.key))
  const skipped = chosen.filter((c) => !fresh.includes(c)).map((c) => c.name)
  if (!fresh.length) return { added: 0, skipped }
  const rows = fresh.map((c, i) => ({ row: i + 2, data: c.input }))
  const plan = await store.importStaff(schoolId, { name: fileName, sha256: null }, {}, rows, true)
  // only what the directory itself would INSERT goes in: a row it would match to someone (update) is left alone
  const insertRows = rows.filter((r) => plan.rows.find((p) => p.row === r.row)?.action === 'insert')
  for (const r of rows) if (!insertRows.includes(r)) skipped.push(`${r.data.prefix ?? ''}${r.data.firstName} ${r.data.lastName}`)
  if (!insertRows.length) return { added: 0, skipped }
  const done = await store.importStaff(schoolId, { name: fileName, sha256: null }, {}, insertRows, false)
  return { added: done.insert, skipped }
}
