import type { JsonObject } from '../core/index.ts'
import { analyzeOrderRows, type TextRow } from '../fidelity/analysis/order-outline.ts'
import { findThaiDates, splitPersonName, toArabic } from '../fidelity/checks/thai.ts'
import type { ParagraphInfo } from '../fidelity/docx/inspect.ts'
import { paragraphText } from '../fidelity/docx/paragraph.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { childElements, descendants, firstChild, isElement, parseXml, type XmlElement } from '../fidelity/xml/lossless.ts'
import { COMMITTEE_ROLES } from '../templates/shared.ts'
import type { FieldMark } from './save-template.ts'

/**
 * Auto Document Mapping — a Word file becomes something a teacher and เมนเนม can work on without
 * anyone marking fields by hand. Program logic only (no model, no network):
 *
 *   smart mode     the content is read into Class N's own structured document of that type (first
 *                  type: the committee order), using the analyser the repository already has. Every
 *                  tool of the Studio then works at once. The page follows the official layout of
 *                  Class N — NOT the look of the original file.
 *   preserve mode  every paragraph and table cell of the original becomes an editable field by
 *                  itself; export writes into a copy of the original file.
 *
 * Nothing is invented and nothing is dropped silently: a person is tied to the staff directory only
 * on an exact, single match; everyone else is kept as written and listed for review; every line the
 * analyser could not place is reported.
 */

// ── reading a .docx as rows (what the order analyser works on) ───────

const cellText = (cell: XmlElement) => [...descendants(cell, 'w:p')].map((p) => paragraphText(p).replace(/\t+/g, ' ').trim()).filter(Boolean).join(' ')

/**
 * Paragraphs and table rows of the document body, in order. A paragraph is one row whose cells are
 * its tab-separated parts (names set out with tab stops); a table row is one row whose cells are the
 * table's cells. Soft line breaks inside a paragraph start a new row.
 */
export async function docxRows(bytes: Uint8Array): Promise<TextRow[]> {
  const pkg = await openPackage(bytes)
  const root = parseXml(readPart(pkg, 'word/document.xml')).root
  const body = [...descendants(root, 'w:body')][0] ?? root
  const rows: TextRow[] = []
  const push = (cells: string[]) => {
    const kept = cells.map((c) => c.replace(/\s+/g, ' ').trim())
    if (kept.some(Boolean)) rows.push({ page: 1, y: rows.length * 10, cells: kept.map((text, i) => ({ x: i * 100, text })).filter((c) => c.text) })
  }
  const walk = (container: XmlElement) => {
    for (const node of container.children) {
      if (!isElement(node)) continue
      if (node.name === 'w:p') for (const line of paragraphText(node).split('\n')) push(line.split(/\t+/))
      else if (node.name === 'w:tbl') for (const tr of childElements(node, 'w:tr')) push(childElements(tr, 'w:tc').map(cellText))
      else if (node.name === 'w:sdt') {
        const content = firstChild(node, 'w:sdtContent')
        if (content) walk(content)
      }
    }
  }
  walk(body)
  return rows
}

// ── rows of a Word file → the shape the order analyser expects ───────

const ONLY_LABEL = /^[(]?[0-9๐-๙]+(?:\s*\.\s*[0-9๐-๙]+)*\s*[.)]?$/
const LEAD_LABEL = /^\s*[(]?((?:[0-9๐-๙]+\s*\.\s*)*[0-9๐-๙]+)\s*[.)]?\s*/
const TRAILING_ROLE = /^(.*\S)\s+((?:รอง)?ประธานกรรมการ|กรรมการและเลขานุการ|กรรมการและผู้ช่วยเลขานุการ|ผู้ช่วยเลขานุการ|เลขานุการ|กรรมการ|ที่ปรึกษา|(?:รอง)?ประธาน)$/
const POSITION_START = /^(ครู|ผู้อำนวยการ|รองผู้อำนวยการ|หัวหน้า|พนักงาน|เจ้าหน้าที่|นักการ|ลูกจ้าง|ผู้ช่วย|นักศึกษา|ธุรการ|ผู้ทรง|ผู้แทน|ศึกษานิเทศก์)/
const PREFIX_START = /^(ว่าที่ร้อย(?:ตรี|โท|เอก)(?:หญิง)?|นางสาว|นาง|นาย|ดร\.|จ่าสิบเอก|สิบเอก|พระ|คุณ)/

