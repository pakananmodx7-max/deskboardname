import { describe, expect, it } from 'vitest'

import {
  byTeacherOrder, canEmbed, checkMediaCover, filterMedia, MEDIA_IFRAME_ALLOW, MEDIA_IFRAME_SANDBOX, mediaCoverPath,
  normalizeMediaUrl, publishProblems, recentlyOpened, relatedMedia, splitObjectives, subjectOptions,
  type LearningMedia, type MediaInput, type MediaView,
} from './model'

const media = (over: Partial<LearningMedia> = {}): LearningMedia => ({
  id: 'm1', ownerId: 't1', title: 'เกมทายคำศัพท์', description: null, howToUse: null, objectives: [], category: 'educational_game',
  url: 'https://wordwall.net/play/1/2/3', displayMode: 'external', coverPath: null, audience: 'classrooms', featured: false, sortOrder: 0,
  status: 'published', publishedAt: '2026-12-01T00:00:00Z', publisherName: 'ครูทดสอบ', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  subjects: [], ...over,
})

describe('normalizeMediaUrl — https only, never a script', () => {
  it('accepts a plain https link and returns its host', () => {
    expect(normalizeMediaUrl('  https://WordWall.net/play/123?x=1  ')).toEqual({ url: 'https://wordwall.net/play/123?x=1', host: 'wordwall.net' })
  })
  it.each([
    ['javascript:alert(1)'],
    ['JavaScript:alert(1)'],
    ['data:text/html,<script>alert(1)</script>'],
    ['http://example.com/game'],
    ['file:///etc/passwd'],
    ['//example.com/game'],
    ['vbscript:msgbox(1)'],
    ['https://user:pass@example.com/'],
    ['https://example.com/a b'],
    ['https://localhost/'],
    [''],
  ])('rejects %s', (raw) => {
    expect('error' in normalizeMediaUrl(raw)).toBe(true)
  })
  it('rejects over-long links', () => {
    expect('error' in normalizeMediaUrl(`https://example.com/${'a'.repeat(2100)}`)).toBe(true)
  })
  it('turns an internationalised host into its ASCII form (the same thing the database checks)', () => {
    const r = normalizeMediaUrl('https://ตัวอย่าง.ไทย/เกม')
    expect('url' in r && /^https:\/\/xn--/.test(r.url)).toBe(true)
  })
})

describe('canEmbed — iframe only for allowlisted third-party sites', () => {
  const allow = new Set(['wordwall.net', 'phet.colorado.edu'])
  it('embeds an allowlisted host chosen as embed', () => {
    expect(canEmbed({ url: 'https://wordwall.net/play/1', displayMode: 'embed' }, allow, 'krunameclass.com')).toBe(true)
  })
  it('never embeds what the teacher set to open in a new tab', () => {
    expect(canEmbed({ url: 'https://wordwall.net/play/1', displayMode: 'external' }, allow, 'krunameclass.com')).toBe(false)
  })
  it('never embeds a host outside the allowlist, even if stored as embed', () => {
    expect(canEmbed({ url: 'https://evil.example/', displayMode: 'embed' }, allow, 'krunameclass.com')).toBe(false)
    expect(canEmbed({ url: 'https://sub.wordwall.net/', displayMode: 'embed' }, allow, 'krunameclass.com')).toBe(false)
  })
  it("never embeds this app's own origin", () => {
    expect(canEmbed({ url: 'https://krunameclass.com/teacher', displayMode: 'embed' }, new Set(['krunameclass.com']), 'krunameclass.com')).toBe(false)
  })
  it('never embeds a non-https URL', () => {
    expect(canEmbed({ url: 'javascript:alert(1)', displayMode: 'embed' }, allow, 'krunameclass.com')).toBe(false)
  })
  it('frames are sandboxed without top navigation and get fullscreen only', () => {
    expect(MEDIA_IFRAME_SANDBOX).not.toMatch(/allow-top-navigation/)
    expect(MEDIA_IFRAME_ALLOW).toBe('fullscreen')
  })
})

describe('covers', () => {
  it('accepts small JPG/PNG/WebP images whose type matches the extension', () => {
    expect(checkMediaCover({ name: 'cover.JPEG', type: 'image/jpeg', size: 1000 })).toEqual({ mime: 'image/jpeg', ext: 'jpg' })
    expect(checkMediaCover({ name: 'c.webp', type: '', size: 10 })).toEqual({ mime: 'image/webp', ext: 'webp' })
  })
  it('refuses other types, mismatched types, empty and large files', () => {
    expect('error' in checkMediaCover({ name: 'c.svg', type: 'image/svg+xml', size: 10 })).toBe(true)
    expect('error' in checkMediaCover({ name: 'c.png', type: 'text/html', size: 10 })).toBe(true)
    expect('error' in checkMediaCover({ name: 'c.png', type: 'image/png', size: 0 })).toBe(true)
    expect('error' in checkMediaCover({ name: 'c.png', type: 'image/png', size: 3 * 1024 * 1024 })).toBe(true)
  })
  it('stores covers in the owner folder', () => {
    expect(mediaCoverPath('uid', 'png', 'r')).toBe('uid/r.png')
  })
})

