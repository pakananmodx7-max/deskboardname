import type { DocumentCategory, FieldSchema, JsonObject, RepeatableBlock } from '../core/index.ts'
import { EXAM_TEMPLATE } from './exam-template.ts'
import { LESSON_TEMPLATE } from './lesson-template.ts'
import { PAGE_FORMAT_SCHEMA } from '../editor/page-format.ts'
import {
  CIVIL_GRADES, DESIRED_CHARACTERISTICS, KEY_COMPETENCIES, LEARNING_MODELS, date, dutyItem, field, group, list, personItem, rich, signerGroup, year,
} from './shared.ts'

/**
 * Built-in templates of the Document Studio — one per document type the
 * school asked for. Each is only DATA (schema + blocks + formatters +
 * numbering); the engine, the Dynamic Form, the preview, the numbering and
 * the Data Source Registry are shared. A new type is added the same way,
 * and a template imported from a real file replaces the `native` schema
 * with the file's own anchors without touching anything here.
 */

export interface BuiltInTemplate {
  key: string
  name: string
  description: string
  categoryKey: string
  /** form layout: the editor shows these sections as steps */
  schema: FieldSchema
  repeatableBlocks: RepeatableBlock[]
  formatters: Record<string, string>
  /** a starting document (invented sample content, never real people) */
  sample: JsonObject
}

// ── 1. คำสั่งแต่งตั้งคณะกรรมการ ────────────────────────────────────────

const ORDER_SCHEMA: FieldSchema = group('คำสั่ง', {
  orderNumber: field('เลขที่คำสั่ง', { 'x-section': 'หัวเรื่อง', 'x-order': 1, 'x-placeholder': '123/2569' }),
  academicYear: year('ปีการศึกษา', { 'x-section': 'หัวเรื่อง', 'x-order': 2 }),
  subject: field('เรื่อง', { 'x-section': 'หัวเรื่อง', 'x-order': 3, maxLength: 300, 'x-help': 'เช่น แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ' }),
  issueDate: date('สั่ง ณ วันที่', { 'x-section': 'หัวเรื่อง', 'x-order': 4 }),
  rationale: rich('หลักการและเหตุผล', {
    'x-section': 'หลักการและเหตุผล', 'x-order': 8, 'x-reuse': true,
    'x-help': 'ที่มาและความจำเป็นของเรื่องนี้ — กรอกเอง หรือเลือกจากเอกสารเดิมของท่าน · เว้นว่างได้: คำสั่งจะขึ้นต้นด้วยชื่อกิจกรรม วันที่ และสถานที่ด้านล่าง',
  }),
  legalBasis: rich('ฐานอำนาจหรือข้อกฎหมาย (ถ้ามี)', {
    'x-section': 'หลักการและเหตุผล', 'x-order': 9, 'x-reuse': true,
    'x-help': 'เช่น "อาศัยอำนาจตามความในมาตรา … แห่ง…" — ระบุเฉพาะข้อกฎหมายที่มีอยู่จริงพร้อมเลขมาตราหรือชื่อระเบียบ ระบบไม่เติมและไม่แต่งข้อกฎหมายให้ · เว้นว่างได้',
  }),
  activity: group('กิจกรรม', {
    name: field('ชื่อกิจกรรม', { 'x-order': 1 }),
    purpose: rich('วัตถุประสงค์', { 'x-order': 2, 'x-reuse': true, 'x-help': 'ขึ้นต้นบรรทัดด้วย "- " เพื่อทำเป็นข้อ' }),
    startDate: date('วันที่เริ่ม', { 'x-order': 3 }),
    endDate: date('วันที่สิ้นสุด', { 'x-order': 4 }),
    place: field('สถานที่', { 'x-order': 5 }),
  }, { 'x-section': 'กิจกรรม วัตถุประสงค์ วันและสถานที่', 'x-order': 10 }),
  groups: list('คณะกรรมการ / ฝ่ายงาน', group('ฝ่าย', {
    name: field('ชื่อฝ่าย', { 'x-order': 1, 'x-placeholder': 'คณะกรรมการอำนวยการ' }),
    members: list('ผู้ได้รับแต่งตั้ง', personItem('บุคลากร'), { 'x-order': 2 }),
    duties: list('หน้าที่ของฝ่าย', dutyItem, { 'x-order': 3 }),
    subs: list('ฝ่ายย่อย', group('ฝ่ายย่อย', {
      name: field('ชื่อฝ่ายย่อย', { 'x-order': 1 }),
      members: list('ผู้ได้รับแต่งตั้ง', personItem('บุคลากร'), { 'x-order': 2 }),
      duties: list('หน้าที่ของฝ่ายย่อย', dutyItem, { 'x-order': 3 }),
    }), { 'x-order': 4, 'x-help': 'ใช้เมื่อฝ่ายนี้แบ่งเป็นงานย่อย เช่น 2.1, 2.2' }),
  }), {
    'x-section': 'คณะกรรมการ', 'x-order': 20,
    // a new order opens with the committee every order has, ready for names — the user renames or removes it freely
    default: [{ name: 'คณะกรรมการอำนวยการ', members: [], duties: [], subs: [] }],
  }),
  showPositions: { type: 'boolean', title: 'แสดงคอลัมน์ตำแหน่งในรายชื่อ', 'x-section': 'คณะกรรมการ', 'x-order': 21, default: true },
  showStanding: { type: 'boolean', title: 'แสดง คศ. / วิทยฐานะ ในรายชื่อ', 'x-section': 'คณะกรรมการ', 'x-order': 22, default: true },
  closing: rich('ข้อความปิดท้าย', { 'x-section': 'ท้ายคำสั่ง', 'x-order': 30, default: 'ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่ที่ได้รับมอบหมายอย่างเต็มความสามารถ เพื่อให้เกิดผลดีแก่ทางราชการสืบไป' }),
  signer: signerGroup('ผู้ลงนาม', 'signers', { 'x-section': 'ท้ายคำสั่ง', 'x-order': 31 }),
  pageFormat: PAGE_FORMAT_SCHEMA,
}, { required: ['orderNumber', 'subject', 'issueDate', 'groups'], 'x-layout': 'official-order' })

