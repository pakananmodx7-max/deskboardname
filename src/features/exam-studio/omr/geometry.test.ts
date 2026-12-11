import { describe, expect, it } from 'vitest'

import {
  BUBBLE_R, buildGeometry, capacityFor, checkGeometry, checkLayoutInput, geometryChecksum, MIN_ROW_PITCH, parseGeometry, planLayout, QR_MIN_MODULE_MM, serializeGeometry,
  type OmrLayoutInput,
} from './geometry'
import { mmToPt, mmToPx, PAPERS, ptToMm, pxToMm, sheetToPagePt, SHEET_H, SHEET_W } from './units'

const input = (questionCount: number, choiceCount: number, extra: Partial<OmrLayoutInput> = {}): OmrLayoutInput => ({ questionCount, choiceCount, choiceStyle: 'thai', setLabels: [], columns: 'auto', ...extra })

describe('units', () => {
  it('converts millimetres, points and pixels exactly', () => {
    expect(mmToPt(25.4)).toBeCloseTo(72, 10)
    expect(ptToMm(72)).toBeCloseTo(25.4, 10)
    expect(mmToPt(210)).toBeCloseTo(595.2756, 3)
    expect(mmToPt(297)).toBeCloseTo(841.8898, 3)
    expect(mmToPx(25.4, 300)).toBeCloseTo(300, 10)
    expect(pxToMm(mmToPx(148.5, 200), 200)).toBeCloseTo(148.5, 10)
  })

  it('A4 holds two sheets, one in each 148.5 mm half, and A5 holds one', () => {
    const a4 = PAPERS.a4x2
    expect([a4.width, a4.height, a4.cutY]).toEqual([210, 297, 148.5])
    expect(a4.slots).toHaveLength(2)
    for (const [i, s] of a4.slots.entries()) {
      expect(s.y).toBeGreaterThanOrEqual(i * 148.5)
      expect(s.y + SHEET_H).toBeLessThanOrEqual((i + 1) * 148.5)
    }
    expect([PAPERS.a5.width, PAPERS.a5.height]).toEqual([SHEET_W, SHEET_H])
    expect(PAPERS.a5.slots).toEqual([{ x: 0, y: 0 }])
  })

  it('maps a sheet point to the PDF page (origin bottom-left)', () => {
    const top = sheetToPagePt(PAPERS.a4x2, 0, 0, 0)
    expect(top.x).toBeCloseTo(0, 6)
    expect(top.y).toBeCloseTo(mmToPt(297 - 0.25), 6)
    const second = sheetToPagePt(PAPERS.a4x2, 1, 10, 20)
    expect(second.x).toBeCloseTo(mmToPt(10), 6)
    expect(second.y).toBeCloseTo(mmToPt(297 - 148.75 - 20), 6)
    expect(sheetToPagePt(PAPERS.a5, 0, 210, 148)).toEqual({ x: mmToPt(210), y: 0 })
  })
})

