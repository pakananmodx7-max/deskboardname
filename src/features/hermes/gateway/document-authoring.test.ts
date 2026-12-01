import { describe, expect, it } from 'vitest'

import { checkCommands, DocumentInputError, formOf, prepareCommands, staffIdsInCommands, type FormField, type PersonSnapshot } from '../../../../supabase/functions/_shared/hermes/documents.ts'
import { applyCommand, type DocumentCommand, type JsonObject } from '../../smart-documents/core/index.ts'
import { BUILT_IN_TEMPLATES, builtInTemplate } from '../../smart-documents/templates/built-in.ts'

/** The assistant writes real content into a template: the form it is shown, and the check of what it proposes. Fictional people only. */

const S1 = '11111111-1111-4111-8111-111111111111'
const S2 = '22222222-2222-4222-8222-222222222222'
const GHOST = '99999999-9999-4999-8999-999999999999'
const person = (staffId: string, name: string, position: string, extra: Partial<PersonSnapshot> = {}): PersonSnapshot => ({ name, prefix: '', firstName: name.split(' ')[0], lastName: name.split(' ')[1] ?? '', position, grade: '', standing: '', unit: '', learningArea: '', staffId, ...extra })
const people = new Map([[S1, person(S1, 'นายสมมติ ผู้บริหาร', 'ผู้อำนวยการโรงเรียน')], [S2, person(S2, 'นางสมมติ ครูหนึ่ง', 'ครู', { grade: 'คศ.2', standing: 'ชำนาญการ', learningArea: 'ภาษาไทย' })]])
const order = builtInTemplate('order')!
const memo = builtInTemplate('memo')!
const letter = builtInTemplate('letter')!
const prepare = (schema: unknown, commands: unknown[]) => prepareCommands(checkCommands(commands), schema, people, '2026-12-01')
const refusal = (schema: unknown, commands: unknown[]): string => {
  try {
    prepare(schema, commands)
  } catch (err) {
    expect(err).toBeInstanceOf(DocumentInputError)
    return (err as Error).message
  }
  return ''
}
const paths = (fields: FormField[], prefix = ''): string[] => fields.flatMap((f) => [`${prefix}${f.path}`, ...paths(f.fields ?? [], `${prefix}${f.path}.`)])

describe('the template form shown to the assistant', () => {
  it('order: every fillable field with its kind; hidden fields, page format and directory-owned keys are left out', () => {
    const { fields, truncated } = formOf(order.schema)
    expect(truncated).toBe(false)
    const all = paths(fields)
    expect(all).toEqual(expect.arrayContaining(['orderNumber', 'subject', 'issueDate', 'rationale', 'activity.name', 'activity.purpose', 'activity.startDate', 'groups', 'groups.name', 'groups.members', 'groups.members.role', 'groups.duties.text', 'groups.subs.members.role', 'closing', 'signer']))
    for (const hiddenOrOwned of ['pageFormat', 'groups.members.name', 'groups.members.position', 'groups.members.staffId', 'signer.name', 'signer.staffId']) expect(all).not.toContain(hiddenOrOwned)
    const by = (p: string) => fields.find((f) => f.path === p)!
    expect(by('subject')).toMatchObject({ kind: 'text', required: true, max: 300 })
    expect(by('issueDate')).toMatchObject({ kind: 'date', required: true })
    expect(by('rationale').kind).toBe('long-text')
    expect(by('signer').kind).toBe('person')
    const members = by('groups').fields!.find((f) => f.path === 'members')!
    expect(members.note).toContain('staffId')
    expect(members.fields!.find((f) => f.path === 'role')!.options).toContain('ประธานกรรมการ')
  })

  it('all five templates produce a form of a size a model can read', () => {
    for (const t of BUILT_IN_TEMPLATES) {
      const form = formOf(t.schema)
      expect(form.fields.length, t.key).toBeGreaterThan(3)
      expect(JSON.stringify(form.fields).length, t.key).toBeLessThan(16_000)
    }
  })
})

