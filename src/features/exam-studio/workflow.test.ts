import { describe, expect, it } from 'vitest'

import { studioNav } from '@/features/exam-studio/studio-nav'
import { EXTRA_TOOLS, WORKFLOW_STEPS, examIdOfLocation, keepsRememberedExam, nextAction, progressOf, stepOfTool, stepStates, toolHref, type WorkflowFacts } from '@/features/exam-studio/workflow'

const ID = '11111111-2222-3333-4444-555555555555'
const base: WorkflowFacts = {
  status: 'ready', hasObjective: true, hasWritten: false, setCount: 1, students: 40,
  sheets: { active: 40 }, keys: { published: 1 },
  scan: { results: 40, scannedStudents: 40, todo: 0, unreadable: 0 },
  written: null,
  publication: { students: 40, ready: 40, pending: 0, incomplete: 0, exception: 0, published: 0, outdated: 0 },
}
const status = (f: WorkflowFacts) => Object.fromEntries(stepStates(f).map((s) => [s.key, s.status]))

describe('workflow steps', () => {
  it('places all thirteen Studio tools, each once, in the menu order', () => {
    const placed = [...WORKFLOW_STEPS.flatMap((s) => s.tools), ...EXTRA_TOOLS]
    expect(placed).toEqual(studioNav.map((i) => i.key))
    expect(stepOfTool('review')).toBe('mark')
    expect(stepOfTool('analytics')).toBeNull()
  })

  it('opens every tool on an existing route, carrying the exam', () => {
    expect(toolHref('scan', ID)).toBe(`/teacher/exams/scan?exam=${ID}`)
    expect(toolHref('scores', ID)).toBe(`/teacher/exams/${ID}/scores`)
    expect(toolHref('publication', ID)).toBe(`/teacher/exams/${ID}/publication`)
    expect(toolHref('edit', ID)).toBe(`/teacher/exams/${ID}/edit`)
    expect(toolHref('overview', ID)).toBe(`/teacher/exams?exam=${ID}`)
    expect(toolHref('overview', null)).toBe('/teacher/exams')
    expect(toolHref('key', null)).toBe('/teacher/exams/key')
    expect(toolHref('list', ID)).toBe('/teacher/exams/list')
  })

  it('reads the exam from the URL only when it is a real id', () => {
    expect(examIdOfLocation('/teacher/exams/scan', `?exam=${ID}`)).toBe(ID)
    expect(examIdOfLocation(`/teacher/exams/${ID}/scores`, '')).toBe(ID)
    expect(examIdOfLocation('/teacher/exams/scan', '')).toBeNull()
    expect(examIdOfLocation('/teacher/exams/list', '?exam=abc')).toBeNull()
    expect(keepsRememberedExam('/teacher/exams/scan/abc/review')).toBe(true)
    expect(keepsRememberedExam('/teacher/exams/paper')).toBe(true)
    expect(keepsRememberedExam('/teacher/exams/scan')).toBe(false)
    expect(keepsRememberedExam('/teacher/exams')).toBe(false)
  })
})

