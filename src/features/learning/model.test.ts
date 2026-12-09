import { describe, expect, it } from 'vitest'

import {
  checkBlockUrl, checkLearningFile, learningFilePath, nextLesson, parseTextBlock, progressSummary,
  reorder, safeHttpsUrl, videoEmbed, youtubeId, type LessonProgress,
} from './model'

describe('URLs', () => {
  it('accepts only https and drops credentials', () => {
    expect(safeHttpsUrl('http://example.com')).toBeNull()
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpsUrl('https://user:pw@example.com/x')).toBeNull()
    expect(safeHttpsUrl(' https://example.com/a ')).toBe('https://example.com/a')
  })

  it('reads a YouTube id from watch, share, shorts and embed links only', () => {
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?si=x')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://www.youtube.com/embed/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://evil.com/watch?v=dQw4w9WgXcQ')).toBeNull()
    expect(youtubeId('https://www.youtube.com/watch?v=bad"><script>')).toBeNull()
    expect(youtubeId('https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ')).toBeNull()
  })

  it('builds the player URL from the validated id, never the raw link', () => {
    expect(videoEmbed('https://youtu.be/dQw4w9WgXcQ')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0')
    expect(videoEmbed('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing')?.src).toBe('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/preview')
    expect(videoEmbed('https://vimeo.com/123456789')?.src).toBe('https://player.vimeo.com/video/123456789')
    expect(videoEmbed('https://example.com/video.mp4')).toBeNull()
    expect(videoEmbed('https://drive.google.com/drive/folders/abc')).toBeNull()
  })

  it('checks block links the way the database does', () => {
    expect(checkBlockUrl('youtube', 'https://example.com')).toHaveProperty('error')
    expect(checkBlockUrl('video_url', 'https://youtu.be/dQw4w9WgXcQ')).toHaveProperty('error')
    expect(checkBlockUrl('video_url', 'https://vimeo.com/123456789')).toEqual({ url: 'https://vimeo.com/123456789' })
    expect(checkBlockUrl('link', 'ftp://x')).toHaveProperty('error')
  })
})

describe('files', () => {
  it('needs an allowed extension and a matching browser type, at most 25 MB', () => {
    expect(checkLearningFile({ name: 'a.pdf', type: 'application/pdf', size: 10 }, 'pdf')).toEqual({ mime: 'application/pdf' })
    expect(checkLearningFile({ name: 'a.exe', type: 'application/pdf', size: 10 }, 'pdf')).toHaveProperty('error')
    expect(checkLearningFile({ name: 'a.pdf', type: 'text/html', size: 10 }, 'pdf')).toHaveProperty('error')
    expect(checkLearningFile({ name: 'a.mp4', type: 'video/mp4', size: 10 }, 'document')).toHaveProperty('error')
    expect(checkLearningFile({ name: 'a.pdf', type: 'application/pdf', size: 26 * 1024 * 1024 }, 'pdf')).toHaveProperty('error')
    expect(checkLearningFile({ name: 'cover.PNG', type: '', size: 10 }, 'cover')).toEqual({ mime: 'image/png' })
  })

  it('stores files as <teacher>/<subject>/<random>.<ext>, never the original name', () => {
    expect(learningFilePath('t', 's', 'ใบความรู้ ../x.PDF', 'r')).toBe('t/s/r.pdf')
  })
})

describe('text blocks', () => {
  it('splits paragraphs, bullets and headings — as text, with markup left as text', () => {
    expect(parseTextBlock('## หัวข้อ\nบรรทัดหนึ่ง\nบรรทัดสอง\n\n- ข้อ 1\n- ข้อ 2\n<b>x</b>')).toEqual([
      { type: 'h', text: 'หัวข้อ' },
      { type: 'p', text: 'บรรทัดหนึ่ง\nบรรทัดสอง' },
      { type: 'ul', items: ['ข้อ 1', 'ข้อ 2'] },
      { type: 'p', text: '<b>x</b>' },
    ])
  })
})

describe('progress', () => {
  const p = (lessonId: string, status: LessonProgress['status']): [string, LessonProgress] => [lessonId, { lessonId, classroomId: 'c', status, lastOpenedAt: '', completedAt: null }]
  it('summarises a unit: not started / in progress / completed', () => {
    expect(progressSummary(['a', 'b'], new Map()).state).toBe('not_started')
    expect(progressSummary(['a', 'b'], new Map([p('a', 'in_progress')]))).toMatchObject({ state: 'in_progress', done: 0, percent: 0 })
    expect(progressSummary(['a', 'b'], new Map([p('a', 'completed'), p('b', 'completed')]))).toMatchObject({ state: 'completed', percent: 100 })
    expect(progressSummary([], new Map()).percent).toBeNull()
  })
  it('next lesson is the first one not completed', () => {
    expect(nextLesson([{ id: 'a' }, { id: 'b' }], new Map([p('a', 'completed')]))?.id).toBe('b')
    expect(nextLesson([{ id: 'a' }], new Map([p('a', 'completed')]))).toBeNull()
  })
  it('reorders and renumbers', () => {
    const { items, updates } = reorder([{ id: 'a' }, { id: 'b' }, { id: 'c' }], 2, 0)
    expect(items.map((i) => i.id)).toEqual(['c', 'a', 'b'])
    expect(updates).toEqual([{ id: 'c', sortOrder: 0 }, { id: 'a', sortOrder: 1 }, { id: 'b', sortOrder: 2 }])
  })
})

describe('learningErrorMessage', async () => {
  const { learningErrorMessage } = await import('@/features/learning/errors')
  it('keeps a Thai message the feature threw, maps database errors as usual', () => {
    expect(learningErrorMessage(new Error('ไฟล์ใหญ่เกิน 25 MB'), 'อัปโหลดไม่สำเร็จ')).toBe('ไฟล์ใหญ่เกิน 25 MB')
    expect(learningErrorMessage(Object.assign(new Error('duplicate key'), { code: '23505' }), 'x')).toBe('ข้อมูลนี้มีอยู่ในระบบแล้ว')
    expect(learningErrorMessage(new Error('boom'), 'บันทึกไม่สำเร็จ')).toBe('บันทึกไม่สำเร็จ')
  })
})