/**
 * Word sets a name list out in three ways; the analyser was written for the first:
 *   tab stops   "๑.๑ นาย… \t ตำแหน่ง \t บทบาท"                 → already cells
 *   a table     | ๑.๑ | นาย… | ตำแหน่ง | บทบาท |               → the number cell joins the name cell
 *   one line    "๑.๑ นาย… ตำแหน่ง บทบาท" (spaces only)         → the role at the end, and a position
 *                                                               that starts with a known word, become cells
 * Only the cell boundaries change. No text is added, removed or reordered.
 */
export function normalizeRows(rows: TextRow[]): TextRow[] {
  return rows.map((row) => {
    let cells = row.cells.map((c) => c.text)
    if (cells.length >= 2 && ONLY_LABEL.test(cells[0])) cells = [`${cells[0]} ${cells[1]}`, ...cells.slice(2)]
    const label = LEAD_LABEL.exec(cells[0])?.[0] ?? ''
    const rest = cells[0].slice(label.length)
    if (PREFIX_START.test(rest)) {
      // the role written at the end of the last cell
      const tail = TRAILING_ROLE.exec(cells[cells.length - 1])
      if (tail) {
        if (cells.length === 1) cells = [tail[1], tail[2]]
        else if (tail[1].trim() && !POSITION_START.test(cells[cells.length - 1])) cells.splice(cells.length - 1, 1, tail[1], tail[2])
      }
      // the position written after the name in the first cell: "นาย ก ข ครู" → name | position
      const first = cells[0].slice(label.length)
      const prefix = PREFIX_START.exec(first)?.[0] ?? ''
      const words = first.slice(prefix.length).trim().split(/\s+/)
      const at = words.findIndex((w, i) => i >= 2 && POSITION_START.test(w))
      if (at >= 2) cells.splice(0, 1, `${label}${prefix}${words.slice(0, at).join(' ')}`, words.slice(at).join(' '))
    }
    return { ...row, cells: cells.map((text, i) => ({ x: i * 100, text })) }
  })
}

// ── smart mode: a committee order ────────────────────────────────────

/** one active person of the school's staff directory, as the mapping needs it */
export interface DirectoryPerson {
  staffId: string
  name: string
  prefix?: string
  firstName: string
  lastName: string
  position?: string
  grade?: string
  standing?: string
  unit?: string
  learningArea?: string
}

export type ReviewKind = 'person_not_found' | 'person_ambiguous' | 'role_unknown' | 'signer' | 'school' | 'date' | 'unread' | 'after_signature' | 'appoint_line'
export interface ReviewItem { kind: ReviewKind; where: string; text: string }

export interface OrderMapping {
  /** data of the built-in committee order template */
  data: JsonObject
  title: string
  /** what was found, for the "reading result" shown before anything is created */
  found: { label: string; value: string }[]
  stats: { groups: number; members: number; duties: number; matched: number; unmatched: number }
  /** everything a person must look at: nothing here was guessed, and nothing was dropped */
  review: ReviewItem[]
  /** enough structure was read to offer smart mode */
  usable: boolean
}

const key = (first: string, last: string) => `${first}${last}`.replace(/\s+/g, '').toLowerCase()
const ROLE_ALIASES: Record<string, string> = { ประธาน: 'ประธานกรรมการ', รองประธาน: 'รองประธานกรรมการ', เลขานุการ: 'กรรมการและเลขานุการ', ผู้ช่วยเลขานุการ: 'กรรมการและผู้ช่วยเลขานุการ' }

