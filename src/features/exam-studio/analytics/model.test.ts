import { describe, expect, it } from 'vitest'

import type { CenterStudent, ScoreCenter } from '@/features/exam-studio/score-center/model'

import { analyze, buildAnalyticsCsv, type AnalyticsInput, type ScanDetail } from './model'
import { kr20, summarize } from './stats'

// Fictional fixture only (no real names): 2 rooms, objective 10 questions (set A and B) + written 2 questions.
const ROOM_A = 'room-a'
const ROOM_B = 'room-b'

function student(i: number, patch: Partial<CenterStudent> = {}): CenterStudent {
  return {
    studentId: `st-${String(i).padStart(3, '0')}`, studentCode: `T${i}`, number: i, firstName: `ทดสอบ${i}`, lastName: 'ตัวอย่าง',
    classroomId: i % 2 ? ROOM_A : ROOM_B, classroomName: i % 2 ? 'ห้อง ก' : 'ห้อง ข', classroomIds: [i % 2 ? ROOM_A : ROOM_B],
    objectiveState: 'confirmed', objective: null, scanResultId: `scan-${i}`, scanBatchId: 'b1', setLabel: 'A', keyVersion: 1, scanReviewedAt: null,
    scanPending: 0, scanSetAside: 0, scanIssues: [], openResultId: null, openBatchId: null,
    writtenState: 'complete', written: null, writtenGraded: 2, writtenItems: 2, writtenRevision: 1, attendance: 'present',
    status: 'READY_TO_REVIEW', reasons: [], preliminary: null, total: null, fingerprint: 'f', reviewedAt: null, reviewTotal: null, reviewStale: false,
    ...patch,
  }
}

const KEY = [1, 2, 3, 4, 1, 2, 3, 4, 1, 2]
/** a confirmed scan: `right` questions correct (the first ones), the rest answered with the next choice */
function scan(i: number, right: number, set = 'A', extra: Partial<Record<number, { outcome: string; corrected?: number }>> = {}): ScanDetail {
  return {
    resultId: `scan-${i}`, studentId: `st-${String(i).padStart(3, '0')}`, setLabel: set, keyVersionId: `kv-${set}`,
    questions: KEY.map((k, j) => {
      const q = j + 1
      const x = extra[q]
      if (x) return { q, read: k, corrected: x.corrected ?? null, key: k, outcome: x.outcome }
      const ok = j < right
      return { q, read: ok ? k : (k % 4) + 1, corrected: null, key: k, outcome: ok ? 'correct' : 'wrong' }
    }),
  }
}

function fixture(): AnalyticsInput {
  const students: CenterStudent[] = []
  const scans: ScanDetail[] = []
  const rows = new Map<string, { marks: Record<string, number>; attendance: 'present' | 'absent' | 'makeup' }>()
  // 24 complete students: objective = right × 100 (10 q = 10 points), written = w1 + w2 (5 + 10 points)
  for (let i = 1; i <= 24; i++) {
    const right = i % 11
    const w1 = (i * 37) % 501
    const w2 = (i * 53) % 1001
    students.push(student(i, { objective: right * 100, written: w1 + w2, total: right * 100 + w1 + w2 }))
    scans.push(scan(i, right))
    rows.set(`st-${String(i).padStart(3, '0')}`, { marks: { q1: w1, q2: w2 }, attendance: 'present' })
  }
  // not complete: absent, make-up, waiting for scan, written incomplete, an exception
  students.push(student(25, { attendance: 'absent', reasons: ['absent'], status: 'EXCEPTION', writtenState: 'absent', objectiveState: 'none', scanResultId: null }))
  students.push(student(26, { attendance: 'makeup', reasons: ['makeup'], status: 'EXCEPTION', writtenState: 'makeup', objectiveState: 'none', scanResultId: null }))
  students.push(student(27, { status: 'WAITING_FOR_SCAN', objectiveState: 'none', scanResultId: null, written: 700 }))
  students.push(student(28, { status: 'WRITTEN_INCOMPLETE', writtenState: 'partial', objective: 900, preliminary: 900 }))
  scans.push(scan(28, 9))
  students.push(student(29, { status: 'EXCEPTION', reasons: ['two_rooms'], objective: 500 }))
  const center: ScoreCenter = {
    examId: 'exam-1', title: 'สอบกลางภาค ทดสอบ', format: 'mixed', status: 'ready', maxScore: 2500, setLabels: [], objectiveMax: 1000, writtenMax: 1500,
    sectionsSupported: true, writtenTable: true, unidentified: 0, outsideRoster: 0, looseBatchId: null,
    rooms: [{ classroomId: ROOM_A, name: 'ห้อง ก' }, { classroomId: ROOM_B, name: 'ห้อง ข' }], students,
  }
  return {
    center, scans,
    keyVersions: [{ id: 'kv-A', setLabel: 'A', version: 1, choiceCount: 4, choiceStyle: 'thai' }, { id: 'kv-B', setLabel: 'B', version: 1, choiceCount: 4, choiceStyle: 'latin' }],
    written: { items: [{ key: 'q1', label: 'ข้อ 1', max: 500 }, { key: 'q2', label: 'ข้อ 2', max: 1000 }], rows },
    published: new Map(),
    basis: 'draft', passPercent: 50,
  }
}

