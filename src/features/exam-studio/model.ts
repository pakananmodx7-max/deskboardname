/**
 * Smart Exam Studio (Phase 11) — the exam configuration model: what an exam is, the marks of its
 * parts, and the checks done before it is saved. The same rules are enforced again in the database
 * (save_exam_session, migration 0047); this copy exists so the form can explain a problem before
 * the teacher presses save. No question text is needed anywhere: an exam is counts and marks.
 */

export type ExamType = 'midterm' | 'final' | 'quiz' | 'other'
export type ExamFormat = 'objective' | 'written' | 'mixed'
export type ExamStatus = 'draft' | 'ready' | 'archived'
export type SectionKind = 'objective' | 'written'
export type ChoiceStyle = 'thai' | 'latin'

export const EXAM_TYPES: ExamType[] = ['midterm', 'final', 'quiz', 'other']
export const EXAM_TYPE_LABEL: Record<ExamType, string> = { midterm: 'กลางภาค', final: 'ปลายภาค', quiz: 'แบบทดสอบ', other: 'อื่น ๆ' }
export const EXAM_FORMATS: ExamFormat[] = ['objective', 'written', 'mixed']
export const EXAM_FORMAT_LABEL: Record<ExamFormat, string> = { objective: 'ปรนัยอย่างเดียว', written: 'อัตนัยอย่างเดียว', mixed: 'ปรนัยและอัตนัย' }
export const EXAM_STATUS_LABEL: Record<ExamStatus, string> = { draft: 'ฉบับร่าง', ready: 'พร้อมใช้งาน', archived: 'เก็บถาวร' }
export const SECTION_KIND_LABEL: Record<SectionKind, string> = { objective: 'ปรนัย', written: 'อัตนัย' }
export const SET_LABELS = ['A', 'B', 'C', 'D'] as const
export const CHOICE_LETTERS: Record<ChoiceStyle, string[]> = { thai: ['ก', 'ข', 'ค', 'ง', 'จ'], latin: ['A', 'B', 'C', 'D', 'E'] }

export const MAX_QUESTIONS = 200
export const MAX_SCORE = 1000

export interface ExamSectionDraft {
  kind: SectionKind
  title: string
  /** text as typed, so an empty box stays empty instead of turning into 0 */
  questionCount: string
  maxScore: string
  choiceCount: number
  choiceStyle: ChoiceStyle
  /** null = every question carries the same marks; otherwise one entry per question, as typed */
  questionScores: string[] | null
}

export interface ExamRoomDraft {
  classroomId: string
  /** '' = not chosen yet */
  sgsColumnId: string
}

export interface ExamDraft {
  id: string | null
  /** 'typed' = a subject the teacher types in (not theirs in the system): no gradebook, no publishing */
  subjectMode: 'system' | 'typed'
  subjectId: string
  subjectLabel: string
  subjectCodeLabel: string
  title: string
  examType: ExamType
  format: ExamFormat
  academicYear: string
  semester: string
  examDate: string
  maxScore: string
  setLabels: string[]
  note: string
  sections: ExamSectionDraft[]
  rooms: ExamRoomDraft[]
}

export const newSection = (kind: SectionKind): ExamSectionDraft => ({
  kind, title: '', questionCount: '', maxScore: '', choiceCount: 4, choiceStyle: 'thai', questionScores: null,
})

export const emptyDraft = (): ExamDraft => ({
  id: null, subjectMode: 'system', subjectId: '', subjectLabel: '', subjectCodeLabel: '', title: '', examType: 'midterm', format: 'mixed', academicYear: '', semester: '', examDate: '',
  maxScore: '', setLabels: [], note: '', sections: [newSection('objective'), newSection('written')], rooms: [],
})

/** A plain decimal the teacher typed (up to 2 decimals) → number, or null when it is not one. */
export function parseScore(text: string): number | null {
  const t = text.trim()
  if (!/^\d{1,4}(\.\d{1,2})?$/.test(t)) return null
  return Number(t)
}

export function parseCount(text: string): number | null {
  const t = text.trim()
  if (!/^\d{1,3}$/.test(t)) return null
  return Number(t)
}

/** Sum in hundredths so 0.1 + 0.2 style drift can never make two equal totals look different. */
export function sumScores(values: (number | null)[]): number {
  let cents = 0
  for (const v of values) if (v !== null) cents += Math.round(v * 100)
  return cents / 100
}

