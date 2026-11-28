import type { DocumentCategory, DocumentTemplate, FieldSchema, JsonObject, TemplateVersion } from '../core/index.ts'

/**
 * Demo/Preview data only — invented content, no real school records.
 * Five templates of different shapes prove the core is not tied to one
 * document type: an official order (nested committee), a memo (flat), an
 * exam (sections → questions → choices), a worksheet and a lesson plan.
 * All are `native` templates: fidelity rendering from original files is
 * Phase 3.
 */

export const DEMO_USER_ID = 'demo-teacher'
const T0 = '2026-11-01T08:00:00.000Z'

export const DEMO_CATEGORIES: DocumentCategory[] = [
  { key: 'official_order', name: 'คำสั่งราชการ', description: 'คำสั่งแต่งตั้ง มอบหมายงาน', sortOrder: 10 },
  { key: 'memo', name: 'บันทึกข้อความ', description: 'บันทึกข้อความภายในหน่วยงาน', sortOrder: 20 },
  { key: 'official_letter', name: 'หนังสือราชการ', description: 'หนังสือภายนอก/ภายใน หนังสือประทับตรา', sortOrder: 30 },
  { key: 'exam', name: 'แบบฟอร์มข้อสอบ', description: 'ข้อสอบ แบบทดสอบ', sortOrder: 40 },
  { key: 'answer_sheet', name: 'กระดาษคำตอบ', description: 'กระดาษคำตอบตามจำนวนข้อ', sortOrder: 50 },
  { key: 'worksheet', name: 'ใบงาน', description: 'ใบงาน ใบกิจกรรม', sortOrder: 60 },
  { key: 'lesson_plan', name: 'แผนการจัดการเรียนรู้', description: 'แผนการสอน หน่วยการเรียนรู้', sortOrder: 70 },
  { key: 'assessment', name: 'แบบประเมิน', description: 'แบบประเมิน แบบสังเกต', sortOrder: 80 },
  { key: 'report', name: 'รายงาน', description: 'รายงานผลการดำเนินงาน/กิจกรรม', sortOrder: 90 },
  { key: 'other', name: 'อื่น ๆ', description: 'แบบฟอร์มประเภทอื่น', sortOrder: 1000 },
]

const person: FieldSchema = {
  type: 'object',
  title: 'บุคลากร',
  properties: {
    name: { type: 'string', title: 'ชื่อ-นามสกุล', 'x-kind': 'person', 'x-order': 1 },
    position: { type: 'string', title: 'ตำแหน่ง', 'x-order': 2 },
    role: { type: 'string', title: 'หน้าที่', enum: ['ประธาน', 'รองประธาน', 'กรรมการ', 'กรรมการและเลขานุการ'], 'x-order': 3 },
  },
  required: ['name'],
}

const ORDER_SCHEMA: FieldSchema = {
  type: 'object',
  required: ['orderNumber', 'subject', 'issueDate', 'activity', 'groups'],
  properties: {
    orderNumber: { type: 'string', title: 'เลขที่คำสั่ง', 'x-placeholder': '123/2569', 'x-order': 1 },
    subject: { type: 'string', title: 'เรื่อง', maxLength: 300, 'x-order': 2 },
    activity: {
      type: 'object',
      title: 'กิจกรรม',
      'x-order': 3,
      required: ['name'],
      properties: {
        name: { type: 'string', title: 'ชื่อกิจกรรม', 'x-order': 1 },
        purpose: { type: 'string', title: 'วัตถุประสงค์', 'x-kind': 'long-text', 'x-order': 2 },
        startDate: { type: 'string', format: 'date', title: 'วันที่เริ่ม', 'x-order': 3 },
        endDate: { type: 'string', format: 'date', title: 'วันที่สิ้นสุด', 'x-order': 4 },
      },
    },
    groups: {
      type: 'array',
      title: 'คณะกรรมการ / ฝ่ายงาน',
      'x-order': 4,
      items: {
        type: 'object',
        title: 'ฝ่าย',
        required: ['name'],
        properties: {
          name: { type: 'string', title: 'ชื่อฝ่าย', 'x-order': 1 },
          duties: { type: 'string', title: 'หน้าที่ของฝ่าย', 'x-kind': 'long-text', 'x-order': 2 },
          members: { type: 'array', title: 'ผู้ได้รับแต่งตั้ง', items: person, 'x-order': 3 },
        },
      },
    },
    issueDate: { type: 'string', format: 'date', title: 'สั่ง ณ วันที่', 'x-order': 5 },
    signer: { type: 'object', title: 'ผู้ลงนาม', 'x-order': 6, properties: { name: { type: 'string', title: 'ชื่อ' }, position: { type: 'string', title: 'ตำแหน่ง' } } },
  },
}