const ORDER: BuiltInTemplate = {
  key: 'order', name: 'คำสั่งแต่งตั้งคณะกรรมการ', categoryKey: 'official_order',
  description: 'ฝ่ายหลัก ฝ่ายย่อย รายชื่อบุคลากร ตำแหน่ง คศ. บทบาท หน้าที่ วันที่ และวัตถุประสงค์',
  schema: ORDER_SCHEMA,
  repeatableBlocks: [
    { key: 'groups', path: 'groups', label: 'ฝ่าย' },
    { key: 'members', path: 'groups[].members', label: 'รายชื่อ' },
    { key: 'duties', path: 'groups[].duties', label: 'หน้าที่' },
    { key: 'subs', path: 'groups[].subs', label: 'ฝ่ายย่อย' },
    { key: 'subMembers', path: 'groups[].subs[].members', label: 'รายชื่อฝ่ายย่อย' },
    { key: 'subDuties', path: 'groups[].subs[].duties', label: 'หน้าที่ฝ่ายย่อย' },
  ],
  formatters: { orderNumber: 'document-number', academicYear: 'buddhist-year', issueDate: 'date-official', 'activity.startDate': 'date-long', 'activity.endDate': 'date-long' },
  sample: {
    orderNumber: '1/2569', academicYear: 2569, subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมตัวอย่าง', issueDate: new Date().toISOString().slice(0, 10),
    activity: { name: 'กิจกรรมตัวอย่าง', purpose: '- เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย', place: 'หอประชุมโรงเรียน' },
    groups: [{ name: 'คณะกรรมการอำนวยการ', members: [], duties: [{ text: 'อำนวยการ กำกับ ดูแล และให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ' }], subs: [] }],
    closing: String(ORDER_SCHEMA.properties!.closing.default ?? ''),
    showPositions: true, showStanding: true,
    signer: { name: '', position: '' },
  },
}

// ── 2. แบบทดสอบและข้อสอบ ─────────────────────────────────────────────