export const sameScore = (a: number, b: number) => Math.round(a * 100) === Math.round(b * 100)

export function formatScore(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

/** Keep the parts in step with the chosen format, without throwing away what was typed. */
export function sectionsForFormat(format: ExamFormat, current: ExamSectionDraft[]): ExamSectionDraft[] {
  const wanted: SectionKind[] = format === 'objective' ? ['objective'] : format === 'written' ? ['written'] : ['objective', 'written']
  const kept = current.filter((s) => wanted.includes(s.kind))
  for (const kind of wanted) if (!kept.some((s) => s.kind === kind)) kept.push(newSection(kind))
  return kept.sort((a, b) => wanted.indexOf(a.kind) - wanted.indexOf(b.kind))
}

/** Marks per question when they are equal: full marks ÷ questions (not rounded). */
export function equalQuestionScore(section: ExamSectionDraft): number | null {
  const n = parseCount(section.questionCount)
  const max = parseScore(section.maxScore)
  if (!n || max === null) return null
  return max / n
}

export interface ExamProblem {
  /** where to show it: a field key, `section:<index>` or `room:<classroomId>` */
  at: string
  message: string
}

export interface ExamCheck {
  problems: ExamProblem[]
  /** things worth knowing that do not stop saving */
  warnings: ExamProblem[]
  sectionTotal: number
  maxScore: number | null
}

export interface RoomColumn { id: string; label: string; maxScore: number }

export function checkExam(d: ExamDraft, columnsByRoom: Map<string, RoomColumn[]> = new Map()): ExamCheck {
  const problems: ExamProblem[] = []
  const warnings: ExamProblem[] = []
  if (d.subjectMode === 'typed') {
    if (!d.subjectLabel.trim()) problems.push({ at: 'subjectLabel', message: 'พิมพ์ชื่อวิชา' })
    else if (d.subjectLabel.trim().length > 200) problems.push({ at: 'subjectLabel', message: 'ชื่อวิชายาวเกิน 200 ตัวอักษร' })
    if (d.subjectCodeLabel.trim().length > 30) problems.push({ at: 'subjectLabel', message: 'รหัสวิชายาวเกิน 30 ตัวอักษร' })
  } else if (!d.subjectId) problems.push({ at: 'subjectId', message: 'เลือกรายวิชา' })
  if (!d.title.trim()) problems.push({ at: 'title', message: 'กรอกชื่อการสอบ' })
  else if (d.title.trim().length > 200) problems.push({ at: 'title', message: 'ชื่อการสอบยาวเกิน 200 ตัวอักษร' })
  if (d.examDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.examDate)) problems.push({ at: 'examDate', message: 'วันที่สอบไม่ถูกต้อง' })

  const max = parseScore(d.maxScore)
  if (max === null || max <= 0) problems.push({ at: 'maxScore', message: 'กรอกคะแนนเต็มเป็นตัวเลขมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)' })
  else if (max > MAX_SCORE) problems.push({ at: 'maxScore', message: `คะแนนเต็มต้องไม่เกิน ${MAX_SCORE}` })

  const wanted = sectionsForFormat(d.format, d.sections).map((s) => s.kind).join(',')
  if (d.sections.map((s) => s.kind).join(',') !== wanted) problems.push({ at: 'format', message: 'ส่วนของข้อสอบไม่ตรงกับรูปแบบการสอบ' })

  const sectionMax: (number | null)[] = []
  d.sections.forEach((s, i) => {
    const at = `section:${i}`
    const name = SECTION_KIND_LABEL[s.kind]
    const n = parseCount(s.questionCount)
    const sMax = parseScore(s.maxScore)
    sectionMax.push(sMax)
    if (!n || n < 1) problems.push({ at, message: `ส่วน${name}: กรอกจำนวนข้อ (1–${MAX_QUESTIONS})` })
    else if (n > MAX_QUESTIONS) problems.push({ at, message: `ส่วน${name}: จำนวนข้อต้องไม่เกิน ${MAX_QUESTIONS}` })
    if (sMax === null || sMax <= 0) problems.push({ at, message: `ส่วน${name}: กรอกคะแนนเต็มมากกว่า 0` })
    if (s.kind === 'objective' && (s.choiceCount < 2 || s.choiceCount > 5)) problems.push({ at, message: 'ส่วนปรนัย: ตัวเลือกต้องมี 2–5 ตัวเลือก' })
    if (s.questionScores && n && sMax !== null) {
      if (s.questionScores.length !== n) problems.push({ at, message: `ส่วน${name}: คะแนนรายข้อมี ${s.questionScores.length} ข้อ แต่กำหนดไว้ ${n} ข้อ` })
      else {
        const each = s.questionScores.map(parseScore)
        const blank = each.findIndex((v) => v === null)
        if (blank >= 0) problems.push({ at, message: `ส่วน${name}: ข้อ ${blank + 1} ยังไม่ได้กรอกคะแนน` })
        else if (!sameScore(sumScores(each), sMax)) problems.push({ at, message: `ส่วน${name}: คะแนนรายข้อรวมได้ ${formatScore(sumScores(each))} แต่คะแนนเต็มของส่วนนี้คือ ${formatScore(sMax)}` })
      }
    }
  })

  const sectionTotal = sumScores(sectionMax)
  if (max !== null && max > 0 && sectionMax.every((v) => v !== null && v > 0) && !sameScore(sectionTotal, max)) {
    problems.push({ at: 'total', message: `คะแนนของทุกส่วนรวมกันได้ ${formatScore(sectionTotal)} แต่คะแนนเต็มของรายการสอบคือ ${formatScore(max)}` })
  }

  if (d.rooms.length === 0) problems.push({ at: 'rooms', message: 'เลือกห้องเรียนอย่างน้อย 1 ห้อง' })
  for (const r of d.rooms) {
    if (!r.sgsColumnId) { warnings.push({ at: `room:${r.classroomId}`, message: 'ยังไม่ได้เลือกช่องคะแนนปลายทาง (เลือกภายหลังได้ก่อนบันทึกคะแนน)' }); continue }
    const col = (columnsByRoom.get(r.classroomId) ?? []).find((c) => c.id === r.sgsColumnId)
    if (!col) problems.push({ at: `room:${r.classroomId}`, message: 'ช่องคะแนนปลายทางไม่อยู่ในห้องเรียนนี้' })
    else if (max !== null && !sameScore(col.maxScore, max)) {
      warnings.push({ at: `room:${r.classroomId}`, message: `ช่อง "${col.label}" เต็ม ${formatScore(col.maxScore)} คะแนน ไม่เท่ากับคะแนนเต็มของการสอบ (${formatScore(max)})` })
    }
  }
  return { problems, warnings, sectionTotal, maxScore: max }
}