describe('answer sheet geometry', () => {
  for (const q of [1, 5, 10, 20, 30, 40, 50, 60]) {
    for (const c of [2, 3, 4, 5]) {
      it(`${q} questions × ${c} choices fits one half-A4 sheet and passes every measurement check`, () => {
        expect(checkLayoutInput(input(q, c))).toEqual([])
        const g = buildGeometry(input(q, c))
        expect(checkGeometry(g)).toEqual([])
        expect(g.pages).toHaveLength(1)
        expect(g.pages[0].bubbles).toHaveLength(q * c)
        expect(g.pages[0].labels.map((l) => l.q)).toEqual(Array.from({ length: q }, (_, i) => i + 1))
        expect(g.pages[0].rowPitch).toBeGreaterThanOrEqual(g.pages[0].rows > 1 ? MIN_ROW_PITCH : 0)
        expect(g.bubbleRadius).toBe(BUBBLE_R)
      })
    }
  }

  it('every choice of a question is on one line, left to right, in choice order', () => {
    const g = buildGeometry(input(40, 4))
    for (let q = 1; q <= 40; q++) {
      const row = g.pages[0].bubbles.filter((b) => b.q === q)
      expect(row.map((b) => b.c)).toEqual([0, 1, 2, 3])
      expect(new Set(row.map((b) => b.y)).size).toBe(1)
      expect(row.map((b) => b.x)).toEqual([...row.map((b) => b.x)].sort((a, b) => a - b))
    }
    expect(g.choiceLabels).toEqual(['ก', 'ข', 'ค', 'ง'])
    expect(buildGeometry(input(10, 5, { choiceStyle: 'latin' })).choiceLabels).toEqual(['A', 'B', 'C', 'D', 'E'])
  })

  it('never shrinks a bubble: more questions than one sheet holds become more pages, with a warning', () => {
    const cap = capacityFor(5)
    expect(planLayout(input(cap, 5)).pages).toBe(1)
    const issues = checkLayoutInput(input(cap + 1, 5))
    expect(issues).toHaveLength(1)
    expect(issues[0].level).toBe('warning')
    expect(issues[0].message).toContain('2 หน้า')
    const g = buildGeometry(input(100, 5))
    expect(g.pages).toHaveLength(2)
    expect(checkGeometry(g)).toEqual([])
    expect(g.bubbleRadius).toBe(BUBBLE_R)
    expect(g.pages[0].lastQuestion + 1).toBe(g.pages[1].firstQuestion)
    expect(g.pages[1].lastQuestion).toBe(100)
    expect(g.pages.flatMap((p) => p.bubbles)).toHaveLength(500)
  })

  it('refuses a count that would need more than four pages and bad choice counts', () => {
    expect(checkLayoutInput(input(400, 5)).some((i) => i.level === 'error')).toBe(true)
    expect(checkLayoutInput(input(20, 6)).some((i) => i.level === 'error')).toBe(true)
    expect(checkLayoutInput(input(0, 4)).some((i) => i.level === 'error')).toBe(true)
    expect(checkLayoutInput(input(20, 4, { setLabels: ['A', 'A'] })).some((i) => i.level === 'error')).toBe(true)
  })

  it('a fixed number of columns is honoured inside the possible range and reported when it is not', () => {
    expect(buildGeometry(input(40, 4, { columns: 5 })).pages[0].columns).toBe(5)
    expect(checkGeometry(buildGeometry(input(40, 4, { columns: 5 })))).toEqual([])
    expect(checkLayoutInput(input(60, 5, { columns: 1 }))[0].level).toBe('warning')
    expect(buildGeometry(input(60, 5, { columns: 1 })).pages[0].columns).toBe(4)
  })

  it('adds set bubbles only when the exam has two or more sets', () => {
    expect(buildGeometry(input(40, 4)).variant).toBeNull()
    expect(buildGeometry(input(40, 4, { setLabels: ['A'] })).variant).toBeNull()
    const g = buildGeometry(input(40, 4, { setLabels: ['A', 'B', 'C', 'D'] }))
    expect(g.variant?.labels).toEqual(['A', 'B', 'C', 'D'])
    expect(checkGeometry(g)).toEqual([])
  })

  it('marks, orientation bar and QR are fixed, asymmetric and clear of each other', () => {
    const g = buildGeometry(input(40, 4))
    expect(g.marks.tl).toEqual({ x: 8.5, y: 8.5 })
    expect(g.marks.br).toEqual({ x: 201.5, y: 139.5 })
    // the orientation bar exists next to the top-left mark only: a sheet turned 180° does not look the same
    expect(g.marks.orientation.x).toBeGreaterThan(g.marks.tl.x + g.marks.size / 2 + g.marks.quiet)
    expect(g.marks.orientation.y + g.marks.orientation.h).toBeLessThan(SHEET_H / 2)
    expect(g.qr.size / g.qr.modules).toBeGreaterThanOrEqual(QR_MIN_MODULE_MM)
    expect(g.qr.quiet).toBeCloseTo(4 * (g.qr.size / g.qr.modules), 6)
    expect(g.qr.x + g.qr.size + g.qr.quiet).toBeLessThanOrEqual(g.marks.tr.x - g.marks.size / 2)
  })

  it('the checks catch a damaged geometry', () => {
    const g = buildGeometry(input(20, 4))
    const moved = structuredClone(g)
    moved.pages[0].bubbles[1].x = moved.pages[0].bubbles[0].x + 1
    expect(checkGeometry(moved).join(' ')).toContain('ทับกัน')
    const lost = structuredClone(g)
    lost.pages[0].bubbles.pop()
    expect(checkGeometry(lost).join(' ')).toContain('จำนวนวงคำตอบ')
    const edge = structuredClone(g)
    edge.marks.tl.x = 3
    expect(checkGeometry(edge).join(' ')).toContain('เครื่องหมายมุม')
    const tiny = structuredClone(g)
    tiny.qr.size = 10
    expect(checkGeometry(tiny).join(' ')).toContain('QR')
  })

  it('serialises to the same text every time and the checksum follows the text', async () => {
    const a = serializeGeometry(buildGeometry(input(40, 4, { setLabels: ['A', 'B'] })))
    const b = serializeGeometry(buildGeometry(input(40, 4, { setLabels: ['A', 'B'] })))
    expect(a).toBe(b)
    expect(parseGeometry(a)).toEqual(buildGeometry(input(40, 4, { setLabels: ['A', 'B'] })))
    const sum = await geometryChecksum(a)
    expect(sum).toMatch(/^[0-9a-f]{64}$/)
    expect(await geometryChecksum(a)).toBe(sum)
    expect(await geometryChecksum(serializeGeometry(buildGeometry(input(41, 4, { setLabels: ['A', 'B'] }))))).not.toBe(sum)
    expect(() => parseGeometry('{"schema":"other"}')).toThrow()
  })
})
