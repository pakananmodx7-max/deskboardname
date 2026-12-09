import { describe, expect, it } from 'vitest'

import { studentNavItems } from '@/components/layout/student-nav-items'

describe('studentNavItems — the student portal navigation (V2)', () => {
  it('is exactly the nine destinations, in order', () => {
    expect(studentNavItems.map((item) => [item.label, item.to])).toEqual([
      ['หน้าหลัก', '/student/dashboard'],
      ['ห้องเรียนของฉัน', '/student/subjects'],
      ['คลังการเรียนรู้', '/student/library'],
      ['สื่อการเรียนรู้', '/student/media'],
      ['งานของฉัน', '/student/assignments'],
      ['ผลการเรียน', '/student/grades'],
      ['การเข้าเรียน', '/student/attendance'],
      ['การแจ้งเตือน', '/student/notifications'],
      ['โปรไฟล์', '/student/profile'],
    ])
  })

  it('a phone shows four in the bottom bar, the rest under "เพิ่มเติม"', () => {
    expect(studentNavItems.filter((i) => i.mobile === 'bar').map((i) => i.label)).toEqual(['หน้าหลัก', 'ห้องเรียนของฉัน', 'งานของฉัน', 'ผลการเรียน'])
    expect(studentNavItems.filter((i) => i.mobile === 'more')).toHaveLength(5)
  })

  it('never links to any /teacher/* destination', () => {
    expect(studentNavItems.every((item) => !item.to.startsWith('/teacher'))).toBe(true)
  })
})
