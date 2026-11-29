import type { JsonObject } from '../core/index.ts'
import { b, Blanks, f, body, cell, center, createReader, DOTS, gap, heading, image, isEmpty, list, p, pageOf, personNameParts, personPositionLine, richLines, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import type { Block, LayoutDocument, ParagraphBlock, Run, TableRow } from './model.ts'

/**
 * คำสั่งแต่งตั้งคณะกรรมการ — laid out like the school's own orders:
 * ครุฑ 3 ซม. กึ่งกลาง · คำสั่ง{โรงเรียน} · ที่ …/… · เรื่อง … · เส้นประ ·
 * ย่อหน้าหลักการ · ฝ่าย (ตัวหนา) · รายชื่อจัดคอลัมน์ · "มีหน้าที่" ·
 * ข้อความปิดท้าย · สั่ง ณ วันที่ · ส่วนลงนาม
 *
 * The page is complete from the first keystroke: whatever is still missing
 * is drawn as a dotted gap in its proper place, never as a field title.
 */

/** how far a committee's name list and duties sit inside its heading, and a numbered item's hanging indent */
const STEP = 1.25
const ITEM = 0.75

export function layoutOfficialOrder(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const school = ctx.school.name?.trim() || ''
  // two independent switches of the document: the position, and the คศ. / วิทยฐานะ that follows it
  const columns: PositionColumn = { position: r.raw('showPositions') !== false, standing: r.raw('showStanding') !== false }
  const blocks: Block[] = []

  // ── หัวคำสั่ง ──
  blocks.push(image('garuda', 3, 'center', 6))
  blocks.push(center(school ? `คำสั่ง${school}` : [t('คำสั่ง'), gap(30)]))
  if (!school) blanks.note('ชื่อโรงเรียน (School Profile)')

  const number = r.text('orderNumber')
  const year = r.text('academicYear')
  if (number) blocks.push(center(`ที่ ${number}`))
  else {
    blanks.note('เลขที่คำสั่ง')
    blocks.push(center([t('ที่ '), gap(10), t(year ? `/${year}` : '/'), ...(year ? [] : [gap(8)])]))
  }

  const subject = r.text('subject')
  if (subject) blocks.push(center([t('เรื่อง '), r.field('subject')]))
  else {
    blanks.note('เรื่อง')
    blocks.push(center([t('เรื่อง แต่งตั้งคณะกรรมการ'), gap(32)]))
  }
  blocks.push(center(DOTS(46), { afterPt: ctx.style.sectionGapPt }))

  // ── ย่อหน้าหลักการและวัตถุประสงค์ ──
  blocks.push(...preamble(ctx, r, blanks, school))

  // ── คณะกรรมการ ──
  const groups = list(r.raw('groups'))
  if (groups.length === 0) {
    blanks.note('คณะกรรมการ')
    blocks.push(...groupBlocks(ctx, { name: '', members: [], duties: [], subs: [] }, [1], r.digits, columns, blanks, null))
  }
  groups.forEach((group, gi) => blocks.push(...groupBlocks(ctx, group, [gi + 1], r.digits, columns, blanks, `groups.${gi}`)))

  // ── ปิดท้าย ──
  const closing = r.text('closing')
  // the closing paragraph travels with the date and the signature, so they never start a page on their own
  blocks.push(...richParagraphs(closing || 'ทั้งนี้ ตั้งแต่บัดนี้เป็นต้นไป', { role: 'body', beforePt: ctx.style.sectionGapPt, keepNext: true, field: closing ? r.editable('closing') : undefined }))

  const issue = r.text('issueDate')
  const dateLine = { leftCm: SIGN_LEFT, beforePt: ctx.style.sectionGapPt * 2, keepNext: true }
  if (issue) blocks.push(center(`สั่ง ณ วันที่ ${issue}`, dateLine))
  else {
    blanks.note('วันที่ออกคำสั่ง')
    blocks.push(center([t('สั่ง ณ วันที่ '), gap(8), t(' เดือน '), gap(14), t(' พ.ศ. '), ...(year ? [t(year)] : [gap(8)])], dateLine))
  }

  // ── ส่วนลงนาม: ที่ว่างสำหรับลายมือชื่อเป็นระยะก่อนย่อหน้า ไม่ใช่บรรทัดเปล่า ──
  const signer = (r.raw('signer') ?? {}) as JsonObject
  const signerName = str(signer.name)
  const signerPosition = str(signer.position)
  if (!signerName) blanks.note('ผู้ลงนาม')
  if (!signerPosition) blanks.note('ตำแหน่งผู้ลงนาม')
  blocks.push(center(signerName ? `(${signerName})` : [t('('), gap(36), t(')')], { leftCm: SIGN_LEFT, beforePt: ctx.style.signatureGapPt, keepNext: true }))
  blocks.push(center(signerPosition ? signerPosition : [gap(40)], { leftCm: SIGN_LEFT }))

  return {
    layout: 'official-order',
    title: subject ? `คำสั่ง เรื่อง ${subject}` : 'คำสั่ง',
    ...pageOf(ctx),
    blocks,
    blanks: blanks.labels,
  }
}

/** which parts of a person's position line the name list shows */
interface PositionColumn { position: boolean; standing: boolean }

/** the date line and the signature are centred on the right part of the page */
const SIGN_LEFT = 3

type Reader = ReturnType<typeof createReader>

/**
 * The opening of an order, from its separate parts — each one optional, and
 * none of them carries a default wording of a law or a policy:
 *
 *   หลักการและเหตุผล   printed as written
 *   กิจกรรม วัน สถานที่   one sentence composed from the facts given
 *   วัตถุประสงค์          inline when single, a numbered list when several
 *   ฐานอำนาจ/ข้อกฎหมาย   printed as written, only when the user entered one
 *
 * The system never writes a legal basis: without one the sentence is simply
 * "เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้ง…".
 */
function preamble(ctx: LayoutContext, r: Reader, blanks: Blanks, school: string): ParagraphBlock[] {
  const out: ParagraphBlock[] = []
  const rationale = r.text('rationale')
  if (rationale) out.push(...richParagraphs(rationale, { role: 'body', field: r.editable('rationale') }))

  const name = r.text('activity.name')
  const start = r.text('activity.startDate')
  const end = r.text('activity.endDate')
  const place = r.text('activity.place')
  const purposeLines = richLines(r.text('activity.purpose'))
  const hasActivity = !!(name || start || place || purposeLines.length)

  // after a written rationale the activity sentence is only added when there is something to say
  if (!rationale || hasActivity) {
    const runs: Run[] = [t(rationale ? `ในการนี้ ${school || 'โรงเรียน'} กำหนดจัด` : `ด้วย${school || 'โรงเรียน'} กำหนดจัด`)]
    if (name) runs.push(r.field('activity.name'))
    else {
      blanks.note('ชื่อกิจกรรม')
      runs.push(t('กิจกรรม'), gap(34))
    }
    if (start) runs.push(t(end && end !== start ? ` ระหว่างวันที่ ${start} ถึงวันที่ ${end}` : ` ในวันที่ ${start}`))
    if (place) runs.push(t(' ณ '), r.field('activity.place'))

    if (purposeLines.length === 0) {
      blanks.note('วัตถุประสงค์')
      runs.push(t(' โดยมีวัตถุประสงค์เพื่อ'), gap(34))
      out.push(body(runs))
    } else if (purposeLines.length === 1) {
      const text = purposeLines[0].text
      runs.push(t(` โดยมีวัตถุประสงค์${text.startsWith('เพื่อ') ? '' : 'เพื่อ'}${text}`))
      out.push(body(runs))
    } else {
      runs.push(t(' โดยมีวัตถุประสงค์ ดังนี้'))
      out.push(body(runs))
      // numbered items start where the body's first line starts, and wrap under their own text
      const left = ctx.style.firstLineCm + ITEM
      purposeLines.forEach((line, i) => out.push(p(`${r.digits(String(i + 1))}. ${line.text}`, { align: 'justify', leftCm: left, hangingCm: ITEM })))
    }
  }

  // the legal basis is the user's own text or nothing at all
  const legal = richLines(r.text('legalBasis')).map((l) => l.text).join(' ')
  out.push(body(`เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย ${legal ? `${legal} ` : ''}จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังต่อไปนี้`))
  return out
}

/** one committee (or sub-committee): heading, the aligned name list, then its duties */
function groupBlocks(ctx: LayoutContext, group: JsonObject, numbers: number[], digits: (s: string) => string, columns: PositionColumn, blanks: Blanks, /** data path of this group, or null when its text is not shown as stored */ path: string | null): Block[] {
  // a mapped run when the text on the page is the stored text, a plain one otherwise
  const own = (key: string, text: string, o: { bold?: boolean } = {}) => (path && text === group[key.split('.')[0]] ? f(`${path}.${key}`, text, o) : t(text, o))
  const stored = (key: string, index: number, text: string) => (path && (group[key] as JsonObject[] | undefined)?.[index]?.text === text ? f(`${path}.${key}.${index}.text`, text) : t(text))
  const showPositions = columns.position || columns.standing
  const depth = numbers.length
  const left = (depth - 1) * STEP
  const inner = left + STEP
  const textWidth = 21 - ctx.style.marginsCm.left - ctx.style.marginsCm.right
  const label = digits(numbers.join('.'))
  const name = str(group.name)
  const out: Block[] = []

  if (!name) blanks.note(depth === 1 ? 'ชื่อฝ่าย' : 'ชื่อฝ่ายย่อย')
  out.push(heading([b(`${label}${depth === 1 ? '.' : ''} `), name ? own('name', name, { bold: true }) : gap(40)], { leftCm: left }))

  // ── รายชื่อ: เลขลำดับ+ชื่อ | นามสกุล | ตำแหน่ง | บทบาท — คอลัมน์ของตารางไร้เส้น จึงตรงกันทุกแถวแม้ชื่อยาว ──
  const members = list(group.members)
  const width = textWidth - inner
  // column widths are a template setting; without the position column the others share its room in proportion
  const [nameW, lastW, positionW, roleW] = ctx.style.memberColumns
  const rest = nameW + lastW + roleW
  const widths = showPositions ? [nameW, lastW, positionW, roleW].map((w) => width * w) : [nameW, lastW, roleW].map((w) => (width * w) / rest)
  const rows: TableRow[] = []
  const memberRow = (person: JsonObject, index: number): TableRow => {
    const [first, last] = personNameParts(person)
    const position = personPositionLine(columns.position && columns.standing ? person : columns.position ? { position: person.position } : { standing: person.standing, grade: person.grade })
    const role = str(person.role)
    const no = `${label}.${digits(String(index + 1))} `
    if (!first) blanks.note('ชื่อผู้ได้รับแต่งตั้ง')
    if (showPositions && !position) blanks.note('ตำแหน่งของผู้ได้รับแต่งตั้ง')
    if (!role) blanks.note('บทบาทในคณะกรรมการ')
    const cells = [cell(p(first ? `${no}${first}` : [t(no), gap(22)])), cell(p(last ? last : first ? '' : [gap(16)]))]
    if (showPositions) cells.push(cell(p(position ? position : [gap(22)])))
    cells.push(cell(p(role ? role : [gap(18)])))
    return row(cells)
  }
  if (members.length === 0) {
    blanks.note('รายชื่อผู้ได้รับแต่งตั้ง')
    rows.push(memberRow({}, 0))
  }
  members.forEach((person, i) => rows.push(memberRow(person, i)))
  out.push(table(widths, rows, 'none', { leftCm: inner }))

  // ── หน้าที่: ขึ้นบรรทัดแรกที่ระยะย่อหน้า บรรทัดต่อไปชิดแนวรายชื่อ ──
  const duties = (Array.isArray(group.duties) ? (group.duties as JsonObject[]) : []).map((d, index) => ({ text: str(d?.text), index })).filter((d) => d.text)
  const duty = { leftCm: inner, firstLineCm: STEP, align: 'justify' as const }
  if (duties.length === 0) {
    blanks.note('หน้าที่ของฝ่าย')
    out.push(p([b('มีหน้าที่ '), gap(70)], duty))
  } else if (duties.length === 1) {
    out.push(p([b('มีหน้าที่ '), stored('duties', duties[0].index, duties[0].text)], duty))
  } else {
    out.push(p([b('มีหน้าที่ '), t('ดังนี้')], { ...duty, keepNext: true }))
    duties.forEach((d, i) => out.push(p([t(`${digits(String(i + 1))}) `), stored('duties', d.index, d.text)], { leftCm: inner + STEP + ITEM, hangingCm: ITEM, align: 'justify' })))
  }

  // ── ฝ่ายย่อย ──
  list(group.subs).forEach((sub, si) => out.push(...groupBlocks(ctx, sub, [...numbers, si + 1], digits, columns, blanks, path && (group.subs as JsonObject[])[si] === sub ? `${path}.subs.${si}` : null)))
  return out
}

/** nothing in an order is required before the page can be drawn */
export const officialOrderIsEmpty = (data: JsonObject): boolean => Object.values(data).every((v) => isEmpty(v))
