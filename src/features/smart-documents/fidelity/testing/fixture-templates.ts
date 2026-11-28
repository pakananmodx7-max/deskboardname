import type { DocxManifest, RenderItem } from '../docx/fill.ts'
import type { AnchorSpec } from '../docx/instrument.ts'
import { MOCK_GROUPS, MOCK_QUESTIONS, type MockGroup, type MockQuestion } from './docx-fixtures.ts'

/**
 * Template definitions for the synthetic fixtures: where the anchors go
 * (what a person would mark in the mapping tool) and how fields/blocks map
 * to them. In the product these come from smart_doc_field_mappings and
 * template_versions.repeatable_blocks.
 */

const HEADER = 'word/header1.xml'
const FOOTER = 'word/footer1.xml'
const SCHOOL = 'โรงเรียนตัวอย่างวิทยา'

export const ORDER_ANCHORS: AnchorSpec[] = [
  { kind: 'field', name: 'sd_school_1', paragraph: { index: 1 }, text: SCHOOL },
  { kind: 'field', name: 'sd_school_2', paragraph: { index: 5 }, text: SCHOOL },
  { kind: 'field', name: 'sd_school_h', part: HEADER, paragraph: { index: 0 }, text: SCHOOL },
  { kind: 'field', name: 'sd_number', paragraph: { index: 2 }, text: '๔๕' },
  { kind: 'field', name: 'sd_year_1', paragraph: { index: 2 }, text: '๒๕๖๘' },
  { kind: 'field', name: 'sd_year_2', paragraph: { index: 3 }, text: '๒๕๖๘' },
  { kind: 'field', name: 'sd_year_3', paragraph: { index: 5 }, text: '๒๕๖๘' },
  { kind: 'field', name: 'sd_year_f', part: FOOTER, paragraph: { index: 0 }, text: '๒๕๖๘' },
  { kind: 'field', name: 'sd_event_date', paragraph: { index: 5 }, text: '๑๒ สิงหาคม พ.ศ. ๒๕๖๘' },
  { kind: 'block', name: 'sd_b_groups', from: { index: 6 }, to: { index: 11 }, removeThrough: { index: 17 } },
  { kind: 'field', name: 'sd_g_no', paragraph: { index: 6 }, start: 0, end: 1 },
  { kind: 'field', name: 'sd_g_title', paragraph: { index: 6 }, text: 'คณะกรรมการอำนวยการ' },
  { kind: 'block', name: 'sd_b_members', from: { index: 7 }, removeThrough: { index: 9 } },
  { kind: 'field', name: 'sd_m_no', paragraph: { index: 7 }, text: '1.1' },
  { kind: 'field', name: 'sd_m_name', paragraph: { index: 7 }, text: 'นายสมมติ ตัวอย่างดี' },
  { kind: 'field', name: 'sd_m_position', paragraph: { index: 7 }, text: 'ผู้อำนวยการโรงเรียน' },
  { kind: 'field', name: 'sd_m_role', paragraph: { index: 7 }, text: 'ประธานกรรมการ' },
  { kind: 'block', name: 'sd_b_duties', from: { index: 11 }, removeThrough: { index: 12 } },
  { kind: 'field', name: 'sd_d_no', paragraph: { index: 11 }, start: 0, end: 1 },
  { kind: 'field', name: 'sd_d_text', paragraph: { index: 11 }, text: MOCK_GROUPS[0].duties[0] },
  { kind: 'field', name: 'sd_issue_date', paragraph: { index: 19 }, text: '๑ สิงหาคม พ.ศ. ๒๕๖๘' },
  { kind: 'field', name: 'sd_signer', paragraph: { index: 20 }, text: 'นายสมมติ ตัวอย่างดี' },
  { kind: 'field', name: 'sd_signer_pos', paragraph: { index: 21 }, text: `ผู้อำนวยการ${SCHOOL}` },
]

export const ORDER_MANIFEST: DocxManifest = {
  fields: [
    { key: 'school', bookmark: 'sd_school_1' },
    { key: 'school', bookmark: 'sd_school_2' },
    { key: 'school', bookmark: 'sd_school_h' },
    { key: 'number', bookmark: 'sd_number' },
    { key: 'year', bookmark: 'sd_year_1' },
    { key: 'year', bookmark: 'sd_year_2' },
    { key: 'year', bookmark: 'sd_year_3' },
    { key: 'year', bookmark: 'sd_year_f' },
    { key: 'eventDate', bookmark: 'sd_event_date' },
    { key: 'issueDate', bookmark: 'sd_issue_date' },
    { key: 'signer', bookmark: 'sd_signer' },
    { key: 'signerPosition', bookmark: 'sd_signer_pos' },
    { key: 'no', bookmark: 'sd_g_no', block: 'groups' },
    { key: 'title', bookmark: 'sd_g_title', block: 'groups' },
    { key: 'no', bookmark: 'sd_m_no', block: 'members' },
    { key: 'name', bookmark: 'sd_m_name', block: 'members' },
    { key: 'position', bookmark: 'sd_m_position', block: 'members' },
    { key: 'role', bookmark: 'sd_m_role', block: 'members' },
    { key: 'no', bookmark: 'sd_d_no', block: 'duties' },
    { key: 'text', bookmark: 'sd_d_text', block: 'duties' },
  ],
  blocks: [
    { key: 'groups', bookmark: 'sd_b_groups' },
    { key: 'members', bookmark: 'sd_b_members', parent: 'groups' },
    { key: 'duties', bookmark: 'sd_b_duties', parent: 'groups' },
  ],
}

