import type { FieldSchema } from '../core/index.ts'

/**
 * Pieces shared by the built-in templates. They are DATA, not code paths:
 * a new document type is a new schema + blocks + formatters, and the engine,
 * the form, the preview and the numbering stay the same.
 */

export const COMMITTEE_ROLES = ['ประธานกรรมการ', 'รองประธานกรรมการ', 'กรรมการ', 'กรรมการและเลขานุการ', 'กรรมการและผู้ช่วยเลขานุการ', 'ที่ปรึกษา']
export const CIVIL_GRADES = ['ครูผู้ช่วย', 'ครู คศ.1', 'ครู คศ.2', 'ครู คศ.3', 'ครู คศ.4', 'ครู คศ.5']
export const DESIRED_CHARACTERISTICS = ['รักชาติ ศาสน์ กษัตริย์', 'ซื่อสัตย์สุจริต', 'มีวินัย', 'ใฝ่เรียนรู้', 'อยู่อย่างพอเพียง', 'มุ่งมั่นในการทำงาน', 'รักความเป็นไทย', 'มีจิตสาธารณะ']
export const KEY_COMPETENCIES = ['ความสามารถในการสื่อสาร', 'ความสามารถในการคิด', 'ความสามารถในการแก้ปัญหา', 'ความสามารถในการใช้ทักษะชีวิต', 'ความสามารถในการใช้เทคโนโลยี']
export const LEARNING_MODELS = [
  'การเรียนรู้โดยใช้ปัญหาเป็นฐาน (PBL)',
  'การเรียนรู้โดยใช้โครงงานเป็นฐาน (Project-Based)',
  'การสืบเสาะหาความรู้ 5E',
  'Active Learning',
  'การเรียนรู้โดยใช้เกมเป็นฐาน (Game-Based)',
  'การเรียนรู้แบบร่วมมือ (Cooperative Learning)',
  'รูปแบบที่ครูกำหนดเอง',
]

/** Default phase names per learning model — a starting point the teacher edits. */
export const MODEL_PHASES: Record<string, string[]> = {
  'การเรียนรู้โดยใช้ปัญหาเป็นฐาน (PBL)': ['ขั้นนำเข้าสู่บทเรียน', 'ขั้นกำหนดประเด็นปัญหา', 'ขั้นทำความเข้าใจปัญหา', 'ขั้นดำเนินการศึกษาค้นคว้า', 'ขั้นสังเคราะห์ความรู้', 'ขั้นนำเสนอและประเมินผลงาน', 'ขั้นสรุป'],
  'การเรียนรู้โดยใช้โครงงานเป็นฐาน (Project-Based)': ['ขั้นนำเสนอสถานการณ์', 'ขั้นวางแผนโครงงาน', 'ขั้นลงมือปฏิบัติ', 'ขั้นนำเสนอผลงาน', 'ขั้นประเมินและสะท้อนผล'],
  'การสืบเสาะหาความรู้ 5E': ['ขั้นสร้างความสนใจ (Engage)', 'ขั้นสำรวจและค้นหา (Explore)', 'ขั้นอธิบายและลงข้อสรุป (Explain)', 'ขั้นขยายความรู้ (Elaborate)', 'ขั้นประเมิน (Evaluate)'],
  'Active Learning': ['ขั้นนำ', 'ขั้นกิจกรรม', 'ขั้นแลกเปลี่ยนเรียนรู้', 'ขั้นสรุป'],
  'การเรียนรู้โดยใช้เกมเป็นฐาน (Game-Based)': ['ขั้นนำเข้าสู่เกม', 'ขั้นเล่นเกม', 'ขั้นถอดบทเรียน', 'ขั้นสรุป'],
  'การเรียนรู้แบบร่วมมือ (Cooperative Learning)': ['ขั้นนำ', 'ขั้นแบ่งกลุ่มและมอบหมายงาน', 'ขั้นทำงานกลุ่ม', 'ขั้นนำเสนอ', 'ขั้นสรุปและประเมิน'],
  'รูปแบบที่ครูกำหนดเอง': ['ขั้นนำ', 'ขั้นสอน', 'ขั้นสรุป'],
}

