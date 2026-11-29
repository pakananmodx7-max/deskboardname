import type { JsonObject } from '../core/index.ts'
import { b, Blanks, cell, center, createReader, gap, list, p, pageOf, richLines, richParagraphs, row, str, t, table, type LayoutContext } from './helpers.ts'
import type { Block, LayoutDocument, Run, TableRow } from './model.ts'

/**
 * แบบทดสอบ / ข้อสอบ — หัวกระดาษกึ่งกลาง (โรงเรียน · ชื่อแบบทดสอบ · รายวิชา ·
 * ชั้น ภาคเรียน ปีการศึกษา · เวลา คะแนนเต็ม) · เส้นคั่น · คำชี้แจง ·
 * ข้อสอบปรนัยเรียงเลขต่อเนื่อง ตัวเลือก ก ข ค ง สองคอลัมน์ · ข้อสอบอัตนัย
 *
 * Answers never reach the page: `answer` is the teacher's key and stays in
 * the data.
 */

const THAI_LETTERS = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ', 'ช', 'ซ']

export function layoutExam(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const blocks: Block[] = []
  const school = ctx.school.name?.trim()
  const TEXT_WIDTH = 21 - ctx.style.marginsCm.left - ctx.style.marginsCm.right

  if (!school) blanks.note('ชื่อโรงเรียน (School Profile)')
  blocks.push(center(school ? b(school) : [gap(40)]))
  blocks.push(center([r.run('examTitle', 'ชื่อแบบทดสอบ', { gap: 50, bold: true })]))

  // the header facts sit in the cells of a borderless table: evenly placed without a single spacing character
  const fact = (label: string, path: string, blankLabel: string, n: number): Run[] => [t(`${label} `), r.run(path, blankLabel, { gap: n })]
  const minutes = r.text('minutes')
  const score = r.text('fullScore')
  const date = r.text('examDate')
  if (!minutes) blanks.note('เวลาสอบ')
  if (!score) blanks.note('คะแนนเต็ม')
  const third = TEXT_WIDTH / 3
  blocks.push(table([third * 1.1, third * 0.8, third * 1.1], [
    row([cell(center(fact('รายวิชา', 'subject', 'รายวิชา', 22))), cell(center(fact('รหัสวิชา', 'subjectCode', 'รหัสวิชา', 10))), cell(center(fact('กลุ่มสาระฯ', 'learningArea', 'กลุ่มสาระการเรียนรู้', 20)))]),
    row([cell(center(fact('ระดับชั้น', 'classroom', 'ระดับชั้น', 14))), cell(center(fact('ภาคเรียนที่', 'semester', 'ภาคเรียน', 6))), cell(center(fact('ปีการศึกษา', 'academicYear', 'ปีการศึกษา', 8)))]),
    row([
      cell(center(date ? `วันที่ ${date}` : '')),
      cell(center([t('เวลา '), minutes ? t(minutes) : gap(6), t(' นาที')])),
      cell(center([t('คะแนนเต็ม '), score ? t(score) : gap(6), t(' คะแนน')])),
    ]),
  ]))
  blocks.push(p('', { ruleBelow: true, afterPt: ctx.style.sectionGapPt }))

  // ── คำชี้แจง ──
  const instructions = richLines(r.text('instructions'))
  if (instructions.length <= 1) blocks.push(p([b('คำชี้แจง\t'), instructions[0] ? t(instructions[0].text) : gap(90)], { leftCm: 1.7, hangingCm: 1.7, tabsCm: [1.7], align: 'justify', afterPt: 4 }))
  else {
    blocks.push(p(b('คำชี้แจง'), { keepNext: true }))
    instructions.forEach((l, i) => blocks.push(p(`${r.digits(String(i + 1))}. ${l.text}`, { leftCm: 1.4, hangingCm: 0.6, align: 'justify' })))
  }
  if (instructions.length === 0) blanks.note('คำชี้แจง')

  // ── ข้อสอบ: เลขข้อต่อเนื่องทั้งฉบับ ──
  const questions = list(r.raw('questions'))
  const essay = list(r.raw('essay'))
  const twoParts = questions.length > 0 && essay.length > 0
  let n = 0
  const number = () => `${r.digits(String(++n))}.`
  const questionHead = (q: JsonObject, extra: string) => {
    const lines = richParagraphs(str(q.text), { leftCm: 0.9, align: 'justify' })
    const no = number()
    if (lines.length === 0) {
      blanks.note('โจทย์')
      return [p([t(`${no} `), gap(100), t(extra)], { leftCm: 0.9, hangingCm: 0.9, beforePt: 4, keepNext: true })]
    }
    lines[0] = { ...lines[0], runs: [t(`${no} `), ...lines[0].runs, ...(extra ? [t(extra)] : [])], leftCm: 0.9, hangingCm: 0.9, beforePt: 4, keepNext: true }
    return lines
  }

  if (twoParts) blocks.push(p(b(`ตอนที่ ${r.digits('1')} ข้อสอบปรนัย`), { beforePt: 6, keepNext: true }))
  if (questions.length === 0 && essay.length === 0) {
    blanks.note('ข้อสอบ')
    questions.push({ text: '', choices: [{}, {}, {}, {}] })
  }
  for (const q of questions) {
    blocks.push(...questionHead(q, ''))
    const choices = list(q.choices)
    if (choices.length === 0) continue
    const half = (TEXT_WIDTH - 0.9) / 2
    const rows: TableRow[] = []
    const choiceCell = (c: JsonObject | undefined, i: number) => {
      if (!c) return cell('')
      const text = str(c.text)
      if (!text) blanks.note('ตัวเลือก')
      return cell(p([t(`${THAI_LETTERS[i] ?? r.digits(String(i + 1))}. `), text ? t(text) : gap(34)], { leftCm: 0.7, hangingCm: 0.7 }))
    }
    // short choices sit two to a row, long ones one per row
    const long = choices.some((c) => str(c.text).length > 34)
    if (long) choices.forEach((c, i) => rows.push(row([cell(choiceCell(c, i).blocks, { span: 2 })])))
    else for (let i = 0; i < choices.length; i += 2) rows.push(row([choiceCell(choices[i], i), choiceCell(choices[i + 1], i + 1)]))
    blocks.push(table([half, half], rows, 'none', { leftCm: 0.9 }))
  }

  if (essay.length) {
    if (twoParts) blocks.push(p(b(`ตอนที่ ${r.digits('2')} ข้อสอบอัตนัย`), { beforePt: 10, keepNext: true }))
    for (const q of essay) {
      const score = str(q.score)
      blocks.push(...questionHead(q, score ? ` (${r.digits(score)} คะแนน)` : ''))
      blocks.push(p([gap(150)], { leftCm: 0.9 }), p([gap(150)], { leftCm: 0.9 }), p([gap(150)], { leftCm: 0.9 }))
    }
  }

  const title = r.text('examTitle')
  return {
    layout: 'exam',
    title: title || 'แบบทดสอบ',
    ...pageOf(ctx),
    blocks,
    pageNumbers: true,
    blanks: blanks.labels,
  }
}
