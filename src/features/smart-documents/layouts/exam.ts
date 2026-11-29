import { isObject, type JsonObject, type JsonValue } from '../core/index.ts'
import { examItems, examTotals, fillTokens, itemScore, matchingOrder, numberRange, partsOf, type ExamItem } from '../exam/model.ts'
import { b, Blanks, cell, center, createReader, gap, image, p, pageOf, richLines, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import { imageDataOf } from './image-data.ts'
import { PAGE_CM, type Block, type LayoutDocument, type PageSize, type ParagraphBlock, type Run, type TableBlock, type TableRow } from './model.ts'

/**
 * แบบทดสอบ / ข้อสอบ (Phase 5B, ADR-0024).
 *
 *   header      ตราโรงเรียน (when the School Profile has one) · โรงเรียน ·
 *               ชื่อแบบทดสอบ · ข้อมูลรายวิชาในตารางไร้เส้น · จำนวนข้อและ
 *               คะแนนเต็มที่คำนวณจากข้อสอบ · เส้นคั่น · คำชี้แจง
 *   questions   one or two columns under the full-width header; every part
 *               with its title and instructions; a passage above the first
 *               question that uses it ("ใช้ตอบคำถามข้อ 3–4"); numbers from the
 *               Global Numbering Engine
 *
 * The paper NEVER carries an answer: the key is its own document
 * (`layoutExamKey`), produced only from the teacher's workspace.
 */

const THAI_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ', 'ช', 'ซ']
const INDENT = 0.9
const COLUMN_GAP = 0.8

const list = (v: JsonValue | undefined): JsonObject[] => (Array.isArray(v) ? v.filter(isObject) : [])
const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))

/** "a | b" lines as a ruled table, the first line as its header */
function gridTable(value: string, width: number, leftCm: number, digits: (s: string) => string): TableBlock | null {
  const rows = value.split('\n').map((line) => line.split('|').map((c) => c.trim())).filter((r) => r.some(Boolean))
  if (!rows.length) return null
  const columns = Math.max(...rows.map((r) => r.length))
  const widths = Array.from({ length: columns }, () => width / columns)
  return table(widths, rows.map((r, i) => row(Array.from({ length: columns }, (_, c) => cell(i === 0 ? center(b(digits(r[c] ?? ''))) : center(digits(r[c] ?? '')), { shade: i === 0 })), { header: i === 0 })), 'grid', { leftCm, afterPt: 4 })
}

