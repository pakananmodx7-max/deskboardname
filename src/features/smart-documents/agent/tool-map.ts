import { COMMAND_CATALOG } from '../core/command-catalog.ts'
import { EXAM_INTENTS } from '../exam/hermes.ts'
import { INTENT_CATALOG, type IntentSpec } from '../fidelity/intents.ts'
import { LESSON_INTENTS } from '../lesson/hermes.ts'

/**
 * Document Tool Mapping for Hermes (Phase 6A, ADR-0028) — the CONTRACT of
 * the document tools Phase 6B will add to the existing `teacher-agent-tools`
 * registry and mirror in `mcp-bridge`. Nothing here calls a model, a network
 * or the database: it is the list the implementation must match, checked by
 * tests against what Phases 1–5C actually built (the Document API, the
 * command catalog, the three intent catalogs).
 *
 * Rules the map encodes:
 *   - a tool is a thin shell over the Document API — no document logic of
 *     its own (ADR-0005 §2)
 *   - a tool that changes an existing document can only PROPOSE a Change
 *     Set bound to a revision; accepting is the user's act in the web app
 *   - the agent never gets: accept, finalize, cancel, delete, restore a
 *     revision, verify a template, import a file, or edit the staff directory
 *   - basic work is deterministic: the intents marked `llm: false` are
 *     compiled by code on the server, so Hermes spends no tokens on them
 */

export type ToolKind =
  /** reads under the user's RLS; changes nothing */
  | 'read'
  /** creates a NEW draft document; never touches an existing one */
  | 'draft'
  /** proposes a Change Set on one document at one revision; applies nothing */
  | 'propose'

/** what the owner asked Hermes to be able to do (Phase 6A §5) */
export const CAPABILITIES = [
  'find_templates_and_documents', 'create_draft', 'change_year_and_dates', 'staff_data', 'arrange_committee', 'fill_duties',
  'draft_exam', 'check_answer_key', 'split_activities', 'draft_lesson_plan', 'worksheet_and_rubric', 'validate_document', 'propose_change_sets',
] as const
export type Capability = (typeof CAPABILITIES)[number]

/** what a job may touch: the allowlist of tools is chosen by the job's kind, never by the model */
export const JOB_KINDS = ['document.assist', 'document.find_or_create', 'classroom.assist', 'general.chat'] as const
export type JobKind = (typeof JOB_KINDS)[number]

export interface DocumentToolSpec {
  name: string
  kind: ToolKind
  summary: string
  serves: Capability[]
  /** methods of the Document API (api/document-api.ts) the handler wraps; [] = pure functions of the feature */
  api: string[]
  /** pure modules the handler calls (validators, parsers, registries) */
  uses: string[]
  scopes: JobKind[]
  /** the handler's result is bounded: rows or characters it may return at most */
  limit: string
}

