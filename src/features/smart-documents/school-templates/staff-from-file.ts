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
 *   similar   not in the directory as written, but a name there differs by a letter or two (same
 *             first name, or same last name) — offered unticked, with the name it resembles
 *   new       not in the directory — offered ticked; the teacher decides
 *
 * Two people with the same first name and different last names are two people.
 */

export type CandidateStatus = 'new' | 'exists' | 'similar' | 'external'

export interface StaffCandidate {
  key: string
  name: string
  input: StaffInput
  /** every position the file gives this person */
  positions: string[]
  status: CandidateStatus
  existingId?: string
  /** a name in the directory that differs by a letter or two (a typo, or the same person written differently) */
  similarTo?: string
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
  'เจ้าหน้าที่ธุรการ': { position: 'เจ้าหน้าที่ธุรการ', standing: null, type: 'other' },
}
const THAI_DIGIT = '๐๑๒๓๔๕๖๗๘๙'
/** "ครู คศ.๓" → ครู, civil grade 3 */
const GRADE = /^ครู\s*คศ\.?\s*([๑-๕1-5])$/

/** edit distance, for "the same name with a typo" */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = keep
    }
  }
  return row[b.length]
}
const squash = (s: string) => s.replace(/\s+/g, '')
/** same first name and a last name one or two letters off, or the other way round */
function resembles(a: { firstName: string; lastName: string }, b: { firstName: string; lastName: string }): boolean {
  const [af, al, bf, bl] = [squash(a.firstName), squash(a.lastName), squash(b.firstName), squash(b.lastName)]
  if (!af || !al || !bf || !bl) return false
  if (af === bf && al !== bl) return distance(al, bl) <= 2 || squash(al + af) === squash(bl + bf)
  if (al === bl && af !== bf) return distance(af, bf) <= 2
  return false
}

function staffInput(name: string, positions: string[]): StaffInput {
  const { prefix, firstName, lastName } = splitName(name)
  // the position that says what the person IS (a standing), not their duty in a committee
  const known = positions.map((p) => STANDING[p.trim()]).find(Boolean)
  const grade = positions.map((p) => GRADE.exec(p.trim())?.[1]).find(Boolean)
  const input: StaffInput = { prefix, firstName, lastName, position: (known?.position ?? (grade ? 'ครู' : positions[0]) ?? '').slice(0, 120), staffType: known?.type ?? 'civil_servant' }
  if (known?.standing) input.academicStanding = known.standing
  if (!known && grade) input.civilGrade = Number(grade.replace(/[๐-๙]/, (d) => String(THAI_DIGIT.indexOf(d))))
  return input
}

export function staffCandidates(members: (Pick<CommitteeMember, 'name' | 'position'> & { role?: string })[], existing: (Pick<StaffMember, 'id' | 'firstName' | 'lastName'> & { prefix?: string })[]): StaffCandidate[] {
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
    const input = staffInput(name, positions)
    // an outside adviser, a monk, or an entry that is not one person ("นักเรียนชุมนุม…": no last name, or students)
    const outside = /^พระ/.test(name) || !input.lastName || positions.some((p) => /^นักเรียน/.test(p.trim())) || (positions.length > 0 && positions.every((p) => EXTERNAL.test(p)))
    const like = existingId || outside ? undefined : existing.find((s) => resembles(input, s))
    const status: CandidateStatus = existingId ? 'exists' : outside ? 'external' : like ? 'similar' : 'new'
    return { key, name, positions, input, status, ...(existingId ? { existingId } : {}), ...(like ? { similarTo: `${like.prefix ?? ''}${like.firstName} ${like.lastName}` } : {}) }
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
  const fresh = chosen.filter((c) => c.status !== 'exists' && c.status !== 'external' && !now.has(c.key))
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