const MEMO_SCHEMA: FieldSchema = {
  type: 'object',
  required: ['department', 'subject', 'date', 'to', 'body'],
  properties: {
    department: { type: 'string', title: 'ส่วนราชการ', 'x-order': 1 },
    documentNumber: { type: 'string', title: 'ที่', 'x-order': 2 },
    date: { type: 'string', format: 'date', title: 'วันที่', 'x-order': 3 },
    subject: { type: 'string', title: 'เรื่อง', 'x-order': 4 },
    to: { type: 'string', title: 'เรียน', 'x-order': 5 },
    body: { type: 'string', title: 'ข้อความ', 'x-kind': 'long-text', maxLength: 10000, 'x-order': 6 },
    signer: { type: 'object', title: 'ผู้ลงนาม', 'x-order': 7, properties: { name: { type: 'string', title: 'ชื่อ' }, position: { type: 'string', title: 'ตำแหน่ง' } } },
  },
}

const EXAM_SCHEMA: FieldSchema = {
  type: 'object',
  required: ['subject', 'academicYear', 'sections'],
  properties: {
    subject: { type: 'string', title: 'รายวิชา', 'x-order': 1 },
    classroom: { type: 'string', title: 'ชั้น/ห้อง', 'x-order': 2 },
    semester: { type: 'string', title: 'ภาคเรียน', enum: ['1', '2'], 'x-order': 3 },
    academicYear: { type: 'integer', title: 'ปีการศึกษา', 'x-kind': 'year', minimum: 2500, maximum: 2700, 'x-order': 4 },
    examDate: { type: 'string', format: 'date', title: 'วันที่สอบ', 'x-order': 5 },
    durationMinutes: { type: 'integer', title: 'เวลา (นาที)', minimum: 1, maximum: 600, 'x-order': 6 },
    sections: {
      type: 'array',
      title: 'ตอน',
      'x-order': 7,
      items: {
        type: 'object',
        title: 'ตอน',
        required: ['title'],
        properties: {
          title: { type: 'string', title: 'ชื่อตอน', 'x-order': 1 },
          instructions: { type: 'string', title: 'คำชี้แจง', 'x-kind': 'long-text', 'x-order': 2 },
          questions: {
            type: 'array',
            title: 'ข้อสอบ',
            'x-order': 3,
            items: {
              type: 'object',
              title: 'ข้อ',
              required: ['text'],
              properties: {
                text: { type: 'string', title: 'คำถาม', 'x-kind': 'long-text', 'x-order': 1 },
                choices: { type: 'array', title: 'ตัวเลือก', items: { type: 'string', title: 'ตัวเลือก' }, maxItems: 6, 'x-order': 2 },
                score: { type: 'number', title: 'คะแนน', minimum: 0, 'x-order': 3 },
              },
            },
          },
        },
      },
    },
  },
}

const WORKSHEET_SCHEMA: FieldSchema = {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string', title: 'ชื่อใบงาน', 'x-order': 1 },
    subject: { type: 'string', title: 'รายวิชา', 'x-order': 2 },
    objective: { type: 'string', title: 'จุดประสงค์', 'x-kind': 'long-text', 'x-order': 3 },
    tasks: { type: 'array', title: 'กิจกรรม', 'x-order': 4, items: { type: 'object', title: 'กิจกรรม', properties: { instruction: { type: 'string', title: 'คำสั่ง', 'x-kind': 'long-text' } } } },
  },
}

const LESSON_SCHEMA: FieldSchema = {
  type: 'object',
  required: ['unit', 'topic'],
  properties: {
    subject: { type: 'string', title: 'รายวิชา', 'x-order': 1 },
    academicYear: { type: 'integer', title: 'ปีการศึกษา', 'x-kind': 'year', 'x-order': 2 },
    unit: { type: 'string', title: 'หน่วยการเรียนรู้', 'x-order': 3 },
    topic: { type: 'string', title: 'เรื่อง', 'x-order': 4 },
    hours: { type: 'integer', title: 'เวลา (ชั่วโมง)', minimum: 1, 'x-order': 5 },
    objectives: { type: 'array', title: 'จุดประสงค์การเรียนรู้', items: { type: 'string', title: 'จุดประสงค์' }, 'x-order': 6 },
    activities: { type: 'string', title: 'กิจกรรมการเรียนรู้', 'x-kind': 'long-text', 'x-order': 7 },
    assessment: { type: 'string', title: 'การวัดและประเมินผล', 'x-kind': 'long-text', 'x-order': 8 },
  },
}

interface DemoTemplateSeed {
  template: DocumentTemplate
  version: TemplateVersion
}

function seed(id: string, categoryKey: string, name: string, description: string, schema: FieldSchema, extra: Partial<TemplateVersion> = {}): DemoTemplateSeed {
  return {
    template: { id, ownerId: 'demo-admin', categoryKey, name, description, visibility: 'system', isArchived: false, createdAt: T0, updatedAt: T0 },
    version: {
      id: `${id}-v1`,
      templateId: id,
      version: 1,
      status: 'verified',
      renderStrategy: 'native',
      sourceFileId: null,
      instrumentedFileId: null,
      fieldSchema: schema,
      repeatableBlocks: [],
      formatters: {},
      dataBindings: {},
      manifestVersion: 1,
      notes: 'แบบฟอร์มตัวอย่างสำหรับ Preview (ข้อมูลจำลอง)',
      mappings: [],
      verifiedAt: T0,
      createdAt: T0,
      ...extra,
    },
  }
}

