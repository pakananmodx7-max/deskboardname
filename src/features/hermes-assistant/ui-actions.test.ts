import { describe, expect, it } from 'vitest'

import { answerNavigation, matchNavigation, type DocumentRow } from './navigation'
import { parseActions, routeFor, toAction, UI_TARGETS } from './ui-actions'

/** Structured UI Actions: a fixed list of targets, validated; and navigation understood without a model. */

const D1 = '11111111-1111-4111-8111-111111111111'
const D2 = '22222222-2222-4222-8222-222222222222'
const D3 = '33333333-3333-4333-8333-333333333333'
const docs: DocumentRow[] = [
  { id: D1, title: 'คำสั่งแต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันพ่อแห่งชาติ', categoryKey: 'official_order', status: 'draft', updatedAt: '2026-12-01T10:00:00Z' },
  { id: D2, title: 'คำสั่งแต่งตั้งคณะกรรมการกีฬาสี', categoryKey: 'official_order', status: 'final', updatedAt: '2026-11-20T10:00:00Z' },
  { id: D3, title: 'แผนการสอน การงานอาชีพ เรื่อง ความปลอดภัย', categoryKey: 'lesson_plan', status: 'draft', updatedAt: '2026-11-25T10:00:00Z' },
]

describe('UI Actions are data from a fixed list', () => {
  it('every target has a route inside the teacher area', () => {
    for (const target of UI_TARGETS) {
      const route = routeFor({ type: 'open', target, documentId: D1 })
      expect(route, target).toMatch(/^\/teacher\/[a-z/?=&-]+/)
    }
    expect(routeFor({ type: 'open', target: 'document', documentId: D1 })).toBe(`/teacher/documents/studio?doc=${D1}`)
  })

  it('refuses everything else: unknown targets, other types, bad ids, addresses, code', () => {
    for (const bad of [
      null, 'open', [], { type: 'run', target: 'dashboard' }, { type: 'open', target: 'admin' }, { type: 'open', target: 'document' },
      { type: 'open', target: 'document', documentId: 'abc' }, { type: 'open', target: 'document', documentId: `${D1}&x=1` },
      { type: 'open', target: 'https://example.com' }, { type: 'open', target: '__proto__' }, { type: 'open', target: 'javascript:alert(1)' },
    ]) expect(toAction(bad), JSON.stringify(bad)).toBeNull()
    // extra keys are dropped: a url or a script in an action goes nowhere
    expect(toAction({ type: 'open', target: 'dashboard', url: 'https://example.com', script: 'alert(1)' })).toEqual({ type: 'open', target: 'dashboard' })
  })

  it('reads action lines out of a reply, shows the text without them, keeps at most six valid ones', () => {
    const reply = `เปิดให้แล้วครับ\n<<CLASSN_ACTION {"type":"open","target":"document","documentId":"${D1}"}>>`
    expect(parseActions(reply)).toEqual({ text: 'เปิดให้แล้วครับ', actions: [{ type: 'open', target: 'document', documentId: D1 }] })
    const mixed = parseActions(`เลือกได้เลย <<CLASSN_ACTION {"type":"open","target":"document","documentId":"${D1}","label":"ฉบับ ก"}>> <<CLASSN_ACTION {"type":"open","target":"nowhere"}>> <<CLASSN_ACTION not json>> <<CLASSN_ACTION {"type":"open","target":"document","documentId":"${D1}"}>>`)
    expect(mixed.actions).toEqual([{ type: 'open', target: 'document', documentId: D1, label: 'ฉบับ ก' }])
    expect(mixed.text).not.toContain('CLASSN_ACTION')
    const many = parseActions(UI_TARGETS.filter((t) => t !== 'document').map((t) => `<<CLASSN_ACTION {"type":"open","target":"${t}"}>>`).join('\n'))
    expect(many.actions).toHaveLength(6)
    expect(parseActions('ข้อความธรรมดา [ลิงก์](https://example.com)')).toEqual({ text: 'ข้อความธรรมดา [ลิงก์](https://example.com)', actions: [] })
  })
})

