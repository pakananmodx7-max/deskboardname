import type { DocumentCategory, DocumentTemplate, FieldSchema, JsonObject, TemplateVersion } from '../core/index.ts'
import { BUILT_IN_TEMPLATES } from '../templates/built-in.ts'
import { field, group, list, rich } from '../templates/shared.ts'

/**
 * Demo/Preview data only — invented content, no real school records.
 * The built-in templates of the Studio (order, exam, lesson plan, memo —
 * src/features/smart-documents/templates/built-in.ts) plus a worksheet,
 * seeded with invented content. Different shapes prove the core is not
 * tied to one document type. All are `native` templates: rendering from an
 * original file comes from an imported template (Phase 3 engine).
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

const WORKSHEET_SCHEMA: FieldSchema = group('ใบงาน', {
  title: field('ชื่อใบงาน', { 'x-section': 'หัวใบงาน', 'x-order': 1 }),
  subject: field('รายวิชา', { 'x-section': 'หัวใบงาน', 'x-order': 2, 'x-source': { key: 'subjects', select: 'name' } }),
  classroom: field('ระดับชั้น', { 'x-section': 'หัวใบงาน', 'x-order': 3, 'x-source': { key: 'classrooms', select: 'name' } }),
  objective: rich('จุดประสงค์', { 'x-section': 'หัวใบงาน', 'x-order': 4 }),
  tasks: list('กิจกรรม', group('กิจกรรม', { text: rich('คำสั่ง', { 'x-order': 1 }), answerLines: { type: 'integer', title: 'จำนวนบรรทัดตอบ', minimum: 0, maximum: 30, 'x-order': 2, default: 3 } }), { 'x-section': 'กิจกรรม', 'x-order': 10 }),
}, { required: ['title', 'tasks'] })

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
      notes: '',
      mappings: [],
      verifiedAt: T0,
      createdAt: T0,
      ...extra,
    },
  }
}

/** demo ids keep the names the rest of the demo data uses */
const DEMO_IDS: Record<string, string> = { order: 'tpl-order', exam: 'tpl-exam', lesson_plan: 'tpl-lesson', memo: 'tpl-memo' }

export const DEMO_TEMPLATES: DemoTemplateSeed[] = [
  ...BUILT_IN_TEMPLATES.map((t) =>
    seed(DEMO_IDS[t.key] ?? `tpl-${t.key}`, t.categoryKey, t.name, t.description, t.schema, { repeatableBlocks: t.repeatableBlocks, formatters: t.formatters }),
  ),
  seed('tpl-worksheet', 'worksheet', 'ใบงาน', 'ใบงานพร้อมกิจกรรมหลายข้อและบรรทัดสำหรับตอบ', WORKSHEET_SCHEMA, { repeatableBlocks: [{ key: 'tasks', path: 'tasks', label: 'กิจกรรม' }] }),
]

/** a starting document for a built-in template (invented content) */
export function demoSampleFor(templateId: string): JsonObject {
  const key = Object.entries(DEMO_IDS).find(([, id]) => id === templateId)?.[0] ?? templateId.replace(/^tpl-/, '')
  const built = BUILT_IN_TEMPLATES.find((t) => t.key === key)
  return built ? structuredClone(built.sample) : {}
}

const member = (name: string, position: string, grade: string, role: string): JsonObject => (grade ? { name, position, grade, role } : { name, position, role })

