import { describe, expect, it } from 'vitest'

import { DEMO_EXAM_DRAFT } from '../demo/demo-templates.ts'
import { variantData } from './variants.ts'

describe('variant shuffling actually moves questions', () => {
  it('most seeds give an order different from set A, and different seeds give different sets', () => {
    const orders = Array.from({ length: 40 }, (_, i) => variantData(DEMO_EXAM_DRAFT, { label: 'B', seed: i * 7919 + 1, shuffleQuestions: true, shuffleChoices: false }).questions.map((q) => q.original).join(','))
    const identity = orders.filter((o) => o === '1,2,3,4,5,6,7,8').length
    // 4 blocks in part 1 × 3 in part 2: the chance of the original order is 1/144 per seed
    expect(identity).toBeLessThanOrEqual(2)
    expect(new Set(orders).size).toBeGreaterThan(20)
  })
})
