import { describe, expect, it } from 'vitest'

import type { CenterStudent } from './model'
import { buildScoreReportDefinition, type ScoreReportMeta } from './report-pdf'

let n = 0
const row = (over: Partial<CenterStudent> = {}): CenterStudent => {
  n++
  return {
    studentId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, studentCode: `9${String(n).padStart(4, '0')}`, number: n,
    firstName: `ทดลอง${n}`, lastName: 'ตัวอย่าง', classroomId: 'room-a', classroomName: 'ม.6/1', classroomIds: ['room-a'],
    objectiveState: 'confirmed', objective: 1800, scanResultId: 'r1', scanBatchId: 'b1', setLabel: '', keyVersion: 1, scanReviewedAt: null,
    scanPending: 0, scanSetAside: 0, scanIssues: [], openResultId: null, openBatchId: null,
    writtenState: 'complete', written: 800, writtenGraded: 2, writtenItems: 2, writtenRevision: 1, attendance: 'present',
    status: 'READY_TO_REVIEW', reasons: [], preliminary: 2600, total: 2600, fingerprint: 'f'.repeat(32),
    reviewedAt: null, reviewTotal: null, reviewStale: false, ...over,
  }
}


const meta: ScoreReportMeta = {
  title: 'สอบกลางภาค', subjectName: 'สังคมศึกษา', subjectCode: 'ส22103', examTypeLabel: 'กลางภาค', termLabel: 'ภาคเรียนที่ 2/2569',
  examDate: '2026-12-10', maxScore: 3000, objectiveMax: 2000, writtenMax: 1000, teacherName: 'ครูทดสอบ', generatedOn: new Date('2026-12-16T09:00:00'),
}
const text = (v: unknown): string => JSON.stringify(v).replace(/"text":/g, '').replace(/[{}[\]",]/g, '')

describe('score report PDF', () => {
  const a = row({ number: 1, total: 2600, status: 'REVIEWED' })
  const b = row({ number: 2, objective: 1700, writtenState: 'not_graded', written: null, total: null, preliminary: 1999, status: 'WAITING_FOR_WRITTEN' })
  const c = row({ number: 1, total: 2950, classroomId: 'room-b', classroomName: 'ม.6/2', classroomIds: ['room-b'], status: 'READY_TO_REVIEW' })

  it('puts each room on its own page, in the order the teacher sees', () => {
    const def = buildScoreReportDefinition([a, b, c], meta)
    const content = def.content as Array<{ pageBreak?: string }>
    expect(content).toHaveLength(2)
    expect(content[0].pageBreak).toBeUndefined()
    expect(content[1].pageBreak).toBe('before')
    expect(def.pageSize).toBe('A4')
  })

  it('prints a total only when it is complete and never prints the preliminary sum', () => {
    const t = text(buildScoreReportDefinition([a, b], meta).content)
    expect(t).toContain('26')
    expect(t).not.toContain('19.99')
    expect(t).toContain('ยังไม่ตรวจ')
    expect(t).toContain('รอกรอกคะแนนข้อเขียน')
  })

  it('marks complete but unconfirmed totals and shows the head, summary and signature', () => {
    const t = text(buildScoreReportDefinition([c], meta).content)
    expect(t).toContain('ยังไม่ยืนยัน')
    expect(t).toContain('ส22103')
    expect(t).toContain('ม.6/2')
    expect(t).toContain('ครูทดสอบ')
    expect(t).toContain('มีคะแนนรวมครบ 1 คน')
  })

  it('leaves out the objective or written column when the exam has no such part', () => {
    const def = buildScoreReportDefinition([a], { ...meta, writtenMax: null })
    expect(text(def.content)).not.toContain('อัตนัย')
  })

  it('still builds a file for an empty selection', () => {
    expect(text(buildScoreReportDefinition([], meta).content)).toContain('ไม่มีนักเรียน')
  })
})
