import type { ChoiceStyle } from '../model'
import type { OmrLayoutInput } from './geometry'

/**
 * What a teacher chooses for an objective answer sheet, and what is printed on one sheet.
 * (Kept apart from the PDF code so pages can use these without loading the PDF library.)
 */

export interface OmrSpec {
  questionCount: number
  choiceCount: number
  choiceStyle: ChoiceStyle
  setLabels: string[]
  columns: 'auto' | number
  headerStyle: 'full' | 'compact'
  instructions: string
  /** parts a teacher may hide; none of them is read by the scanner */
  show: { school: boolean; subject: boolean; term: boolean; score: boolean; studentCode: boolean; instructions: boolean; /** the small "ตัวอย่างการฝน" box (an instruction graphic; never read by the scanner) */ markingGuide: boolean }
  /** choice letter inside every bubble (light grey) or only above each column */
  bubbleLabels: 'inside' | 'header'
  /** printed at the top of the sheet */
  schoolName: string
}

export const DEFAULT_SCHOOL = 'โรงเรียนสักงามวิทยา'
export const DEFAULT_INSTRUCTIONS = 'ใช้ดินสอ 2B ฝนวงกลมให้เต็มวงและทึบ เลือกเพียง 1 คำตอบ'
/** the instruction of sheets saved before the marking guide existed (kept as they were printed) */
export const PREVIOUS_INSTRUCTIONS = 'ใช้ดินสอ 2B ฝนวงกลมให้เต็มวง ข้อละ 1 คำตอบ หากเปลี่ยนคำตอบให้ลบให้สะอาด'

export const defaultSpec = (base: Pick<OmrSpec, 'questionCount' | 'choiceCount' | 'choiceStyle' | 'setLabels'>): OmrSpec => ({
  ...base,
  columns: 'auto',
  headerStyle: 'full',
  instructions: DEFAULT_INSTRUCTIONS,
  show: { school: true, subject: true, term: true, score: true, studentCode: true, instructions: true, markingGuide: true },
  bubbleLabels: 'inside',
  schoolName: DEFAULT_SCHOOL,
})

export interface SheetText { school: string; examTitle: string; subject: string; term: string; score: string }

export interface SheetInstance {
  /** issued by the database; PREVIEW_SHEET_CODE for a preview */
  code: string
  kind: 'personalized' | 'generic'
  studentName?: string
  studentCode?: string | null
  classroomName?: string
  number?: number | null
  /** the set printed for this student, or null when the student marks it */
  setLabel?: string | null
  /** test sheets only: question → chosen choice indexes drawn as pencil marks */
  filled?: Record<number, number[]>
  /** test sheets only: set bubble drawn as a pencil mark */
  filledSet?: string
}

export const layoutInputOf = (s: OmrSpec): OmrLayoutInput => ({ questionCount: s.questionCount, choiceCount: s.choiceCount, choiceStyle: s.choiceStyle, setLabels: s.setLabels, columns: s.columns })

/** fills gaps of a stored spec (older versions) with today's defaults */
export function normalizeSpec(raw: Partial<OmrSpec> & Pick<OmrSpec, 'questionCount' | 'choiceCount' | 'choiceStyle'>): OmrSpec {
  const base = defaultSpec({ questionCount: raw.questionCount, choiceCount: raw.choiceCount, choiceStyle: raw.choiceStyle, setLabels: raw.setLabels ?? [] })
  // a version saved before the guide existed is reprinted exactly as it was: no guide unless the teacher turns it on (a new version)
  return { ...base, ...raw, setLabels: raw.setLabels ?? [], show: { ...base.show, markingGuide: false, ...(raw.show ?? {}) } }
}

export interface ExamFacts {
  title: string
  subjectName: string
  subjectCode: string | null
  semester: string | null
  academicYear: string | null
  questionCount: number
  objectiveMax: number
}

const score = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100))

/** the header lines of a sheet, taken from the exam so nothing is typed twice */
export function sheetTextFor(exam: ExamFacts, spec: OmrSpec): SheetText {
  const term = [exam.semester ? `ภาคเรียนที่ ${exam.semester}` : '', exam.academicYear ? `ปีการศึกษา ${exam.academicYear}` : ''].filter(Boolean).join(' ')
  return {
    school: spec.schoolName.trim() || DEFAULT_SCHOOL,
    examTitle: exam.title,
    subject: exam.subjectCode ? `${exam.subjectName} (${exam.subjectCode})` : exam.subjectName,
    term,
    score: `ปรนัย ${exam.questionCount} ข้อ ${score(exam.objectiveMax)} คะแนน`,
  }
}
