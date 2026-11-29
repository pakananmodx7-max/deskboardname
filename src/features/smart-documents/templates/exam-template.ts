import type { FieldSchema, JsonObject } from '../core/index.ts'
import { PAGE_FORMAT_SCHEMA } from '../editor/page-format.ts'
import { choice, date, field, group, list, rich, year } from './shared.ts'
import type { BuiltInTemplate } from './built-in.ts'

/**
 * แบบทดสอบ / ข้อสอบ (Phase 5B, ADR-0024).
 *
 *   parts[]            ตอนที่ 1, 2, … — title and instructions of its own
 *     passages[]       บทอ่าน / สถานการณ์ shared by several questions
 *     items[]          one numbered question each:
 *       kind           choice (4–5 ตัวเลือก) · true-false · matching · fill · essay
 *       passage        id of the passage it is answered from ('' = none)
 *       image / table  ภาพ แผนที่ กราฟ, or a table written "a | b" per line
 *       answer …       the teacher's key — never printed on the paper
 *
 * Numbers are never stored: the Global Numbering Engine computes them from
 * this data (continuous through the paper, or restarting in every part).
 * The question count and the full score are computed too, so they cannot
 * disagree with the questions.
 */

export const ITEM_KINDS = ['choice', 'true-false', 'matching', 'fill', 'essay'] as const
export type ItemKind = (typeof ITEM_KINDS)[number]
export const ITEM_KIND_LABELS: Record<ItemKind, string> = {
  choice: 'ปรนัย (เลือกตอบ)', 'true-false': 'ถูกหรือผิด', matching: 'จับคู่', fill: 'เติมคำ', essay: 'อัตนัย',
}
export const EXAM_TYPES = ['แบบทดสอบก่อนเรียน', 'แบบทดสอบหลังเรียน', 'สอบกลางภาคเรียน', 'สอบปลายภาคเรียน', 'แบบทดสอบย่อย', 'อื่น ๆ']
export const DIFFICULTIES = ['ง่าย', 'ปานกลาง', 'ยาก']
export const NUMBERING_MODES = ['ต่อเนื่องทั้งฉบับ', 'เริ่มใหม่ทุกตอน']

/**
 * How the questions sit on the paper (Phase 5B.1):
 *   school-table  the school's standard: a real two-column Word TABLE, one
 *                 per page, outer frame and a centre line, read down the left
 *                 column then the right — the default
 *   columns       ordinary newspaper columns (a section with two columns)
 *   single        one column
 * An exam imported from a Word file keeps its own file's layout instead.
 */
export const EXAM_LAYOUTS = ['school-table', 'columns', 'single'] as const
export type ExamLayoutKind = (typeof EXAM_LAYOUTS)[number]
export const EXAM_LAYOUT_LABELS: Record<ExamLayoutKind, string> = { 'school-table': 'ตารางสองคอลัมน์แบบโรงเรียน', columns: 'สองคอลัมน์แบบทั่วไป', single: 'คอลัมน์เดียว' }

/**
 * How much room the paper gives (Phase 5B final): the space around
 * questions and inside the table cells — NEVER the font size.
 *   compact   no space between questions, narrow cell margins, short
 *             choices two to a line
 *   standard  no space between questions, the table's usual margins
 *   spacious  space between questions and after their choices, wider margins
 */
export const EXAM_DENSITIES = ['compact', 'standard', 'spacious'] as const
export type ExamDensity = (typeof EXAM_DENSITIES)[number]
export const EXAM_DENSITY_LABELS: Record<ExamDensity, string> = { compact: 'กระชับ', standard: 'มาตรฐาน', spacious: 'เว้นพื้นที่' }

const hidden = (title: string): FieldSchema => field(title, { 'x-hidden': true })
const IMAGE: FieldSchema = { type: 'object', title: 'ภาพประกอบ (ภาพ แผนที่ กราฟ) — PNG หรือ JPEG', 'x-kind': 'image' }
const TABLE = field('ตารางประกอบ', { 'x-kind': 'long-text', 'x-help': 'หนึ่งบรรทัดต่อหนึ่งแถว คั่นช่องด้วย | — บรรทัดแรกเป็นหัวตาราง' })

