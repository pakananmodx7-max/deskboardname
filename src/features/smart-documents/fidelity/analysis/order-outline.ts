import type { JsonObject } from '../../core/index.ts'
import { GROUP_ENTRY, normalizeThaiPdfText, PERSON_PREFIXES, toArabic } from '../checks/thai.ts'

/**
 * Import analysis for "appointment" documents (orders that name people in
 * groups): positioned text rows → the document data the checks and the
 * School Adaptation work on. Deterministic heuristics, no LLM. It is a
 * helper for the mapping step — its output is always reviewed by a person,
 * and a row it cannot classify is reported, not guessed.
 */

/** one visual row: the cells are the tab/column segments from left to right */
export interface TextRow { page: number; y: number; cells: { x: number; text: string }[] }

export interface OutlineResult {
  data: JsonObject
  /** rows the analyser could not place */
  unclassified: string[]
  stats: { groups: number; members: number; duties: number; people: number; groupEntries: number }
}

const LABEL = /^\s*((?:[0-9๐-๙]+\s*\.\s*)*[0-9๐-๙]+)\s*[.)]?\s*/
const ROLE = /^(ประธาน|รองประธาน|กรรมการ|เลขานุการ|ผู้ช่วยเลขานุการ|หัวหน้า|ที่ปรึกษา|กิจกรรม)/
const POSITION = /^(ครู|ผู้อำนวยการ|รองผู้อำนวยการ|หัวหน้า|พนักงาน|ผู้ทรง|ผู้แทน|นักเรียน|นักการ|ลูกจ้าง|เจ้าหน้าที่|ฝ่าย|งาน|ศึกษานิเทศก์)/
const HEADING = /^(คณะกรรมการ|คณะทำงาน|ฝ่าย|กลุ่มสาระ|งาน|กิจกรรม|กลุ่มงาน|กลุ่มบริหาร)/
const DUTY_MARK = /^(มี)?หน้าที่/
const startsWithPerson = (t: string) => PERSON_PREFIXES.some((p) => t.startsWith(p)) || GROUP_ENTRY.test(t)

/** groups positioned lines (same page, same baseline ± tolerance) into rows */
export function toRows(source: { page: number; x: number; y: number; text: string }[], tolerance = 3): TextRow[] {
  const rows: TextRow[] = []
  const lines = source.map((l) => ({ ...l, text: normalizeThaiPdfText(l.text) }))
  for (const line of [...lines].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x)) {
    const row = rows.find((r) => r.page === line.page && Math.abs(r.y - line.y) <= tolerance)
    if (row) row.cells.push({ x: line.x, text: line.text.trim() })
    else rows.push({ page: line.page, y: line.y, cells: [{ x: line.x, text: line.text.trim() }] })
  }
  for (const r of rows) r.cells.sort((a, b) => a.x - b.x)
  return rows
}

