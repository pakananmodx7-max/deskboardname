import type { FieldSchema } from '../core/index.ts'
import { PAGE_FORMAT_SCHEMA } from '../editor/page-format.ts'
import type { BuiltInTemplate } from './built-in.ts'
import { DESIRED_CHARACTERISTICS, field, group, KEY_COMPETENCIES, LEARNING_MODELS, list, choice, date, multi, rich, year } from './shared.ts'

/**
 * แผนการจัดการเรียนรู้ (ADR-0017, Phase 5C · ADR-0026).
 *
 * The plan itself (sections 1–9 of the school's format, the optional local
 * curriculum and career sections), and what goes with it as ONE package:
 *
 *   instruments[]   แบบประเมิน — a rubric score sheet (students × criteria,
 *                   the rubric, the score bands) or an individual form
 *                   (items × levels, one per student when asked)
 *   students[]      the class list for the score sheets: a SNAPSHOT read from
 *                   Class N under the teacher's rights, never typed by the system
 *   sheets[]        ใบงาน · ใบความรู้ · เอกสารแนบ, each on pages of its own
 *
 * Nothing here holds an official code: standards, indicators and local
 * competencies are what the teacher typed or picked from a list the teacher
 * imported (ADR-0017 §5). Every field existing plans already have is kept,
 * so a plan made before Phase 5C opens unchanged.
 */

export const SHEET_KINDS = ['worksheet', 'knowledge', 'attachment'] as const
export type SheetKind = (typeof SHEET_KINDS)[number]
export const SHEET_KIND_LABELS: Record<SheetKind, string> = { worksheet: 'ใบงาน', knowledge: 'ใบความรู้', attachment: 'เอกสารแนบ' }

export const INSTRUMENT_KINDS = ['score-sheet', 'checklist'] as const
export type InstrumentKind = (typeof INSTRUMENT_KINDS)[number]
export const INSTRUMENT_KIND_LABELS: Record<InstrumentKind, string> = { 'score-sheet': 'แบบประเมินด้วย Rubric (รายชื่อนักเรียน × เกณฑ์)', checklist: 'แบบประเมินรายบุคคล (รายการ × ระดับ)' }

/** learning models of the builder; a template's own list may add more */
export const LESSON_MODELS = LEARNING_MODELS

const STEP_ITEM = group('กิจกรรม', {
  text: rich('กิจกรรม', { 'x-order': 1 }),
  note: field('ตัวอย่างคำตอบ / หมายเหตุ', { 'x-kind': 'long-text', 'x-order': 2 }),
  question: field('คำถามกระตุ้นคิด', { 'x-kind': 'long-text', 'x-order': 3 }),
  media: field('สื่อประกอบ', { 'x-kind': 'long-text', 'x-order': 4 }),
  image: { type: 'object', title: 'ภาพประกอบ', 'x-kind': 'image', 'x-order': 5 },
}, { required: ['text'] })

const PHASE_ITEM = group('ขั้นการสอน', {
  name: field('ชื่อขั้น', { 'x-order': 1 }),
  // "ขั้นที่ 1 …" under "ขั้นสอน": the teaching steps of the model are numbered, the opening and the summary are not
  numbered: { type: 'boolean', title: 'เป็นขั้นที่มีเลข (ขั้นที่ 1, 2, …)', 'x-order': 2 },
  activity: field('ชื่อกิจกรรม', { 'x-order': 3, 'x-placeholder': 'กิจกรรม “…”' }),
  minutes: { type: 'integer', title: 'เวลา (นาที)', minimum: 0, maximum: 600, 'x-order': 4 },
  steps: list('กิจกรรม', STEP_ITEM, { 'x-order': 5 }),
}, { required: ['name'] })

const CRITERION_ITEM = group('เกณฑ์', {
  name: field('ประเด็นการประเมิน', { 'x-order': 1 }),
  // descriptions from the highest level down (4, 3, 2, 1 — or 3, 2, 1)
  levels: { type: 'array', title: 'คำอธิบายแต่ละระดับ (สูงไปต่ำ)', items: { type: 'string' }, 'x-order': 2 },
}, { required: ['name'] })