export const EXAM_ITEM: FieldSchema = group('ข้อสอบ', {
  kind: choice('ประเภทข้อสอบ', [...ITEM_KINDS], { 'x-order': 0, default: 'choice' }),
  text: rich('โจทย์', { 'x-order': 1 }),
  image: { ...IMAGE, 'x-order': 2 },
  table: { ...TABLE, 'x-order': 3 },
  passage: hidden('บทอ่านที่ใช้'),
  choices: list('ตัวเลือก', group('ตัวเลือก', { text: field('ข้อความตัวเลือก', { 'x-order': 1 }) }), { 'x-order': 4, maxItems: 6 }),
  /** choice: number of the right choice · true-false: 1 = ถูก, 2 = ผิด */
  answer: { type: 'integer', title: 'เฉลย', minimum: 1, maximum: 6, 'x-order': 5 },
  lockChoices: { type: 'boolean', title: 'ไม่สลับตัวเลือกเมื่อสร้างชุดข้อสอบ', 'x-order': 6 },
  pairs: list('คู่ที่ถูกต้อง', group('คู่', { left: field('ข้อความ', { 'x-order': 1 }), right: field('คำตอบที่คู่กัน', { 'x-order': 2 }) }), { 'x-order': 7 }),
  accepted: list('คำตอบที่ยอมรับ', group('คำตอบ', { text: field('คำตอบ', { 'x-order': 1 }) }), { 'x-order': 8 }),
  guide: rich('แนวคำตอบ / เกณฑ์การให้คะแนน', { 'x-order': 9 }),
  lines: { type: 'integer', title: 'จำนวนบรรทัดสำหรับเขียนตอบ', minimum: 0, maximum: 30, 'x-order': 10 },
  score: { type: 'number', title: 'คะแนน', minimum: 0, 'x-order': 11 },
  difficulty: choice('ระดับความยาก', DIFFICULTIES, { 'x-order': 12 }),
})

export const EXAM_PASSAGE: FieldSchema = group('บทอ่าน / สถานการณ์', {
  id: hidden('รหัสบทอ่าน'),
  title: field('หัวเรื่อง', { 'x-order': 1, 'x-placeholder': 'อ่านข้อความต่อไปนี้ แล้วตอบคำถาม' }),
  text: rich('ข้อความ', { 'x-order': 2 }),
  image: { ...IMAGE, 'x-order': 3 },
  table: { ...TABLE, 'x-order': 4 },
})

export const EXAM_PART: FieldSchema = group('ตอน', {
  title: field('ชื่อตอน', { 'x-order': 1, 'x-placeholder': 'ตอนที่ 1 ปรนัย' }),
  instructions: rich('คำชี้แจงของตอน', { 'x-order': 2 }),
  passages: list('บทอ่าน / สถานการณ์', EXAM_PASSAGE, { 'x-order': 3 }),
  items: list('ข้อสอบ', EXAM_ITEM, { 'x-order': 4 }),
})

export const EXAM_VARIANT: FieldSchema = group('ชุดข้อสอบ', {
  label: field('ชื่อชุด', { 'x-order': 1 }),
  seed: { type: 'integer', title: 'เลขสุ่ม', minimum: 1, 'x-order': 2 },
  shuffleQuestions: { type: 'boolean', title: 'สลับลำดับข้อ', 'x-order': 3 },
  shuffleChoices: { type: 'boolean', title: 'สลับตัวเลือก', 'x-order': 4 },
})

/** "{จำนวนข้อ}" and "{คะแนนเต็ม}" in the instructions are filled from the questions */
export const DEFAULT_EXAM_INSTRUCTIONS = '- ข้อสอบมีทั้งหมด {จำนวนข้อ} ข้อ คะแนนเต็ม {คะแนนเต็ม} คะแนน\n- ให้นักเรียนเลือกคำตอบที่ถูกต้องที่สุดเพียงคำตอบเดียว'

