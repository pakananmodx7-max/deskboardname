import type { JsonObject, JsonValue } from '../../core/index.ts'
import { checkSequence, parseLabel } from './sequence.ts'
import { findThaiDates, GROUP_ENTRY, hasArabicDigits, hasThaiDigits, nameKey, splitPersonName, toArabic } from './thai.ts'
import type { Finding } from './types.ts'

/**
 * Checks for documents that appoint people to groups (committee orders,
 * duty rosters, working groups). Works on the document data — the same
 * JSON the editor changes — in this shape (extra keys are ignored):
 *
 *   { orderNumber?, subject?, academicYear?, issueDate?, body?: string[],
 *     signer?: { name, position }, school?: { name },
 *     groups: [{ label?, name, duties: [{ label?, text }], members: [{ label?, name, position?, role? }] }] }
 *
 * `label` is the number as written in an imported source; it is absent in
 * documents created in the system (numbers are computed).
 */

export interface StaffLookup {
  /** people of this school by name key (first+last without spaces) */
  byName: Map<string, { prefix: string; fullName: string; position: string }>
}

export interface CommitteeCheckContext {
  staff?: StaffLookup
  /** official school name from the School Profile */
  schoolName?: string
}

const asList = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) as JsonObject[]) : [])
const str = (v: JsonValue | undefined) => (typeof v === 'string' ? v.trim() : '')
const CHAIR = /^(ประธาน|หัวหน้า)/
const SECRETARY = /เลขานุการ/