describe('navigation without a model', () => {
  it.each([
    ['พาไปหน้าทะเบียนบุคลากร', { kind: 'page', target: 'staff_directory' }],
    ['เปิดทะเบียนบุคลากรหน่อย', { kind: 'page', target: 'staff_directory' }],
    ['ไปที่หน้าปฏิทิน', { kind: 'page', target: 'calendar' }],
    ['เปิดคลังเอกสาร', { kind: 'page', target: 'documents' }],
    ['เปิดคำสั่งวันพ่อ', { kind: 'document', category: 'official_order', words: ['วันพ่อ'], latest: false }],
    ['เปิดแผนการสอนล่าสุด', { kind: 'document', category: 'lesson_plan', words: [], latest: true }],
    ['เปิดเอกสารล่าสุดให้หน่อยครับ', { kind: 'document', category: null, words: [], latest: true }],
    ['เปิดคำสั่งแต่งตั้งกรรมการกีฬาสี', { kind: 'document', category: 'official_order', words: ['กีฬาสี'], latest: false }],
  ])('%s', (prompt, intent) => {
    expect(matchNavigation(prompt, false)).toEqual(intent)
  })

  it('is not navigation: addresses, requests to do something, questions — those go to the assistant', () => {
    for (const prompt of ['เปิดหน้า http://169.254.169.254/', 'เปิด https://example.com', 'จะจัดงานวันพ่อ ช่วยจัดให้หน่อย', 'ช่วยทำคำสั่งแต่งตั้งกรรมการ', 'ฉันมีห้องเรียนกี่ห้อง', 'เปิดเทอมวันไหน', 'เปิดรับสมัครนักเรียน', 'เปลี่ยนเรื่องเป็น ทดสอบ', 'เปิดคำสั่งวันพ่อแล้วเปลี่ยนประธานฝ่ายอาหารเป็นครูคนใหม่ให้ด้วยนะครับ ขอบคุณมากครับ']) {
      expect(matchNavigation(prompt, false), prompt).toBeNull()
    }
    expect(matchNavigation('เปิดเอกสารนี้', true)).toEqual({ kind: 'current' })
  })

  it('one match opens; several are offered; none is said plainly; a cancelled document is never offered', () => {
    const one = answerNavigation({ kind: 'document', category: 'official_order', words: ['วันพ่อ'], latest: false }, docs)
    expect(one.actions).toEqual([expect.objectContaining({ type: 'open', target: 'document', documentId: D1 })])
    const several = answerNavigation({ kind: 'document', category: 'official_order', words: [], latest: false }, docs)
    expect(several.actions.map((a) => a.documentId)).toEqual([D1, D2])
    expect(several.actions[0].label).toContain('ฉบับร่าง')
    expect(several.text).toContain('2 ฉบับ')
    expect(answerNavigation({ kind: 'document', category: 'official_order', words: [], latest: true }, docs).actions.map((a) => a.documentId)).toEqual([D1])
    expect(answerNavigation({ kind: 'document', category: null, words: [], latest: true }, docs).actions[0].documentId).toBe(D1)
    const none = answerNavigation({ kind: 'document', category: 'memo', words: [], latest: false }, docs)
    expect(none.text).toContain('ไม่พบ')
    expect(none.actions).toEqual([{ type: 'open', target: 'documents', label: 'เปิดคลังเอกสาร' }])
    expect(none.offerOnly).toBe(true) // a suggestion: shown as a button, never opened by itself
    expect(one.offerOnly).toBeUndefined()
    expect(answerNavigation({ kind: 'document', category: null, words: [], latest: true }, []).actions).toEqual([])
    expect(answerNavigation({ kind: 'document', category: 'official_order', words: ['วันพ่อ'], latest: false }, [{ ...docs[0], status: 'cancelled' }]).actions[0]?.target).not.toBe('document')
    expect(answerNavigation({ kind: 'page', target: 'staff_directory' }, [])).toEqual({ text: 'เปิดให้แล้วครับ', actions: [{ type: 'open', target: 'staff_directory' }] })
  })
})