/** Last year's order — the "reuse" example (final, year 2568). */
export const DEMO_ORDER_2568: JsonObject = {
  rationale: 'ด้วยวิทยาศาสตร์เป็นพื้นฐานสำคัญของการเรียนรู้ โรงเรียนจึงเห็นควรจัดกิจกรรมส่งเสริมทักษะกระบวนการทางวิทยาศาสตร์ให้แก่นักเรียนเป็นประจำทุกปี',
  orderNumber: '45/2568',
  academicYear: 2568,
  subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันวิทยาศาสตร์',
  issueDate: '2025-08-01',
  activity: {
    name: 'กิจกรรมสัปดาห์วิทยาศาสตร์ ประจำปีการศึกษา 2568',
    purpose: '- เพื่อส่งเสริมให้นักเรียนมีความสนใจและทักษะทางวิทยาศาสตร์\n- เพื่อเปิดเวทีแสดงผลงานของนักเรียน',
    startDate: '2025-08-18',
    endDate: '2025-08-22',
    place: 'หอประชุมโรงเรียน',
  },
  groups: [
    {
      name: 'คณะกรรมการอำนวยการ',
      members: [
        member('นายสมมติ ใจดี', 'ผู้อำนวยการโรงเรียน', '', 'ประธานกรรมการ'),
        member('นางสาวตัวอย่าง รักเรียน', 'รองผู้อำนวยการโรงเรียน', '', 'รองประธานกรรมการ'),
      ],
      duties: [{ text: 'ให้คำปรึกษา อำนวยความสะดวก และแก้ปัญหาในการดำเนินงาน' }],
      subs: [],
    },
    {
      name: 'คณะกรรมการฝ่ายจัดกิจกรรม',
      members: [
        member('นายทดลอง วิทยา', 'ครู', 'คศ.2', 'ประธานกรรมการ'),
        member('นางจำลอง สอนดี', 'ครู', 'คศ.1', 'กรรมการและเลขานุการ'),
      ],
      duties: [{ text: 'วางแผนและจัดกิจกรรมตามกำหนดการ' }],
      subs: [
        { name: 'ฝ่ายสถานที่', members: [member('นายตัวอย่าง จัดงาน', 'ครู', 'คศ.1', 'ประธานกรรมการ')], duties: [{ text: 'จัดเตรียมสถานที่และเครื่องเสียง' }] },
      ],
    },
  ],
  closing: 'ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่ที่ได้รับมอบหมายอย่างเต็มความสามารถ เพื่อให้เกิดผลดีแก่ทางราชการสืบไป',
  signer: { name: 'นายสมมติ ใจดี', position: 'ผู้อำนวยการโรงเรียน' },
}

