import { describe, expect, it } from 'vitest'

import type { FieldMapping, JsonObject, RepeatableBlock } from '../core/index.ts'
import { renderDataFor } from './binding.ts'
import type { RenderItem } from './docx/fill.ts'
import { assignStarts, formatNumber, parseNumber } from './numbering.ts'

/** Global Numbering Engine — counters across blocks, cells and sections (invented data). */

const map = (id: string, fieldKey: string, formatter: string, extra: JsonObject = {}): FieldMapping => ({ id, fieldKey, targetKind: 'docx_bookmark', locator: { name: `sd_${id}`, ...extra }, formatter, blockKey: null, sortOrder: 0 })
const nums = (items: RenderItem[] | undefined, id: string) => (items ?? []).map((i) => i.fields[id])
const q = (n: number) => Array.from({ length: n }, (_, i) => ({ text: `ข้อ ${i}`, choices: [{ t: 'a' }, { t: 'b' }, { t: 'c' }, { t: 'd' }] }))

describe('number styles', () => {
  it('formats digits by the numeral style and letters by the list style', () => {
    expect(formatNumber(12, 'decimal', 'thai')).toBe('๑๒')
    expect(formatNumber(12, undefined, 'arabic')).toBe('12')
    expect([1, 2, 3, 4, 5].map((n) => formatNumber(n, 'thai-letter', 'thai')).join('')).toBe('กขคงจ')
    expect(formatNumber(3, 'lower-alpha', 'arabic') + formatNumber(3, 'upper-alpha', 'arabic')).toBe('cC')
    expect(parseNumber('๑๒.', 'decimal')).toBe(12)
    expect(parseNumber('ค)', 'thai-letter')).toBe(3)
  })
})

describe('questions spread over table cells keep one sequence', () => {
  // the paper is a two-column table: cell A holds 1–9, the cell written second in the file holds the
  // LAST questions, the third the middle ones — the reading order is given by `order`, not by the file
  const blocks: RepeatableBlock[] = [
    { key: 'qa', path: 'cellA', numbering: { counter: 'question', restart: 'document', order: 1 } },
    { key: 'qc', path: 'cellC', numbering: { counter: 'question', restart: 'document', order: 3 } },
    { key: 'qb', path: 'cellB', numbering: { counter: 'question', restart: 'document', order: 2 } },
    { key: 'qaChoices', path: 'cellA[].choices', numbering: { style: 'thai-letter' } },
  ]
  const mappings = [map('a', 'cellA[]', 'seq'), map('b', 'cellB[]', 'seq'), map('c', 'cellC[]', 'seq'), map('ch', 'cellA[].choices[]', 'seq')]
  const render = (a: number, b: number, c: number) => renderDataFor({ repeatableBlocks: blocks, mappings }, { cellA: q(a), cellB: q(b), cellC: q(c) }, 'arabic')

  it('1–9 | 10–18 | 19–20 regardless of where the cells sit in the file', () => {
    const r = render(9, 9, 2)
    expect(nums(r.blocks!.qa, 'a')).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    expect(nums(r.blocks!.qb, 'b')).toEqual(['10', '11', '12', '13', '14', '15', '16', '17', '18'])
    expect(nums(r.blocks!.qc, 'c')).toEqual(['19', '20'])
  })
  it('adding or removing a question in any cell renumbers everything after it — no duplicates', () => {
    const r = render(9, 13, 2)
    const all = [...nums(r.blocks!.qa, 'a'), ...nums(r.blocks!.qb, 'b'), ...nums(r.blocks!.qc, 'c')]
    expect(all).toEqual(Array.from({ length: 24 }, (_, i) => String(i + 1)))
    expect(nums(render(3, 0, 2).blocks!.qc, 'c')).toEqual(['4', '5'])
  })
  it('choices are lettered ก ข ค ง and start again in every question', () => {
    const r = render(2, 0, 0)
    expect(nums(r.blocks!.qa[0].blocks!.qaChoices, 'ch')).toEqual(['ก', 'ข', 'ค', 'ง'])
    expect(nums(r.blocks!.qa[1].blocks!.qaChoices, 'ch')).toEqual(['ก', 'ข', 'ค', 'ง'])
  })
})