export interface OrderValues { school?: string; number?: string; year?: string; eventDate?: string; issueDate?: string; signer?: string; signerPosition?: string; groups?: MockGroup[] }

/** values in the shape the fill engine takes; item numbers are computed, never typed */
export function orderData(v: OrderValues = {}): RenderItem {
  const school = v.school ?? SCHOOL
  return {
    fields: {
      school,
      number: v.number ?? '๔๕',
      year: v.year ?? '๒๕๖๘',
      eventDate: v.eventDate ?? '๑๒ สิงหาคม พ.ศ. ๒๕๖๘',
      issueDate: v.issueDate ?? '๑ สิงหาคม พ.ศ. ๒๕๖๘',
      signer: v.signer ?? 'นายสมมติ ตัวอย่างดี',
      signerPosition: v.signerPosition ?? `ผู้อำนวยการ${school}`,
    },
    blocks: {
      groups: (v.groups ?? MOCK_GROUPS).map((g, gi) => ({
        fields: { no: String(gi + 1), title: g.title },
        blocks: {
          members: g.members.map((m, mi) => ({ fields: { no: `${gi + 1}.${mi + 1}`, name: `${m.name} ${m.surname}`, position: m.position, role: m.role } })),
          duties: g.duties.map((d, di) => ({ fields: { no: String(di + 1), text: d } })),
        },
      })),
    },
  }
}

// ── exam ──

const choiceSpecs = (): AnchorSpec[] => {
  const q = MOCK_QUESTIONS[0]
  const text = q.choices.map((c, k) => `${k ? '\t' : ''}${'กขคง'[k]}. ${c}`).join('')
  return q.choices.map((c, k) => {
    const start = text.indexOf(`${'กขคง'[k]}. `) + 3
    return { kind: 'field', name: `sd_q_c${k + 1}`, paragraph: { index: 11 }, start, end: start + c.length } as AnchorSpec
  })
}

export const EXAM_ANCHORS: AnchorSpec[] = [
  { kind: 'field', name: 'sd_school', paragraph: { index: 0 }, text: SCHOOL },
  { kind: 'field', name: 'sd_subject', paragraph: { index: 4 }, text: 'คณิตศาสตร์พื้นฐาน' },
  { kind: 'field', name: 'sd_year', paragraph: { index: 6 }, text: '2568' },
  { kind: 'field', name: 'sd_full', paragraph: { index: 8 }, text: '3' },
  { kind: 'block', name: 'sd_b_q', from: { index: 10 }, to: { index: 11 }, removeThrough: { index: 15 } },
  { kind: 'field', name: 'sd_q_no', paragraph: { index: 10 }, start: 0, end: 1 },
  { kind: 'field', name: 'sd_q_text', paragraph: { index: 10 }, text: MOCK_QUESTIONS[0].text },
  ...choiceSpecs(),
]

export const EXAM_MANIFEST: DocxManifest = {
  fields: [
    { key: 'school', bookmark: 'sd_school' },
    { key: 'subject', bookmark: 'sd_subject' },
    { key: 'year', bookmark: 'sd_year' },
    { key: 'fullScore', bookmark: 'sd_full' },
    { key: 'no', bookmark: 'sd_q_no', block: 'questions' },
    { key: 'text', bookmark: 'sd_q_text', block: 'questions' },
    ...[1, 2, 3, 4].map((k) => ({ key: `c${k}`, bookmark: `sd_q_c${k}`, block: 'questions' })),
  ],
  blocks: [{ key: 'questions', bookmark: 'sd_b_q' }],
}

export function examData(v: { school?: string; subject?: string; year?: string; questions?: MockQuestion[] } = {}): RenderItem {
  const questions = v.questions ?? MOCK_QUESTIONS
  return {
    fields: { school: v.school ?? SCHOOL, subject: v.subject ?? 'คณิตศาสตร์พื้นฐาน', year: v.year ?? '2568', fullScore: String(questions.length) },
    blocks: {
      questions: questions.map((q, i) => ({ fields: { no: String(i + 1), text: q.text, c1: q.choices[0] ?? '', c2: q.choices[1] ?? '', c3: q.choices[2] ?? '', c4: q.choices[3] ?? '' } })),
    },
  }
}