export const DEMO_EXAM_DRAFT: JsonObject = {
  examTitle: 'แบบทดสอบกลางภาค',
  examType: 'สอบกลางภาคเรียน',
  subject: 'วิทยาศาสตร์ 5',
  subjectCode: 'ว30105',
  learningArea: 'วิทยาศาสตร์และเทคโนโลยี',
  classroom: 'ม.5/1',
  teacher: 'ครูตัวอย่าง',
  semester: '2',
  academicYear: 2569,
  examDate: '2027-02-15',
  minutes: 60,
  instructions: '- ข้อสอบมีทั้งหมด {จำนวนข้อ} ข้อ คะแนนเต็ม {คะแนนเต็ม} คะแนน\n- ให้นักเรียนทำเครื่องหมายลงในกระดาษคำตอบ',
  choiceCount: 4,
  paperSize: 'A4',
  examLayout: 'school-table',
  tableBorders: true,
  leftColumnPercent: 50,
  numbering: 'ต่อเนื่องทั้งฉบับ',
  parts: [
    {
      title: 'ตอนที่ 1 ปรนัย', instructions: 'ให้นักเรียนเลือกคำตอบที่ถูกต้องที่สุดเพียงคำตอบเดียว',
      passages: [{ id: 'pdemo1', title: 'อ่านสถานการณ์ต่อไปนี้ แล้วตอบคำถามข้อ 3–4', text: 'นักเรียนกลุ่มหนึ่งวัดอุณหภูมิของน้ำที่ถูกให้ความร้อนอย่างสม่ำเสมอทุก 1 นาที แล้วบันทึกผลไว้ในตาราง', table: 'เวลา (นาที) | อุณหภูมิ (°C)\n0 | 25\n2 | 45\n4 | 65\n6 | 85' }],
      items: [
        { kind: 'choice', text: 'ข้อใดเป็นหน่วยของแรง', choices: [{ text: 'นิวตัน' }, { text: 'จูล' }, { text: 'วัตต์' }, { text: 'ปาสคาล' }], answer: 1, score: 1, difficulty: 'ง่าย' },
        { kind: 'choice', text: 'ข้อใดกล่าวถูกต้องเกี่ยวกับการเปลี่ยนสถานะของสาร', choices: [{ text: 'การหลอมเหลวเป็นการคายพลังงาน' }, { text: 'การระเหยเป็นการดูดพลังงาน' }, { text: 'การควบแน่นเป็นการดูดพลังงาน' }, { text: 'ถูกทุกข้อ' }], answer: 2, score: 1, difficulty: 'ปานกลาง' },
        { kind: 'choice', text: 'อุณหภูมิของน้ำเพิ่มขึ้นนาทีละกี่องศาเซลเซียส', passage: 'pdemo1', choices: [{ text: '5' }, { text: '10' }, { text: '15' }, { text: '20' }], answer: 2, score: 1 },
        { kind: 'choice', text: 'ถ้าให้ความร้อนต่อไปอีก 2 นาทีในอัตราเดิม อุณหภูมิของน้ำจะเป็นเท่าใด', passage: 'pdemo1', choices: [{ text: '95 °C' }, { text: '100 °C' }, { text: '105 °C' }, { text: '110 °C' }], answer: 3, score: 1, difficulty: 'ยาก' },
      ],
    },
    {
      title: 'ตอนที่ 2 ถูกหรือผิด จับคู่ และเติมคำ', instructions: '',
      passages: [],
      items: [
        { kind: 'true-false', text: 'น้ำบริสุทธิ์เดือดที่ 100 องศาเซลเซียสเมื่อความดัน 1 บรรยากาศ', answer: 1, score: 1 },
        { kind: 'matching', text: 'จงจับคู่ปริมาณทางฟิสิกส์ทางซ้ายกับหน่วยทางขวา', pairs: [{ left: 'แรง', right: 'นิวตัน' }, { left: 'งาน', right: 'จูล' }, { left: 'กำลัง', right: 'วัตต์' }, { left: 'ความดัน', right: 'ปาสคาล' }], score: 4 },
        { kind: 'fill', text: 'หน่วยพื้นฐานของสิ่งมีชีวิตคือ ____', accepted: [{ text: 'เซลล์' }], score: 1 },
      ],
    },
    {
      title: 'ตอนที่ 3 อัตนัย', instructions: '',
      passages: [],
      items: [{ kind: 'essay', text: 'จงอธิบายความแตกต่างระหว่างการเปลี่ยนแปลงทางกายภาพและการเปลี่ยนแปลงทางเคมี พร้อมยกตัวอย่างอย่างละ 1 ตัวอย่าง', guide: 'อธิบายความแตกต่างถูกต้อง 2 คะแนน · ตัวอย่างถูกต้องอย่างละ 1 คะแนน', lines: 5, score: 4 }],
    },
  ],
  variants: [],
}