const INSTRUMENT_ITEM = group('แบบประเมิน', {
  id: field('รหัสภายใน', { 'x-hidden': true }),
  kind: choice('ชนิด', [...INSTRUMENT_KINDS], { 'x-order': 1 }),
  title: field('ชื่อแบบประเมิน', { 'x-order': 2 }),
  scale: { type: 'integer', title: 'จำนวนระดับ', minimum: 2, maximum: 5, 'x-order': 3 },
  criteria: list('ประเด็นการประเมิน', CRITERION_ITEM, { 'x-order': 4 }),
  levelNotes: { type: 'array', title: 'ความหมายของแต่ละระดับ (สูงไปต่ำ)', items: { type: 'string' }, 'x-order': 5 },
  bands: list('เกณฑ์การวัด', group('ช่วงคะแนน', { range: field('คะแนนรวม', { 'x-order': 1 }), quality: field('ระดับคุณภาพ', { 'x-order': 2 }) }), { 'x-order': 6 }),
  pass: field('เกณฑ์การผ่าน', { 'x-order': 7 }),
  roster: choice('รายชื่อในแบบประเมิน', ['students', 'blank'], { 'x-order': 8 }),
  blankRows: { type: 'integer', title: 'จำนวนแถวว่าง', minimum: 0, maximum: 60, 'x-order': 9 },
  perStudent: { type: 'boolean', title: 'พิมพ์หนึ่งแผ่นต่อนักเรียนหนึ่งคน', 'x-order': 10 },
}, { required: ['title'] })

const SHEET_ITEM = group('เอกสารในชุด', {
  id: field('รหัสภายใน', { 'x-hidden': true }),
  kind: choice('ชนิด', [...SHEET_KINDS], { 'x-order': 1 }),
  title: field('ชื่อเอกสาร', { 'x-order': 2 }),
  instructions: rich('คำชี้แจง', { 'x-order': 3 }),
  content: rich('เนื้อหา', { 'x-order': 4 }),
  image: { type: 'object', title: 'ภาพประกอบ', 'x-kind': 'image', 'x-order': 5 },
  questions: list('คำถาม / กิจกรรม', group('คำถาม', { text: rich('คำถาม', { 'x-order': 1 }), lines: { type: 'integer', title: 'บรรทัดตอบ', minimum: 0, maximum: 30, 'x-order': 2 } }, { required: ['text'] }), { 'x-order': 6 }),
  memberLines: { type: 'integer', title: 'บรรทัดชื่อสมาชิกกลุ่ม', minimum: 0, maximum: 10, 'x-order': 7 },
}, { required: ['title'] })

const STUDENT_ITEM = group('นักเรียน', {
  number: { type: 'integer', title: 'เลขที่', 'x-order': 1 },
  name: field('ชื่อ-นามสกุล', { 'x-order': 2 }),
  studentId: field('รหัสในระบบ', { 'x-hidden': true }),
}, { required: ['name'] })

/** a curriculum entry with where it came from: typed here, or picked from a list the teacher imported */
const CODED = (title: string, placeholder: string) => group(title, {
  code: field('รหัส', { 'x-order': 1, 'x-placeholder': placeholder }),
  text: rich(`ข้อความ${title}`, { 'x-order': 2 }),
  origin: field('ที่มา', { 'x-hidden': true }),
})

