import { describe, expect, it } from 'vitest'

import { COURSE_SITES, DEFAULT_GUEST_TRACKS, mergeGuestItems, normalizeStudentNumber, studentNumberInput, trackLabel, type GuestMediaItem } from './model'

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

  it('puts the course site first, drops non-https links and repeats', () => {
    const merged = mergeGuestItems('social_m5', [item('https://geolab-3d-m5.netlify.app'), item('http://x.example'), item('javascript:alert(1)'), item('https://wordwall.net/play/1')])
    expect(merged.map((m) => m.url)).toEqual([COURSE_SITES.social_m5[0].url, 'https://wordwall.net/play/1'])
    expect(mergeGuestItems('social_m2', [])).toEqual([])
  })
})