export const DOCUMENT_TOOLS: DocumentToolSpec[] = [
  // ── read ──
  { name: 'search_documents', kind: 'read', summary: 'ค้นหาเอกสารของผู้ใช้ตามชื่อ ประเภท ปี สถานะ — คืนเฉพาะข้อมูลกำกับ ไม่คืนเนื้อหา',
    serves: ['find_templates_and_documents'], api: ['listDocuments', 'listCategories'], uses: [], scopes: ['document.assist', 'document.find_or_create'], limit: '20 รายการ' },
  { name: 'search_templates', kind: 'read', summary: 'ค้นหาแม่แบบที่ใช้ได้ (เวอร์ชันที่ตรวจสอบแล้ว) และช่องที่แม่แบบต้องการ',
    serves: ['find_templates_and_documents'], api: ['listTemplates', 'latestVerifiedVersion'], uses: [], scopes: ['document.assist', 'document.find_or_create'], limit: '20 รายการ' },
  { name: 'get_document_outline', kind: 'read', summary: 'โครงของเอกสาร: ประเภท สถานะ revision ล่าสุด หัวข้อ จำนวนรายการ ช่องที่ยังว่าง — ไม่ใช่ทั้งฉบับ',
    serves: ['propose_change_sets', 'validate_document'], api: ['listRevisions'], uses: ['layouts/registry.ts'], scopes: ['document.assist'], limit: '≈ 2,000 ตัวอักษร' },
  { name: 'get_document_fields', kind: 'read', summary: 'ค่าของช่องที่ระบุ (path) เท่านั้น ห่อเป็น "เนื้อหาเอกสาร" ที่ไม่ใช่คำสั่ง',
    serves: ['propose_change_sets'], api: [], uses: ['core/reducer.ts'], scopes: ['document.assist'], limit: '10 path · 6,000 ตัวอักษร' },
  { name: 'query_data_source', kind: 'read', summary: 'ข้อมูลจาก Data Source Registry: บุคลากร ฝ่ายงาน รายวิชา ห้องเรียน นักเรียนของห้องที่ระบุ ภาคเรียน โรงเรียน — ใต้ RLS ของผู้ใช้',
    serves: ['staff_data', 'arrange_committee'], api: [], uses: ['api/app-data-sources.ts'], scopes: ['document.assist', 'document.find_or_create'], limit: '50 รายการ' },
  { name: 'validate_document', kind: 'read', summary: 'ตรวจเอกสารด้วยตัวตรวจเดิม (คำสั่ง ข้อสอบ แผนการสอน ข้อมูลตกค้าง) คืนรายการที่พบ',
    serves: ['validate_document', 'check_answer_key'], api: [], uses: ['committee/model.ts', 'exam/validate.ts', 'lesson/validate.ts', 'fidelity/checks/types.ts'], scopes: ['document.assist'], limit: '50 รายการ' },
  { name: 'parse_text', kind: 'read', summary: 'แยกข้อความด้วย parser แบบกำหนดผลได้ (ข้อสอบ แผนการสอน กิจกรรม รายการหลักสูตร) คืนโครงสร้างและสิ่งที่อ่านไม่ได้ — ไม่เปลี่ยนเอกสาร',
    serves: ['split_activities', 'draft_exam', 'draft_lesson_plan'], api: [], uses: ['exam/parse.ts', 'lesson/parse.ts', 'lesson/curriculum.ts'], scopes: ['document.assist'], limit: 'ข้อความเข้า 60,000 ตัวอักษร' },
  { name: 'list_change_sets', kind: 'read', summary: 'ข้อเสนอของเอกสารและสถานะ (รออนุมัติ ยอมรับ ปฏิเสธ ถูกแทนที่)',
    serves: ['propose_change_sets'], api: ['listChangeSets'], uses: [], scopes: ['document.assist'], limit: '20 รายการ' },
  // ── draft: a new document only ──
  { name: 'create_document_from_template', kind: 'draft', summary: 'สร้างฉบับร่างใหม่จากแม่แบบ (เอกสารใหม่ของผู้ใช้ สถานะ draft)',
    serves: ['create_draft'], api: ['createDocument'], uses: [], scopes: ['document.find_or_create'], limit: '1 เอกสารต่อคำสั่ง' },
  { name: 'reuse_document', kind: 'draft', summary: 'สร้างฉบับร่างใหม่จากเอกสารเดิม (ปีที่แล้ว) — เอกสารเดิมไม่ถูกแก้',
    serves: ['create_draft', 'change_year_and_dates'], api: ['reuseDocument'], uses: [], scopes: ['document.find_or_create'], limit: '1 เอกสารต่อคำสั่ง' },
  // ── propose: Change Sets only ──
  { name: 'propose_intent', kind: 'propose', summary: 'เสนอการแก้ไขจาก intent ที่กำหนด — เซิร์ฟเวอร์แปลงเป็น Document Commands ด้วยโค้ด (ไม่ใช้โมเดล) แล้วบันทึกเป็น Change Set รออนุมัติ',
    serves: ['change_year_and_dates', 'arrange_committee', 'fill_duties', 'draft_exam', 'check_answer_key', 'split_activities', 'draft_lesson_plan', 'worksheet_and_rubric', 'propose_change_sets'],
    api: ['proposeChangeSet'], uses: ['fidelity/intents.ts', 'exam/hermes.ts', 'lesson/hermes.ts'], scopes: ['document.assist'], limit: '1 Change Set · 200 คำสั่ง' },
  { name: 'propose_commands', kind: 'propose', summary: 'เสนอ Document Commands ที่ Hermes เรียบเรียงเอง (ข้อความที่ร่าง) — ตรวจด้วย reducer และ schema เดิม เฉพาะคำสั่งที่ agent ใช้ได้',
    serves: ['fill_duties', 'draft_exam', 'draft_lesson_plan', 'worksheet_and_rubric', 'propose_change_sets'],
    api: ['proposeChangeSet'], uses: ['core/command-catalog.ts', 'core/reducer.ts'], scopes: ['document.assist'], limit: '1 Change Set · 200 คำสั่ง · 60,000 ตัวอักษร' },
]