describe('publishProblems', () => {
  const input: MediaInput = { title: 'เกม', description: null, howToUse: null, objectives: [], category: 'quiz_game', url: 'https://wordwall.net/x', displayMode: 'external', audience: 'classrooms', featured: false }
  const none = { subjectIds: [], unitIds: [], classroomIds: [] }
  it('needs a target for the chosen audience', () => {
    expect(publishProblems(input, none, { canPublishSchool: false, embedAllowed: false })).toEqual(['เลือกห้องเรียนอย่างน้อย 1 ห้อง'])
    expect(publishProblems({ ...input, audience: 'subjects' }, none, { canPublishSchool: false, embedAllowed: false })).toEqual(['เลือกรายวิชาอย่างน้อย 1 วิชา'])
    expect(publishProblems(input, { ...none, classroomIds: ['r'] }, { canPublishSchool: false, embedAllowed: false })).toEqual([])
  })
  it('only an admin may publish to the whole school', () => {
    expect(publishProblems({ ...input, audience: 'school' }, none, { canPublishSchool: false, embedAllowed: false })).toEqual(['เผยแพร่ทั้งโรงเรียนได้เฉพาะผู้ดูแลระบบ'])
    expect(publishProblems({ ...input, audience: 'school' }, none, { canPublishSchool: true, embedAllowed: false })).toEqual([])
  })
  it('reports a bad link, a missing title and an embed that is not allowed', () => {
    expect(publishProblems({ ...input, title: ' ', url: 'http://x.com', displayMode: 'embed' }, { ...none, classroomIds: ['r'] }, { canPublishSchool: false, embedAllowed: false })).toHaveLength(3)
  })
})

describe('gallery helpers', () => {
  const a = media({ id: 'a', title: 'จำลองวงจรไฟฟ้า', category: 'simulation', subjects: [{ id: 'sci', name: 'วิทยาศาสตร์' }], publishedAt: '2026-12-03T00:00:00Z' })
  const b = media({ id: 'b', title: 'เกมคำศัพท์', subjects: [{ id: 'eng', name: 'ภาษาอังกฤษ' }], featured: true, sortOrder: 5 })
  const c = media({ id: 'c', title: 'พิพิธภัณฑ์ไดโนเสาร์', category: 'virtual_museum', subjects: [{ id: 'sci', name: 'วิทยาศาสตร์' }], publishedAt: '2026-12-05T00:00:00Z' })
  it('filters by text, category and subject', () => {
    expect(filterMedia([a, b, c], { query: 'วงจร', category: 'all', subjectId: 'all' }).map((m) => m.id)).toEqual(['a'])
    expect(filterMedia([a, b, c], { query: '', category: 'virtual_museum', subjectId: 'all' }).map((m) => m.id)).toEqual(['c'])
    expect(filterMedia([a, b, c], { query: '', category: 'all', subjectId: 'sci' }).map((m) => m.id)).toEqual(['a', 'c'])
    expect(filterMedia([a, b, c], { query: 'วิทยา', category: 'all', subjectId: 'all' }).map((m) => m.id)).toEqual(['a', 'c'])
  })
  it('puts featured first, then the teacher order', () => {
    expect([a, c, b].sort(byTeacherOrder)[0].id).toBe('b')
  })
  it('related media share a subject first and never include the item itself', () => {
    expect(relatedMedia(a, [a, b, c]).map((m) => m.id)).toEqual(['c'])
  })
  it('lists subjects once, sorted', () => {
    expect(subjectOptions([a, b, c]).map((s) => s.id)).toEqual(['eng', 'sci'])
  })
  it('recently opened: newest opening first, only visible items', () => {
    const views = new Map<string, MediaView>([
      ['a', { mediaId: 'a', openCount: 1, firstOpenedAt: '2026-12-01', lastOpenedAt: '2026-12-02' }],
      ['c', { mediaId: 'c', openCount: 3, firstOpenedAt: '2026-12-01', lastOpenedAt: '2026-12-06' }],
      ['gone', { mediaId: 'gone', openCount: 1, firstOpenedAt: '2026-12-01', lastOpenedAt: '2026-12-09' }],
    ])
    expect(recentlyOpened([a, b, c], views).map((m) => m.id)).toEqual(['c', 'a'])
  })
  it('splits objectives one per line and drops bullets', () => {
    expect(splitObjectives('- อธิบายได้\n\n2) ใช้ได้\n• สรุปได้')).toEqual(['อธิบายได้', 'ใช้ได้', 'สรุปได้'])
  })

})