export function analyzeOrderRows(rows: TextRow[]): OutlineResult {
  const data: JsonObject = { body: [] }
  const groups: JsonObject[] = []
  const unclassified: string[] = []
  let group: JsonObject | null = null
  let inDuties = false
  let signerNext = false
  const body = data.body as string[]
  const stats = { groups: 0, members: 0, duties: 0, people: 0, groupEntries: 0 }

  for (const row of rows) {
    const full = row.cells.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim()
    if (!full || /^[.…_\-~\s]+$/.test(full) || /^[-~]\s*[0-9๐-๙]+\s*[-~]$/.test(full)) continue
    const first = row.cells[0].text
    const label = LABEL.exec(first)?.[0] ?? ''
    const rest = first.slice(label.length).trim()

    if (signerNext) {
      ;(data.signer as JsonObject).position = full
      signerNext = false
      continue
    }
    if (!data.title && /^คำสั่ง/.test(full)) {
      data.title = full
      continue
    }
    if (!data.orderNumber && /^ที่\s*[0-9๐-๙]/.test(full)) {
      data.orderNumber = full.replace(/^ที่\s*/, '')
      const y = /([0-9๐-๙]{4})\s*$/.exec(full)?.[1]
      if (y) data.academicYear = Number(toArabic(y))
      continue
    }
    if (!data.subject && /^เรื่อง/.test(full)) {
      data.subject = full.replace(/^เรื่อง\s*/, '')
      continue
    }
    if (/^สั่ง\s*ณ\s*วันที่/.test(full)) {
      data.issueDateText = full
      inDuties = false
      group = null
      continue
    }
    const signer = /^\(\s*(.+?)\s*\)$/.exec(full)
    if (signer && data.issueDateText && !data.signer) {
      data.signer = { name: signer[1].replace(/\s+/g, ' '), position: '' }
      signerNext = true
      continue
    }
    if (data.signer) continue // annexes after the signature block are not part of the order's structure

    // a member row: [label] prefix+name … role
    if (startsWithPerson(rest) && (row.cells.length >= 2 || ROLE.test(row.cells[row.cells.length - 1].text))) {
      const cells = [rest, ...row.cells.slice(1).map((c) => c.text)]
      // "นามสกุล กรรมการ" in one segment (narrow gap): the trailing role is its own column
      const tail = /^(.*\S)\s+((?:รอง)?ประธาน\S*|กรรมการ\S*|หัวหน้า\S*)$/.exec(cells[cells.length - 1])
      if (tail && !ROLE.test(cells[cells.length - 1])) cells.splice(cells.length - 1, 1, tail[1], tail[2])
      let role = ''
      if (cells.length > 1 && ROLE.test(cells[cells.length - 1])) role = cells.pop() as string
      const nameParts = [cells.shift() as string]
      while (cells.length && !POSITION.test(cells[0]) && !ROLE.test(cells[0]) && nameParts.length < 2) nameParts.push(cells.shift() as string)
      const name = nameParts.join(' ').replace(/\s+/g, ' ').trim()
      if (!group) {
        group = { name: '', duties: [], members: [] }
        groups.push(group)
      }
      ;(group.members as JsonObject[]).push({ label: label.trim(), name, position: cells.join(' ').trim(), role })
      stats.members++
      if (GROUP_ENTRY.test(name)) stats.groupEntries++
      else stats.people++
      inDuties = false
      continue
    }
    if (/มีหน้าที่(ดังนี้|ดังต่อไปนี้)?\s*:?\s*$/.test(full) && !DUTY_MARK.test(rest)) {
      // "ให้คณะกรรมการ…มีหน้าที่ดังนี้" — the duties follow on the next rows
      if (!group) {
        group = { name: '', duties: [], members: [] }
        groups.push(group)
      }
      inDuties = true
      continue
    }
    if (DUTY_MARK.test(rest) || DUTY_MARK.test(first)) {
      inDuties = true
      const text = row.cells.map((c) => c.text).join(' ').replace(/^.*?หน้าที่\s*/, '').trim()
      if (text && group) {
        const l = LABEL.exec(text)?.[0] ?? ''
        ;(group.duties as JsonObject[]).push({ label: l.trim(), text: text.slice(l.length).trim() })
        stats.duties++
      }
      continue
    }
    // an unnumbered line ending in "ดังนี้" is the tail of the introduction, not a heading
    if (HEADING.test(rest) && row.cells.length <= 2 && rest.length < 90 && !inDutiesContinuation(rest) && !(label === '' && /(ดังนี้|ดังต่อไปนี้)\s*$/.test(rest))) {
      group = { label: label.trim(), name: rest.replace(/\s*ประกอบด้วย\s*$/, ''), duties: [], members: [] }
      groups.push(group)
      stats.groups++
      inDuties = false
      continue
    }
    if (inDuties && group) {
      const duties = group.duties as JsonObject[]
      if (label || duties.length === 0) {
        duties.push({ label: label.trim(), text: full.slice(label.length).trim() })
        stats.duties++
      } else {
        const last = duties[duties.length - 1]
        last.text = `${last.text as string} ${full}`.trim() // a wrapped line of the previous duty
      }
      continue
    }
    if (!group) {
      body.push(full)
      continue
    }
    unclassified.push(full)
  }
  data.groups = groups
  return { data, unclassified, stats }
}

/** "งานพัฒนา…" inside a sentence is not a heading */
function inDutiesContinuation(text: string): boolean {
  return /[ๆ]$|ให้|เพื่อ|และ.*ต่อไป/.test(text) && text.length > 60
}
