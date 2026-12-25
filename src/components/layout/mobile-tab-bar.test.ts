import { describe, expect, it } from 'vitest'

import { MOBILE_TAB_PATHS } from '@/components/layout/mobile-tab-bar'
import { flattenNavLinks } from '@/components/layout/nav-items'
import { QUICK_ACTIONS } from '@/features/classroom-analytics/components/quick-start'

describe('phone tab bar and quick start (navigation only)', () => {
  it('every tab is an existing sidebar destination', () => {
    const paths = flattenNavLinks().map((l) => l.to)
    for (const path of MOBILE_TAB_PATHS) expect(paths).toContain(path)
  })

  it('quick start links only to existing teacher pages', () => {
    for (const action of QUICK_ACTIONS) expect(action.to).toMatch(/^\/teacher\/(attendance|assignments|exams|reports)$/)
  })

  it('every sidebar entry has a pastel tone for its icon chip', () => {
    for (const link of flattenNavLinks()) expect(link.tone).toBeTruthy()
  })
})