describe('a proposal is checked against the form before it is stored', () => {
  const fatherDay = [
    { type: 'set_field', path: ['subject'], value: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันพ่อแห่งชาติ ประจำปีการศึกษา 2569' },
    { type: 'set_field', path: ['rationale'], value: 'ด้วยโรงเรียนกำหนดจัดกิจกรรมวันพ่อแห่งชาติ เพื่อให้นักเรียนได้แสดงความกตัญญูกตเวที' },
    { type: 'set_field', path: ['activity', 'name'], value: 'กิจกรรมวันพ่อแห่งชาติ' },
    { type: 'set_field', path: ['activity', 'purpose'], value: '- เพื่อให้นักเรียนแสดงความกตัญญูต่อบิดา\n- เพื่อส่งเสริมความสัมพันธ์ระหว่างบ้านกับโรงเรียน' },
    { type: 'set_field', path: ['groups'], value: [
      { name: 'คณะกรรมการอำนวยการ', members: [{ staffId: S1, role: 'ประธานกรรมการ', name: 'ชื่อที่โมเดลพิมพ์เอง', position: 'ตำแหน่งที่โมเดลพิมพ์เอง' }], duties: [{ text: 'อำนวยการ กำกับ ดูแล และให้คำปรึกษา' }], subs: [] },
      { name: 'คณะกรรมการฝ่ายพิธีการ', members: [{ staffId: S2, role: 'กรรมการและเลขานุการ' }], duties: [{ text: 'จัดลำดับพิธีการและดำเนินรายการ' }], subs: [] },
    ] },
  ]

  it('names and positions are written from the directory — what the model typed for them is discarded', () => {
    const [, , , , groups] = prepare(order.schema, fatherDay)
    const value = groups.value as { members: Record<string, string>[] }[]
    expect(value[0].members[0]).toEqual({ role: 'ประธานกรรมการ', name: 'นายสมมติ ผู้บริหาร', firstName: 'นายสมมติ', lastName: 'ผู้บริหาร', position: 'ผู้อำนวยการโรงเรียน', staffId: S1, personSource: 'directory', asOf: '2026-12-01' })
    expect(value[1].members[0]).toMatchObject({ name: 'นางสมมติ ครูหนึ่ง', grade: 'คศ.2', standing: 'ชำนาญการ', learningArea: 'ภาษาไทย', role: 'กรรมการและเลขานุการ' })
    expect(staffIdsInCommands(fatherDay).sort()).toEqual([S1, S2])
  })

  it('the prepared proposal applies to a real draft with the Studio engine (the content lands in the document)', () => {
    const commands = prepare(order.schema, fatherDay) as unknown as DocumentCommand[]
    const after = applyCommand({ groups: [{ name: 'คณะกรรมการอำนวยการ', members: [], duties: [], subs: [] }] } as JsonObject, { type: 'batch', commands } as DocumentCommand, order.schema)
    expect(after.subject).toContain('วันพ่อแห่งชาติ')
    expect((after.activity as JsonObject).name).toBe('กิจกรรมวันพ่อแห่งชาติ')
    expect((after.groups as JsonObject[]).map((g) => g.name)).toEqual(['คณะกรรมการอำนวยการ', 'คณะกรรมการฝ่ายพิธีการ'])
  })

  it('refuses a typed name, an unknown staffId, and a person field set directly', () => {
    expect(refusal(order.schema, [{ type: 'add_block_item', path: ['groups', 0, 'members'], item: { name: 'นายแต่งขึ้น เอง', role: 'กรรมการ' } }])).toContain('ทะเบียนบุคลากร')
    expect(refusal(order.schema, [{ type: 'add_block_item', path: ['groups', 0, 'members'], item: { staffId: GHOST, role: 'กรรมการ' } }])).toContain('ไม่อยู่ในทะเบียน')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['signer', 'name'], value: 'นายแต่งขึ้น เอง' }])).toContain('ทะเบียนบุคลากร')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['signer'], value: { name: 'นายแต่งขึ้น เอง', position: 'ผู้อำนวยการ' } }])).toContain('ทะเบียนบุคลากร')
    expect(refusal(memo.schema, [{ type: 'batch', commands: [{ type: 'set_field', path: ['author'], value: { name: 'x' } }] }])).toContain('ทะเบียนบุคลากร')
    expect(() => staffIdsInCommands([{ type: 'add_block_item', path: ['m'], item: { staffId: 'abc' } }])).toThrow(DocumentInputError)
  })

  it('refuses unknown fields, wrong kinds, invented-looking dates and roles outside the options — and says what is allowed', () => {
    expect(refusal(order.schema, [{ type: 'set_field', path: ['title'], value: 'x' }])).toMatch(/ไม่มีช่อง "title".*subject/s)
    expect(refusal(order.schema, [{ type: 'set_field', path: ['issueDate'], value: '5 ธันวาคม 2569' }])).toContain('YYYY-MM-DD')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['groups'], value: 'ฝ่ายอำนวยการ' }])).toContain('array')
    expect(refusal(order.schema, [{ type: 'add_block_item', path: ['groups', 0, 'members'], item: { staffId: S1, role: 'หัวหน้าใหญ่' } }])).toContain('ประธานกรรมการ')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['groups'], value: [{ name: 'ฝ่าย', budget: 1 }] }])).toContain('ไม่มีช่อง "budget"')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['pageFormat'], value: {} }])).toContain('แก้ไม่ได้')
    expect(refusal(order.schema, [{ type: 'set_field', path: ['subject'], value: 'ก'.repeat(301) }])).toContain('ยาวเกิน')
  })

  it('accepts what a model commonly sends: a JSON text for a list, digits as text, a role-only patch; other commands pass through', () => {
    const [a, b, c, d] = prepare(order.schema, [
      { type: 'set_field', path: ['groups'], value: JSON.stringify([{ name: 'ฝ่ายสถานที่', members: [{ staffId: S2 }], duties: [{ text: 'จัดสถานที่' }] }]) },
      { type: 'set_field', path: ['academicYear'], value: '2569' },
      { type: 'update_block_item', path: ['groups', '0', 'members'], index: 0, patch: { role: 'กรรมการ' } },
      { type: 'shift_year', delta: 1 },
    ])
    expect((a.value as { members: { name: string }[] }[])[0].members[0].name).toBe('นางสมมติ ครูหนึ่ง')
    expect(b.value).toBe(2569)
    expect(c.patch).toEqual({ role: 'กรรมการ' })
    expect(d).toEqual({ type: 'shift_year', delta: 1 })
    expect(prepare(order.schema, [{ type: 'set_field', path: ['issueDate'], value: '2026-12-04' }])[0].value).toBe('2026-12-04')
  })

  it.each([
    ['วันแม่ — บันทึกข้อความขออนุญาตจัดกิจกรรม', memo, [{ type: 'set_field', path: ['subject'], value: 'ขออนุญาตจัดกิจกรรมวันแม่แห่งชาติ' }, { type: 'set_field', path: ['to'], value: 'ผู้อำนวยการโรงเรียน' }, { type: 'set_field', path: ['body'], value: 'ด้วยกลุ่มบริหารงานทั่วไปมีความประสงค์จัดกิจกรรมวันแม่แห่งชาติ' }, { type: 'set_field', path: ['items'], value: [{ text: 'กำหนดการ' }] }]],
    ['ไหว้ครู — หนังสือเชิญถึงหน่วยงานภายนอก', letter, [{ type: 'set_field', path: ['subject'], value: 'ขอเชิญร่วมพิธีไหว้ครู' }, { type: 'set_field', path: ['body'], value: 'ด้วยโรงเรียนกำหนดจัดพิธีไหว้ครู จึงขอเรียนเชิญท่านร่วมเป็นเกียรติ' }]],
    ['กีฬาสี — คำสั่งที่มีฝ่ายย่อย', order, [{ type: 'set_field', path: ['groups'], value: [{ name: 'คณะกรรมการฝ่ายจัดการแข่งขัน', members: [], duties: [{ text: 'จัดการแข่งขันกีฬาทุกประเภท' }], subs: [{ name: 'ฝ่ายกรีฑา', members: [{ staffId: S2, role: 'ประธานกรรมการ' }], duties: [{ text: 'จัดการแข่งขันกรีฑา' }] }] }] }]],
  ])('%s: accepted and applied to a draft', (_name, template, commands) => {
    const prepared = prepare(template.schema, commands) as unknown as DocumentCommand[]
    const after = applyCommand({} as JsonObject, { type: 'batch', commands: prepared } as DocumentCommand, template.schema)
    for (const c of commands) expect(after[c.path[0]], c.path[0]).toBeTruthy()
  })
})