export const DEMO_TEMPLATES: DemoTemplateSeed[] = [
  seed('tpl-order', 'official_order', 'คำสั่งแต่งตั้งคณะกรรมการดำเนินงาน', 'คำสั่งโรงเรียน แต่งตั้งคณะกรรมการตามฝ่ายงาน', ORDER_SCHEMA, {
    repeatableBlocks: [
      { key: 'groups', path: 'groups', label: 'ฝ่าย' },
      { key: 'members', path: 'groups[].members', label: 'ผู้ได้รับแต่งตั้ง' },
    ],
    formatters: { issueDate: 'date-official', 'activity.startDate': 'date-long', 'activity.endDate': 'date-long', orderNumber: 'document-number' },
  }),
  seed('tpl-memo', 'memo', 'บันทึกข้อความ', 'บันทึกข้อความภายในโรงเรียน', MEMO_SCHEMA, { formatters: { date: 'date-official' } }),
  seed('tpl-exam', 'exam', 'แบบทดสอบปรนัย-อัตนัย', 'ข้อสอบแบ่งตอน มีตัวเลือกและคะแนนรายข้อ', EXAM_SCHEMA, {
    repeatableBlocks: [
      { key: 'sections', path: 'sections', label: 'ตอน' },
      { key: 'questions', path: 'sections[].questions', label: 'ข้อสอบ' },
    ],
    formatters: { academicYear: 'buddhist-year', examDate: 'date-long' },
    dataBindings: { academicYear: { source: 'semester', select: 'academicYear' }, subject: { source: 'subjects', select: 'name' } },
  }),
  seed('tpl-worksheet', 'worksheet', 'ใบงาน', 'ใบงานพร้อมกิจกรรมหลายข้อ', WORKSHEET_SCHEMA, { repeatableBlocks: [{ key: 'tasks', path: 'tasks', label: 'กิจกรรม' }] }),
  seed('tpl-lesson', 'lesson_plan', 'แผนการจัดการเรียนรู้', 'แผนการสอนรายชั่วโมง', LESSON_SCHEMA, { formatters: { academicYear: 'buddhist-year' } }),
]

/** Last year's order — the "reuse" example (final, year 2568). */
export const DEMO_ORDER_2568: JsonObject = {
  orderNumber: '45/2568',
  subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันวิทยาศาสตร์',
  activity: {
    name: 'กิจกรรมสัปดาห์วิทยาศาสตร์ ประจำปีการศึกษา 2568',
    purpose: 'เพื่อส่งเสริมให้นักเรียนมีความสนใจและทักษะทางวิทยาศาสตร์',
    startDate: '2025-08-18',
    endDate: '2025-08-22',
  },
  groups: [
    {
      name: 'ฝ่ายอำนวยการ',
      duties: 'ให้คำปรึกษา อำนวยความสะดวก และแก้ปัญหาในการดำเนินงาน',
      members: [
        { name: 'นายสมมติ ใจดี', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธาน' },
        { name: 'นางสาวตัวอย่าง รักเรียน', position: 'รองผู้อำนวยการ', role: 'รองประธาน' },
      ],
    },
    {
      name: 'ฝ่ายจัดกิจกรรม',
      duties: 'วางแผนและจัดกิจกรรมตามกำหนดการ',
      members: [
        { name: 'นายทดลอง วิทยา', position: 'ครู วิทยฐานะชำนาญการ', role: 'กรรมการ' },
        { name: 'นางจำลอง สอนดี', position: 'ครู', role: 'กรรมการและเลขานุการ' },
      ],
    },
  ],
  issueDate: '2025-08-01',
  signer: { name: 'นายสมมติ ใจดี', position: 'ผู้อำนวยการโรงเรียน' },
}

export const DEMO_EXAM_DRAFT: JsonObject = {
  subject: 'วิทยาศาสตร์ 5',
  classroom: 'ม.5/1',
  semester: '2',
  academicYear: 2569,
  examDate: '2027-02-15',
  durationMinutes: 60,
  sections: [
    {
      title: 'ตอนที่ 1 ปรนัย',
      instructions: 'เลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว',
      questions: [
        { text: 'ข้อใดเป็นหน่วยของแรง', choices: ['นิวตัน', 'จูล', 'วัตต์', 'ปาสคาล'], score: 1 },
        { text: 'น้ำเดือดที่อุณหภูมิกี่องศาเซลเซียส (ที่ความดัน 1 บรรยากาศ)', choices: ['0', '50', '100', '273'], score: 1 },
      ],
    },
  ],
}