export function layoutExam(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const blocks: Block[] = []
  const data = ctx.data
  const size: PageSize = data.paperSize === 'Letter' ? 'Letter' : 'A4'
  const textWidth = PAGE_CM[size].width - ctx.style.marginsCm.left - ctx.style.marginsCm.right
  const twoColumns = data.columns === 2 || data.columns === '2'
  const columnWidth = twoColumns ? (textWidth - COLUMN_GAP) / 2 : textWidth
  const totals = examTotals(data)
  const school = ctx.school.name?.trim()

  // ── header ──
  if (ctx.school.logo) blocks.push(image('school-logo', 2, 'center', 2))
  if (!school) blanks.note('ชื่อโรงเรียน (School Profile)')
  blocks.push(center(school ? b(school) : [gap(40)]))
  blocks.push(center([r.run('examTitle', 'ชื่อแบบทดสอบ', { gap: 50, bold: true }), ...(ctx.variant ? [b(` ชุด ${ctx.variant.label}`)] : [])]))
  const examType = r.text('examType')
  if (examType && !r.text('examTitle').includes(examType)) blocks.push(center(examType))

  const fact = (label: string, path: string, blankLabel: string, n: number): Run[] => [t(`${label} `), r.run(path, blankLabel, { gap: n })]
  const third = textWidth / 3
  const minutes = r.text('minutes')
  const date = r.text('examDate')
  const teacher = r.text('teacher')
  if (!minutes) blanks.note('เวลาสอบ')
  blocks.push(table([third * 1.1, third * 0.8, third * 1.1], [
    row([cell(center(fact('รายวิชา', 'subject', 'รายวิชา', 22))), cell(center(fact('รหัสวิชา', 'subjectCode', 'รหัสวิชา', 10))), cell(center(fact('กลุ่มสาระฯ', 'learningArea', 'กลุ่มสาระการเรียนรู้', 20)))]),
    row([cell(center(fact('ระดับชั้น', 'classroom', 'ระดับชั้น', 14))), cell(center(fact('ภาคเรียนที่', 'semester', 'ภาคเรียน', 6))), cell(center(fact('ปีการศึกษา', 'academicYear', 'ปีการศึกษา', 8)))]),
    row([
      cell(center(teacher ? `ครูผู้สอน ${teacher}` : date ? `วันที่สอบ ${date}` : '')),
      cell(center([t('เวลา '), minutes ? t(r.digits(minutes)) : gap(6), t(' นาที')])),
      // the count and the full score are computed from the questions: they cannot disagree with the paper
      cell(center(`${r.digits(String(totals.questions))} ข้อ · คะแนนเต็ม ${r.digits(trim(totals.fullScore))}`)),
    ]),
    ...(teacher && date ? [row([cell(center(`วันที่สอบ ${date}`), { span: 3 })])] : []),
  ]))
  blocks.push(p('', { ruleBelow: true, afterPt: ctx.style.sectionGapPt }))

  // ── คำชี้แจง ──
  const instructions = richLines(fillTokens(r.text('instructions'), totals)).map((l) => ({ ...l, text: r.digits(l.text) }))
  if (instructions.length === 1) blocks.push(p([b('คำชี้แจง\t'), t(instructions[0].text)], { leftCm: 1.7, hangingCm: 1.7, tabsCm: [1.7], align: 'justify', afterPt: 4 }))
  else if (instructions.length > 1) {
    blocks.push(p(b('คำชี้แจง'), { keepNext: true }))
    instructions.forEach((l, i) => blocks.push(p(`${r.digits(String(i + 1))}. ${l.text}`, { leftCm: 1.4, hangingCm: 0.6, align: 'justify' })))
  } else blanks.note('คำชี้แจง')

  // ── questions: from here on, one or two columns ──
  const columnsFrom = blocks.length
  const items = examItems(data)
  const parts = partsOf(data)
  if (items.length === 0) {
    // the page looks like an exam from the first keystroke: one blank question with its choices
    blanks.note('ข้อสอบ')
    const count = typeof data.choiceCount === 'number' ? data.choiceCount : 4
    const placeholder: ExamItem = { part: 0, index: 0, item: { kind: 'choice', text: '', choices: Array.from({ length: count }, () => ({ text: '' })) }, kind: 'choice', number: 1, path: [] }
    items.push(placeholder)
    if (!parts.length) parts.push({ index: 0, title: '', instructions: '', passages: [], items: [placeholder.item] })
  }

  const head = (q: ExamItem, before: Run[] = [], after: Run[] = []): ParagraphBlock[] => {
    const no = `${r.digits(String(q.number))}.`
    const lines = richParagraphs(str(q.item.text), { leftCm: INDENT, align: 'justify' })
    if (lines.length === 0) {
      blanks.note('โจทย์')
      return [p([...before, t(`${no} `), gap(twoColumns ? 40 : 90), ...after], { leftCm: INDENT, hangingCm: INDENT, beforePt: 4, keepNext: true })]
    }
    lines[0] = { ...lines[0], runs: [...before, t(`${no} `), ...lines[0].runs.map((x) => ({ ...x, text: r.digits(x.text) })), ...after], leftCm: INDENT, hangingCm: INDENT, beforePt: 4, keepNext: true }
    return lines
  }
  const extras = (q: { image?: JsonValue; table?: JsonValue }, left: number): Block[] => {
    const out: Block[] = []
    const picture = imageDataOf(q.image)
    if (picture) out.push({ kind: 'image', asset: 'data', data: picture, heightCm: twoColumns ? 3.5 : 5, maxWidthCm: columnWidth - left, align: 'center', afterPt: 4 })
    const grid = typeof q.table === 'string' && q.table.trim() ? gridTable(q.table, Math.min(columnWidth - left, 12), left, r.digits) : null
    if (grid) out.push(grid)
    return out
  }
  const scoreNote = (q: ExamItem): Run[] => {
    const score = itemScore(q.item)
    return q.kind === 'essay' || q.kind === 'matching' ? [t(` (${r.digits(trim(score))} คะแนน)`)] : []
  }

  for (const part of parts) {
    const partItems = items.filter((q) => q.part === part.index)
    if (part.title) blocks.push(p(b(r.digits(part.title)), { beforePt: 8, keepNext: true }))
    const partNote = fillTokens(part.instructions, totals)
    if (partNote) blocks.push(...richParagraphs(r.digits(partNote), { leftCm: INDENT, align: 'justify', keepNext: true }))
    const printed = new Set<string>()

    for (const q of partItems) {
      // a passage is printed once, above the first of its questions
      const passageId = str(q.item.passage)
      const passage = passageId ? part.passages.find((x) => str(x.id) === passageId) : undefined
      if (passage && !printed.has(passageId)) {
        printed.add(passageId)
        const numbers = partItems.filter((x) => str(x.item.passage) === passageId).map((x) => x.number)
        const title = str(passage.title) || 'อ่านข้อความต่อไปนี้ แล้วตอบคำถาม'
        const range = /ข้อ\s*[\d๐-๙]/.test(title) ? '' : ` (ใช้ตอบคำถามข้อ ${numberRange(numbers)})`
        blocks.push(p([b(r.digits(title)), t(r.digits(range))], { beforePt: 6, keepNext: true }))
        blocks.push(...richParagraphs(r.digits(str(passage.text)), { leftCm: INDENT, firstLineCm: 1, align: 'justify' }))
        blocks.push(...extras(passage, INDENT))
      }

      if (q.kind === 'true-false') {
        // "........ ๑. ข้อความ" — the student writes ถูก/ผิด (✓/✗) in the gap
        blocks.push(...head(q, [gap(10), t(' ')]))
        blocks.push(...extras(q.item, INDENT))
        continue
      }
      if (q.kind === 'fill') {
        const prompt = str(q.item.text)
        const no = `${r.digits(String(q.number))}. `
        if (!prompt) blanks.note('โจทย์')
        // "____" in the question is where the answer goes; without one the gap follows the question
        const pieces = prompt.split(/_{3,}/)
        const runs: Run[] = [t(no)]
        pieces.forEach((piece, i) => {
          if (piece) runs.push(t(r.digits(piece)))
          if (i < pieces.length - 1) runs.push(gap(20))
        })
        if (pieces.length === 1) runs.push(t(' '), gap(24))
        blocks.push(p(runs, { leftCm: INDENT, hangingCm: INDENT, beforePt: 4 }))
        blocks.push(...extras(q.item, INDENT))
        continue
      }

      blocks.push(...head(q, [], scoreNote(q)))
      blocks.push(...extras(q.item, INDENT))

      if (q.kind === 'choice') {
        const choices = list(q.item.choices)
        if (!choices.length) continue
        const width = columnWidth - INDENT
        const choiceCell = (c: JsonObject | undefined, i: number) => {
          if (!c) return cell('')
          const text = str(c.text)
          if (!text) blanks.note('ตัวเลือก')
          return cell(p([t(`${THAI_LETTERS[i] ?? r.digits(String(i + 1))}. `), text ? t(r.digits(text)) : gap(twoColumns ? 16 : 30)], { leftCm: 0.7, hangingCm: 0.7 }))
        }
        // short choices two to a row; long ones (relative to the column) one per row
        const long = choices.some((c) => str(c.text).length > (twoColumns ? 14 : 34))
        const rows: TableRow[] = []
        if (long) choices.forEach((c, i) => rows.push(row([cell(choiceCell(c, i).blocks, { span: 2 })])))
        else for (let i = 0; i < choices.length; i += 2) rows.push(row([choiceCell(choices[i], i), choiceCell(choices[i + 1], i + 1)]))
        blocks.push({ ...table([width / 2, width / 2], rows, 'none', { leftCm: INDENT }), keepTogether: true })
      } else if (q.kind === 'matching') {
        const pairs = list(q.item.pairs)
        const order = matchingOrder(q.item, ctx.variant ? hashLabel(ctx.variant.label) : 0)
        const width = columnWidth - INDENT
        const rows = pairs.map((pair, i) => {
          const right = pairs[order[i]]
          const leftText = str(pair.left)
          const rightText = str(right?.right)
          if (!leftText || !rightText) blanks.note('คู่ของข้อจับคู่')
          return row([
            cell(p([gap(6), t(` ${r.digits(String(i + 1))}) `), leftText ? t(r.digits(leftText)) : gap(16)], { leftCm: 0.3 })),
            cell(p([t(`${THAI_LETTERS[i] ?? r.digits(String(i + 1))}. `), rightText ? t(r.digits(rightText)) : gap(16)], { leftCm: 0.7, hangingCm: 0.7 })),
          ])
        })
        if (rows.length) blocks.push({ ...table([width * 0.55, width * 0.45], rows, 'none', { leftCm: INDENT }), keepTogether: true })
      } else if (q.kind === 'essay') {
        const lines = typeof q.item.lines === 'number' ? Math.max(0, Math.min(30, q.item.lines)) : 4
        for (let i = 0; i < lines; i++) blocks.push(p([gap(twoColumns ? 70 : 150)], { leftCm: INDENT }))
      }
    }
  }

  const title = r.text('examTitle')
  const page = pageOf(ctx)
  return {
    layout: 'exam',
    title: `${title || 'แบบทดสอบ'}${ctx.variant ? ` ชุด ${ctx.variant.label}` : ''}`,
    ...page,
    page: { ...page.page, size },
    ...(twoColumns && items.length ? { columns: { count: 2 as const, fromBlock: columnsFrom, gapCm: COLUMN_GAP } } : {}),
    blocks,
    pageNumbers: true,
    blanks: blanks.labels,
  }
}

