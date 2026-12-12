import { describe, expect, it } from 'vitest'

import {
  NO_FILTER, applyFilter, buildCsv, countByStatus, csvCell, objectiveText, readyToReview, scanLink, statusText, writtenText,
  type CenterStudent,
} from './model'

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

describe('score centre labels', () => {
  it('shows a score only for a confirmed scan and a fully marked written part', () => {
    expect(objectiveText(row())).toBe('18')
    expect(objectiveText(row({ objectiveState: 'pending', objective: null }))).toBe('รอตรวจทาน')
    expect(objectiveText(row({ objectiveState: 'missing', objective: null }))).toBe('ยังไม่ได้สแกน')
    expect(objectiveText(row({ objectiveState: 'unsupported', objective: null }))).toBe('หลายหน้า')
    expect(writtenText(row({ writtenState: 'partial', written: 300, writtenGraded: 1 }))).toBe('ตรวจ 1/2 ข้อ')
    expect(writtenText(row({ writtenState: 'complete', written: 0 }))).toBe('0')
    expect(writtenText(row({ writtenState: 'not_graded', written: null }))).toBe('ยังไม่ตรวจ')
  })
  it('names absent and make-up students as such', () => {
    expect(statusText(row({ status: 'EXCEPTION', reasons: ['absent'] }))).toBe('ขาดสอบ')
    expect(statusText(row({ status: 'EXCEPTION', reasons: ['makeup'] }))).toBe('รอสอบเพิ่ม')
    expect(statusText(row({ status: 'EXCEPTION', reasons: ['absent', 'absent_but_scanned'] }))).toBe('ต้องแก้ไข')
  })
  it('links to the scan still waiting before the confirmed one', () => {
    expect(scanLink(row({ openResultId: 'p1', openBatchId: 'b9' }))).toContain('/scan/b9/review?scope=exam&sheet=p1')
    expect(scanLink(row())).toContain('/scan/b1/review?scope=exam&sheet=r1')
    expect(scanLink(row({ scanResultId: null, scanBatchId: null }))).toBeNull()
  })
})

describe('filter and sort', () => {
  const a = row({ number: 2, total: 2600 })
  const b = row({ number: 1, total: null, preliminary: 1800, status: 'WAITING_FOR_WRITTEN' })
  const c = row({ number: 3, total: 2950, classroomId: 'room-b', classroomName: 'ม.6/2', classroomIds: ['room-b'], status: 'REVIEWED' })
  const all = [a, b, c]
  it('sorts by room then number by default', () => {
    expect(applyFilter(all, NO_FILTER).map((r) => r.number)).toEqual([1, 2, 3])
  })
  it('puts students without a total last in both directions', () => {
    expect(applyFilter(all, { ...NO_FILTER, sort: 'total_desc' }).map((r) => r.number)).toEqual([3, 2, 1])
    expect(applyFilter(all, { ...NO_FILTER, sort: 'total_asc' }).map((r) => r.number)).toEqual([2, 3, 1])
  })
  it('filters by room, status, "not confirmed" and search', () => {
    expect(applyFilter(all, { ...NO_FILTER, room: 'room-b' })).toEqual([c])
    expect(applyFilter(all, { ...NO_FILTER, status: 'WAITING_FOR_WRITTEN' })).toEqual([b])
    expect(applyFilter(all, { ...NO_FILTER, status: 'not_reviewed' }).length).toBe(2)
    expect(applyFilter(all, { ...NO_FILTER, query: a.studentCode! })).toEqual([a])
  })
  it('a student in two rooms is found under either room but listed once', () => {
    const two = row({ classroomIds: ['room-a', 'room-b'], status: 'EXCEPTION', reasons: ['two_rooms'], total: null })
    expect(applyFilter([two], { ...NO_FILTER, room: 'room-b' })).toEqual([two])
    expect(applyFilter([two], NO_FILTER).length).toBe(1)
  })
  it('counts and the confirmable rows', () => {
    expect(countByStatus(all).READY_TO_REVIEW).toBe(1)
    expect(countByStatus(all).REVIEWED).toBe(1)
    expect(readyToReview(all)).toEqual([a])
  })
})

describe('CSV export', () => {
  it('never lets a cell become a formula', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`)
    expect(csvCell('-5')).toBe(`"'-5"`)
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell(null)).toBe('""')
  })
  it('puts a total only when complete and keeps a preliminary sum in its own column', () => {
    const csv = buildCsv([row({ total: 2600 }), row({ total: null, preliminary: 1800, status: 'WAITING_FOR_WRITTEN', writtenState: 'not_graded', written: null })],
      { title: 'กลางภาค', maxScore: 3000, objectiveMax: 2000, writtenMax: 1000, exportedAt: 'now' })
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const lines = csv.trim().split('\r\n')
    expect(lines[2]).toContain('คะแนนเบื้องต้น')
    const cells = (l: string) => l.slice(1, -1).split('","')
    const first = cells(lines[3])
    const second = cells(lines[4])
    expect(first[7]).toBe('26')
    expect(first[8]).toBe('30')
    expect(first[10]).toBe('')
    expect(second[7]).toBe('')
    expect(second[10]).toBe('18')
    expect(second[6]).toBe('ยังไม่ตรวจ')
  })
  it('keeps decimals exact (hundredths, no float sum)', () => {
    const csv = buildCsv([row({ objective: 1825, written: 575, total: 2400 })], { title: 't', maxScore: 3000, objectiveMax: 2000, writtenMax: 1000, exportedAt: '' })
    expect(csv).toContain('"18.25"')
    expect(csv).toContain('"5.75"')
  })
})