describe('who is counted', () => {
  it('only complete totals; the rest are counted apart by reason, never as zero', () => {
    const a = analyze(fixture())
    expect(a.roster).toBe(29)
    expect(a.included).toBe(24)
    expect(a.excluded).toEqual({ absent: 1, makeup: 1, waiting_scan: 1, written_incomplete: 1, exception: 1 })
    expect(a.absent).toBe(1)
    expect(a.makeup).toBe(1)
    expect(a.total!.n).toBe(24)
    expect(a.total!.min).toBeGreaterThanOrEqual(0)
    const totals = fixture().center.students.filter((s) => s.total !== null).map((s) => s.total!)
    expect(a.total).toEqual(summarize(totals))
    expect(a.distribution.reduce((s, b) => s + b.count, 0)).toBe(24)
    expect(a.pass.pass + a.pass.fail).toBe(24)
  })

  it('objective and written means use the same students as the total', () => {
    const a = analyze(fixture())
    expect(a.objective!.n).toBe(24)
    expect(a.written!.n).toBe(24)
    expect(a.objective!.mean + a.written!.mean).toBeCloseTo(a.total!.mean, 9)
  })

  it('rooms: each student once, under their room, absent shown per room', () => {
    const a = analyze(fixture())
    expect(a.rooms.map((r) => r.name)).toEqual(['ห้อง ก', 'ห้อง ข'])
    expect(a.rooms.reduce((s, r) => s + r.roster, 0)).toBe(29)
    expect(a.rooms.reduce((s, r) => s + (r.summary?.n ?? 0), 0)).toBe(24)
    expect(a.rooms.find((r) => r.classroomId === ROOM_A)!.absent).toBe(1) // student 25 is odd → room A
  })

  it('the pass mark follows the chosen percentage', () => {
    const f = fixture()
    expect(analyze({ ...f, passPercent: 50 }).passMark).toBe(1250)
    expect(analyze({ ...f, passPercent: 0 }).pass.fail).toBe(0)
    expect(analyze({ ...f, passPercent: 100 }).pass.pass).toBe(f.center.students.filter((s) => s.total === 2500).length)
  })
})

describe('item analysis', () => {
  it('uses only confirmed scans of counted students; incomplete students are left out', () => {
    const a = analyze(fixture())
    expect(a.sets).toHaveLength(1)
    expect(a.sets[0].n).toBe(24) // student 28's scan is confirmed but the student is not complete
    expect(a.sets[0].items).toHaveLength(10)
    expect(a.sets[0].items[0].n).toBe(24)
  })

  it('KR-20 equals the reference computed from the same right/wrong matrix', () => {
    const a = analyze(fixture())
    const m = Array.from({ length: 24 }, (_, s) => KEY.map((_, j) => (j < (s + 1) % 11 ? 1 : 0)))
    expect(a.sets[0].kr20).toBeCloseTo(kr20(m)!, 12)
    expect(a.sets[0].krN).toBe(24)
  })

  it('sets are analysed apart; cancelled questions are left out', () => {
    const f = fixture()
    for (const s of f.scans) if (Number(s.studentId.slice(3)) % 3 === 0) { s.setLabel = 'B'; s.keyVersionId = 'kv-B' }
    for (const s of f.scans) s.questions[9] = { ...s.questions[9], outcome: 'cancelled' }
    const a = analyze(f)
    expect(a.sets.map((s) => s.setLabel)).toEqual(['A', 'B'])
    expect(a.sets[0].n + a.sets[1].n).toBe(24)
    expect(a.sets[1].choiceStyle).toBe('latin')
    expect(a.sets.every((s) => s.cancelled.join() === '10' && s.items.length === 9)).toBe(true)
  })

  it('a question voided for one student is left out for that student only, and does not push them down', () => {
    const f = fixture()
    // student 10 answered 10 right; the teacher voided q10 (full marks) → 9 of 9 right = top
    const i = f.scans.findIndex((s) => s.studentId === 'st-010')
    f.scans[i] = scan(10, 9, 'A', { 10: { outcome: 'void_full', corrected: -3 } })
    const a = analyze(f)
    expect(a.sets[0].items[9].n).toBe(23)
    expect(a.sets[0].items[0].n).toBe(24)
    expect(a.sets[0].krN).toBe(23) // KR-20 only from students with every question
  })

  it('a question scored against two different keys shows counts but no indices', () => {
    const f = fixture()
    for (const s of f.scans.slice(0, 12)) s.questions[0] = { ...s.questions[0], key: 2 }
    const a = analyze(f)
    expect(a.sets[0].keyChanged).toEqual([1])
    expect(a.sets[0].items[0].p).toBeNull()
    expect(a.sets[0].items[0].flags).toEqual(['key_changed'])
  })

  it('written items: alpha and indices from students with every mark', () => {
    const a = analyze(fixture())
    expect(a.writtenItems!.n).toBe(24)
    expect(a.writtenItems!.items.map((x) => x.key)).toEqual(['q1', 'q2'])
    expect(a.writtenItems!.alpha).not.toBeNaN()
  })
})

