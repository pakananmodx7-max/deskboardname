import { describe, expect, it } from 'vitest'

import {
  MIN_N_FLAGS, MIN_N_INDICES, choiceItem, cronbachAlpha, distribution, groupSize, itemRest, kr20, markedItem, passFail, passMark, pearson,
  populationVariance, summarize, upperLower, verdictOf,
} from './stats'

/*
 * Reference values were computed independently with Python's `statistics` module (stdev, pvariance,
 * median) and a plain Pearson formula, on the same data, before these tests were written.
 */

// 12 examinees × 5 questions; key 1 2 3 4 2 (0 = blank, -1 = more than one mark)
const KEY = [1, 2, 3, 4, 2]
const RESP = [
  [1, 2, 3, 4, 2], [1, 2, 3, 4, 1], [1, 2, 3, 1, 2], [1, 2, 1, 4, 2], [1, 3, 3, 4, 2], [2, 2, 3, 4, 3],
  [1, 4, 2, 4, 1], [3, 2, 3, 2, 1], [1, 1, 1, 4, 0], [2, 3, 3, 1, 4], [4, 1, 2, 2, 1], [2, 4, 4, 3, -1],
]
const IDS = RESP.map((_, i) => `s${String(i).padStart(2, '0')}`)
const M: number[][] = RESP.map((r) => r.map((c, i) => (c === KEY[i] ? 1 : 0)))
const TOT = M.map((r) => r.reduce((s, x) => s + x, 0))

describe('summary statistics', () => {
  it('mean, sample S.D. and median match the reference', () => {
    const s = summarize([1200, 1500, 1800, 2000, 900, 1500])!
    expect(s.n).toBe(6)
    expect(s.mean).toBeCloseTo(1483.3333333333, 8)
    expect(s.sd).toBeCloseTo(397.0726214015097, 8)
    expect(s.median).toBe(1500)
    expect(s.min).toBe(900)
    expect(s.max).toBe(2000)
  })

  it('nobody → null; one person → no S.D.', () => {
    expect(summarize([])).toBeNull()
    const one = summarize([1750])!
    expect(one.mean).toBe(1750)
    expect(one.sd).toBeNull()
    expect(one.median).toBe(1750)
  })

  it('everybody equal → S.D. 0, not NaN', () => {
    const s = summarize([1500, 1500, 1500, 1500])!
    expect(s.sd).toBe(0)
    expect(populationVariance([1500, 1500, 1500])).toBe(0)
  })

  it('decimal scores stay exact in hundredths (0.25 + 0.75 + 1.25)', () => {
    const s = summarize([25, 75, 125])!
    expect(s.mean).toBe(75)
    expect(s.sd).toBe(50)
  })
})

describe('distribution and pass/fail', () => {
  it('ten bands of the full marks; full marks fall in the last band', () => {
    const bins = distribution([0, 299, 300, 1499, 1500, 2950, 3000], 3000)
    expect(bins).toHaveLength(10)
    expect(bins.map((b) => b.count)).toEqual([2, 1, 0, 0, 1, 1, 0, 0, 0, 2])
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(7)
  })

  it('out-of-range scores are never dropped', () => {
    const bins = distribution([-100, 3100], 3000)
    expect(bins[0].count).toBe(1)
    expect(bins[9].count).toBe(1)
    expect(distribution([100], 0).every((b) => b.count === 0)).toBe(true)
  })

  it('pass mark is ≥ the percentage of full marks, rounded up to the hundredth', () => {
    expect(passMark(3000, 50)).toBe(1500)
    expect(passMark(2550, 50)).toBe(1275)
    expect(passMark(2501, 50)).toBe(1251)
    const pf = passFail([1499, 1500, 1501, 0], 1500)
    expect(pf).toEqual({ pass: 2, fail: 2, passShare: 0.5 })
    expect(passFail([], 1500).passShare).toBeNull()
  })
})

describe('reliability', () => {
  it('KR-20 matches the reference and equals alpha on right/wrong data', () => {
    expect(kr20(M)).toBeCloseTo(0.6671159029649596, 10)
    expect(cronbachAlpha(M)).toBeCloseTo(0.6671159029649596, 10)
  })

  it('no spread, one item or nobody → null (never NaN or Infinity)', () => {
    expect(kr20([[1, 1], [1, 1], [1, 1]])).toBeNull()
    expect(kr20([[1], [0]])).toBeNull()
    expect(kr20([])).toBeNull()
    expect(cronbachAlpha([[500, 500], [500, 500]])).toBeNull()
  })

  it('alpha of marked questions matches the reference', () => {
    const w = [[500, 1000], [400, 800], [450, 700], [300, 900], [250, 500], [200, 600], [100, 300], [350, 400], [0, 200], [500, 950]]
    expect(cronbachAlpha(w)).toBeCloseTo(0.8509501187648456, 10)
  })
})

