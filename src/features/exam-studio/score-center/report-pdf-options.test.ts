import { describe, expect, it } from 'vitest'

import { initialOptions } from './report-pdf-options'

const center = { rooms: [{ classroomId: 'a', name: 'ม.4/1' }, { classroomId: 'b', name: 'ม.4/2' }] }
const none = { subjectName: null, subjectCode: null, termLabel: null, teacherName: null }

describe('initialOptions', () => {
  it('picks every room when the page is not filtered, using the system names', () => {
    expect(initialOptions(center, 'all', none).rooms).toEqual({ a: 'ม.4/1', b: 'ม.4/2' })
  })
  it('picks only the filtered room', () => {
    expect(initialOptions(center, 'b', none).rooms).toEqual({ b: 'ม.4/2' })
  })
  it('fills the subject from the exam and leaves blanks when there is none', () => {
    expect(initialOptions(center, 'all', { ...none, subjectName: 'ฟิสิกส์', teacherName: 'ครู ก' })).toMatchObject({ subjectName: 'ฟิสิกส์', subjectCode: '', termLabel: '', teacherName: 'ครู ก' })
  })
  it('prefers what the teacher typed last time, including a renamed room', () => {
    const o = initialOptions(center, 'all', { ...none, subjectName: 'ฟิสิกส์' }, { subjectName: 'เคมี', rooms: { a: 'ห้อง 1 (ฝากสอน)' } })
    expect(o.subjectName).toBe('เคมี')
    expect(o.rooms).toEqual({ a: 'ห้อง 1 (ฝากสอน)', b: 'ม.4/2' })
  })
})