// the exam template lives in exam-template.ts (Phase 5B)


// ── 3. แผนการจัดการเรียนรู้: templates/lesson-template.ts (ADR-0017, Phase 5C) ──

// ── 4. บันทึกข้อความ ─────────────────────────────────────────────────

const MEMO_SCHEMA: FieldSchema = group('บันทึกข้อความ', {
  department: field('ส่วนราชการ', { 'x-section': 'หัวบันทึก', 'x-order': 1, 'x-source': { key: 'school', select: 'name' } }),
  memoNumber: field('ที่', { 'x-section': 'หัวบันทึก', 'x-order': 2, 'x-placeholder': 'ศธ ..../....' }),
  date: date('วันที่', { 'x-section': 'หัวบันทึก', 'x-order': 3 }),
  subject: field('เรื่อง', { 'x-section': 'หัวบันทึก', 'x-order': 4, maxLength: 300 }),
  to: field('เรียน', { 'x-section': 'หัวบันทึก', 'x-order': 5, 'x-placeholder': 'ผู้อำนวยการโรงเรียน' }),
  body: rich('เนื้อความ', { 'x-section': 'เนื้อความ', 'x-order': 10 }),
  items: list('รายการแนบท้าย', group('รายการ', { text: field('รายการ', { 'x-order': 1 }) }), { 'x-section': 'เนื้อความ', 'x-order': 11, 'x-optional': true }),
  closing: field('ข้อความปิดท้าย', { 'x-section': 'ผู้เสนอและสายการลงนาม', 'x-order': 20, default: 'จึงเรียนมาเพื่อโปรดทราบและพิจารณา' }),
  author: signerGroup('ผู้เสนอ', 'staff', { 'x-section': 'ผู้เสนอและสายการลงนาม', 'x-order': 21 }),
  approvals: list('สายการลงนาม', group('ผู้ลงนาม', {
    label: field('หัวข้อ', { 'x-order': 20, 'x-placeholder': 'เพื่อเสนอหัวหน้ากลุ่มสาระฯ' }),
    ...signerGroup('ผู้ลงนาม', 'staff').properties,
    note: field('ข้อเสนอ / ความเห็น', { 'x-kind': 'long-text', 'x-order': 21 }),
  }), { 'x-section': 'ผู้เสนอและสายการลงนาม', 'x-order': 22, 'x-help': 'ลำดับการลงนามจากล่างขึ้นบน เช่น หัวหน้ากลุ่มสาระฯ → ฝ่ายวิชาการ → รอง ผอ. → ผอ.' }),
  pageFormat: PAGE_FORMAT_SCHEMA,
}, { required: ['subject', 'to', 'body'], 'x-layout': 'memo' })

const MEMO: BuiltInTemplate = {
  key: 'memo', name: 'บันทึกข้อความ', categoryKey: 'memo',
  description: 'ส่วนราชการ เรื่อง เรียน เนื้อความ รายการแนบท้าย และสายการลงนามหลายชั้น',
  schema: MEMO_SCHEMA,
  repeatableBlocks: [
    { key: 'items', path: 'items', label: 'รายการ' },
    { key: 'approvals', path: 'approvals', label: 'ผู้ลงนาม' },
  ],
  formatters: { date: 'date-official' },
  sample: {
    date: new Date().toISOString().slice(0, 10), subject: '', to: 'ผู้อำนวยการโรงเรียน', body: '',
    closing: String(MEMO_SCHEMA.properties!.closing.default ?? ''), author: { name: '', position: '' }, approvals: [], items: [],
  },
}

// ── 5. หนังสือราชการ (หนังสือภายนอก) ─────────────────────────────────

const TEXT_ITEM = (title: string) => group(title, { text: field(title, { 'x-order': 1 }) }, { required: ['text'] })