/** Document API methods no tool may wrap — they stay the user's own acts in the web app */
export const AGENT_FORBIDDEN_API = [
  'acceptChangeSet', 'finalize', 'cancel', 'deleteDraft', 'restoreRevision', 'recordVerification', 'importSourceFile', 'createTemplateDraft', 'updateMeta', 'executeCommands',
] as const

/** intents that are the user's own decision even though code can compile them */
export const USER_ONLY_INTENTS = ['save_as_template'] as const

export const ALL_INTENTS: IntentSpec[] = [...INTENT_CATALOG, ...EXAM_INTENTS, ...LESSON_INTENTS]

/** intents `propose_intent` accepts: every catalogued intent except the user-only ones */
export const PROPOSABLE_INTENTS = ALL_INTENTS.filter((i) => !(USER_ONLY_INTENTS as readonly string[]).includes(i.name))

/** the commands `propose_commands` accepts */
export const AGENT_COMMANDS = COMMAND_CATALOG.filter((c) => c.agentAllowed).map((c) => c.type)

/** which intents serve each capability — the routing table of the assistant (deterministic first) */
export const CAPABILITY_INTENTS: Record<Capability, string[]> = {
  find_templates_and_documents: [],
  create_draft: [],
  change_year_and_dates: ['change_year', 'set_field'],
  staff_data: [],
  arrange_committee: ['add_member', 'remove_member', 'move_member', 'replace_person', 'arrange_staff_by_units', 'renumber', 'suggest_staff'],
  fill_duties: ['propose_duties'],
  draft_exam: ['exam.create', 'exam.add_question', 'exam.edit_question', 'exam.adjust_difficulty', 'exam.create_variant'],
  check_answer_key: ['exam.check_answers'],
  split_activities: ['lesson.import_activities', 'lesson.structure_activities'],
  draft_lesson_plan: ['lesson.apply_model', 'lesson.add_activity', 'lesson.move_activity', 'lesson.toggle_section', 'lesson.import_text', 'lesson.draft_section', 'lesson.assessment_from_objectives'],
  worksheet_and_rubric: ['lesson.add_sheet', 'lesson.add_instrument'],
  validate_document: ['validate', 'find_residual_school_data', 'lesson.check', 'apply_fixes'],
  propose_change_sets: ['improve_language', 'adapt_to_school'],
}

/**
 * What Phase 6B still has to build before the map is complete — listed so
 * the gap is visible instead of implied.
 */
export const KNOWN_GAPS = [
  'exam.import_text: การนำเข้าข้อสอบจากข้อความยังเป็นคำสั่งของหน้าจอ (exam/import.ts) — เพิ่มเป็น intent ใน 6B',
  'committee builder commands (จัดบทบาท เรียงลำดับ ใช้คำสั่งเดิม) ยังไม่มี intent — ใช้ propose_commands จาก committee/model.ts หรือเพิ่ม intent ใน 6B',
  'get_document_outline / get_document_fields / parse_text / validate_document ยังไม่มี handler ฝั่ง Edge Function — โมดูลที่ใช้เป็น TypeScript ล้วน นำเข้าใน Deno ได้',
] as const

/** tools a job of this kind may call (document tools; the 12 classroom tools belong to `classroom.assist`) */
export const toolsFor = (kind: JobKind): string[] => DOCUMENT_TOOLS.filter((t) => t.scopes.includes(kind)).map((t) => t.name)