/** A lesson plan in progress — shows optional sections switched on. */
export const DEMO_LESSON_DRAFT: JsonObject = {
  planNo: '3',
  unitName: 'หน่วยการเรียนรู้ที่ 2 พลังงานรอบตัว',
  topic: 'พลังงานทดแทนในชุมชน',
  subject: 'วิทยาศาสตร์ 5',
  learningArea: 'วิทยาศาสตร์และเทคโนโลยี',
  classroom: 'ม.5/1',
  academicYear: 2569,
  semester: '2',
  teacher: 'นางจำลอง สอนดี',
  minutes: 50,
  standards: [{ code: 'ว 2.3', text: 'เข้าใจความหมายของพลังงานและการเปลี่ยนรูปพลังงาน' }],
  indicators: [{ code: 'ว 2.3 ม.5/1', text: 'อธิบายแหล่งพลังงานทดแทนและการนำไปใช้ในชุมชน' }],
  essence: 'พลังงานทดแทนเป็นพลังงานที่ใช้แล้วไม่หมดไป และสามารถนำมาใช้ในชุมชนได้หลายรูปแบบ',
  objectiveK: 'นักเรียนอธิบายประเภทของพลังงานทดแทนได้',
  objectiveP: 'นักเรียนสำรวจและนำเสนอแหล่งพลังงานทดแทนในชุมชนได้',
  objectiveA: 'นักเรียนเห็นคุณค่าของการใช้พลังงานอย่างประหยัด',
  characteristics: ['ใฝ่เรียนรู้', 'มุ่งมั่นในการทำงาน'],
  competencies: ['ความสามารถในการคิด', 'ความสามารถในการใช้เทคโนโลยี'],
  local: { topic: 'แหล่งพลังงานในชุมชนตัวอย่าง', competencies: [{ name: 'สำรวจทรัพยากรในชุมชน', behaviors: ['ระบุแหล่งพลังงานในชุมชนได้'] }], resources: ['ศูนย์การเรียนรู้ชุมชน (ตัวอย่าง)'], draft: true },
  career: null,
  model: 'การสืบเสาะหาความรู้ 5E',
  phases: [
    { name: 'ขั้นสร้างความสนใจ (Engage)', steps: [{ text: 'ครูนำภาพแหล่งพลังงานในชุมชนมาให้นักเรียนร่วมกันคาดเดา', note: '' }] },
    { name: 'ขั้นสำรวจและค้นหา (Explore)', steps: [{ text: 'นักเรียนแบ่งกลุ่มสำรวจข้อมูลจากใบความรู้', note: '' }] },
    { name: 'ขั้นประเมิน (Evaluate)', steps: [{ text: 'นักเรียนนำเสนอผลการสำรวจและร่วมกันสรุป', note: '' }] },
  ],
  media: ['ใบความรู้พลังงานทดแทน', 'สื่อนำเสนอ'],
  assessment: [
    { objective: 'ด้านความรู้ (K)', method: 'ตอบคำถามในใบงาน', tool: 'แบบประเมินใบงาน', criteria: 'ระดับดีขึ้นไป' },
    { objective: 'ด้านทักษะ (P)', method: 'การนำเสนอผลการสำรวจ', tool: 'แบบประเมินการนำเสนอ', criteria: 'ระดับดีขึ้นไป' },
  ],
  rubric: [],
  reflection: null,
  attachments: [],
}

/** A memo in progress — shows the multi-step signing line. */
export const DEMO_MEMO_DRAFT: JsonObject = {
  department: 'โรงเรียนตัวอย่างวิทยา',
  memoNumber: 'ศธ 0000/2569',
  date: '2026-11-20',
  subject: 'ส่งแบบทดสอบวัดผลกลางภาคเรียนที่ 2',
  to: 'ผู้อำนวยการโรงเรียน',
  body: 'ข้าพเจ้า **นางจำลอง สอนดี** ตำแหน่ง ครู ได้จัดทำแบบทดสอบวัดผลกลางภาคเรียน ตามที่ฝ่ายวิชาการได้ประชุมและมอบหมาย จึงขอส่งรายละเอียดดังนี้',
  items: [{ text: 'รายวิชา วิทยาศาสตร์ 5 ระดับชั้น ม.5/1' }, { text: 'รายวิชา วิทยาศาสตร์ 6 ระดับชั้น ม.6/1' }],
  closing: 'จึงเรียนมาเพื่อโปรดทราบและพิจารณา',
  author: { name: 'นางจำลอง สอนดี', position: 'ครู' },
  approvals: [
    { label: 'เพื่อเสนอหัวหน้ากลุ่มสาระฯ', name: 'นายทดลอง วิทยา', position: 'หัวหน้ากลุ่มสาระการเรียนรู้วิทยาศาสตร์', note: '' },
    { label: 'ข้อเสนอรองผู้อำนวยการ', name: 'นางสาวตัวอย่าง รักเรียน', position: 'รองผู้อำนวยการโรงเรียน', note: '' },
  ],
}
