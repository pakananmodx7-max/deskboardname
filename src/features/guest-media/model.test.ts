import { describe, expect, it } from 'vitest'

import { DEFAULT_GUEST_TRACKS, directOpenUrl, mergeGuestItems, normalizeStudentNumber, siteOpenUrl, withoutSiteParts, studentNumberInput, trackLabel, type GuestMediaItem } from './model'

const item = (url: string, id = url): GuestMediaItem => ({ id, title: 't', description: null, howToUse: null, category: 'other', url, featured: false, publisherName: null })

describe('guest media library model', () => {
  it('offers the four subjects with their grades', () => {
    expect(DEFAULT_GUEST_TRACKS.map(trackLabel)).toEqual(['ประวัติศาสตร์ไทย ม.1', 'ประวัติศาสตร์สากล ม.6', 'สังคมศึกษา ม.2', 'สังคมศึกษา ม.5'])
  })

  it('keeps leading zeros in a student number', () => {
    expect(normalizeStudentNumber('01234')).toBe('01234')
    expect(normalizeStudentNumber('  007 ')).toBe('007')
    expect(normalizeStudentNumber('01234')).not.toBe(normalizeStudentNumber('1234'))
  })

  it('accepts Thai digits, spaces and dashes; refuses anything else', () => {
    expect(normalizeStudentNumber('๐๑๒๓๔')).toBe('01234')
    expect(normalizeStudentNumber('01-234')).toBe('01234')
    expect(normalizeStudentNumber('')).toBeNull()
    expect(normalizeStudentNumber('12a4')).toBeNull()
    expect(normalizeStudentNumber("1' or '1'='1")).toBeNull()
    expect(normalizeStudentNumber('1'.repeat(16))).toBeNull()
  })

  it('the input box keeps digits only, zeros included', () => {
    expect(studentNumberInput('0a1๒ 3')).toBe('0123')
    expect(studentNumberInput('9'.repeat(20))).toHaveLength(15)
  })

  it('shows only what the teacher chose, dropping non-https links and repeats', () => {
    const merged = mergeGuestItems('social_m5', [item('https://wordwall.net/play/1'), item('http://x.example'), item('javascript:alert(1)'), item('https://wordwall.net/play/1/', 'dup')])
    expect(merged.map((m) => m.url)).toEqual(['https://wordwall.net/play/1'])
    expect(mergeGuestItems('social_m5', [])).toEqual([])
  })

  it('opens our own course sites on the school domain and leaves other links alone', () => {
    const want = 'https://www.krunameclass.com/sites/social-m2/index.html#geo'
    expect(siteOpenUrl('https://deskboardname.vercel.app/sites/social-m2/index.html#geo')).toBe(want)
    expect(siteOpenUrl('https://krunameclass.com/sites/social-m2/index.html#geo')).toBe(want)
    expect(siteOpenUrl('https://wordwall.net/sites/1')).toBe('https://wordwall.net/sites/1')
    expect(siteOpenUrl('https://deskboardname.vercel.app/teacher')).toBe('https://deskboardname.vercel.app/teacher')
  })

  it('skips the card page only when there is exactly one medium', () => {
    expect(directOpenUrl([])).toBeNull()
    expect(directOpenUrl([item('https://a.example/')])).toBe('https://a.example/')
    expect(directOpenUrl([item('https://a.example/'), item('https://b.example/')])).toBeNull()
  })

  it('opens the one ม.6 site directly although its stories are separate items', () => {
    const sea = item('https://deskboardname.vercel.app/sites/exploration-m6/index.html')
    const reform = item('https://deskboardname.vercel.app/sites/reformation-m6/index.html')
    expect(directOpenUrl(withoutSiteParts([reform, sea]))).toBe('https://www.krunameclass.com/sites/exploration-m6/index.html')
    expect(withoutSiteParts([reform])).toEqual([reform])
    expect(withoutSiteParts([sea, reform, item('https://wordwall.net/1')])).toHaveLength(2)
  })
})