export const LESSON_SCHEMA: FieldSchema = group('แผนการจัดการเรียนรู้', {
  planNo: field('แผนการจัดการเรียนรู้ที่', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 1 }),
  unitName: field('หน่วยการเรียนรู้', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 2 }),
  topic: field('เรื่อง', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 3 }),
  subject: field('รายวิชา', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 4, 'x-source': { key: 'subjects', select: 'name' } }),
  subjectCode: field('รหัสวิชา', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 5 }),
  learningArea: field('กลุ่มสาระการเรียนรู้', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 6, 'x-source': { key: 'learning_areas', select: 'name' } }),
  classroom: field('ระดับชั้น', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 7, 'x-source': { key: 'classrooms', select: 'name' } }),
  academicYear: year('ปีการศึกษา', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 8 }),
  semester: field('ภาคเรียนที่', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 9, 'x-source': { key: 'semester', select: 'semester' } }),
  teacher: field('ชื่อผู้สอน', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 10, 'x-kind': 'person', 'x-source': { key: 'staff', select: 'name' } }),
  teachDate: date('วันที่สอน', { 'x-section': 'ข้อมูลทั่วไป', 'x-order': 11 }),
  minutes: { type: 'integer', title: 'เวลา (นาที)', minimum: 0, 'x-section': 'ข้อมูลทั่วไป', 'x-order': 12 },

  standards: list('มาตรฐานการเรียนรู้', CODED('มาตรฐาน', 'ส 4.2'),
    { 'x-section': 'มาตรฐานและตัวชี้วัด', 'x-order': 20, 'x-help': 'กรอกหรือเลือกจากรายการหลักสูตรที่นำเข้า — ระบบไม่สร้างรหัสมาตรฐานเอง' }),
  indicators: list('ตัวชี้วัด / ผลการเรียนรู้', CODED('ตัวชี้วัด', 'ส 4.2 ม.4–6/1'), { 'x-section': 'มาตรฐานและตัวชี้วัด', 'x-order': 21 }),
  // the list the teacher imported to pick from (a snapshot inside this plan; ADR-0026 §3 — no registry table yet)
  curriculumList: list('รายการหลักสูตรที่นำเข้า', group('รายการ', {
    kind: choice('ชนิด', ['standard', 'indicator', 'local-competency', 'behavior', 'career', 'local-topic']),
    code: field('รหัส'), text: field('ข้อความ'), source: field('แหล่งที่มา'),
  }), { 'x-hidden': true }),

  essence: rich('สาระสำคัญ', { 'x-section': 'สาระสำคัญและสาระการเรียนรู้', 'x-order': 30 }),
  content: rich('สาระการเรียนรู้', { 'x-section': 'สาระสำคัญและสาระการเรียนรู้', 'x-order': 31 }),

  objectiveK: rich('ด้านความรู้ (K)', { 'x-section': 'จุดประสงค์การเรียนรู้ (KPA)', 'x-order': 40 }),
  objectiveP: rich('ด้านทักษะและกระบวนการ (P)', { 'x-section': 'จุดประสงค์การเรียนรู้ (KPA)', 'x-order': 41 }),
  objectiveA: rich('ด้านคุณลักษณะและเจตคติ (A)', { 'x-section': 'จุดประสงค์การเรียนรู้ (KPA)', 'x-order': 42 }),

  characteristics: multi('คุณลักษณะอันพึงประสงค์', DESIRED_CHARACTERISTICS, { 'x-section': 'คุณลักษณะและสมรรถนะ', 'x-order': 50 }),
  competencies: multi('สมรรถนะสำคัญของผู้เรียน', KEY_COMPETENCIES, { 'x-section': 'คุณลักษณะและสมรรถนะ', 'x-order': 51 }),

  local: group('การบูรณาการหลักสูตรท้องถิ่น', {
    topic: field('หัวข้อท้องถิ่น', { 'x-order': 1 }),
    competenciesOn: { type: 'boolean', title: 'แสดงสมรรถนะท้องถิ่น', 'x-order': 2, default: true },
    behaviorsOn: { type: 'boolean', title: 'แสดงพฤติกรรมบ่งชี้', 'x-order': 3, default: true },
    competencies: list('สมรรถนะท้องถิ่น', group('สมรรถนะ', { code: field('รหัส', { 'x-order': 0 }), name: field('สมรรถนะ', { 'x-order': 1 }), behaviors: multi('พฤติกรรมบ่งชี้', null, { 'x-order': 2, 'x-placeholder': 'พิมพ์แล้วกด Enter' }) }), { 'x-order': 4 }),
    resources: multi('แหล่งเรียนรู้ในชุมชน', null, { 'x-order': 5 }),
    draft: { type: 'boolean', title: 'ระบุว่าเป็นข้อมูลฉบับร่าง (ยังไม่ได้รับรองจากหลักสูตรสถานศึกษา)', 'x-order': 6, default: true },
  }, { 'x-section': 'หลักสูตรท้องถิ่น', 'x-order': 60, 'x-optional': true }),
  career: group('การบูรณาการอาชีพ', {
    name: field('อาชีพที่เชื่อมโยง', { 'x-order': 1 }),
    activity: rich('กิจกรรมบูรณาการอาชีพ', { 'x-order': 2 }),
    draft: { type: 'boolean', title: 'ระบุว่าเป็นข้อมูลฉบับร่าง', 'x-order': 3, default: true },
  }, { 'x-section': 'การบูรณาการอาชีพ', 'x-order': 61, 'x-optional': true }),

  model: choice('รูปแบบการสอน', LESSON_MODELS, { 'x-section': 'กระบวนการจัดการเรียนรู้', 'x-order': 70 }),
  modelName: field('ชื่อรูปแบบที่กำหนดเอง', { 'x-section': 'กระบวนการจัดการเรียนรู้', 'x-order': 70.5 }),
  phases: list('ขั้นการสอน', PHASE_ITEM, { 'x-section': 'กระบวนการจัดการเรียนรู้', 'x-order': 71 }),

  media: multi('สื่อและแหล่งเรียนรู้', null, { 'x-section': 'สื่อและการวัดผล', 'x-order': 80, 'x-placeholder': 'พิมพ์แล้วกด Enter' }),
  assessment: list('การวัดและประเมินผล', group('รายการประเมิน', {
    objective: field('จุดประสงค์', { 'x-order': 1 }),
    method: field('วิธีวัด', { 'x-order': 2 }),
    tool: field('เครื่องมือ', { 'x-order': 3 }),
    criteria: field('เกณฑ์การผ่าน', { 'x-order': 4 }),
  }), { 'x-section': 'สื่อและการวัดผล', 'x-order': 81, 'x-kind': 'table', 'x-columns': ['objective', 'method', 'tool', 'criteria'] }),
  rubric: list('เกณฑ์การให้คะแนน (Rubric)', group('เกณฑ์', {
    criterion: field('ประเด็น', { 'x-order': 1 }),
    level4: field('ดีมาก (4)', { 'x-order': 2 }),
    level3: field('ดี (3)', { 'x-order': 3 }),
    level2: field('พอใช้ (2)', { 'x-order': 4 }),
    level1: field('ปรับปรุง (1)', { 'x-order': 5 }),
  }), { 'x-section': 'สื่อและการวัดผล', 'x-order': 82, 'x-kind': 'table', 'x-columns': ['criterion', 'level4', 'level3', 'level2', 'level1'], 'x-optional': true }),
  instruments: list('แบบประเมิน', INSTRUMENT_ITEM, { 'x-section': 'สื่อและการวัดผล', 'x-order': 83, 'x-hidden': true }),
  students: list('รายชื่อนักเรียน', STUDENT_ITEM, { 'x-section': 'สื่อและการวัดผล', 'x-order': 84, 'x-hidden': true }),
  studentsFrom: field('ห้องเรียนของรายชื่อ', { 'x-hidden': true }),

  reflection: rich('บันทึกหลังการสอน', { 'x-section': 'บันทึกหลังสอนและเอกสารแนบ', 'x-order': 90, 'x-optional': true }),
  attachments: list('เอกสารแนบ', group('เอกสาร', { name: field('ชื่อเอกสาร', { 'x-order': 1 }), image: { type: 'object', title: 'ไฟล์ภาพ', 'x-kind': 'image', 'x-order': 2 } }), { 'x-section': 'บันทึกหลังสอนและเอกสารแนบ', 'x-order': 91 }),
  sheets: list('ใบงาน ใบความรู้ และเอกสารในชุด', SHEET_ITEM, { 'x-section': 'บันทึกหลังสอนและเอกสารแนบ', 'x-order': 92, 'x-hidden': true }),
  pageFormat: PAGE_FORMAT_SCHEMA,
}, { required: ['topic', 'teacher'], 'x-layout': 'lesson-plan' })