describe('sections: numbers restart in each part when the template says so', () => {
  const mappings = [map('s', 'parts[]', 'seq'), map('q', 'parts[].questions[]', 'seq', { numerals: 'thai' }), map('x', 'parts[].extra[]', 'seq')]
  const data = { parts: [{ questions: q(3), extra: q(2) }, { questions: q(2), extra: q(1) }] }
  it('restart per part (default "parent")', () => {
    const r = renderDataFor({ repeatableBlocks: [{ key: 'parts', path: 'parts' }, { key: 'questions', path: 'parts[].questions' }, { key: 'extra', path: 'parts[].extra' }], mappings }, data, 'arabic')
    expect(r.blocks!.parts.map((p) => nums(p.blocks!.questions, 'q'))).toEqual([['๑', '๒', '๓'], ['๑', '๒']])
  })
  it('one sequence through all parts, and two blocks of a part sharing it', () => {
    const blocks: RepeatableBlock[] = [
      { key: 'parts', path: 'parts' },
      { key: 'questions', path: 'parts[].questions', numbering: { counter: 'q', restart: 'document' } },
      { key: 'extra', path: 'parts[].extra', numbering: { counter: 'q', restart: 'document' } },
    ]
    const r = renderDataFor({ repeatableBlocks: blocks, mappings }, data, 'arabic')
    expect(r.blocks!.parts.map((p) => [nums(p.blocks!.questions, 'q'), nums(p.blocks!.extra, 'x')])).toEqual([[['๑', '๒', '๓'], ['4', '5']], [['๖', '๗'], ['8']]])
  })
  it('a start number other than 1', () => {
    const r = renderDataFor({ repeatableBlocks: [{ key: 'parts', path: 'parts', numbering: { start: 3 } }], mappings: [map('s', 'parts[]', 'seq')] }, data, 'thai')
    expect(nums(r.blocks!.parts, 's')).toEqual(['๓', '๔'])
  })
})

describe('committees: main groups, sub-groups, people and duties', () => {
  const blocks: RepeatableBlock[] = [
    { key: 'groups', path: 'groups' },
    { key: 'subs', path: 'groups[].subs' },
    { key: 'members', path: 'groups[].subs[].members' },
    { key: 'direct', path: 'groups[].members' },
    { key: 'duties', path: 'groups[].duties' },
  ]
  const mappings = [map('g', 'groups[]', 'seq'), map('s', 'groups[].subs[]', 'seq-path'), map('m', 'groups[].subs[].members[]', 'seq-path'), map('d', 'groups[].members[]', 'seq-path'), map('du', 'groups[].duties[]', 'seq')]
  const person = { name: 'x' }
  const data = {
    groups: [
      { subs: [], members: [person, person, person], duties: [{}, {}] },
      { subs: [{ members: [person, person] }, { members: [person, person, person] }], members: [], duties: [{}] },
      { subs: [], members: [person], duties: [] },
    ],
  }
  it('2 → 2.1, 2.2 → 2.1.1 … and duties 1, 2 in each group', () => {
    const r = renderDataFor({ repeatableBlocks: blocks, mappings }, data, 'arabic')
    const g = r.blocks!.groups
    expect(nums(g, 'g')).toEqual(['1', '2', '3'])
    expect(nums(g[0].blocks!.direct, 'd')).toEqual(['1.1', '1.2', '1.3'])
    expect(nums(g[1].blocks!.subs, 's')).toEqual(['2.1', '2.2'])
    expect(nums(g[1].blocks!.subs[1].blocks!.members, 'm')).toEqual(['2.2.1', '2.2.2', '2.2.3'])
    expect(nums(g[2].blocks!.direct, 'd')).toEqual(['3.1'])
    expect(g.map((x) => nums(x.blocks!.duties, 'du'))).toEqual([['1', '2'], ['1'], []])
  })
  it('Thai numerals for the whole path', () => {
    const r = renderDataFor({ repeatableBlocks: blocks, mappings }, data, 'thai')
    expect(nums(r.blocks!.groups[1].blocks!.subs[0].blocks!.members, 'm')).toEqual(['๒.๑.๑', '๒.๑.๒'])
  })
  it('people numbered through the whole document, restarting only where the template says', () => {
    const through = blocks.map((b) => (b.key === 'members' || b.key === 'direct' ? { ...b, numbering: { counter: 'person', restart: 'document' as const } } : b))
    const r = renderDataFor({ repeatableBlocks: through, mappings: [map('m', 'groups[].subs[].members[]', 'seq'), map('d', 'groups[].members[]', 'seq')] }, data, 'arabic')
    const g = r.blocks!.groups
    // blocks sharing a counter are numbered in the order their lists occur in the document
    expect(nums(g[0].blocks!.direct, 'd')).toEqual(['1', '2', '3'])
    expect([...nums(g[1].blocks!.subs[0].blocks!.members, 'm'), ...nums(g[1].blocks!.subs[1].blocks!.members, 'm')]).toEqual(['4', '5', '6', '7', '8'])
    expect(nums(g[2].blocks!.direct, 'd')).toEqual(['9'])
    const perGroup = blocks.map((b) => (b.key === 'members' ? { ...b, numbering: { restart: 'groups' } } : b))
    const r2 = renderDataFor({ repeatableBlocks: perGroup, mappings: [map('m', 'groups[].subs[].members[]', 'seq')] }, data, 'arabic')
    expect(r2.blocks!.groups[1].blocks!.subs.map((s) => nums(s.blocks!.members, 'm'))).toEqual([['1', '2'], ['3', '4', '5']])
  })
})

describe('assignStarts', () => {
  it('rejects a restart scope that does not exist', () => {
    expect(() => assignStarts([{ key: 'a', parent: null, numbering: { restart: 'nope' } }], [{ block: 'a', parentPath: '', count: 1 }])).toThrow(/ไม่มีอยู่/)
  })
})
