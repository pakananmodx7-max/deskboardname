import type { FieldSchema, JsonObject, JsonValue } from '../core/index.ts'
import { instrumentsOf, modelLabel, phasesOf, sheetsOf, stageNumbers, studentsOf, type Instrument } from '../lesson/model.ts'
import { SHEET_KIND_LABELS } from '../templates/lesson-template.ts'
import { b, Blanks, cell, center, createReader, DOTS, gap, heading as headingBlock, image, list, p, pageOf, richLines, richParagraphs, row, str, strings, t, table, type LayoutContext } from './helpers.ts'
import { imageDataOf } from './image-data.ts'
import type { Block, LayoutDocument, ParagraphBlock, Run, TableCell, TableRow } from './model.ts'

/**
 * แผนการจัดการเรียนรู้ (ADR-0017 · Phase 5C, ADR-0026) — the school's format:
 *
 *   หัวแผน          แผนการจัดการเรียนรู้ที่ … · รายวิชา/รหัส · กลุ่มสาระ · ชั้น ·
 *                   เรื่อง · เวลา · ภาคเรียน/ปีการศึกษา · ผู้สอน · วันที่ · เส้นคั่น
 *   1–9             มาตรฐานและตัวชี้วัด (1.1, 1.2) · สาระสำคัญ · สาระการเรียนรู้ (3.1 …) ·
 *                   จุดประสงค์ (4.1 K, 4.2 P, 4.3 A) · คุณลักษณะ · สมรรถนะ ·
 *                   [หลักสูตรท้องถิ่น] · [การบูรณาการอาชีพ] · กระบวนการจัดการเรียนรู้
 *                   (ขั้นนำ · ขั้นสอน: ขั้นที่ 1 … · ขั้นสรุป) · สื่อ (8.1 …) · การวัดและประเมินผล
 *   แบบประเมิน      each on a new page: score sheet (รายชื่อ × เกณฑ์), rubric, score
 *                   bands — or an individual form (รายการ × ระดับ), one per student when asked
 *   ใบงาน ใบความรู้  each on a new page
 *
 * Headings are numbered from what is switched on, so turning a section off
 * renumbers the rest. Nothing invents a code: what the teacher did not enter
 * is a dotted gap.
 */

export type LessonPart = 'package' | 'plan' | 'forms' | 'sheets'

const BODY = { role: 'body' as const }