/** a set's label as a number: the right column of a matching question differs from set to set */
export const hashLabel = (label: string): number => [...label].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261)

/**
 * เฉลย — the answer key of one set: every question with its answer and
 * score, the matching pairs as printed in that set, accepted fill-in
 * answers, and the guide for each essay. For ชุด B, C … each line also
 * names the question in ชุด A. A teacher's document: it says so at the top.
 */
export function layoutExamKey(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const data = ctx.data
  const size: PageSize = data.paperSize === 'Letter' ? 'Letter' : 'A4'
  const textWidth = PAGE_CM[size].width - ctx.style.marginsCm.left - ctx.style.marginsCm.right
  const items = examItems(data)
  const totals = examTotals(data)
  const blocks: Block[] = []
  const title = r.text('examTitle') || 'แบบทดสอบ'

  blocks.push(p(t('เอกสารสำหรับครู — ห้ามเผยแพร่ให้นักเรียน', { sizePt: 12 }), { align: 'right' }))
  blocks.push(center(b(`เฉลย${title}${ctx.variant ? ` ชุด ${ctx.variant.label}` : ''}`)))
  const facts = [r.text('subject') && `รายวิชา ${r.text('subject')}`, r.text('classroom') && `ระดับชั้น ${r.text('classroom')}`, `${r.digits(String(totals.questions))} ข้อ · คะแนนเต็ม ${r.digits(trim(totals.fullScore))}`].filter(Boolean).join(' · ')
  blocks.push(center(facts, { afterPt: 6 }))

  const variant = ctx.variant
  const widths = variant ? [1.6, textWidth - 1.6 - 1.8 - 2.6, 1.8, 2.6] : [1.6, textWidth - 1.6 - 1.8, 1.8]
  const answerOf = (q: ExamItem): string => {
    const item = q.item
    switch (q.kind) {
      case 'choice': {
        const choices = list(item.choices)
        const n = typeof item.answer === 'number' ? item.answer : 0
        return n >= 1 && n <= choices.length ? `${THAI_LETTERS[n - 1]}. ${str(choices[n - 1].text)}` : '— ยังไม่มีเฉลย —'
      }
      case 'true-false':
        return item.answer === 1 ? 'ถูก' : item.answer === 2 ? 'ผิด' : '— ยังไม่มีเฉลย —'
      case 'matching': {
        const pairs = list(item.pairs)
        const order = matchingOrder(item, variant ? hashLabel(variant.label) : 0)
        return pairs.map((_, i) => `${i + 1}) ${THAI_LETTERS[order.indexOf(i)] ?? '?'}`).join('  ')
      }
      case 'fill':
        return list(item.accepted).map((a) => str(a.text)).filter(Boolean).join(' / ') || '— ยังไม่มีเฉลย —'
      default:
        return str(item.guide) ? 'ดูแนวคำตอบด้านล่าง' : '— ยังไม่มีแนวคำตอบ —'
    }
  }
  const header = row([cell(center(b('ข้อ')), { shade: true }), cell(center(b('คำตอบ')), { shade: true }), cell(center(b('คะแนน')), { shade: true }), ...(variant ? [cell(center(b('ตรงกับชุด A')), { shade: true })] : [])], { header: true })
  const rows = items.map((q, i) => row([
    cell(center(r.digits(String(q.number)))),
    cell(p(r.digits(answerOf(q)))),
    cell(center(r.digits(trim(itemScore(q.item))))),
    ...(variant ? [cell(center(`ข้อ ${r.digits(String(variant.original[i] ?? q.number))}`))] : []),
  ]))
  blocks.push(table(widths, [header, ...rows], 'grid', { afterPt: 8 }))

  const essays = items.filter((q) => q.kind === 'essay' && str(q.item.guide))
  if (essays.length) {
    blocks.push(p(b('แนวคำตอบข้อสอบอัตนัย'), { beforePt: 6, keepNext: true }))
    for (const q of essays) {
      blocks.push(p([b(`ข้อ ${r.digits(String(q.number))} `), t(`(${r.digits(trim(itemScore(q.item)))} คะแนน)`)], { keepNext: true, beforePt: 4 }))
      blocks.push(...richParagraphs(r.digits(str(q.item.guide)), { leftCm: INDENT, align: 'justify' }))
    }
  }
  const page = pageOf(ctx)
  return { layout: 'exam-key', title: `เฉลย ${title}${variant ? ` ชุด ${variant.label}` : ''}`, ...page, page: { ...page.page, size }, blocks, pageNumbers: true, blanks: [] }
}
