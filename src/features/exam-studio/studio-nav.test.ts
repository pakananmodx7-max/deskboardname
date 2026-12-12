import { describe, expect, it } from 'vitest'

import { activeStudioKey, studioNav, studioNavGroups } from '@/features/exam-studio/studio-nav'

describe('studio navigation groups', () => {
  it('keeps all thirteen entries, once each, in the original order', () => {
    const flat = studioNavGroups.flatMap((g) => g.items.map((i) => i.key))
    expect(flat).toEqual(studioNav.map((i) => i.key))
    expect(flat).toHaveLength(13)
  })
  it('has the four workflow groups', () => {
    expect(studioNavGroups.map((g) => g.label)).toEqual(['เตรียมข้อสอบ', 'ตรวจ', 'คะแนน', 'วิเคราะห์และคลัง'])
  })
  it('still resolves the active entry from the path', () => {
    expect(activeStudioKey('/teacher/exams')).toBe('overview')
    expect(activeStudioKey('/teacher/exams/scan/abc/review')).toBe('review')
    expect(activeStudioKey('/teacher/exams/x/gradebook')).toBe('scores')
  })
})
