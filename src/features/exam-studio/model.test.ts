import { describe, expect, it } from 'vitest'

import { checkExam, describeSections, emptyDraft, equalQuestionScore, newSection, parseCount, parseScore, sectionsForFormat, sumScores, toSavePayload, type ExamDraft } from './model'

const valid = (): ExamDraft => ({
  ...emptyDraft(), subjectId: 's1', title: 'สอบกลางภาค', maxScore: '30',
  sections: [
    { kind: 'objective', title: '', questionCount: '40', maxScore: '20', choiceCount: 4, choiceStyle: 'thai', questionScores: null },
    { kind: 'written', title: '', questionCount: '2', maxScore: '10', choiceCount: 4, choiceStyle: 'thai', questionScores: null },
  ],
  rooms: [{ classroomId: 'r1', sgsColumnId: '' }],
})

describe('exam studio model', () => {
  it('parses marks and counts as typed, and never turns an empty box into 0', () => {
    expect(parseScore('20')).toBe(20)
    expect(parseScore('0.5')).toBe(0.5)
    expect(parseScore('')).toBeNull()
    expect(parseScore('1.234')).toBeNull()
    expect(parseScore('-1')).toBeNull()
    expect(parseScore('สิบ')).toBeNull()
    expect(parseCount('40')).toBe(40)
    expect(parseCount('4.5')).toBeNull()
    expect(parseCount('')).toBeNull()
  })

  it('adds marks without floating-point drift', () => {
    expect(sumScores([0.1, 0.2])).toBe(0.3)
    expect(sumScores(Array(40).fill(0.5))).toBe(20)
    expect(sumScores([10, null])).toBe(10)
  })

  it('accepts the example: objective 40 items for 20 + written 2 items for 10 = 30', () => {
    const c = checkExam(valid())
    expect(c.problems).toEqual([])
    expect(c.sectionTotal).toBe(30)
    expect(equalQuestionScore(valid().sections[0])).toBe(0.5)
    // a destination column is optional at this stage, but the teacher is told
    expect(c.warnings.map((w) => w.at)).toEqual(['room:r1'])
  })

  it('refuses parts that do not add up to the exam total', () => {
    const d = valid(); d.maxScore = '40'
    expect(checkExam(d).problems.map((p) => p.at)).toEqual(['total'])
    expect(checkExam(d).problems[0].message).toContain('30')
  })

  it('needs a subject, a title, a total and at least one room', () => {
    const d = { ...valid(), subjectId: '', title: ' ', maxScore: '', rooms: [] }
    expect(checkExam(d).problems.map((p) => p.at)).toEqual(['subjectId', 'title', 'maxScore', 'rooms'])
  })

  it('checks per-question marks: count, blanks and sum', () => {
    const d = valid()
    d.sections[1].questionScores = ['4', '6']
    expect(checkExam(d).problems).toEqual([])
    d.sections[1].questionScores = ['4', '5']
    expect(checkExam(d).problems[0].message).toContain('รวมได้ 9')
    d.sections[1].questionScores = ['4', '']
    expect(checkExam(d).problems[0].message).toContain('ข้อ 2')
    d.sections[1].questionScores = ['10']
    expect(checkExam(d).problems[0].message).toContain('1 ข้อ')
  })

  it('keeps typed parts when the format changes, and reports a mismatch', () => {
    const d = valid()
    const only = sectionsForFormat('objective', d.sections)
    expect(only).toHaveLength(1)
    expect(only[0].questionCount).toBe('40')
    expect(sectionsForFormat('mixed', only).map((s) => s.kind)).toEqual(['objective', 'written'])
    expect(checkExam({ ...d, format: 'written' }).problems.some((p) => p.at === 'format')).toBe(true)
  })

  it('warns when the destination column has different full marks, and rejects a foreign column', () => {
    const d = valid(); d.rooms = [{ classroomId: 'r1', sgsColumnId: 'c1' }]
    const cols = new Map([['r1', [{ id: 'c1', label: 'กลางภาค', maxScore: 20 }]]])
    expect(checkExam(d, cols).problems).toEqual([])
    expect(checkExam(d, cols).warnings[0].message).toContain('กลางภาค')
    expect(checkExam(d, new Map()).problems.map((p) => p.at)).toEqual(['room:r1'])
  })

  it('builds the save payload with numbers, ordered sets and no choice fields on written parts', () => {
    const d = valid(); d.setLabels = ['B', 'A']
    const p = toSavePayload(d)
    expect(p.max_score).toBe(30)
    expect(p.set_labels).toEqual(['A', 'B'])
    expect(p.sections[0]).toMatchObject({ kind: 'objective', question_count: 40, max_score: 20, choice_count: 4, choice_style: 'thai' })
    expect(p.sections[1]).not.toHaveProperty('choice_count')
    expect(p.classrooms).toEqual([{ classroom_id: 'r1', sgs_column_id: null }])
  })

  it('describes the parts in one line', () => {
    expect(describeSections([{ kind: 'objective', questionCount: 40, maxScore: 20 }, { kind: 'written', questionCount: 2, maxScore: 10 }]))
      .toBe('ปรนัย 40 ข้อ 20 คะแนน · อัตนัย 2 ข้อ 10 คะแนน')
  })
})

describe('typed subject (0059)', () => {
  const typedDraft = () => ({ ...emptyDraft(), subjectMode: 'typed' as const, subjectLabel: '  ภาษาอังกฤษเพิ่มเติม ', subjectCodeLabel: 'อ31201', title: 'กลางภาค', maxScore: '10',
    format: 'objective' as const, sections: [{ ...newSection('objective'), questionCount: '10', maxScore: '10' }], rooms: [{ classroomId: 'r1', sgsColumnId: 'c1' }] })
  it('needs a typed name instead of a chosen subject', () => {
    const d = typedDraft()
    expect(checkExam(d).problems.map((p) => p.at)).not.toContain('subjectId')
    expect(checkExam({ ...d, subjectLabel: '  ' }).problems.map((p) => p.at)).toContain('subjectLabel')
  })
  it('sends no subject id, the trimmed name, and never a gradebook column', () => {
    const p = toSavePayload(typedDraft())
    expect(p).toMatchObject({ subject_id: null, subject_label: 'ภาษาอังกฤษเพิ่มเติม', subject_code_label: 'อ31201' })
    expect(p.classrooms).toEqual([{ classroom_id: 'r1', sgs_column_id: null }])
  })
  it('a system subject still sends its id and no typed name', () => {
    const p = toSavePayload({ ...typedDraft(), subjectMode: 'system', subjectId: 's1' })
    expect(p).toMatchObject({ subject_id: 's1' })
    expect(p).not.toHaveProperty('subject_label')
    expect(p.classrooms).toEqual([{ classroom_id: 'r1', sgs_column_id: 'c1' }])
  })
})