function isoDate(text: string): string | null {
  const d = findThaiDates(toArabic(text))[0] ?? findThaiDates(text)[0]
  if (!d || !d.yearBE || d.day < 1 || d.day > 31 || d.month < 1 || d.month > 12) return null
  return `${d.yearBE - 543}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
}

/**
 * Rows of a Word order → data of the built-in order template, with a report.
 * `asOf` is written into the snapshot of people found in the directory (YYYY-MM-DD).
 */
export function mapOrder(rows: TextRow[], directory: DirectoryPerson[], options: { asOf: string; schoolName?: string | null } = { asOf: new Date().toISOString().slice(0, 10) }): OrderMapping {
  // lines after the signature (annexes) are not read into the order: they are counted and reported
  const signedAt = rows.findIndex((r) => /^สั่ง\s*ณ\s*วันที่/.test(r.cells.map((c) => c.text).join(' ')))
  // the closing sentence ("ทั้งนี้ …") sits between the last duty and the date: taken out first, so it is
  // not read as the continuation of a duty
  const closing: string[] = []
  const lineOf = (r: TextRow) => r.cells.map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim()
  const prepared = normalizeRows(rows).filter((r, i) => {
    if ((signedAt < 0 || i < signedAt) && /^ทั้งนี้/.test(lineOf(r))) {
      closing.push(lineOf(r))
      return false
    }
    return true
  })
  const { data: raw, unclassified } = analyzeOrderRows(prepared)
  const review: ReviewItem[] = []
  const found: OrderMapping['found'] = []
  const byKey = new Map<string, DirectoryPerson[]>()
  for (const p of directory) byKey.set(key(p.firstName, p.lastName), [...(byKey.get(key(p.firstName, p.lastName)) ?? []), p])

  const person = (name: string, where: string): { item: JsonObject; matched: boolean } => {
    const parts = splitPersonName(name)
    const hits = byKey.get(key(parts.first, parts.last)) ?? []
    if (hits.length === 1) {
      const p = hits[0]
      const item: JsonObject = { name: p.name, firstName: p.firstName, lastName: p.lastName, staffId: p.staffId, personSource: 'directory', asOf: options.asOf }
      for (const k of ['prefix', 'position', 'grade', 'standing', 'unit', 'learningArea'] as const) if (p[k]) item[k] = p[k] as string
      return { item, matched: true }
    }
    review.push({ kind: hits.length > 1 ? 'person_ambiguous' : 'person_not_found', where, text: name })
    // kept exactly as written in the file, and marked as NOT confirmed by the directory
    return { item: { name, ...(parts.prefix ? { prefix: parts.prefix } : {}), firstName: parts.first, lastName: parts.last, personSource: 'external' }, matched: false }
  }

  let matched = 0
  let unmatched = 0
  let members = 0
  let duties = 0
  const top: JsonObject[] = []
  const byLabel = new Map<string, JsonObject>()
  for (const g of (raw.groups as JsonObject[]) ?? []) {
    const name = String(g.name ?? '').trim() || 'คณะกรรมการ'
    const group: JsonObject = { name, members: [], duties: [], subs: [] }
    for (const m of (g.members as JsonObject[]) ?? []) {
      const { item, matched: ok } = person(String(m.name ?? ''), name)
      if (ok) matched++
      else {
        unmatched++
        if (m.position) item.position = String(m.position)
      }
      const written = String(m.role ?? '').trim()
      const role = (COMMITTEE_ROLES as readonly string[]).includes(written) ? written : ROLE_ALIASES[written]
      if (role) item.role = role
      else if (written) review.push({ kind: 'role_unknown', where: name, text: `${String(m.name)} — ${written}` })
      ;(group.members as JsonObject[]).push(item)
      members++
    }
    for (const d of (g.duties as JsonObject[]) ?? []) {
      const text = String(d.text ?? '').trim()
      // "มีหน้าที่ดังนี้" introduces the list; it is not a duty
      if (text && !/^(ดังนี้|ดังต่อไปนี้)\s*:?$/.test(text)) {
        ;(group.duties as JsonObject[]).push({ text })
        duties++
      }
    }
    // "2.1" under "2": a sub-department of the department with that number
    const label = toArabic(String(g.label ?? '')).replace(/[.)\s]+$/, '')
    const parent = label.includes('.') ? byLabel.get(label.slice(0, label.lastIndexOf('.'))) : undefined
    if (parent) {
      delete group.subs
      ;(parent.subs as JsonObject[]).push(group)
    } else top.push(group)
    if (label) byLabel.set(label, group)
  }

  const data: JsonObject = {}
  const title = String(raw.title ?? '')
  const fileSchool = title.replace(/^คำสั่ง\s*/, '').trim()
  if (fileSchool) {
    found.push({ label: 'หน่วยงานในไฟล์', value: fileSchool })
    if (options.schoolName && !fileSchool.replace(/\s+/g, '').includes(options.schoolName.replace(/\s+/g, ''))) review.push({ kind: 'school', where: 'หัวคำสั่ง', text: `ไฟล์เป็นของ “${fileSchool}” — เอกสารใหม่จะใช้ชื่อโรงเรียนจากทะเบียน (${options.schoolName})` })
  }
  if (raw.orderNumber) {
    data.orderNumber = String(raw.orderNumber).replace(/\s+/g, '')
    found.push({ label: 'เลขที่คำสั่ง', value: String(data.orderNumber) })
  }
  if (typeof raw.academicYear === 'number' && raw.academicYear >= 2400 && raw.academicYear <= 2700) {
    data.academicYear = raw.academicYear
    found.push({ label: 'ปี พ.ศ.', value: String(raw.academicYear) })
  }
  if (raw.subject) {
    data.subject = String(raw.subject).slice(0, 300)
    found.push({ label: 'เรื่อง', value: String(data.subject) })
  }
  // the text between the subject and the first department: the rationale, kept whole
  const intro = ((raw.body as string[]) ?? []).filter((line) => !/^[.…_\-\s]+$/.test(line))
  // the order form prints its own appointing sentence: the file's one would be printed twice, so it is
  // taken out of the rationale and REPORTED (never dropped without a word)
  const last = intro[intro.length - 1]
  if (last && /จึงแต่งตั้ง[^\n]*(ดังนี้|ดังต่อไปนี้)\s*[:：]?\s*$/.test(last)) {
    intro.pop()
    review.push({ kind: 'appoint_line', where: 'ก่อนรายชื่อฝ่าย', text: last })
  }
  if (intro.length) {
    data.rationale = intro.join('\n').slice(0, 8000)
    found.push({ label: 'หลักการและเหตุผล', value: `${intro.length} ย่อหน้า` })
  }
  if (raw.issueDateText) {
    const iso = isoDate(String(raw.issueDateText))
    if (iso) {
      data.issueDate = iso
      found.push({ label: 'สั่ง ณ วันที่', value: String(raw.issueDateText).replace(/^สั่ง\s*ณ\s*(วันที่)?\s*/, '') })
    } else review.push({ kind: 'date', where: 'ท้ายคำสั่ง', text: String(raw.issueDateText) })
  }
  // "ทั้งนี้ …" before the date is the closing text; whatever else could not be placed is reported
  for (const line of unclassified) review.push({ kind: 'unread', where: 'เนื้อหา', text: line })
  if (closing.length) {
    data.closing = closing.join('\n').slice(0, 8000)
    found.push({ label: 'ข้อความท้ายคำสั่ง', value: `${closing.length} ย่อหน้า` })
  }
  const signer = raw.signer as { name?: string; position?: string } | undefined
  if (signer?.name) {
    const { item, matched: ok } = person(signer.name, 'ผู้ลงนาม')
    if (!ok) {
      review.pop() // reported once, as the signer
      review.push({ kind: 'signer', where: 'ผู้ลงนาม', text: `${signer.name}${signer.position ? ` — ${signer.position}` : ''} (ไม่พบในทะเบียน: เอกสารใหม่จะใช้ผู้ลงนามจากทะเบียนของโรงเรียน)` })
    } else {
      // the title under the signature is the one written in the file when there is one
      data.signer = { ...item, ...(signer.position ? { position: signer.position } : {}) }
      found.push({ label: 'ผู้ลงนาม', value: String(item.name) })
    }
  }
  if (signedAt >= 0) {
    // analyser: everything after "(ชื่อ)" + its title is outside the order
    const tail = rows.slice(signedAt + 1).map((r) => r.cells.map((c) => c.text).join(' ').trim()).filter(Boolean)
    const extra = tail.slice(signer?.name ? 2 : 0).filter((t) => !/^[.…_\-\s()]+$/.test(t))
    if (extra.length) review.push({ kind: 'after_signature', where: 'หลังลายมือชื่อ', text: `${extra.length} บรรทัดหลังผู้ลงนามไม่ได้ถูกอ่านเข้าเอกสาร (เช่น เอกสารแนบ): ${extra.slice(0, 3).join(' / ').slice(0, 200)}${extra.length > 3 ? ' …' : ''}` })
  }
  if (top.length) {
    data.groups = top
    found.push({ label: 'ฝ่ายงาน', value: `${top.length} ฝ่าย${byLabel.size > top.length ? ` (รวมฝ่ายย่อย ${[...byLabel.values()].length} รายการ)` : ''}` })
    found.push({ label: 'รายชื่อ', value: `${members} รายการ — ตรงกับทะเบียน ${matched} · รอตรวจสอบ ${unmatched}` })
    found.push({ label: 'หน้าที่', value: `${duties} ข้อ` })
  }
  return {
    data,
    title: (data.subject ? `คำสั่ง${String(data.subject).startsWith('แต่งตั้ง') ? '' : ' '}${String(data.subject)}` : title || 'คำสั่งจากไฟล์ต้นฉบับ').slice(0, 300),
    found,
    stats: { groups: top.length, members, duties, matched, unmatched },
    review,
    usable: top.length >= 1 && members >= 1,
  }
}

export const REVIEW_LABELS: Record<ReviewKind, string> = {
  person_not_found: 'ไม่พบในทะเบียนบุคลากร — คงชื่อตามไฟล์ ยังไม่ได้ยืนยัน',
  person_ambiguous: 'พบหลายคนในทะเบียน — ต้องเลือกเอง',
  role_unknown: 'บทบาทไม่ตรงกับตัวเลือก — เว้นว่างไว้',
  signer: 'ผู้ลงนาม',
  school: 'หน่วยงาน',
  date: 'อ่านวันที่ไม่ได้ — เว้นว่างไว้',
  unread: 'ข้อความที่จัดเข้าช่องไม่ได้ — ไม่ได้ใส่ในเอกสารใหม่',
  after_signature: 'ส่วนหลังลายมือชื่อ',
  appoint_line: 'ประโยคแต่งตั้งในไฟล์ — เอกสารใหม่ใช้ประโยคมาตรฐานของแบบคำสั่งแทน',
}

// ── preserve mode: every paragraph and table cell is a field ─────────

export const MAX_AUTO_FIELDS = 400

/**
 * One editable field per paragraph that has text (table cells included), named by its position.
 * The label is the start of its own text so the form reads like the document.
 */
export function autoMarks(paragraphs: Pick<ParagraphInfo, 'index' | 'text' | 'inTable'>[]): { marks: FieldMark[]; skipped: number } {
  const marks: FieldMark[] = []
  let skipped = 0
  for (const p of paragraphs) {
    const text = p.text
    if (!text.replace(/[\s.…_\-]/g, '')) continue
    if (marks.length >= MAX_AUTO_FIELDS) {
      skipped++
      continue
    }
    const clean = text.replace(/\s+/g, ' ').trim()
    marks.push({ name: `sd_p${p.index}`, label: `${p.inTable ? 'ตาราง · ' : ''}${clean.slice(0, 48)}${clean.length > 48 ? '…' : ''}`, paragraph: p.index, text })
  }
  return { marks, skipped }
}

/** What a stored original can do, from its own analysis — shown instead of one fixed label. */
export interface SourceCapabilities { structure: boolean; committee: boolean; editableFields: number; needsReview: number }