describe('groups, D and r', () => {
  it('27% groups, at least one, never overlapping', () => {
    expect(groupSize(12)).toBe(3)
    expect(groupSize(10)).toBe(3)
    expect(groupSize(2)).toBe(1)
    expect(upperLower([5], ['a'])).toEqual({ upper: [], lower: [] })
    const g = upperLower([1, 1], ['b', 'a'])
    expect(g.upper).toEqual([1])
    expect(g.lower).toEqual([0])
  })

  it('ties are broken the same way every time', () => {
    const a = upperLower(TOT, IDS)
    const b = upperLower([...TOT], [...IDS])
    expect(a).toEqual(b)
    expect(a.upper).toEqual([0, 1, 2])
    expect(a.lower).toEqual([9, 10, 11])
  })

  it('Pearson is null without spread', () => {
    expect(pearson([1, 1, 1], [1, 2, 3])).toBeNull()
    expect(pearson([1], [1])).toBeNull()
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12)
    expect(itemRest([1, 0, 1, 0], [3, 1, 3, 1])).toBeCloseTo(1, 12)
  })
})

describe('multiple-choice items against the reference', () => {
  const ref = {
    p: [0.5833333333333334, 0.5, 0.5833333333333334, 0.5833333333333334, 0.3333333333333333],
    d: [1, 1, 0.6666666666666666, 0.6666666666666666, 0.6666666666666666],
    r: [0.5237229365663817, 0.4418360821684622, 0.23904572186687872, 0.37451267035941554, 0.5443310539518174],
  }
  const stats = KEY.map((k, i) =>
    choiceItem(i + 1, k, 4, RESP.map((r, s) => ({ key: IDS[s], choice: r[i], correct: r[i] === k })), TOT))

  it('P, D and corrected r per item', () => {
    stats.forEach((it, i) => {
      expect(it.n).toBe(12)
      expect(it.p).toBeCloseTo(ref.p[i], 12)
      expect(it.d).toBeCloseTo(ref.d[i], 12)
      expect(it.r).toBeCloseTo(ref.r[i], 12)
    })
  })

  it('distractor counts overall and in the upper and lower groups', () => {
    const q1 = stats[0].choices.map((c) => [c.choice, c.count, c.upper, c.lower])
    expect(q1).toEqual([[1, 7, 3, 0], [2, 3, 0, 2], [3, 1, 0, 0], [4, 1, 0, 1]])
    const q4 = stats[3].choices.map((c) => [c.choice, c.count, c.upper, c.lower])
    expect(q4).toEqual([[1, 2, 1, 1], [2, 2, 0, 1], [3, 1, 0, 1], [4, 7, 2, 0]])
    expect(stats[4].blank).toBe(1)
    expect(stats[4].multiple).toBe(1)
    expect(stats[0].choices.find((c) => c.isKey)?.choice).toBe(1)
  })

  it('12 examinees: indices are given, but no item is flagged or judged yet', () => {
    expect(stats.every((s) => s.flags.length === 0)).toBe(true)
    expect(stats.every((s) => s.verdict === 'insufficient')).toBe(true)
    expect(stats.every((s) => s.d !== null && s.r !== null)).toBe(true)
  })

  it('often blank, a distractor drawing the upper group, and a dead distractor', () => {
    // 20 examinees ranked by part score; key 1
    const ranks = Array.from({ length: 20 }, (_, i) => 20 - i)
    // strong 5 (upper group): 3 right, 2 chose 3 · middle 10: right · weak 5 (lower group): blank ×4, double ×1
    const choice = ranks.map((_, i) => (i < 3 ? 1 : i < 5 ? 3 : i < 15 ? 1 : i < 19 ? 0 : -1))
    const it = choiceItem(7, 1, 4, choice.map((c, i) => ({ key: `z${String(i).padStart(2, '0')}`, choice: c, correct: c === 1 })), ranks)
    expect(it.blank).toBe(4)
    expect(it.multiple).toBe(1)
    expect(it.flags).toContain('often_blank')
    expect(it.flags).toContain('attractive_distractor')
    expect(it.flags).toContain('dead_distractor') // choices 2 and 4: nobody
    expect(it.choices.map((c) => [c.choice, c.count, c.upper, c.lower])).toEqual([[1, 13, 3, 0], [2, 0, 0, 0], [3, 2, 2, 0], [4, 0, 0, 0]])
  })

  it('a key that the strong students miss is flagged as negative discrimination', () => {
    // key says 1; the strong half chose 2 and the weak half chose 1
    const ranks = Array.from({ length: 20 }, (_, i) => 20 - i)
    const responses = ranks.map((_, i) => ({ key: `x${String(i).padStart(2, '0')}`, choice: i < 10 ? 2 : 1, correct: i >= 10 }))
    const it = choiceItem(1, 1, 4, responses, ranks)
    expect(it.d).toBeLessThan(0)
    expect(it.flags).toContain('negative_disc')
    expect(it.verdict).toBe('improve')
  })

  it('the judgement starts at MIN_N_FLAGS examinees', () => {
    const mk = (n: number) => {
      const ranks = Array.from({ length: n }, (_, i) => n - i)
      return choiceItem(1, 1, 2, ranks.map((_, i) => ({ key: `j${String(i).padStart(2, '0')}`, choice: i < n / 2 ? 1 : 2, correct: i < n / 2 })), ranks)
    }
    expect(mk(MIN_N_FLAGS - 1).verdict).toBe('insufficient')
    expect(mk(MIN_N_FLAGS).verdict).toBe('good')
    expect(mk(MIN_N_FLAGS).d).toBe(1)
  })

  it('an item scored against two different keys gets counts only, no indices', () => {
    const resp = Array.from({ length: 20 }, (_, i) => ({ key: `k${String(i).padStart(2, '0')}`, choice: i % 2 ? 1 : 2, correct: true }))
    const it = choiceItem(4, 1, 4, resp, resp.map((_, i) => 20 - i), { keyChanged: true })
    expect(it.p).toBeNull()
    expect(it.d).toBeNull()
    expect(it.r).toBeNull()
    expect(it.flags).toEqual(['key_changed'])
    expect(it.verdict).toBe('review')
    expect(it.choices[0].count + it.choices[1].count).toBe(20)
  })

  it('without a known key version no dead distractor is claimed', () => {
    const ranks = Array.from({ length: 20 }, (_, i) => 20 - i)
    const resp = ranks.map((_, i) => ({ key: `n${String(i).padStart(2, '0')}`, choice: i < 12 ? 1 : 2, correct: i < 12 }))
    expect(choiceItem(1, 1, 4, resp, ranks).flags).toContain('dead_distractor')
    expect(choiceItem(1, 1, 4, resp, ranks, { keyKnown: false }).flags).not.toContain('dead_distractor')
  })

  it('a given rest score is used for r instead of part − item', () => {
    const ranks = Array.from({ length: 12 }, (_, i) => 12 - i)
    const resp = ranks.map((_, i) => ({ key: `q${String(i).padStart(2, '0')}`, choice: i % 3 ? 1 : 2, correct: i % 3 !== 0 }))
    const item = resp.map((x) => (x.correct ? 1 : 0))
    const rest = ranks.map((r, i) => r * 2 + item[i])
    expect(choiceItem(1, 1, 2, resp, ranks, { rest }).r).toBeCloseTo(pearson(item, rest)!, 12)
  })

  it('small samples: P is given, D, r and flags are not', () => {
    const few = Array.from({ length: MIN_N_INDICES - 1 }, (_, i) => ({ key: `k${i}`, choice: 1, correct: true }))
    const it = choiceItem(1, 1, 4, few, few.map(() => 1))
    expect(it.p).toBe(1)
    expect(it.d).toBeNull()
    expect(it.r).toBeNull()
    expect(it.flags).toEqual([])
    expect(it.verdict).toBe('insufficient')
  })

  it('nobody answered → everything empty, nothing invented', () => {
    const it = choiceItem(3, 2, 4, [], [])
    expect(it.p).toBeNull()
    expect(it.choices.every((c) => c.count === 0 && c.share === 0)).toBe(true)
    expect(it.verdict).toBe('insufficient')
  })

  it('everybody correct with equal scores → P 1, D 0, r none', () => {
    const all = Array.from({ length: 20 }, (_, i) => ({ key: `e${String(i).padStart(2, '0')}`, choice: 3, correct: true }))
    const it = choiceItem(1, 3, 4, all, all.map(() => 5))
    expect(it.p).toBe(1)
    expect(it.d).toBe(0)
    expect(it.r).toBeNull()
    expect(it.flags).toContain('very_easy')
    expect(it.flags).toContain('low_disc')
  })
})

