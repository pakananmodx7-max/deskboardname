import { isObject, type JsonObject, type JsonValue } from '../core/index.ts'
import { examItems, examLayoutOf, examSpacing, examTotals, fillTokens, itemScore, leftColumnShare, matchingOrder, numberRange, partsOf, type ExamItem } from '../exam/model.ts'
import { b, Blanks, cell, center, createReader, gap, image, p, pageOf, richLines, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import { imageDataOf } from './image-data.ts'
import { blocksCm } from './estimate.ts'
import { planColumns } from './exam-columns.ts'
import { PAGE_CM, paragraphMeasure, type Block, type ImageBlock, type LayoutDocument, type PageSize, type ParagraphBlock, type Run, type TableBlock, type TableRow } from './model.ts'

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
const PT_CM = 0.03528
/**
 * Joins a label to its text: "๑." + LABEL_JOIN + question, "ก." + LABEL_JOIN + choice.
 * A NO-BREAK SPACE (U+00A0, Word's Ctrl+Shift+Space): it prints as an ordinary
 * space, but no line may break there — so a question number can never stand
 * alone on a line with its question starting on the next one. That happens in
 * Word when it does not segment Thai words (Word for Mac, Word without Thai
 * word breaking) and a long question has no space early on. Used only here,
 * between an exam label and its text; it is not one of the zero-width marks
 * the documents never carry (ADR-0021).
 */
export const LABEL_JOIN = '\u00A0'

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
  const layoutKind = examLayoutOf(data)
  const school = layoutKind === 'school-table'
  const twoColumns = layoutKind === 'columns'
  const totals = examTotals(data)
  const schoolName = ctx.school.name?.trim()

  // ── header ──
  if (ctx.school.logo) blocks.push(image('school-logo', 2, 'center', 2))
  if (!schoolName) blanks.note('ชื่อโรงเรียน (School Profile)')
  blocks.push(center(schoolName ? b(schoolName) : [gap(40)]))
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

  // ── questions ──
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

  // the room a question has: a column of the school table, a newspaper column, or the whole text width
  const spacing = examSpacing(data, layoutKind)
  const pad = spacing.cellPaddingPt
  const share = leftColumnShare(data)
  const tableWidths = [textWidth * share, textWidth * (1 - share)]
  const columnWidth = school ? Math.min(...tableWidths) - (pad.left + pad.right) * PT_CM : twoColumns ? (textWidth - COLUMN_GAP) / 2 : textWidth
  const narrow = school || twoColumns
  // school paper: the question bold, choices one to a line under it (as in the school's own exams)
  const indent = spacing.indentCm
  const questionBefore = spacing.questionBeforePt
  const dots = (widthCm: number) => Math.max(8, Math.floor(widthCm / 0.115))

  const head = (q: ExamItem, before: Run[] = [], after: Run[] = []): ParagraphBlock[] => {
    const no = `${r.digits(String(q.number))}.`
    const lines = richParagraphs(str(q.item.text), { leftCm: indent, align: school ? 'left' : 'justify' })
    const bold = (runs: Run[]) => (school ? runs.map((x) => (x.blank ? x : { ...x, bold: true })) : runs)
    if (lines.length === 0) {
      blanks.note('โจทย์')
      return [p([...before, ...bold([t(`${no}${LABEL_JOIN}`)]), gap(dots(columnWidth - indent) - 6), ...after], { leftCm: indent, hangingCm: indent, beforePt: questionBefore, keepNext: true })]
    }
    const runs = (x: ParagraphBlock) => bold(x.runs.map((run) => ({ ...run, text: r.digits(run.text) })))
    lines[0] = { ...lines[0], runs: [...before, ...bold([t(`${no}${LABEL_JOIN}`)]), ...runs(lines[0]), ...after], leftCm: indent, hangingCm: indent, beforePt: questionBefore, keepNext: true }
    for (let i = 1; i < lines.length; i++) lines[i] = { ...lines[i], runs: runs(lines[i]), keepNext: true }
    return lines
  }
  const extras = (q: { image?: JsonValue; table?: JsonValue }, left: number): Block[] => {
    const out: Block[] = []
    const picture = imageDataOf(q.image)
    if (picture) out.push({ kind: 'image', asset: 'data', data: picture, heightCm: narrow ? 3.5 : 5, maxWidthCm: columnWidth - left, align: 'center', afterPt: 4 })
    const grid = typeof q.table === 'string' && q.table.trim() ? gridTable(q.table, Math.min(columnWidth - left, 12), left, r.digits) : null
    if (grid) out.push(grid)
    return out
  }
  const scoreNote = (q: ExamItem): Run[] => {
    const score = itemScore(q.item)
    return q.kind === 'essay' || q.kind === 'matching' ? [t(` (${r.digits(trim(score))} คะแนน)`)] : []
  }

  /** one question with what must stay with it (its part's title, its passage), as blocks */
  const units: Block[][] = []
  for (const part of parts) {
    const partItems = items.filter((q) => q.part === part.index)
    let lead: Block[] = []
    if (part.title) lead.push(p(b(r.digits(part.title)), { beforePt: spacing.partBeforePt, keepNext: true }))
    const partNote = fillTokens(part.instructions, totals)
    if (partNote) lead.push(...richParagraphs(r.digits(partNote), { leftCm: school ? 0 : INDENT, align: 'justify', keepNext: true }))
    const printed = new Set<string>()

    for (const q of partItems) {
      const unit: Block[] = lead
      lead = []
      // a passage is printed once, above the first of its questions
      const passageId = str(q.item.passage)
      const passage = passageId ? part.passages.find((x) => str(x.id) === passageId) : undefined
      if (passage && !printed.has(passageId)) {
        printed.add(passageId)
        const numbers = partItems.filter((x) => str(x.item.passage) === passageId).map((x) => x.number)
        const title = str(passage.title) || 'อ่านข้อความต่อไปนี้ แล้วตอบคำถาม'
        const range = /ข้อ\s*[\d๐-๙]/.test(title) ? '' : ` (ใช้ตอบคำถามข้อ ${numberRange(numbers)})`
        unit.push(p([b(r.digits(title)), t(r.digits(range))], { beforePt: 6, keepNext: true }))
        unit.push(...richParagraphs(r.digits(str(passage.text)), { leftCm: school ? 0 : INDENT, firstLineCm: 1, align: 'justify', keepNext: true }))
        unit.push(...extras(passage, school ? 0 : INDENT))
      }

      if (q.kind === 'true-false') {
        // "........ ๑. ข้อความ" — the student writes ถูก/ผิด (✓/✗) in the gap
        unit.push(...head(q, [gap(10), t(' ')]))
        unit.push(...extras(q.item, indent))
      } else if (q.kind === 'fill') {
        const prompt = str(q.item.text)
        const no = `${r.digits(String(q.number))}.${LABEL_JOIN}`
        if (!prompt) blanks.note('โจทย์')
        // "____" in the question is where the answer goes; without one the gap follows the question
        const pieces = prompt.split(/_{3,}/)
        const runs: Run[] = [school ? b(no) : t(no)]
        pieces.forEach((piece, i) => {
          if (piece) runs.push(school ? b(r.digits(piece)) : t(r.digits(piece)))
          if (i < pieces.length - 1) runs.push(gap(20))
        })
        if (pieces.length === 1) runs.push(t(' '), gap(24))
        unit.push(p(runs, { leftCm: indent, hangingCm: indent, beforePt: questionBefore }))
        unit.push(...extras(q.item, indent))
      } else {
        unit.push(...head(q, [], scoreNote(q)))
        unit.push(...extras(q.item, indent))
        if (q.kind === 'choice') {
          const choices = list(q.item.choices)
          const choiceRun = (c: JsonObject, i: number): Run[] => {
            const text = str(c.text)
            if (!text) blanks.note('ตัวเลือก')
            return [t(`${THAI_LETTERS[i] ?? r.digits(String(i + 1))}.${LABEL_JOIN}`), text ? t(r.digits(text)) : gap(narrow ? 16 : 30)]
          }
          if (school) {
            // one choice to a line, every line kept with the next so a question and its choices stay together;
            // compact: two short choices to a line, the second on a tab stop at the middle of the column
            const middle = indent + (columnWidth - indent) / 2
            const fits = (c: JsonObject, i: number) => paragraphMeasure(p(choiceRun(c, i)), ctx.style, middle - indent - 0.3).lines <= 0.85
            const lines: Run[][] = []
            for (let i = 0; i < choices.length; i++) {
              if (spacing.pairChoices && i + 1 < choices.length && fits(choices[i], i) && fits(choices[i + 1], i + 1)) {
                lines.push([...choiceRun(choices[i], i), t('\t'), ...choiceRun(choices[i + 1], i + 1)])
                i++
              } else lines.push(choiceRun(choices[i], i))
            }
            lines.forEach((runs, i) => unit.push(p(runs, { leftCm: indent, hangingCm: indent, ...(runs.some((x) => x.text === '\t') ? { tabsCm: [middle] } : {}), keepNext: i < lines.length - 1 })))
          } else if (choices.length) {
            const width = columnWidth - INDENT
            // short choices two to a row; long ones (relative to the column) one per row
            const long = choices.some((c) => str(c.text).length > (narrow ? 14 : 34))
            const rows: TableRow[] = []
            if (long) choices.forEach((c, i) => rows.push(row([cell(p(choiceRun(c, i), { leftCm: 0.7, hangingCm: 0.7 }), { span: 2 })])))
            else for (let i = 0; i < choices.length; i += 2) rows.push(row([cell(p(choiceRun(choices[i], i), { leftCm: 0.7, hangingCm: 0.7 })), choices[i + 1] ? cell(p(choiceRun(choices[i + 1], i + 1), { leftCm: 0.7, hangingCm: 0.7 })) : cell('')]))
            unit.push({ ...table([width / 2, width / 2], rows, 'none', { leftCm: INDENT }), keepTogether: true })
          }
        } else if (q.kind === 'matching') {
          const pairs = list(q.item.pairs)
          const order = matchingOrder(q.item, ctx.variant ? hashLabel(ctx.variant.label) : 0)
          const width = columnWidth - indent
          const rows = pairs.map((pair, i) => {
            const right = pairs[order[i]]
            const leftText = str(pair.left)
            const rightText = str(right?.right)
            if (!leftText || !rightText) blanks.note('คู่ของข้อจับคู่')
            return row([
              cell(p([gap(6), t(` ${r.digits(String(i + 1))})${LABEL_JOIN}`), leftText ? t(r.digits(leftText)) : gap(16)], { leftCm: 0.3 })),
              cell(p([t(`${THAI_LETTERS[i] ?? r.digits(String(i + 1))}.${LABEL_JOIN}`), rightText ? t(r.digits(rightText)) : gap(16)], { leftCm: 0.7, hangingCm: 0.7 })),
            ])
          })
          if (rows.length) unit.push({ ...table([width * 0.55, width * 0.45], rows, 'none', { leftCm: indent }), keepTogether: true })
        } else if (q.kind === 'essay') {
          const set = typeof q.item.lines === 'number' ? Math.max(0, Math.min(30, q.item.lines)) : 4
          // the density adds or takes answer lines, never below two (and never adds to "no lines")
          const lines = set === 0 ? 0 : Math.min(30, Math.max(Math.min(set, 2), set + spacing.essayLinesDelta))
          for (let i = 0; i < lines; i++) unit.push(p([gap(dots(columnWidth - indent))], { leftCm: indent }))
        }
      }
      // spacious: a little room after every question's last line
      const last = unit[unit.length - 1]
      if (spacing.questionAfterPt && last?.kind === 'paragraph') unit[unit.length - 1] = { ...last, afterPt: Math.max(last.afterPt ?? 0, spacing.questionAfterPt) }
      units.push(unit)
    }
  }

  if (school) blocks.push(...schoolTables(units, blocks, { ctx, size, textWidth, tableWidths, columnWidth, borders: data.tableBorders !== false, pad }))
  else blocks.push(...units.flat())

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

/**
 * The school's exam table: one real Word table per page, two columns, the
 * questions running down the left column and then the right one, then on to
 * the next page's table — so the reading order is the school's own, and no
 * table has to break across a page (which would send the left column on to
 * the next page before the right one is read).
 *
 * How much fits in a column is ESTIMATED from the text (layouts/estimate.ts)
 * with a safety margin; which question goes where is planned by
 * `planColumns` (layouts/exam-columns.ts): a question is never split between
 * columns, a column ends early only when the next question does not fit, and
 * the last page is balanced. The cell margins are the density's own.
 */
function schoolTables(units: Block[][], header: Block[], o: { ctx: LayoutContext; size: PageSize; textWidth: number; tableWidths: number[]; columnWidth: number; borders: boolean; pad: TableBlock['paddingPt'] & object }): Block[] {
  const { style } = o.ctx
  const pad = o.pad
  const page = PAGE_CM[o.size].height - style.marginsCm.top - style.marginsCm.bottom
  // a fixed margin, not a share of the column: the estimate already errs on the tall side (layouts/estimate.ts),
  // and a share (4 % was 0.8 cm) left room for a whole question unused at the foot of a column
  const MARGIN_CM = 0.25
  const framing = (pad.top + pad.bottom) * PT_CM
  const firstPage = page - blocksCm(header, style, o.textWidth)
  const capacity = (pageIndex: number) => (pageIndex === 0 ? firstPage : page) - framing - MARGIN_CM
  const heights = units.map((u) => blocksCm(u, style, o.columnWidth))

  const pages = planColumns(heights, capacity).map((columns) => columns.map((list) => list.flatMap((i) => units[i])))

  const out: Block[] = []
  pages.forEach((columns, i) => {
    if (i > 0) out.push({ kind: 'page-break' })
    // a column of the last page may be empty: it keeps its frame, like the school's own exams
    out.push({ ...table(o.tableWidths, [row(columns.map((blocks) => ({ blocks: blocks.length ? blocks as (ParagraphBlock | ImageBlock | TableBlock)[] : [p('')] })))], o.borders ? 'grid' : 'open'), paddingPt: pad })
  })
  return out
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