describe('step status from real facts', () => {
  it('a draft is still being prepared and its next action is to finish it', () => {
    const f = { ...base, status: 'draft' as const }
    expect(status(f).prepare).toBe('doing')
    expect(nextAction(f)?.tool).toBe('edit')
  })

  it('paper: none → doing → done', () => {
    expect(status({ ...base, sheets: { active: 0 }, keys: { published: 0 } }).paper).toBe('none')
    expect(status({ ...base, keys: { published: 0 } }).paper).toBe('doing')
    expect(status({ ...base, setCount: 2 }).paper).toBe('doing')
    expect(status(base).paper).toBe('done')
    expect(status({ ...base, hasObjective: false, hasWritten: true, written: { started: false, students: 0, complete: 0 } }).paper).toBe('optional')
  })

  it('marking: waiting reviews and unreadable sheets ask for attention; a partial scan is in progress', () => {
    expect(status({ ...base, scan: { results: 0, scannedStudents: 0, todo: 0, unreadable: 0 } }).mark).toBe('none')
    expect(status({ ...base, scan: { results: 12, scannedStudents: 12, todo: 0, unreadable: 0 } }).mark).toBe('doing')
    expect(status({ ...base, scan: { results: 40, scannedStudents: 40, todo: 3, unreadable: 0 } }).mark).toBe('fix')
    expect(status({ ...base, scan: { results: 41, scannedStudents: 40, todo: 0, unreadable: 1 } }).mark).toBe('fix')
    expect(status(base).mark).toBe('done')
  })

  it('marking of a mixed exam needs both parts', () => {
    const mixed = { ...base, hasWritten: true, written: { started: true, students: 40, complete: 10 } }
    expect(status(mixed).mark).toBe('doing')
    expect(status({ ...mixed, written: { started: true, students: 40, complete: 40 } }).mark).toBe('done')
    expect(nextAction(mixed)).toMatchObject({ tool: 'written', label: 'กรอกคะแนนข้อเขียน (เหลือ 30 คน)' })
  })

  it('never claims a status it could not read', () => {
    const f = { ...base, scan: null, publication: null }
    expect(status(f).mark).toBe('unknown')
    expect(status(f).scores).toBe('unknown')
    expect(status(f).publish).toBe('unknown')
    expect(nextAction(f)).toBeNull()
  })

  it('scores and publication follow the publication overview', () => {
    const p = base.publication!
    expect(status({ ...base, publication: { ...p, ready: 0, incomplete: 40 } }).scores).toBe('none')
    expect(status({ ...base, publication: { ...p, ready: 10, pending: 30 } }).scores).toBe('doing')
    expect(status({ ...base, publication: { ...p, ready: 39, exception: 1 } }).scores).toBe('fix')
    expect(status(base)).toMatchObject({ scores: 'done', publish: 'none' })
    expect(status({ ...base, publication: { ...p, ready: 20, published: 20 } }).publish).toBe('doing')
    expect(status({ ...base, publication: { ...p, ready: 0, published: 40 } }).publish).toBe('done')
    expect(status({ ...base, publication: { ...p, ready: 0, published: 40, outdated: 2 } }).publish).toBe('fix')
  })

  it('counts progress over the steps that apply', () => {
    expect(progressOf(stepStates(base))).toEqual({ done: 4, of: 5 })
    const written = { ...base, hasObjective: false, hasWritten: true, written: { started: true, students: 40, complete: 40 } }
    expect(progressOf(stepStates(written)).of).toBe(4)
  })
})

describe('next best action', () => {
  it('walks the workflow in order and only ever names a tool to open', () => {
    const p = base.publication!
    expect(nextAction({ ...base, sheets: { active: 0 } })?.tool).toBe('sheets')
    expect(nextAction({ ...base, keys: { published: 0 } })?.tool).toBe('key')
    expect(nextAction({ ...base, scan: { results: 40, scannedStudents: 40, todo: 5, unreadable: 0 } })).toMatchObject({ tool: 'scan', label: 'ตรวจทาน 5 แผ่น' })
    expect(nextAction({ ...base, scan: { results: 0, scannedStudents: 0, todo: 0, unreadable: 0 } })?.label).toBe('เริ่มสแกนกระดาษคำตอบ')
    expect(nextAction({ ...base, scan: { results: 30, scannedStudents: 30, todo: 0, unreadable: 0 } })?.label).toBe('สแกนต่อ (เหลือ 10 คน)')
    expect(nextAction({ ...base, publication: { ...p, ready: 0, pending: 40 } })).toMatchObject({ tool: 'scores', label: 'ยืนยันคะแนน 40 คน' })
    expect(nextAction(base)).toMatchObject({ tool: 'publication', label: 'เผยแพร่คะแนน 40 คน' })
    expect(nextAction({ ...base, publication: { ...p, ready: 0, published: 40, outdated: 1 } })?.label).toBe('เผยแพร่เวอร์ชันล่าสุด')
    expect(nextAction({ ...base, publication: { ...p, ready: 0, published: 40 } })?.tool).toBe('analytics')
    expect(nextAction({ ...base, status: 'archived' })).toBeNull()
  })
})