describe('draft and published are kept apart', () => {
  it('published basis: snapshot scores only; parts only from students unchanged since publishing', () => {
    const f = fixture()
    const pub = new Map<string, number>()
    const complete = f.center.students.filter((s) => s.total !== null)
    complete.slice(0, 10).forEach((s) => pub.set(s.studentId, s.total!))
    pub.set(complete[10].studentId, complete[10].total! - 100) // changed after publishing
    const a = analyze({ ...f, published: pub, basis: 'published' })
    expect(a.included).toBe(11)
    expect(a.total!.n).toBe(11)
    expect(a.excluded.not_published).toBe(13)
    expect(a.partN).toBe(10)
    expect(a.objective!.n).toBe(10)
    expect(a.sets[0].n).toBe(10)
    expect(a.publishedDiffers).toBe(1)
    expect(a.total!.mean).toBeCloseTo([...pub.values()].reduce((s, x) => s + x, 0) / 11, 9)
  })

  it('nothing published → nobody counted, nothing invented', () => {
    const a = analyze({ ...fixture(), basis: 'published' })
    expect(a.included).toBe(0)
    expect(a.total).toBeNull()
    expect(a.sets).toEqual([])
    expect(a.pass.passShare).toBeNull()
  })

  it('publication not installed is reported as such', () => {
    expect(analyze({ ...fixture(), published: null }).publishedInstalled).toBe(false)
  })
})

describe('edge cases', () => {
  it('an exam without students', () => {
    const f = fixture()
    const a = analyze({ ...f, center: { ...f.center, students: [] }, scans: [] })
    expect(a.roster).toBe(0)
    expect(a.total).toBeNull()
    expect(a.rooms.every((r) => r.summary === null)).toBe(true)
    expect(a.small).toBe(true)
  })

  it('everybody with the same score', () => {
    const f = fixture()
    const center = { ...f.center, students: f.center.students.map((s) => (s.total !== null ? { ...s, objective: 500, written: 700, total: 1200 } : s)) }
    const scans = f.scans.map((s) => scan(Number(s.studentId.slice(3)), 5))
    const a = analyze({ ...f, center, scans, written: null })
    expect(a.total!.sd).toBe(0)
    expect(a.sets[0].kr20).toBeNull()
    expect(a.sets[0].items[0].r).toBeNull()
  })

  it('a small group is marked as such', () => {
    const f = fixture()
    expect(analyze(f).small).toBe(true) // 24 < 30
  })
})

describe('export', () => {
  it('aggregates only: no names, codes or ids; BOM; numbers stay numbers', () => {
    const a = analyze(fixture())
    const csv = buildAnalyticsCsv(a, { title: '=HYPERLINK("x")', exportedAt: '1/1/2569', passPercent: 50 })
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).not.toMatch(/ทดสอบ\d|T\d+,|st-\d/)
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(csv).toContain('KR-20')
    expect(csv).toContain("Cronbach's alpha")
    expect(csv).not.toMatch(/'-\d/)
  })
})
