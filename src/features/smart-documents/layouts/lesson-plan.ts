import type { FieldSchema, JsonObject, JsonValue } from '../core/index.ts'
import { b, Blanks, cell, center, createReader, DOTS, gap, heading as headingBlock, list, p, pageOf, richParagraphs, row, str, strings, t, table, type LayoutContext } from './helpers.ts'
import type { Block, LayoutDocument, ParagraphBlock, Run, TableCell } from './model.ts'

/**
 * แผนการจัดการเรียนรู้ (ADR-0017) — หัวแผนกึ่งกลาง · ตารางข้อมูลทั่วไป ·
 * หัวข้อเรียงเลขอัตโนมัติ (หัวข้อที่ปิดไว้ไม่ปรากฏและเลขเลื่อนตาม) ·
 * รายการติ๊ก ( / ) · ขั้นการสอนตามรูปแบบ · ตารางวัดผลและ Rubric · ลงชื่อผู้สอน
 *
 * The numbered headings below ARE the school's lesson-plan format; they are
 * written here, not taken from field titles. Nothing invents an indicator
 * or competency code: what the teacher did not enter is a dotted gap.
 */

const BODY = { role: 'body' as const }

/** an optional section is on unless the teacher switched it off (null) */
const on = (value: JsonValue | undefined): boolean => value !== null