export const LESSON_TEMPLATE: BuiltInTemplate = {
  key: 'lesson_plan', name: 'แผนการจัดการเรียนรู้', categoryKey: 'lesson_plan',
  description: 'แผนฯ สำเร็จรูปตามรูปแบบโรงเรียน: มาตรฐาน ตัวชี้วัด KPA คุณลักษณะ สมรรถนะ หลักสูตรท้องถิ่น อาชีพ ขั้นการสอนตามรูปแบบ การวัดผล แบบประเมิน ใบงาน ใบความรู้ — ส่งออกเป็นชุดเดียว',
  schema: LESSON_SCHEMA,
  repeatableBlocks: [
    { key: 'standards', path: 'standards', label: 'มาตรฐาน' },
    { key: 'indicators', path: 'indicators', label: 'ตัวชี้วัด' },
    { key: 'localCompetencies', path: 'local.competencies', label: 'สมรรถนะท้องถิ่น' },
    { key: 'phases', path: 'phases', label: 'ขั้นการสอน' },
    { key: 'steps', path: 'phases[].steps', label: 'กิจกรรม' },
    { key: 'assessment', path: 'assessment', label: 'รายการประเมิน' },
    { key: 'rubric', path: 'rubric', label: 'เกณฑ์' },
    { key: 'instruments', path: 'instruments', label: 'แบบประเมิน' },
    { key: 'criteria', path: 'instruments[].criteria', label: 'ประเด็นการประเมิน' },
    { key: 'students', path: 'students', label: 'นักเรียน' },
    { key: 'attachments', path: 'attachments', label: 'เอกสารแนบ' },
    { key: 'sheets', path: 'sheets', label: 'เอกสารในชุด' },
    { key: 'questions', path: 'sheets[].questions', label: 'คำถาม' },
  ],
  formatters: { academicYear: 'buddhist-year', teachDate: 'date-long' },
  sample: {
    planNo: '1', academicYear: 2569, model: LEARNING_MODELS[0],
    characteristics: [], competencies: [], standards: [], indicators: [], media: [], assessment: [], rubric: [], attachments: [],
    instruments: [], students: [], sheets: [], curriculumList: [],
    local: null, career: null, reflection: null,
    phases: [
      { name: 'ขั้นนำเข้าสู่บทเรียน', numbered: false, steps: [] },
      { name: 'กำหนดประเด็นปัญหา', numbered: true, steps: [] },
      { name: 'ขั้นสรุป', numbered: false, steps: [] },
    ],
  },
}
