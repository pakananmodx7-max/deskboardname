import { describe, expect, it } from 'vitest'

import { formatCents, isBlock, parseClipboard, parseMark, planPaste, tally, toCents, totalMax, type PasteStudent, type ScoreItem } from './model'

const items: ScoreItem[] = [
  { key: 'w1', label: '1', max: 300 },
  { key: 'w2', label: '2', max: 300 },
  { key: 'w3', label: '3', max: 400 },
]

describe('parseMark', () => {
  it('reads whole marks, zero and two decimals', () => {
    expect(parseMark('3', 300)).toEqual({ kind: 'ok', cents: 300 })
    expect(parseMark('0', 300)).toEqual({ kind: 'ok', cents: 0 })
    expect(parseMark('0.25', 300)).toEqual({ kind: 'ok', cents: 25 })
    expect(parseMark('0.75', 300)).toEqual({ kind: 'ok', cents: 75 })
    expect(parseMark('1.25', 300)).toEqual({ kind: 'ok', cents: 125 })
    expect(parseMark('.5', 300)).toEqual({ kind: 'ok', cents: 50 })
    expect(parseMark(' 2.1 ', 300)).toEqual({ kind: 'ok', cents: 210 })
  })
  it('treats blank as not graded, never as zero', () => {
    expect(parseMark('')).toEqual({ kind: 'empty' })
    expect(parseMark('   ')).toEqual({ kind: 'empty' })
  })
  it('accepts Thai digits', () => {
    expect(parseMark('๑.๒๕', 300)).toEqual({ kind: 'ok', cents: 125 })
  })
  it('refuses negatives, three decimals, text and marks over the maximum', () => {
    expect(parseMark('-1', 300)).toEqual({ kind: 'error', message: 'คะแนนติดลบไม่ได้' })
    expect(parseMark('1.255', 300)).toEqual({ kind: 'error', message: 'ทศนิยมได้ไม่เกิน 2 ตำแหน่ง' })
    expect(parseMark('abc', 300).kind).toBe('error')
    expect(parseMark('1,5', 300).kind).toBe('error')
    expect(parseMark('3.01', 300)).toEqual({ kind: 'error', message: 'เกินคะแนนเต็ม (3)' })
    expect(parseMark('3', 300).kind).toBe('ok')
  })
})

describe('formatCents / toCents', () => {
  it('formats hundredths without float noise', () => {
    expect(formatCents(125)).toBe('1.25')
    expect(formatCents(150)).toBe('1.5')
    expect(formatCents(300)).toBe('3')
    expect(formatCents(5)).toBe('0.05')
    expect(formatCents(null)).toBe('')
  })
  it('converts server numbers', () => {
    expect(toCents('1.25')).toBe(125)
    expect(toCents(0.1 + 0.2)).toBe(30)
    expect(toCents(null)).toBeNull()
    expect(toCents('')).toBeNull()
  })
})

describe('tally', () => {
  it('adds in hundredths so 0.1 + 0.2 is exactly 0.3', () => {
    const t = tally([{ key: 'a', label: 'a', max: 100 }, { key: 'b', label: 'b', max: 100 }], { a: 10, b: 20 }, 'present')
    expect(t).toEqual({ total: 30, graded: 2, count: 2, state: 'complete' })
  })
  it('marks partial, not graded, absent and make-up', () => {
    expect(tally(items, { w1: 25, w2: 75 }, 'present')).toEqual({ total: 100, graded: 2, count: 3, state: 'partial' })
    expect(tally(items, {}, 'present')).toEqual({ total: null, graded: 0, count: 3, state: 'not_graded' })
    expect(tally(items, { w1: 0, w2: 0, w3: 0 }, 'present')).toEqual({ total: 0, graded: 3, count: 3, state: 'complete' })
    expect(tally(items, {}, 'absent')).toEqual({ total: null, graded: 0, count: 3, state: 'absent' })
    expect(tally(items, {}, 'makeup').state).toBe('makeup')
  })
  it('sums the maximum', () => {
    expect(totalMax(items)).toBe(1000)
  })
})

describe('parseClipboard', () => {
  it('splits tabs and lines and drops the trailing empty line Excel adds', () => {
    expect(parseClipboard('1\t2\r\n3\t4\r\n')).toEqual([['1', '2'], ['3', '4']])
  })
  it('keeps quoted cells together', () => {
    expect(parseClipboard('"a\tb"\t1\n"say ""hi"""\t2')).toEqual([['a\tb', '1'], ['say "hi"', '2']])
  })
  it('keeps blank cells in place', () => {
    expect(parseClipboard('1\t\t3')).toEqual([['1', '', '3']])
  })
  it('tells a block from a single value', () => {
    expect(isBlock('1.5')).toBe(false)
    expect(isBlock('1.5\n')).toBe(false)
    expect(isBlock('1\t2')).toBe(true)
    expect(isBlock('1\n2')).toBe(true)
  })
})

describe('planPaste', () => {
  const s = (id: string, code: string, attendance: PasteStudent['attendance'] = 'present'): PasteStudent => ({ id, name: `นักเรียน ${id}`, code, number: null, attendance })
  const roster = [s('a', 'T001'), s('b', 'T002'), s('c', 'T003', 'absent')]
  const none = () => null

  it('places a block from the cell the teacher pasted into', () => {
    const p = planPaste({ grid: parseClipboard('1\t2\n0.5\t3'), visible: roster, roster, items, startRow: 0, startCol: 1, current: none })
    expect(p.byCode).toBe(false)
    expect(p.cells.map((c) => [c.studentId, c.key, c.cents])).toEqual([['a', 'w2', 100], ['a', 'w3', 200], ['b', 'w2', 50], ['b', 'w3', 300]])
    expect(p).toMatchObject({ changed: 4, students: 2, errors: 0, outside: 0 })
  })
  it('matches rows by student code and skips the name column', () => {
    const p = planPaste({ grid: parseClipboard('T002\tสมมติ หนึ่ง\t1\t2\t3\nT001\tสมมติ สอง\t0\t\t4'), visible: [], roster, items, startRow: 0, startCol: 0, current: none })
    expect(p.byCode).toBe(true)
    expect(p.cells.map((c) => [c.studentId, c.key, c.cents])).toEqual([['b', 'w1', 100], ['b', 'w2', 200], ['b', 'w3', 300], ['a', 'w1', 0], ['a', 'w3', 400]])
    expect(p.blanks).toBe(1)
  })
  it('reports unknown codes, cells outside the table, bad values and absent students', () => {
    const p = planPaste({ grid: parseClipboard('T001\t9\nT999\t1\nT003\t1'), visible: [], roster, items, startRow: 0, startCol: 0, current: none })
    expect(p.unknownCodes).toEqual(['T999'])
    expect(p.errors).toBe(2) // 9 > 3, and T003 is absent
    const wide = planPaste({ grid: parseClipboard('1\t1\t1\t1'), visible: roster, roster, items, startRow: 0, startCol: 0, current: none })
    expect(wide.outside).toBe(1)
    const low = planPaste({ grid: parseClipboard('1\n1\n1\n1'), visible: roster, roster, items, startRow: 1, startCol: 0, current: none })
    expect(low.outside).toBe(2)
  })
  it('counts only values that differ from what is there', () => {
    const p = planPaste({ grid: [['1', '2']], visible: roster, roster, items, startRow: 0, startCol: 0, current: (_id, key) => (key === 'w1' ? 100 : null) })
    expect(p.changed).toBe(1)
  })
})