export function layoutLessonPlan(ctx: LayoutContext): LayoutDocument {
  const blanks = new Blanks()
  const r = createReader(ctx, blanks)
  const data = ctx.data
  const part: LessonPart = ctx.lessonPart?.part ?? 'package'
  const only = ctx.lessonPart?.sheet
  const TEXT_WIDTH = 21 - ctx.style.marginsCm.left - ctx.style.marginsCm.right
  const n = (value: number | string) => r.digits(String(value))
  const lines = (count: number, leftCm = 0): ParagraphBlock[] => Array.from({ length: count }, () => p([gap(Math.floor((TEXT_WIDTH - leftCm) / 0.115))], { leftCm }))

  const plan: Block[] = []
  const forms: Block[][] = []
  const sheets: Block[][] = []

  // ── หัวแผน ──
  if (ctx.school.logo) plan.push(image('school-logo', 1.8, 'center', 2))
  plan.push(center([b('แผนการจัดการเรียนรู้ที่ ', { sizePt: 18 }), { ...r.run('planNo', 'ลำดับแผน', { gap: 6, bold: true }), sizePt: 18 }]))
  const half = TEXT_WIDTH / 2
  const left = (label: string, value: Run[]): TableCell => cell(p([b(`${label} `), ...value]))
  const right = (label: string, value: Run[]): TableCell => cell(p([b(`${label} `), ...value], { align: 'right' }))
  const subject: Run[] = [r.run('subject', 'รายวิชา', { gap: 24 }), ...(r.text('subjectCode') ? [b(' รหัสวิชา '), t(r.digits(r.text('subjectCode')))] : [])]
  const semester: Run[] = [r.run('semester', 'ภาคเรียน', { gap: 4 }), b(' ปีการศึกษา '), r.run('academicYear', 'ปีการศึกษา', { gap: 8 })]
  plan.push(table([half, half], [
    row([left('รายวิชา', subject), right('กลุ่มสาระการเรียนรู้', [r.run('learningArea', 'กลุ่มสาระการเรียนรู้', { gap: 26 })])]),
    row([left('หน่วยการเรียนรู้', [r.run('unitName', 'หน่วยการเรียนรู้', { gap: 30 })]), right('ชั้น', [r.run('classroom', 'ระดับชั้น', { gap: 18 })])]),
    row([left('เรื่อง', [r.run('topic', 'เรื่อง', { gap: 40 })]), right('เวลา', [r.run('minutes', 'เวลา', { gap: 6 }), t(' นาที')])]),
    row([left('ภาคเรียนที่', semester), right('วันที่สอน', [r.run('teachDate', 'วันที่สอน', { gap: 20 })])]),
    row([cell(p([b('ชื่อผู้สอน '), r.run('teacher', 'ผู้สอน', { gap: 40 })]), { span: 2 })]),
  ], 'none'))
  plan.push(p('', { ruleBelow: true, afterPt: 6 }))

  // ── หัวข้อเรียงเลขอัตโนมัติ ──
  let section = 0
  const heading = (title: string) => {
    section += 1
    return headingBlock(b(`${n(section)}. ${title}`), { beforePt: 6, keepNext: true })
  }
  const sub = (k: number, title: string) => p(b(`${n(section)}.${n(k)} ${title}`), { leftCm: 0.75, keepNext: true })
  const rich = (path: string, label: string, emptyLines = 2): ParagraphBlock[] => {
    const value = r.text(path)
    if (value) return richParagraphs(r.digits(value), { ...BODY, bullet: (k) => `${n(k)}.`, field: r.editable(path) })
    blanks.note(label)
    return lines(emptyLines, 0)
  }
  const coded = (path: string, label: string, prefix: string): ParagraphBlock[] => {
    const items = list(r.raw(path)).filter((x) => str(x.code) || str(x.text))
    if (items.length === 0) {
      blanks.note(label)
      return lines(1, 1.25)
    }
    return items.map((item) => {
      const code = str(item.code)
      const words = str(item.text).replace(/\s*\n\s*/g, ' ')
      return p([...(prefix ? [t(`${prefix} `)] : []), ...(code ? [b(`${r.digits(code)} `)] : []), t(r.digits(words))], { leftCm: 1.25, firstLineCm: 0.75, align: 'justify' })
    })
  }

  plan.push(heading('มาตรฐานการเรียนรู้และตัวชี้วัด'))
  plan.push(sub(1, 'มาตรฐานการเรียนรู้'), ...coded('standards', 'มาตรฐานการเรียนรู้', 'มาตรฐาน'))
  plan.push(sub(2, 'ตัวชี้วัด / ผลการเรียนรู้'), ...coded('indicators', 'ตัวชี้วัด', ''))

  plan.push(heading('สาระสำคัญ'), ...rich('essence', 'สาระสำคัญ'))

  // สาระการเรียนรู้: each line is 3.1, 3.2 … (a single paragraph stays a paragraph)
  plan.push(heading('สาระการเรียนรู้'))
  const contentLines = richLines(r.text('content'))
  if (contentLines.length === 0) {
    blanks.note('สาระการเรียนรู้')
    plan.push(...lines(2))
  } else if (contentLines.length === 1 && !contentLines[0].bullet) plan.push(...rich('content', 'สาระการเรียนรู้'))
  else contentLines.forEach((line, i) => plan.push(p(`${n(section)}.${n(i + 1)} ${r.digits(line.text)}`, { leftCm: 1.75, hangingCm: 1, align: 'justify' })))

  plan.push(heading('จุดประสงค์การเรียนรู้'))
  ;([['ด้านความรู้ (K)', 'objectiveK'], ['ด้านทักษะและกระบวนการ (P)', 'objectiveP'], ['ด้านคุณลักษณะและเจตคติ (A)', 'objectiveA']] as const).forEach(([label, path], i) => {
    plan.push(sub(i + 1, label), ...rich(path, `จุดประสงค์${label}`, 1))
  })

  // รายการติ๊ก: the options come from the template's schema, never written into the page
  const checklist = (path: string): Block => {
    const options = ((ctx.schema.properties?.[path] as FieldSchema | undefined)?.items?.enum ?? []).map(String)
    const chosen = new Set(strings(r.raw(path)))
    const all = [...options, ...[...chosen].filter((c) => !options.includes(c))]
    const rows: TableRow[] = []
    for (let i = 0; i < all.length; i += 2) {
      const item = (label: string | undefined): TableCell => cell(p(label ? [t(chosen.has(label) ? '( / ) ' : '( ) '), t(label)] : ''))
      rows.push(row([item(all[i]), item(all[i + 1])]))
    }
    return table([half - 0.6, half - 0.6], rows, 'none', { leftCm: 1.2 })
  }
  plan.push(heading('คุณลักษณะอันพึงประสงค์'), checklist('characteristics'))
  plan.push(heading('สมรรถนะสำคัญของผู้เรียน'), checklist('competencies'))

  // ── หัวข้อเปิด–ปิดได้ ──
  const local = r.raw('local')
  if (local && typeof local === 'object' && !Array.isArray(local)) {
    const o = local as JsonObject
    plan.push(heading(`การบูรณาการหลักสูตรท้องถิ่น${o.draft === false ? '' : ' (ข้อมูลฉบับร่าง)'}`))
    let k = 0
    plan.push(p([b(`${n(section)}.${n(++k)} หัวข้อท้องถิ่น `), str(o.topic) ? t(r.digits(str(o.topic))) : gap(50)], { leftCm: 0.75 }))
    const competencies = list(o.competencies).filter((c) => str(c.name) || str(c.code))
    if (o.competenciesOn !== false) {
      plan.push(sub(++k, 'สมรรถนะท้องถิ่น'))
      if (competencies.length === 0) {
        blanks.note('สมรรถนะท้องถิ่น')
        plan.push(...lines(1, 1.25))
      }
      competencies.forEach((c, i) => plan.push(p([t(`${n(i + 1)}) `), ...(str(c.code) ? [b(`${r.digits(str(c.code))} `)] : []), t(r.digits(str(c.name)))], { leftCm: 1.75, hangingCm: 0.6 })))
    }
    if (o.behaviorsOn !== false) {
      plan.push(sub(++k, 'พฤติกรรมบ่งชี้'))
      const behaviors = competencies.flatMap((c) => strings(c.behaviors))
      if (behaviors.length === 0) {
        blanks.note('พฤติกรรมบ่งชี้')
        plan.push(...lines(1, 1.25))
      }
      behaviors.forEach((x) => plan.push(p(`- ${r.digits(x)}`, { leftCm: 1.75, hangingCm: 0.5 })))
    }
    const resources = strings(o.resources)
    if (resources.length) plan.push(p([b(`${n(section)}.${n(++k)} แหล่งเรียนรู้ในชุมชน `), t(r.digits(resources.join(', ')))], { leftCm: 0.75 }))
  }
  const career = r.raw('career')
  if (career && typeof career === 'object' && !Array.isArray(career)) {
    const o = career as JsonObject
    plan.push(heading(`การบูรณาการอาชีพ${o.draft === false ? '' : ' (ข้อมูลฉบับร่าง)'}`))
    plan.push(p([b('อาชีพที่เชื่อมโยง '), str(o.name) ? t(r.digits(str(o.name))) : gap(50)], { leftCm: 0.75 }))
    if (str(o.activity)) plan.push(...richParagraphs(r.digits(str(o.activity)), BODY))
  }

  // ── กระบวนการจัดการเรียนรู้ ──
  const model = modelLabel(data)
  plan.push(heading(`กระบวนการจัดการเรียนรู้${model ? ` รูปแบบ${model}` : ''}`))
  const phases = phasesOf(data)
  const stages = stageNumbers(phases)
  if (phases.length === 0) {
    blanks.note('ขั้นการสอน')
    plan.push(...lines(3))
  }
  let teachingLabel = false
  phases.forEach((phase, pi) => {
    const no = stages[pi]
    if (no !== null && !teachingLabel) {
      teachingLabel = true
      // "ขั้นสอน" over the numbered stages, unless the teacher has a stage of that name already
      if (!phases.some((x) => x.numbered === false && /^ขั้นสอน$/.test(x.name))) plan.push(p(b('ขั้นสอน', { underline: true }), { leftCm: 0.75, beforePt: 4, keepNext: true }))
    }
    const name = phase.name ? r.digits(phase.name) : DOTS(30)
    const time: Run[] = phase.minutes ? [t(` (${n(phase.minutes)} นาที)`)] : []
    plan.push(p([b(no !== null ? `ขั้นที่ ${n(no)} ${name}` : name, { underline: true }), ...time], { leftCm: 0.75, beforePt: 4, keepNext: true }))
    if (phase.activity) plan.push(p(b(r.digits(phase.activity)), { leftCm: 1.25, keepNext: true }))
    if (phase.steps.length === 0) {
      blanks.note('กิจกรรมในขั้นการสอน')
      plan.push(...lines(1, 1.25))
    }
    phase.steps.forEach((step, i) => {
      const bodyLines = richParagraphs(r.digits(str(step.text)), { leftCm: 1.9, align: 'justify' })
      const mark = `${n(i + 1)}. `
      if (bodyLines.length === 0) plan.push(p([t(mark), gap(110)], { leftCm: 1.9, hangingCm: 0.65 }))
      else {
        bodyLines[0] = { ...bodyLines[0], runs: [t(mark), ...bodyLines[0].runs], leftCm: 1.9, hangingCm: 0.65 }
        // the step's own list ("- …") sits under its text
        for (let k = 1; k < bodyLines.length; k++) bodyLines[k] = { ...bodyLines[k], leftCm: (bodyLines[k].leftCm ?? 0) + 0.6 }
        plan.push(...bodyLines)
      }
      const picture = imageDataOf(step.image as JsonValue)
      if (picture) plan.push({ kind: 'image', asset: 'data', data: picture, heightCm: 4, maxWidthCm: TEXT_WIDTH - 2, align: 'center', afterPt: 4 })
      // the labelled parts of an activity, each line as written
      const labelled = (label: string, value: string) => value.split('\n').forEach((line, k) => plan.push(p([...(k === 0 ? [b(`${label} `)] : []), t(r.digits(line.trim()))], { leftCm: k === 0 ? 1.9 : 2.5, align: 'justify' })))
      if (str(step.question)) labelled('คำถามกระตุ้นคิด', str(step.question))
      if (str(step.note)) labelled('ตัวอย่างคำตอบ', str(step.note))
      if (str(step.media)) labelled('สื่อ', str(step.media))
    })
  })

  // ── สื่อและการวัดผล ──
  plan.push(heading('สื่อและแหล่งการเรียนรู้'))
  const media = strings(r.raw('media'))
  if (media.length === 0) {
    blanks.note('สื่อและแหล่งการเรียนรู้')
    plan.push(...lines(1, 1.25))
  }
  media.forEach((m, i) => plan.push(p(`${n(section)}.${n(i + 1)} ${r.digits(m)}`, { leftCm: 1.75, hangingCm: 1 })))

  const grid = (headers: string[], keys: string[], rows: JsonObject[], widths: number[], emptyRows: number): Block => {
    const head = row(headers.map((h) => cell(p(b(h), { align: 'center' }), { shade: true })), { header: true })
    const body = rows.length
      ? rows.map((item) => row(keys.map((k) => cell(p(r.digits(str(item[k])))))))
      : Array.from({ length: emptyRows }, () => row(keys.map(() => cell(''))))
    return table(widths, [head, ...body], 'grid', { afterPt: 4 })
  }
  plan.push(heading('การวัดและประเมินผล'))
  const assessment = list(r.raw('assessment'))
  if (assessment.length === 0) blanks.note('การวัดและประเมินผล')
  const w4 = TEXT_WIDTH / 4
  plan.push(grid(['จุดประสงค์การเรียนรู้', 'วิธีการวัด', 'เครื่องมือ', 'เกณฑ์การผ่าน'], ['objective', 'method', 'tool', 'criteria'], assessment, [w4 * 1.45, w4 * 0.9, w4 * 0.9, w4 * 0.75], 3))
  const instruments = instrumentsOf(data)
  if (instruments.length) plan.push(p([b('เครื่องมือที่แนบ '), t(instruments.map((x) => r.digits(x.title || 'แบบประเมิน')).join(' · '))], { leftCm: 0.75 }))

  const rubric = r.raw('rubric')
  if (Array.isArray(rubric) && list(rubric).length) {
    plan.push(heading('เกณฑ์การให้คะแนน (Rubric)'))
    const w = TEXT_WIDTH / 5
    plan.push(grid(['ประเด็น', `ดีมาก (${n(4)})`, `ดี (${n(3)})`, `พอใช้ (${n(2)})`, `ปรับปรุง (${n(1)})`], ['criterion', 'level4', 'level3', 'level2', 'level1'], list(rubric), [w, w, w, w, w], 0))
  }

  // a switched-off optional text section is absent (undefined) or null
  const reflection = r.raw('reflection')
  if (typeof reflection === 'string') {
    plan.push(heading('บันทึกหลังการสอน'))
    plan.push(...(str(reflection) ? richParagraphs(r.digits(str(reflection)), BODY) : lines(4)))
  }

  // ── ลงชื่อผู้สอน ──
  const teacher = r.text('teacher')
  const sign: Run[] = teacher ? [t(`(${teacher})`)] : [t('('), gap(36), t(')')]
  plan.push(p([t('ลงชื่อ'), t(DOTS(44)), t('ผู้สอน')], { leftCm: 7, align: 'center', beforePt: ctx.style.signatureGapPt / 2, keepNext: true }), p(sign, { leftCm: 7, align: 'center' }))

  // ── แบบประเมิน ──
  const students = studentsOf(data)
  for (const ins of instruments) forms.push(...instrumentPages(ins))

  function instrumentPages(ins: Instrument): Block[][] {
    const title = center(b(r.digits(ins.title || 'แบบประเมิน'), { sizePt: 18 }), { afterPt: 4 })
    const levels = Array.from({ length: ins.scale }, (_, k) => ins.scale - k)
    const criteria = ins.criteria.length ? ins.criteria : [{ name: '', levels: [] }]
    if (!ins.criteria.length) blanks.note(`ประเด็นการประเมินของ${ins.title || 'แบบประเมิน'}`)
    const out: Block[] = []

    if (ins.kind === 'score-sheet') {
      // รายชื่อนักเรียน × ตัวชี้วัดการประเมิน · คะแนนรวม
      const nameW = 5
      const totalW = 2
      const each = (TEXT_WIDTH - nameW - totalW) / criteria.length
      const names: string[] = ins.roster === 'students' && students.length
        ? students.map((s) => `${s.number === null ? '' : `${n(s.number)}. `}${s.name}`)
        : Array.from({ length: Math.max(ins.blankRows, ins.roster === 'students' ? 10 : 0) }, () => '')
      if (ins.roster === 'students' && !students.length) blanks.note('รายชื่อนักเรียน (ดึงจาก Class N)')
      const rows: TableRow[] = [
        row([cell(p(b('รายชื่อนักเรียน'), { align: 'center' }), { shade: true, vAlign: 'center' }), cell(p(b('ตัวชี้วัดการประเมิน'), { align: 'center' }), { span: criteria.length, shade: true }), cell(p(b('คะแนนรวม'), { align: 'center' }), { shade: true, vAlign: 'center' })], { header: true }),
        row([{ blocks: [], mergeUp: true }, ...criteria.map((c) => cell(p(b(r.digits(c.name) || DOTS(10)), { align: 'center' }), { shade: true })), { blocks: [], mergeUp: true }], { header: true }),
        ...names.map((name) => row([cell(p(name)), ...criteria.map(() => cell('')), cell('')])),
      ]
      out.push(title, table([nameW, ...criteria.map(() => each), totalW], rows, 'grid', { afterPt: 8 }))
      // the rubric
      const first = 3.6
      const lw = (TEXT_WIDTH - first) / ins.scale
      out.push(table([first, ...levels.map(() => lw)], [
        row([cell(p(b('ตัวชี้วัดการประเมิน'), { align: 'center' }), { shade: true }), ...levels.map((l) => cell(p(b(`${n(l)} คะแนน`), { align: 'center' }), { shade: true }))], { header: true }),
        ...criteria.map((c, i) => row([cell(p(`${n(i + 1)}. ${r.digits(c.name)}`)), ...levels.map((_, k) => cell(p(r.digits(c.levels[k] ?? ''))))])),
      ], 'grid', { afterPt: 8 }))
      out.push(...bandsBlock(ins))
    } else {
      // แบบประเมินรายบุคคล: ลำดับ · รายการประเมิน · ระดับ — one copy, or one per student
      const copies: (string | null)[] = ins.perStudent && students.length ? students.map((s) => `${s.name}${s.number === null ? '' : ` เลขที่ ${n(s.number)}`}`) : [null]
      if (ins.perStudent && !students.length) blanks.note('รายชื่อนักเรียน (ดึงจาก Class N)')
      copies.forEach((who, copy) => {
        const page: Block[] = [title]
        page.push(p(who ? [b('ชื่อ–สกุล '), t(who), b(' ชั้น '), t(r.text('classroom') || DOTS(14))] : [b('ชื่อ–สกุล '), gap(60), b(' ชั้น '), gap(14), b(' เลขที่ '), gap(8)], { afterPt: 4 }))
        const lw = 1.3
        const numberW = 1.4
        page.push(table([numberW, TEXT_WIDTH - numberW - lw * ins.scale, ...levels.map(() => lw)], [
          row([cell(p(b('ลำดับ'), { align: 'center' }), { shade: true }), cell(p(b('รายการประเมิน'), { align: 'center' }), { shade: true }), ...levels.map((l) => cell(p(b(n(l)), { align: 'center' }), { shade: true }))], { header: true }),
          ...criteria.map((c, i) => row([cell(p(n(i + 1), { align: 'center' })), cell(p(r.digits(c.name))), ...levels.map(() => cell(''))])),
          row([cell(p(b('รวม'), { align: 'center' }), { span: 2 }), ...levels.map(() => cell(''))]),
        ], 'grid', { afterPt: 6 }))
        page.push(p(b('เกณฑ์การให้คะแนน'), { keepNext: true }))
        const described = criteria.some((c) => c.levels.some((l) => l))
        if (described) {
          const first = 3.6
          const w = (TEXT_WIDTH - first) / ins.scale
          page.push(table([first, ...levels.map(() => w)], [
            row([cell(p(b('รายการประเมิน'), { align: 'center' }), { shade: true }), ...levels.map((l, k) => cell(p(b(`${n(l)} ${ins.levelNotes[k] && ins.levelNotes[k].length < 12 ? ins.levelNotes[k] : ''}`.trim()), { align: 'center' }), { shade: true }))], { header: true }),
            ...criteria.map((c) => row([cell(p(r.digits(c.name))), ...levels.map((_, k) => cell(p(r.digits(c.levels[k] ?? ''))))])),
          ], 'grid', { afterPt: 4 }))
        } else levels.forEach((l, k) => page.push(p([b(`${n(l)} คะแนน `), t(r.digits(ins.levelNotes[k] ?? ''))], { leftCm: 0.75 })))
        page.push(p([b('เกณฑ์การผ่าน '), ins.pass ? t(r.digits(ins.pass)) : gap(40)], { beforePt: 4 }))
        if (copy < copies.length - 1) page.push({ kind: 'page-break' })
        out.push(...page)
      })
    }
    return [out]
  }

  function bandsBlock(ins: Instrument): Block[] {
    const out: Block[] = [p(b('เกณฑ์การวัด'), { keepNext: true })]
    if (ins.bands.length) out.push(table([3.4, 3], [
      row([cell(p(b('คะแนนรวม'), { align: 'center' }), { shade: true }), cell(p(b('ระดับคุณภาพ'), { align: 'center' }), { shade: true })], { header: true }),
      ...ins.bands.map((x) => row([cell(p(r.digits(x.range), { align: 'center' })), cell(p(x.quality, { align: 'center' }))])),
    ], 'grid', { afterPt: 4 }))
    out.push(p([b('เกณฑ์การผ่าน '), ins.pass ? t(r.digits(ins.pass)) : gap(40)]))
    return out
  }

  // ── ใบงาน ใบความรู้ เอกสารแนบ ──
  for (const sheet of sheetsOf(data)) {
    if (only !== undefined && only !== sheet.index) continue
    const s = sheet.item
    const page: Block[] = [center(b(SHEET_KIND_LABELS[sheet.kind], { sizePt: 20 })), center(b(r.digits(sheet.title || SHEET_KIND_LABELS[sheet.kind]), { sizePt: 18 }), { afterPt: 6 })]
    if (sheet.kind === 'worksheet') {
      const members = typeof s.memberLines === 'number' ? s.memberLines : 0
      if (members > 0) for (let i = 0; i < members; i++) page.push(p([t('ชื่อ '), gap(44), t(' ชั้น '), gap(10), t(' เลขที่ '), gap(6)]))
      else page.push(p([t('ชื่อ–สกุล '), gap(56), t(' ชั้น '), gap(12), t(' เลขที่ '), gap(6)], { afterPt: 4 }))
    }
    if (str(s.instructions)) page.push(p(b('คำชี้แจง'), { keepNext: true, beforePt: 4 }), ...richParagraphs(r.digits(str(s.instructions)), { leftCm: 0.75, align: 'justify' }))
    if (str(s.content)) page.push(...richParagraphs(r.digits(str(s.content)), { ...BODY, bullet: (k) => `${n(k)}.` }))
    const picture = imageDataOf(s.image as JsonValue)
    if (picture) page.push({ kind: 'image', asset: 'data', data: picture, heightCm: 8, maxWidthCm: TEXT_WIDTH, align: 'center', afterPt: 6 })
    list(s.questions).forEach((q, i) => {
      const body = richParagraphs(r.digits(str(q.text)), { leftCm: 0.75, align: 'justify' })
      const mark = `${n(i + 1)}. `
      if (body.length === 0) page.push(p([t(mark), gap(60)], { leftCm: 0.75, hangingCm: 0.75, beforePt: 6 }))
      else {
        body[0] = { ...body[0], runs: [t(mark), ...body[0].runs], hangingCm: 0.75, beforePt: 6, keepNext: true }
        page.push(...body)
      }
      const count = typeof q.lines === 'number' ? Math.max(0, Math.min(30, q.lines)) : 4
      page.push(...lines(count, 0.75))
    })
    if (sheet.kind !== 'worksheet' && !str(s.content) && !picture) {
      blanks.note(`เนื้อหาของ${sheet.title || SHEET_KIND_LABELS[sheet.kind]}`)
      page.push(...lines(6))
    }
    sheets.push(page)
  }
  // the attachments of plans made before Phase 5C (a name and a picture)
  for (const a of list(r.raw('attachments'))) {
    if (only !== undefined) break
    const picture = imageDataOf(a.image as JsonValue)
    if (!str(a.name) && !picture) continue
    sheets.push([center(b(r.digits(str(a.name)) || 'เอกสารแนบ', { sizePt: 18 }), { afterPt: 6 }), ...(picture ? [{ kind: 'image' as const, asset: 'data' as const, data: picture, heightCm: 12, maxWidthCm: TEXT_WIDTH, align: 'center' as const }] : [])])
  }

  // ── which part is printed ──
  const pages: Block[][] = []
  if (part === 'package' || part === 'plan') pages.push(plan)
  if (part === 'package' || part === 'forms') pages.push(...forms)
  if (part === 'package' || part === 'sheets') pages.push(...sheets)
  if (!pages.length) pages.push([p(part === 'forms' ? 'ยังไม่มีแบบประเมินในแผนนี้' : 'ยังไม่มีใบงานหรือใบความรู้ในแผนนี้')])
  const blocks: Block[] = pages.flatMap((page, i) => (i === 0 ? page : [{ kind: 'page-break' as const }, ...page]))

  const topic = r.text('topic')
  const what = part === 'forms' ? 'แบบประเมิน' : part === 'sheets' ? (only !== undefined ? sheetsOf(data)[only]?.title || 'ใบงาน' : 'ใบงานและใบความรู้') : 'แผนการจัดการเรียนรู้'
  return {
    layout: 'lesson-plan',
    title: topic ? `${what} เรื่อง ${topic}` : what,
    ...pageOf(ctx),
    blocks,
    pageNumbers: true,
    blanks: blanks.labels,
  }
}
