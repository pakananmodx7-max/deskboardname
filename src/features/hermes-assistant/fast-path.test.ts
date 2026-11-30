import { describe, expect, it } from 'vitest'

import { createStudioServices } from '@/features/smart-documents/studio-services'

import { fastAnswer, matchFastPath } from './fast-path'

describe('fast path: read-only questions answered from the database, no model call', () => {
  it('recognises only short questions about the school, the staff directory or the templates', () => {
    expect(matchFastPath('ข้อมูลโรงเรียนของฉันมีอะไรบ้าง')).toBe('school')
    expect(matchFastPath('ผู้อำนวยการคือใคร')).toBe('school')
    expect(matchFastPath('มีบุคลากรในทะเบียนกี่คน ใครบ้าง')).toBe('staff')
    expect(matchFastPath('มีแม่แบบเอกสารอะไรให้ใช้บ้าง')).toBe('templates')
  })
  it('anything that asks for work, is long, or is about something else goes to เมนเนม', () => {
    for (const q of [
      'ทำคำสั่งแต่งตั้งคณะกรรมการกีฬาสี',
      'เพิ่มครูในทะเบียนบุคลากร',
      'ช่วยสรุปข้อมูลโรงเรียนให้หน่อย',
      'ฉันมีห้องเรียนกี่ห้อง',
      'สวัสดี',
      'เปลี่ยนผู้อำนวยการเป็นใครดี',
      `ข้อมูลโรงเรียนมีอะไรบ้าง ${'และ'.repeat(40)}`,
    ]) expect(matchFastPath(q), q).toBeNull()
  })

  const sources = () => {
    const { api, registry } = createStudioServices(null)
    return {
      registry,
      templates: async () => {
        const names = new Map((await api.listCategories()).map((c) => [c.key, c.name]))
        return (await api.listTemplates()).map((t) => ({ name: t.name, category: names.get(t.categoryKey) ?? t.categoryKey }))
      },
    }
  }
  it('the school answer is the registry\'s own data, and what is empty is said to be empty — never filled in', async () => {
    const s = sources()
    const school = (await s.registry.get('school')!.search({}))[0]
    const answer = await fastAnswer('school', s)
    expect(answer).toContain(String(school.value.name))
    expect(answer).toContain('ผู้ลงนาม')
    const empty = { registry: { get: () => ({ search: async () => [] }) } as never, templates: async () => [] }
    expect(await fastAnswer('school', empty)).toContain('ยังไม่มีข้อมูลโรงเรียน')
    expect(await fastAnswer('staff', empty)).toContain('ยังไม่มีบุคลากร')
    expect(await fastAnswer('templates', empty)).toContain('ยังไม่มีแม่แบบ')
  })
  it('the staff answer counts and lists the active staff of the directory', async () => {
    const s = sources()
    const staff = await s.registry.get('staff')!.search({ filters: { status: 'active' }, limit: 500 })
    const answer = await fastAnswer('staff', s)
    expect(answer).toContain(`${staff.length} คน`)
    expect(answer).toContain(String(staff[0].value.name))
  })
  it('the template answer lists what can be used', async () => {
    const answer = await fastAnswer('templates', sources())
    expect(answer).toMatch(/แม่แบบที่ใช้ได้ \d+ แบบ/)
    expect(answer).toContain('บันทึกข้อความ')
  })
})