/** The JSON save_exam_session() expects. Call only when checkExam() found no problems. */
export function toSavePayload(d: ExamDraft) {
  return {
    id: d.id,
    ...(d.subjectMode === 'typed'
      ? { subject_id: null, subject_label: d.subjectLabel.trim(), subject_code_label: d.subjectCodeLabel.trim() }
      : { subject_id: d.subjectId }),
    title: d.title.trim(),
    exam_type: d.examType,
    format: d.format,
    academic_year: d.academicYear.trim(),
    semester: d.semester.trim(),
    exam_date: d.examDate,
    max_score: parseScore(d.maxScore),
    set_labels: SET_LABELS.filter((l) => d.setLabels.includes(l)),
    note: d.note.trim(),
    sections: d.sections.map((s) => ({
      kind: s.kind,
      title: s.title.trim(),
      question_count: parseCount(s.questionCount),
      max_score: parseScore(s.maxScore),
      ...(s.kind === 'objective' ? { choice_count: s.choiceCount, choice_style: s.choiceStyle } : {}),
      ...(s.questionScores ? { question_scores: s.questionScores.map(parseScore) } : {}),
    })),
    classrooms: d.rooms.map((r) => ({ classroom_id: r.classroomId, sgs_column_id: d.subjectMode === 'typed' ? null : r.sgsColumnId || null })),
  }
}

/** One line such as "ปรนัย 40 ข้อ 20 คะแนน · อัตนัย 2 ข้อ 10 คะแนน". */
export function describeSections(sections: { kind: SectionKind; questionCount: number; maxScore: number }[]): string {
  return sections.map((s) => `${SECTION_KIND_LABEL[s.kind]} ${s.questionCount} ข้อ ${formatScore(s.maxScore)} คะแนน`).join(' · ')
}