export const EXAM_SCHEMA: FieldSchema = group('แบบทดสอบ', {
  examTitle: field('ชื่อแบบทดสอบ', { 'x-section': 'หัวกระดาษ', 'x-order': 1, 'x-placeholder': 'แบบทดสอบวัดผลปลายภาคเรียนที่ 2' }),
  examType: choice('ประเภทการสอบ', EXAM_TYPES, { 'x-section': 'หัวกระดาษ', 'x-order': 2 }),
  subject: field('รายวิชา', { 'x-section': 'หัวกระดาษ', 'x-order': 3, 'x-source': { key: 'subjects', select: 'name' } }),
  subjectCode: field('รหัสวิชา', { 'x-section': 'หัวกระดาษ', 'x-order': 4 }),
  learningArea: field('กลุ่มสาระการเรียนรู้', { 'x-section': 'หัวกระดาษ', 'x-order': 5, 'x-source': { key: 'learning_areas', select: 'name' } }),
  classroom: field('ระดับชั้น', { 'x-section': 'หัวกระดาษ', 'x-order': 6, 'x-source': { key: 'classrooms', select: 'name' } }),
  teacher: field('ครูผู้สอน', { 'x-section': 'หัวกระดาษ', 'x-order': 7, 'x-source': { key: 'profile', select: 'name' } }),
  academicYear: year('ปีการศึกษา', { 'x-section': 'หัวกระดาษ', 'x-order': 8 }),
  semester: choice('ภาคเรียนที่', ['1', '2', '3'], { 'x-section': 'หัวกระดาษ', 'x-order': 9, 'x-source': { key: 'semester', select: 'semester' } }),
  examDate: date('วันที่สอบ', { 'x-section': 'หัวกระดาษ', 'x-order': 10 }),
  minutes: { type: 'integer', title: 'เวลา (นาที)', minimum: 0, 'x-section': 'หัวกระดาษ', 'x-order': 11 },
  instructions: rich('คำชี้แจง', { 'x-section': 'คำชี้แจง', 'x-order': 12, default: DEFAULT_EXAM_INSTRUCTIONS, 'x-help': '{จำนวนข้อ} และ {คะแนนเต็ม} เติมให้อัตโนมัติจากข้อสอบ' }),
  choiceCount: { type: 'integer', title: 'จำนวนตัวเลือกของข้อปรนัย', minimum: 4, maximum: 5, default: 4, 'x-section': 'รูปแบบกระดาษ', 'x-order': 13 },
  paperSize: choice('ขนาดกระดาษ', ['A4', 'Letter'], { 'x-section': 'รูปแบบกระดาษ', 'x-order': 14, default: 'A4' }),
  examLayout: choice('รูปแบบข้อสอบ', [...EXAM_LAYOUTS], { 'x-section': 'รูปแบบกระดาษ', 'x-order': 15, default: 'school-table' }),
  tableBorders: { type: 'boolean', title: 'เส้นขอบตารางข้อสอบ', default: true, 'x-section': 'รูปแบบกระดาษ', 'x-order': 15.1 },
  leftColumnPercent: { type: 'integer', title: 'ความกว้างคอลัมน์ซ้าย (%)', minimum: 30, maximum: 70, default: 50, 'x-section': 'รูปแบบกระดาษ', 'x-order': 15.2 },
  examDensity: choice('ความหนาแน่นของข้อสอบ', [...EXAM_DENSITIES], { 'x-section': 'รูปแบบกระดาษ', 'x-order': 15.3, default: 'standard' }),
  questionIndentCm: { type: 'number', title: 'ระยะเยื้องของข้อสอบ (ซม.)', minimum: 0.3, maximum: 1.5, 'x-section': 'รูปแบบกระดาษ', 'x-order': 15.4 },
  cellPaddingPt: { type: 'number', title: 'ระยะขอบในเซลล์ (pt)', minimum: 1, maximum: 12, 'x-section': 'รูปแบบกระดาษ', 'x-order': 15.5 },
  /** before Phase 5B.1: 2 = newspaper columns (read as examLayout "columns") */
  columns: { type: 'integer', title: 'จำนวนคอลัมน์ (รูปแบบเดิม)', minimum: 1, maximum: 2, 'x-hidden': true, 'x-order': 8001 },
  numbering: choice('เลขข้อ', NUMBERING_MODES, { 'x-section': 'รูปแบบกระดาษ', 'x-order': 16, default: NUMBERING_MODES[0] }),
  parts: list('ตอนของข้อสอบ', EXAM_PART, {
    'x-section': 'ข้อสอบ', 'x-order': 20,
    default: [{ title: 'ตอนที่ 1 ปรนัย', instructions: '', passages: [], items: [] }],
  }),
  variants: { ...list('ชุดข้อสอบ', EXAM_VARIANT), 'x-hidden': true, 'x-order': 8000 },
  pageFormat: PAGE_FORMAT_SCHEMA,
}, { required: ['examTitle'], 'x-layout': 'exam' })

const choiceItem = (text: string, choices: string[], answer: number, extra: JsonObject = {}): JsonObject =>
  ({ kind: 'choice', text, choices: choices.map((c) => ({ text: c })), answer, score: 1, ...extra })

export const EXAM_TEMPLATE: BuiltInTemplate = {
  key: 'exam', name: 'แบบทดสอบ / ข้อสอบ', categoryKey: 'exam',
  description: 'หลายตอน · ปรนัย ถูก-ผิด จับคู่ เติมคำ อัตนัย · บทอ่านร่วม · ภาพและตาราง · ชุด A/B และเฉลยแยก',
  schema: EXAM_SCHEMA,
  repeatableBlocks: [
    { key: 'parts', path: 'parts', label: 'ตอน', numbering: { counter: 'part', restart: 'document' } },
    { key: 'items', path: 'parts[].items', label: 'ข้อสอบ', numbering: { counter: 'question', restart: 'document' } },
    { key: 'choices', path: 'parts[].items[].choices', label: 'ตัวเลือก', numbering: { style: 'thai-letter' } },
    { key: 'passages', path: 'parts[].passages', label: 'บทอ่าน' },
  ],
  formatters: { academicYear: 'buddhist-year', examDate: 'date-long' },
  sample: {
    examTitle: 'แบบทดสอบวัดผลปลายภาค', academicYear: 2569, instructions: DEFAULT_EXAM_INSTRUCTIONS, choiceCount: 4, paperSize: 'A4', examLayout: 'school-table', tableBorders: true, leftColumnPercent: 50, numbering: NUMBERING_MODES[0],
    parts: [{ title: 'ตอนที่ 1 ปรนัย', instructions: '', passages: [], items: [choiceItem('โจทย์ตัวอย่าง', ['ตัวเลือก ก', 'ตัวเลือก ข', 'ตัวเลือก ค', 'ตัวเลือก ง'], 1)] }],
  },
}
