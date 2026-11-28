import { describe, expect, it } from 'vitest'

import type { FieldMapping, JsonObject, RepeatableBlock } from '../core/index.ts'
import { applyCommand } from '../core/index.ts'
import { manifestFor, renderDataFor } from './binding.ts'
import { compareDocx } from './docx/compare.ts'
import { fillDocx } from './docx/fill.ts'
import { inspectDocx } from './docx/inspect.ts'
import { instrumentDocx } from './docx/instrument.ts'
import { buildOrderDocx, MOCK_GROUPS } from './testing/docx-fixtures.ts'
import { ORDER_ANCHORS } from './testing/fixture-templates.ts'

/**
 * End to end: Document Commands (what the Manual Editor and Hermes send)
 * → data → mappings → original file. The stored mappings use only the
 * target kinds that migration 0034 already allows (docx_bookmark).
 */

const map = (id: string, fieldKey: string, name: string, formatter: string | null = null, extra: JsonObject = {}): FieldMapping => ({
  id, fieldKey, targetKind: 'docx_bookmark', locator: { name, ...extra }, formatter, blockKey: null, sortOrder: 0,
})

const repeatableBlocks: RepeatableBlock[] = [
  { key: 'groups', path: 'groups', anchor: { name: 'sd_b_groups' } },
  { key: 'members', path: 'groups[].members', anchor: { name: 'sd_b_members' } },
  { key: 'duties', path: 'groups[].duties', anchor: { name: 'sd_b_duties' } },
]
const mappings: FieldMapping[] = [
  map('m1', 'school.name', 'sd_school_1'), map('m2', 'school.name', 'sd_school_2'), map('m3', 'school.name', 'sd_school_h'),
  map('m4', 'orderNumber', 'sd_number', 'number', { numerals: 'thai' }),
  ...['sd_year_1', 'sd_year_2', 'sd_year_3', 'sd_year_f'].map((n, i) => map(`y${i}`, 'academicYear', n, 'buddhist-year', { numerals: 'thai' })),
  map('m5', 'eventDate', 'sd_event_date', 'date-official', { numerals: 'thai' }),
  map('m6', 'issueDate', 'sd_issue_date', 'date-official', { numerals: 'thai' }),
  map('m7', 'signer.name', 'sd_signer'), map('m8', 'signer.position', 'sd_signer_pos'),
  map('g1', 'groups[]', 'sd_g_no', 'seq'), map('g2', 'groups[].name', 'sd_g_title'),
  map('p1', 'groups[].members[]', 'sd_m_no', 'seq-path'), map('p2', 'groups[].members[].name', 'sd_m_name'),
  map('p3', 'groups[].members[].position', 'sd_m_position'), map('p4', 'groups[].members[].role', 'sd_m_role'),
  map('d1', 'groups[].duties[]', 'sd_d_no', 'seq'), map('d2', 'groups[].duties[].text', 'sd_d_text'),
]
const version = { repeatableBlocks, mappings }

const DATA: JsonObject = {
  school: { name: 'โรงเรียนตัวอย่างวิทยา' },
  orderNumber: 45,
  academicYear: 2568,
  eventDate: '2025-08-12',
  issueDate: '2025-08-01',
  signer: { name: 'นายสมมติ ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา' },
  groups: MOCK_GROUPS.map((g) => ({
    name: g.title,
    members: g.members.map((m) => ({ name: `${m.name} ${m.surname}`, position: m.position, role: m.role })),
    duties: g.duties.map((text) => ({ text })),
  })),
}

const produce = async (data: JsonObject) => {
  const original = await buildOrderDocx()
  const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
  const out = await fillDocx(instrumented, manifestFor(version), renderDataFor(version, data, 'arabic'))
  return { original, bytes: out.bytes, report: out.report, texts: (await inspectDocx(out.bytes)).paragraphs.map((p) => p.text) }
}

describe('binding: data + mappings → original file', () => {
  it('derives block nesting from paths and maps fields to their block', () => {
    const m = manifestFor(version)
    expect(m.blocks.map((b) => `${b.key}<${b.parent}`)).toEqual(['groups<null', 'members<groups', 'duties<groups'])
    expect(m.fields.find((f) => f.key === 'p2')).toMatchObject({ block: 'members', bookmark: 'sd_m_name' })
    expect(m.fields.find((f) => f.key === 'm6')).toMatchObject({ block: null })
  })

  it('stored neutral values (ISO date, numeric year) reproduce the original text exactly', async () => {
    const { original, bytes, report } = await produce(DATA)
    const cmp = await compareDocx(original, bytes)
    expect(report.missing).toEqual([])
    expect(cmp.textChanged).toEqual([])
    expect(cmp.added.length + cmp.removed.length + cmp.formatChanged.length).toBe(0)
  })

  it('shift_year changes the year and both dates and nothing else (no LLM, one command)', async () => {
    const next = applyCommand(DATA, { type: 'shift_year', delta: 1 }, {
      type: 'object',
      properties: { academicYear: { type: 'integer', 'x-kind': 'year' }, eventDate: { type: 'string', format: 'date' }, issueDate: { type: 'string', format: 'date' } },
    })
    const { original, bytes } = await produce(next)
    const cmp = await compareDocx(original, bytes)
    expect(cmp.textChanged.map((c) => c.after)).toEqual([
      'ที่ ๔๕ / ๒๕๖๙',
      'เรื่อง  แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ ประจำปีการศึกษา ๒๕๖๙',
      expect.stringContaining('ประจำปีการศึกษา ๒๕๖๙ ในวันที่ ๑๒ สิงหาคม พ.ศ. ๒๕๖๙'),
      'สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๙',
      'ปีการศึกษา ๒๕๖๙',
    ])
    expect(cmp.formatPreserved).toBe(true)
  })

  it('transfer_block_item moves a person between committees and every number is recomputed', async () => {
    const next = applyCommand(DATA, { type: 'transfer_block_item', from: { path: ['groups', 0, 'members'], index: 1 }, to: { path: ['groups', 1, 'members'], index: 0 } }, { type: 'object' })
    const { texts } = await produce(next)
    expect(texts.filter((t) => /^\d\.\d /.test(t)).map((t) => t.split('\t')[0])).toEqual([
      '1.1 นายสมมติ ตัวอย่างดี', '1.2 ว่าที่ร้อยตรีทดลอง สมมุติฐาน',
      '2.1 นางสาวจำลอง ทดสอบกิจ', '2.2 นายตัวอย่าง ไม่มีจริง', '2.3 นางสมมุติ นามสมมติ',
    ])
  })

  it('numeral style is a display choice: Thai numbering without touching stored data', async () => {
    const original = await buildOrderDocx()
    const instrumented = (await instrumentDocx(original, ORDER_ANCHORS)).bytes
    const { bytes } = await fillDocx(instrumented, manifestFor(version), renderDataFor(version, DATA, 'thai'))
    const texts = (await inspectDocx(bytes)).paragraphs.map((p) => p.text)
    expect(texts).toContain('๒. คณะกรรมการฝ่ายสถานที่')
    expect(texts.some((t) => t.startsWith('๒.๑ นายตัวอย่าง'))).toBe(true)
  })
})