export const field = (title: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'string', title, ...extra })
export const date = (title: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'string', format: 'date', title, ...extra })
export const year = (title: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'integer', title, minimum: 2400, maximum: 2700, 'x-kind': 'year', ...extra })
export const rich = (title: string, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'string', title, 'x-kind': 'rich-text', maxLength: 8000, ...extra })
export const choice = (title: string, options: string[], extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'string', title, enum: options, ...extra })
export const multi = (title: string, options: string[] | null, extra: Partial<FieldSchema> = {}): FieldSchema => ({
  type: 'array', title, items: options ? { type: 'string', enum: options } : { type: 'string' }, 'x-kind': 'multi-select', ...extra,
})
export const list = (title: string, items: FieldSchema, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'array', title, items, ...extra })
export const group = (title: string, properties: Record<string, FieldSchema>, extra: Partial<FieldSchema> = {}): FieldSchema => ({ type: 'object', title, properties, ...extra })

/**
 * Fields the Staff Directory fills in when a person is picked (ADR-0020 §4).
 * They are a SNAPSHOT inside the document: editing them changes this
 * document only, never the directory, and a final document keeps what it
 * was issued with. Nothing here is typed by hand unless the directory has
 * no value for it, or the person is not in the directory at all.
 */
const bound = (title: string, order: number, extra: Partial<FieldSchema> = {}): FieldSchema => field(title, { 'x-order': order, 'x-bound': true, ...extra })
const hidden = (title: string): FieldSchema => field(title, { 'x-hidden': true })

export const personFields = (sourceKey: 'staff' | 'signers' = 'staff'): Record<string, FieldSchema> => ({
  name: field('ชื่อ-นามสกุล', { 'x-kind': 'person', 'x-order': 1, 'x-source': { key: sourceKey, select: 'name' } }),
  position: bound('ตำแหน่ง', 2, { 'x-placeholder': 'ครู' }),
  grade: bound('ระดับ คศ.', 3, { 'x-placeholder': 'คศ.2' }),
  standing: bound('วิทยฐานะ', 4, { 'x-placeholder': 'ชำนาญการพิเศษ' }),
  unit: bound('ฝ่ายงาน', 5),
  learningArea: bound('กลุ่มสาระการเรียนรู้', 6),
  prefix: hidden('คำนำหน้า'),
  firstName: hidden('ชื่อ'),
  lastName: hidden('นามสกุล'),
  staffId: hidden('รหัสในทะเบียนบุคลากร'),
  personSource: hidden('ที่มาของข้อมูล'),
  asOf: hidden('ข้อมูล ณ วันที่'),
})

/** A person in a committee: the directory fills everything except the role, which the user decides. */
export const personItem = (title: string): FieldSchema =>
  group(title, { ...personFields('staff'), role: choice('บทบาทในคณะกรรมการ', COMMITTEE_ROLES, { 'x-order': 10 }) }, { required: ['name'] })

/** A person who signs: name and the title under the signature come from the directory. */
export const signerGroup = (title: string, sourceKey: 'staff' | 'signers', extra: Partial<FieldSchema> = {}): FieldSchema => {
  const { name, position, staffId, personSource, asOf, prefix, firstName, lastName } = personFields(sourceKey)
  return group(title, { name, position: { ...position, title: 'ตำแหน่ง (ใต้ลายมือชื่อ)', 'x-placeholder': undefined }, prefix, firstName, lastName, staffId, personSource, asOf }, extra)
}

export const dutyItem = group('หน้าที่', { text: field('หน้าที่', { 'x-kind': 'long-text', 'x-order': 1 }) }, { required: ['text'] })