export function checkCommitteeDocument(data: JsonObject, ctx: CommitteeCheckContext = {}): Finding[] {
  const out: Finding[] = []
  const groups = asList(data.groups)

  // ── required elements ──
  for (const [key, label] of [['orderNumber', 'เลขที่'], ['subject', 'เรื่อง'], ['issueDate', 'วันที่สั่ง']] as const) {
    if (key === 'issueDate' && str(data.issueDateText)) continue
    if (!str(data[key]) && typeof data[key] !== 'number') out.push({ rule: 'missing_element', severity: 'error', category: 'content_correction', path: [key], message: `ไม่มี${label}`, needs: 'user' })
  }
  const signer = (data.signer ?? {}) as JsonObject
  if (!str(signer.name)) out.push({ rule: 'missing_element', severity: 'error', category: 'content_correction', path: ['signer', 'name'], message: 'ไม่มีชื่อผู้ลงนาม', needs: 'user' })
  if (groups.length === 0) out.push({ rule: 'missing_element', severity: 'error', category: 'structural_change', path: ['groups'], message: 'ไม่มีคณะกรรมการ/ฝ่ายงาน', needs: 'user' })

  // ── numbering as written in the source ──
  // a group written "2.1" is a sub-group of group 2: expected numbers follow that tree
  const expectedPath: number[][] = []
  {
    const counters: number[] = []
    groups.forEach((g, i) => {
      const parsed = typeof g.label === 'string' ? parseLabel(g.label) : null
      const depth = Math.min(Math.max(parsed?.length ?? 1, 1), counters.length + 1)
      counters.length = depth
      counters[depth - 1] = (counters[depth - 1] ?? 0) + 1
      expectedPath[i] = [...counters]
    })
  }
  if (groups.some((g) => 'label' in g && str(g.label))) {
    groups.forEach((g, index) => {
      const label = str(g.label)
      const expected = expectedPath[index].join('.')
      const parsed = parseLabel(label)
      if (parsed && parsed.join('.') === expected) return
      out.push({
        rule: 'numbering', severity: 'warning', category: 'content_correction', path: ['groups', index],
        message: `เลขลำดับฝ่าย "${label || '(ไม่มี)'}" ควรเป็น ${expected}`,
        fix: { type: 'update_block_item', path: ['groups'], index, patch: { label: expected } },
      })
    })
  }

  const sightings = new Map<string, { prefix: string; full: string; path: (string | number)[] }[]>()
  const firstNames = new Map<string, Set<string>>()

  groups.forEach((group, gi) => {
    const gPath = ['groups', gi]
    const name = str(group.name)
    const members = asList(group.members)
    const duties = asList(group.duties)
    if (!name && groups.length > 1) out.push({ rule: 'missing_element', severity: 'error', category: 'content_correction', path: [...gPath, 'name'], message: `ฝ่ายที่ ${gi + 1} ไม่มีชื่อ`, needs: 'user' })
    if (duties.length === 0 || duties.every((d) => !str(d.text))) {
      out.push({ rule: 'group_without_duties', severity: 'warning', category: 'content_correction', path: [...gPath, 'duties'], message: `"${name || `ฝ่ายที่ ${gi + 1}`}" ยังไม่มีหน้าที่รับผิดชอบ`, needs: 'hermes' })
    }
    if (members.length === 0) out.push({ rule: 'group_without_members', severity: 'warning', category: 'structural_change', path: [...gPath, 'members'], message: `"${name}" ยังไม่มีรายชื่อ`, needs: 'user' })

    for (const [key, list] of [['members', members], ['duties', duties]] as const) {
      // a list that is not numbered at all is a style, not a mistake
      if (!list.some((x) => str(x.label))) continue
      for (const issue of checkSequence(list.map((x) => (typeof x.label === 'string' ? x.label : null)), key === 'members' && groups.length > 1 ? expectedPath[gi] : [])) {
        // duties are usually numbered 1., 2. inside each group; members as <group>.<n>
        out.push({
          rule: 'numbering', severity: 'warning', category: 'content_correction', path: [...gPath, key, issue.index],
          message: `"${name}": เลขลำดับ "${issue.label || '(ไม่มี)'}" ควรเป็น ${issue.expected} (${kindText(issue.kind)})`,
          fix: { type: 'update_block_item', path: [...gPath, key], index: issue.index, patch: { label: issue.expected } },
        })
      }
    }

    // ── roles ──
    const people = members.filter((m) => !GROUP_ENTRY.test(str(m.name)))
    const chairs = people.filter((m) => CHAIR.test(str(m.role)) && !/^รอง/.test(str(m.role)))
    if (people.length > 1 && chairs.length === 0) out.push({ rule: 'roles', severity: 'warning', category: 'content_correction', path: [...gPath, 'members'], message: `"${name}" ไม่มีประธาน/หัวหน้า`, needs: 'user' })
    if (chairs.length > 1) out.push({ rule: 'roles', severity: 'warning', category: 'content_correction', path: [...gPath, 'members'], message: `"${name}" มีประธานมากกว่าหนึ่งคน`, needs: 'user' })
    if (people.filter((m) => SECRETARY.test(str(m.role)) && !/ผู้ช่วย/.test(str(m.role))).length > 1) {
      out.push({ rule: 'roles', severity: 'info', category: 'content_correction', path: [...gPath, 'members'], message: `"${name}" มีเลขานุการมากกว่าหนึ่งคน`, needs: 'user' })
    }

    const inGroup = new Map<string, number>()
    members.forEach((member, mi) => {
      const mPath = [...gPath, 'members', mi]
      const full = str(member.name)
      const role = str(member.role)
      if (!full) return void out.push({ rule: 'person', severity: 'error', category: 'content_correction', path: [...mPath, 'name'], message: `"${name}" ลำดับที่ ${mi + 1} ไม่มีชื่อ`, needs: 'user' })
      if (!role) out.push({ rule: 'roles', severity: 'warning', category: 'content_correction', path: [...mPath, 'role'], message: `${full}: ไม่ได้ระบุหน้าที่ในคณะกรรมการ`, needs: 'user' })
      const doubled = /(กรรมการ|ประธาน|เลขานุการ)\s*\1/.exec(role)
      if (doubled) {
        out.push({ rule: 'repeated_word', severity: 'warning', category: 'content_correction', path: [...mPath, 'role'], message: `${full}: คำว่า "${doubled[1]}" ซ้ำใน "${role}"`, fix: { type: 'update_block_item', path: [...gPath, 'members'], index: mi, patch: { role: role.replace(/(กรรมการ|ประธาน|เลขานุการ)\s*\1/g, '$1') } } })
      }
      if (GROUP_ENTRY.test(full)) return
      const person = splitPersonName(full)
      if (!person.prefix) out.push({ rule: 'person', severity: 'warning', category: 'content_correction', path: [...mPath, 'name'], message: `"${full}" ไม่มีคำนำหน้าชื่อ`, needs: 'user' })
      if (!person.last) out.push({ rule: 'person', severity: 'warning', category: 'content_correction', path: [...mPath, 'name'], message: `"${full}" ไม่มีนามสกุล`, needs: 'user' })
      const key = nameKey(person.first, person.last)
      if (inGroup.has(key)) out.push({ rule: 'duplicate_member', severity: 'warning', category: 'content_correction', path: mPath, message: `${full} ปรากฏซ้ำใน "${name}" (ลำดับ ${inGroup.get(key)! + 1} และ ${mi + 1})`, needs: 'user' })
      inGroup.set(key, mi)
      sightings.set(key, [...(sightings.get(key) ?? []), { prefix: person.prefix, full, path: mPath }])
      if (person.last) firstNames.set(person.first, (firstNames.get(person.first) ?? new Set()).add(person.last))

      // ── against the Staff Directory (facts come from the directory, never guessed) ──
      const known = ctx.staff?.byName.get(key)
      if (ctx.staff && !known) out.push({ rule: 'staff_directory', severity: 'info', category: 'content_correction', path: [...mPath, 'name'], message: `ไม่พบ "${full}" ในทะเบียนบุคลากร (บุคคลภายนอก หรือสะกดต่างจากทะเบียน)`, needs: 'user' })
      if (known) {
        if (known.prefix && person.prefix && known.prefix !== person.prefix) {
          out.push({ rule: 'staff_directory', severity: 'warning', category: 'content_correction', path: [...mPath, 'name'], message: `คำนำหน้าของ ${person.first} ${person.last} ในเอกสารคือ "${person.prefix}" แต่ทะเบียนคือ "${known.prefix}"`, fix: { type: 'update_block_item', path: [...gPath, 'members'], index: mi, patch: { name: known.fullName } } })
        }
        const position = str(member.position)
        if (position && known.position && position.replace(/\s+/g, '') !== known.position.replace(/\s+/g, '')) {
          out.push({ rule: 'staff_directory', severity: 'warning', category: 'content_correction', path: [...mPath, 'position'], message: `ตำแหน่งของ ${full} ในเอกสารคือ "${position}" แต่ทะเบียนคือ "${known.position}"`, fix: { type: 'update_block_item', path: [...gPath, 'members'], index: mi, patch: { position: known.position } } })
        }
      }
    })
  })

  // ── the same person written differently in different places ──
  for (const list of sightings.values()) {
    const prefixes = new Set(list.map((s) => s.prefix).filter(Boolean))
    if (prefixes.size > 1) out.push({ rule: 'inconsistent_person', severity: 'warning', category: 'content_correction', path: list[0].path, message: `${list[0].full.replace(list[0].prefix, '').trim()} ใช้คำนำหน้าไม่ตรงกัน: ${[...prefixes].join(' / ')}`, needs: 'user' })
  }
  for (const [first, lasts] of firstNames) {
    const arr = [...lasts]
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const [a, b] = arr[i].length <= arr[j].length ? [arr[i], arr[j]] : [arr[j], arr[i]]
        // one surname is a truncation / near-spelling of the other → probably the same person
        if (a.length >= 3 && (b.startsWith(a) || distance(a, b) <= 2)) out.push({ rule: 'inconsistent_person', severity: 'warning', category: 'content_correction', path: ['groups'], message: `"${first}" สะกดนามสกุลไม่ตรงกัน: ${a} / ${b}`, needs: 'user' })
      }
    }
  }

  // ── dates, years, numerals ──
  const texts = [str(data.subject), ...(Array.isArray(data.body) ? data.body.map((b) => str(b)) : []), str(data.issueDateText)].filter(Boolean)
  for (const text of texts) {
    for (const d of findThaiDates(text)) {
      if (d.weekday && d.actualWeekday && d.weekday !== d.actualWeekday) {
        out.push({ rule: 'date', severity: 'error', category: 'content_correction', path: [], message: `"${d.text}" — วันที่นี้ตรงกับวัน${d.actualWeekday} ไม่ใช่วัน${d.weekday}`, needs: 'user' })
      }
    }
  }
  const numberYear = /\/\s*([๐-๙0-9]{4})\s*$/.exec(str(data.orderNumber))?.[1]
  const year = typeof data.academicYear === 'number' ? data.academicYear : Number(toArabic(str(data.academicYear))) || null
  if (numberYear && year && Number(toArabic(numberYear)) !== year) out.push({ rule: 'date', severity: 'warning', category: 'content_correction', path: ['orderNumber'], message: `ปีในเลขที่ (${numberYear}) ไม่ตรงกับปีของเอกสาร (${year})`, needs: 'user' })
  const all = texts.join(' ')
  if (hasThaiDigits(all) && hasArabicDigits(all)) out.push({ rule: 'numerals', severity: 'info', category: 'content_correction', path: [], message: 'เอกสารใช้ทั้งเลขไทยและเลขอารบิกปนกัน — เลือกรูปแบบตัวเลขของเอกสารได้ที่การตั้งค่าตัวเลข' })

  // ── signer and school ──
  if (ctx.schoolName) {
    const position = str(signer.position)
    if (position && /ผู้อำนวยการ/.test(position) && !position.includes(ctx.schoolName)) {
      out.push({ rule: 'signer', severity: 'warning', category: 'content_correction', path: ['signer', 'position'], message: `ตำแหน่งผู้ลงนาม "${position}" ไม่ตรงกับชื่อโรงเรียน "${ctx.schoolName}"`, fix: { type: 'set_field', path: ['signer', 'position'], value: `ผู้อำนวยการ${ctx.schoolName}` } })
    }
  }
  return out
}

function kindText(kind: string): string {
  return ({ duplicate: 'เลขซ้ำ', gap: 'ข้ามเลข', wrong_parent: 'เลขฝ่ายไม่ตรง', missing: 'ไม่มีเลข', out_of_order: 'ลำดับไม่เรียง' } as Record<string, string>)[kind] ?? kind
}

/** edit distance, small strings only */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j]
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return row[b.length]
}