export function layoutLessonPlan(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const blocks: Block[] = []
  const school = ctx.school.name?.trim()
  const TEXT_WIDTH = 21 - ctx.style.marginsCm.left - ctx.style.marginsCm.right

  // ── หัวแผน ──
  blocks.push(center([b('แผนการจัดการเรียนรู้ที่ ', { sizePt: 18 }), { ...r.run('planNo', 'ลำดับแผน', { gap: 6, bold: true }), sizePt: 18 }]))
  if (school) blocks.push(center(b(school), { afterPt: 4 }))

  const pair = (label: string, path: string, blank: string, n: number): TableCell => cell(p([b(`${label} `), r.run(path, blank, { gap: n })]))
  const subjectCell = cell(p([b('รายวิชา '), r.run('subject', 'รายวิชา', { gap: 26 }), ...(r.text('subjectCode') ? [t(` (${r.text('subjectCode')})`)] : [])]))
  const half = TEXT_WIDTH / 2
  blocks.push(table([half, half], [
    row([pair('กลุ่มสาระการเรียนรู้', 'learningArea', 'กลุ่มสาระการเรียนรู้', 28), subjectCell]),
    row([pair('หน่วยการเรียนรู้', 'unitName', 'หน่วยการเรียนรู้', 34), pair('ชั้น', 'classroom', 'ระดับชั้น', 20)]),
    row([pair('เรื่อง', 'topic', 'เรื่อง', 46), cell(p([b('เวลา '), r.run('minutes', 'เวลา', { gap: 8 }), t(' นาที')]))]),
    row([pair('ผู้สอน', 'teacher', 'ผู้สอน', 40), cell(p([b('ภาคเรียนที่ '), r.run('semester', 'ภาคเรียน', { gap: 6 }), b(' ปีการศึกษา '), r.run('academicYear', 'ปีการศึกษา', { gap: 8 })]))]),
    ...(r.text('teachDate') ? [row([cell(p([b('วันที่สอน '), t(r.text('teachDate'))]), { span: 2 })])] : []),
  ], 'grid', { afterPt: 8 }))

  // ── หัวข้อเรียงเลขอัตโนมัติ ──
  let section = 0
  const heading = (title: string) => headingBlock(b(`${r.digits(String(++section))}. ${title}`))
  const lines = (n: number, leftCm = 1.25): ParagraphBlock[] => Array.from({ length: n }, () => p([gap(140)], { leftCm }))
  const rich = (path: string, label: string, emptyLines = 2): ParagraphBlock[] => {
    const value = r.text(path)
    if (value) return richParagraphs(value, { ...BODY, bullet: (n) => `${r.digits(String(n))}.`, field: r.editable(path) })
    blanks.note(label)
    return lines(emptyLines)
  }
  const coded = (path: string, label: string): ParagraphBlock[] => {
    const items = list(r.raw(path))
    if (items.length === 0) {
      blanks.note(label)
      return lines(1)
    }
    return items.map((item) => {
      const code = str(item.code)
      const text = str(item.text).replace(/\s*\n\s*/g, ' ')
      return p([...(code ? [b(`${code} `)] : []), t(text)], { leftCm: 1.25, align: 'justify' })
    })
  }

  blocks.push(heading('มาตรฐานการเรียนรู้ / ตัวชี้วัด'))
  blocks.push(p(b('มาตรฐานการเรียนรู้'), { leftCm: 0.6, keepNext: true }), ...coded('standards', 'มาตรฐานการเรียนรู้'))
  blocks.push(p(b('ตัวชี้วัด / ผลการเรียนรู้'), { leftCm: 0.6, keepNext: true }), ...coded('indicators', 'ตัวชี้วัด'))

  blocks.push(heading('สาระสำคัญ'), ...rich('essence', 'สาระสำคัญ'))
  blocks.push(heading('สาระการเรียนรู้'), ...rich('content', 'สาระการเรียนรู้'))

  blocks.push(heading('จุดประสงค์การเรียนรู้'))
  for (const [label, path] of [['ด้านความรู้ (K)', 'objectiveK'], ['ด้านทักษะและกระบวนการ (P)', 'objectiveP'], ['ด้านคุณลักษณะและเจตคติ (A)', 'objectiveA']] as const) {
    blocks.push(p(b(label), { leftCm: 0.6, keepNext: true }), ...rich(path, `จุดประสงค์${label}`, 1))
  }

  // รายการติ๊ก: ตัวเลือกทั้งหมดมาจาก schema ของแม่แบบ ไม่ได้เขียนตายในหน้ากระดาษ
  const checklist = (path: string): Block => {
    const options = ((ctx.schema.properties?.[path] as FieldSchema | undefined)?.items?.enum ?? []).map(String)
    const chosen = new Set(strings(r.raw(path)))
    const all = [...options, ...[...chosen].filter((c) => !options.includes(c))]
    const rows = []
    for (let i = 0; i < all.length; i += 2) {
      const item = (text: string | undefined): TableCell => cell(p(text ? [t(chosen.has(text) ? '(/) ' : '( ) '), t(text)] : ''))
      rows.push(row([item(all[i]), item(all[i + 1])]))
    }
    return table([half - 0.6, half - 0.6], rows, 'none', { leftCm: 1.2 })
  }
  blocks.push(heading('สมรรถนะสำคัญของผู้เรียน'), checklist('competencies'))
  blocks.push(heading('คุณลักษณะอันพึงประสงค์'), checklist('characteristics'))

  // ── หัวข้อเปิด–ปิดได้: หลักสูตรท้องถิ่น / บูรณาการอาชีพ ──
  const local = r.raw('local')
  if (local && on(local)) {
    const o = local as JsonObject
    blocks.push(heading(`การบูรณาการหลักสูตรท้องถิ่น${o.draft === false ? '' : ' (ข้อมูลฉบับร่าง)'}`))
    blocks.push(p([b('หัวข้อท้องถิ่น '), str(o.topic) ? t(str(o.topic)) : gap(60)], { leftCm: 1.25 }))
    list(o.competencies).forEach((c, i) => {
      blocks.push(p([b(`สมรรถนะท้องถิ่นที่ ${r.digits(String(i + 1))} `), t(str(c.name))], { leftCm: 1.25 }))
      strings(c.behaviors).forEach((x) => blocks.push(p(`- ${x}`, { leftCm: 2.4, hangingCm: 0.5 })))
    })
    const resources = strings(o.resources)
    if (resources.length) blocks.push(p([b('แหล่งเรียนรู้ในชุมชน '), t(resources.join(', '))], { leftCm: 1.25 }))
  }
  const career = r.raw('career')
  if (career && on(career)) {
    const o = career as JsonObject
    blocks.push(heading(`การบูรณาการอาชีพ${o.draft === false ? '' : ' (ข้อมูลฉบับร่าง)'}`))
    blocks.push(p([b('อาชีพที่เชื่อมโยง '), str(o.name) ? t(str(o.name)) : gap(60)], { leftCm: 1.25 }))
    if (str(o.activity)) blocks.push(...richParagraphs(str(o.activity), BODY))
  }

  // ── กิจกรรมการเรียนรู้ ──
  const model = r.text('model')
  blocks.push(heading('กิจกรรมการเรียนรู้'))
  if (model) blocks.push(p([b('รูปแบบการสอน '), t(model)], { leftCm: 0.6 }))
  const phases = list(r.raw('phases'))
  if (phases.length === 0) {
    blanks.note('ขั้นการสอน')
    blocks.push(...lines(3))
  }
  phases.forEach((phase) => {
    blocks.push(p(b(str(phase.name) || DOTS(30)), { leftCm: 0.6, beforePt: 4, keepNext: true }))
    const steps = list(phase.steps)
    if (steps.length === 0) {
      blanks.note('กิจกรรมในขั้นการสอน')
      blocks.push(...lines(1))
    }
    steps.forEach((step, i) => {
      const body = richParagraphs(str(step.text), { leftCm: 1.9, align: 'justify' })
      const no = `${r.digits(String(i + 1))}. `
      if (body.length === 0) blocks.push(p([t(no), gap(120)], { leftCm: 1.9, hangingCm: 0.65 }))
      else {
        body[0] = { ...body[0], runs: [t(no), ...body[0].runs], leftCm: 1.9, hangingCm: 0.65 }
        blocks.push(...body)
      }
      if (str(step.note)) blocks.push(p([t('(', { italic: true }), t(str(step.note), { italic: true }), t(')', { italic: true })], { leftCm: 1.9 }))
    })
  })

  // ── สื่อและการวัดผล ──
  blocks.push(heading('สื่อและแหล่งเรียนรู้'))
  const media = strings(r.raw('media'))
  if (media.length === 0) {
    blanks.note('สื่อและแหล่งเรียนรู้')
    blocks.push(...lines(1))
  }
  media.forEach((m, i) => blocks.push(p(`${r.digits(String(i + 1))}. ${m}`, { leftCm: 1.25 })))

  const grid = (headers: string[], keys: string[], rows: JsonObject[], widths: number[], emptyRows: number): Block => {
    const head = row(headers.map((h) => cell(p(b(h), { align: 'center' }), { shade: true })), { header: true })
    const body = rows.length
      ? rows.map((item) => row(keys.map((k) => cell(p(str(item[k]))))))
      : Array.from({ length: emptyRows }, () => row(keys.map(() => cell(''))))
    return table(widths, [head, ...body], 'grid', { afterPt: 4 })
  }
  blocks.push(heading('การวัดและประเมินผล'))
  const assessment = list(r.raw('assessment'))
  if (assessment.length === 0) blanks.note('การวัดและประเมินผล')
  const w4 = TEXT_WIDTH / 4
  blocks.push(grid(['จุดประสงค์', 'วิธีวัด', 'เครื่องมือ', 'เกณฑ์การผ่าน'], ['objective', 'method', 'tool', 'criteria'], assessment, [w4 * 1.3, w4 * 0.9, w4 * 0.9, w4 * 0.9], 3))

  const rubric = r.raw('rubric')
  if (on(rubric) && list(rubric).length) {
    blocks.push(heading('เกณฑ์การให้คะแนน (Rubric)'))
    const w = TEXT_WIDTH / 5
    blocks.push(grid(['ประเด็น', `ดีมาก (${r.digits('4')})`, `ดี (${r.digits('3')})`, `พอใช้ (${r.digits('2')})`, `ปรับปรุง (${r.digits('1')})`], ['criterion', 'level4', 'level3', 'level2', 'level1'], list(rubric), [w, w, w, w, w], 0))
  }

  // a switched-off optional text section is absent (undefined) or null
  const reflection = r.raw('reflection')
  if (typeof reflection === 'string') {
    blocks.push(heading('บันทึกหลังการสอน'))
    const text = str(reflection)
    blocks.push(...(text ? richParagraphs(text, BODY) : lines(4)))
  }

  // ── ลงชื่อผู้สอน ──
  const teacher = r.text('teacher')
  const sign: Run[] = teacher ? [t(`(${teacher})`)] : [t('('), gap(36), t(')')]
  blocks.push(p([t('ลงชื่อ'), t(DOTS(44)), t('ผู้สอน')], { leftCm: 7, align: 'center', beforePt: ctx.style.signatureGapPt / 2, keepNext: true }), p(sign, { leftCm: 7, align: 'center' }))

  const topic = r.text('topic')
  return {
    layout: 'lesson-plan',
    title: topic ? `แผนการจัดการเรียนรู้ เรื่อง ${topic}` : 'แผนการจัดการเรียนรู้',
    ...pageOf(ctx),
    blocks,
    pageNumbers: true,
    blanks: blanks.labels,
  }
}