describe('written items against the reference', () => {
  const w = [[500, 1000], [400, 800], [450, 700], [300, 900], [250, 500], [200, 600], [100, 300], [350, 400], [0, 200], [500, 950]]
  const ids = w.map((_, i) => `w${String(i).padStart(2, '0')}`)
  const tot = w.map((r) => r[0] + r[1])
  it('mean, S.D., P, D and r', () => {
    const a = markedItem('q1', 'ข้อ 1', 500, w.map((r) => r[0]), tot, ids)
    expect(a.mean).toBe(305)
    expect(a.sd).toBeCloseTo(169.0660620388768, 9)
    expect(a.p).toBeCloseTo(0.61, 12)
    expect(a.d).toBeCloseTo(0.6333333333333334, 12)
    expect(a.r).toBeCloseTo(0.8381135964903671, 12)
    const b = markedItem('q2', 'ข้อ 2', 1000, w.map((r) => r[1]), tot, ids)
    expect(b.mean).toBe(635)
    expect(b.sd).toBeCloseTo(280.9211039894772, 9)
    expect(b.p).toBeCloseTo(0.635, 12)
    expect(b.d).toBeCloseTo(0.6166666666666666, 12)
    expect(b.r).toBeCloseTo(0.8381135964903671, 12)
    expect(a.verdict).toBe('insufficient') // 10 examinees: indices yes, judgement no
    expect(a.flags).toEqual([])
  })

  it('verdict ranks improve above review', () => {
    expect(verdictOf(true, ['very_easy'])).toBe('review')
    expect(verdictOf(true, ['very_easy', 'low_disc'])).toBe('improve')
    expect(verdictOf(false, ['negative_disc'])).toBe('insufficient')
    expect(verdictOf(true, [])).toBe('good')
  })
})