const LETTER_SCHEMA: FieldSchema = group('หนังสือราชการ', {
  letterNumber: field('ที่', { 'x-section': 'หัวหนังสือ', 'x-order': 1, 'x-placeholder': 'ศธ ๐๔๓๑๑.๔๙/๑๒๓' }),
  date: date('วันที่', { 'x-section': 'หัวหนังสือ', 'x-order': 2 }),
  subject: field('เรื่อง', { 'x-section': 'หัวหนังสือ', 'x-order': 3, maxLength: 300 }),
  to: field('เรียน', { 'x-section': 'หัวหนังสือ', 'x-order': 4, 'x-placeholder': 'ผู้อำนวยการสำนักงานเขตพื้นที่การศึกษา…' }),
  references: list('อ้างถึง', TEXT_ITEM('หนังสือที่อ้างถึง'), { 'x-section': 'หัวหนังสือ', 'x-order': 5, 'x-optional': true }),
  enclosures: list('สิ่งที่ส่งมาด้วย', TEXT_ITEM('รายการ'), { 'x-section': 'หัวหนังสือ', 'x-order': 6, 'x-optional': true }),
  body: rich('เนื้อความ', { 'x-section': 'เนื้อความ', 'x-order': 10 }),
  purpose: rich('ข้อความลงท้ายเนื้อความ', { 'x-section': 'เนื้อความ', 'x-order': 11, default: 'จึงเรียนมาเพื่อโปรดพิจารณา' }),
  complimentary: field('คำลงท้าย', { 'x-section': 'ลงนาม', 'x-order': 20, default: 'ขอแสดงความนับถือ' }),
  signer: signerGroup('ผู้ลงนาม', 'signers', { 'x-section': 'ลงนาม', 'x-order': 21 }),
  contact: group('ส่วนราชการเจ้าของเรื่อง', {
    unit: field('หน่วยงาน / ฝ่าย', { 'x-order': 1, 'x-placeholder': 'ฝ่ายบริหารวิชาการ' }),
    phone: field('โทรศัพท์', { 'x-order': 2 }),
    email: field('ไปรษณีย์อิเล็กทรอนิกส์', { 'x-order': 3 }),
  }, { 'x-section': 'ลงนาม', 'x-order': 22, 'x-help': 'เว้นว่างได้ — ระบบใช้ชื่อโรงเรียนและเบอร์โทรจากข้อมูลโรงเรียน' }),
  pageFormat: PAGE_FORMAT_SCHEMA,
}, { required: ['subject', 'to', 'body'], 'x-layout': 'official-letter' })

const LETTER: BuiltInTemplate = {
  key: 'letter', name: 'หนังสือราชการ', categoryKey: 'official_letter',
  description: 'หนังสือภายนอก: ที่ วันที่ เรื่อง เรียน อ้างถึง สิ่งที่ส่งมาด้วย เนื้อความ คำลงท้าย และส่วนลงนาม',
  schema: LETTER_SCHEMA,
  repeatableBlocks: [
    { key: 'references', path: 'references', label: 'อ้างถึง' },
    { key: 'enclosures', path: 'enclosures', label: 'สิ่งที่ส่งมาด้วย' },
  ],
  formatters: { date: 'date-long' },
  sample: {
    date: new Date().toISOString().slice(0, 10), subject: '', to: '', body: '', references: null, enclosures: null,
    purpose: String(LETTER_SCHEMA.properties!.purpose.default ?? ''), complimentary: String(LETTER_SCHEMA.properties!.complimentary.default ?? ''),
    signer: { name: '', position: '' }, contact: { unit: '', phone: '', email: '' },
  },
}

export const BUILT_IN_TEMPLATES: BuiltInTemplate[] = [ORDER, MEMO, LETTER, EXAM_TEMPLATE, LESSON_TEMPLATE]

export function builtInTemplate(key: string): BuiltInTemplate | undefined {
  return BUILT_IN_TEMPLATES.find((t) => t.key === key)
}

/** categories the built-in templates need (a subset of the 0034 seed) */
export const BUILT_IN_CATEGORY_KEYS: DocumentCategory['key'][] = BUILT_IN_TEMPLATES.map((t) => t.categoryKey)

export { CIVIL_GRADES, DESIRED_CHARACTERISTICS, KEY_COMPETENCIES, LEARNING_MODELS }
