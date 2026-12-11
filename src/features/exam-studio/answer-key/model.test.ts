import { describe, expect, it } from 'vitest'

import {
  applyPaste, checkKey, choiceOfLetter, diffIsEmpty, diffKeys, draftAsKey, emptyKeyDraft, letterOf, markSheet, normalizeKeyDraft, parseAnswerPaste, regradePreview,
  setAnswer, setScore, setScoreMode, toggleCancelled, toKeyPayload, type KeyDraft, type KeyFacts, type Mark,
} from './model'

const facts = (over: Partial<KeyFacts> = {}): KeyFacts => ({ questionCount: 10, choiceCount: 4, choiceStyle: 'thai', sectionMax: 5, defaultScores: null, ...over })
const filled = (f: KeyFacts, pattern = [1, 2, 3, 4]): KeyDraft => ({ ...emptyKeyDraft(f), answers: Array.from({ length: f.questionCount }, (_, i) => pattern[i % pattern.length]) })

describe('answer key draft', () => {
  it('starts empty, and takes marks per question from the exam when the exam has them', () => {
    const d = emptyKeyDraft(facts())
    expect(d.answers).toEqual(Array(10).fill(0))
    expect(d.scoreMode).toBe('equal')
    const custom = emptyKeyDraft(facts({ questionCount: 3, sectionMax: 4, defaultScores: [1, 1, 2] }))
    expect(custom.scoreMode).toBe('custom')
    expect(custom.scores).toEqual(['1', '1', '2'])
  })

  it('keeps only what fits the exam when reading stored JSON', () => {
    const f = facts({ questionCount: 4 })
    const d = normalizeKeyDraft({ answers: [1, 9, 'x', 4, 2], score_mode: 'custom', scores: [1, null, '0.5', 2], cancelled: [2, 2, 99, 0], cancel_policy: 'drop', blank_rule: 'review', extra: '<script>' }, f)
    expect(d.answers).toEqual([1, 0, 0, 4])
    expect(d.scores).toEqual(['1', '', '0.5', '2'])
    expect(d.cancelled).toEqual([2])
    expect(d.cancelPolicy).toBe('drop')
    expect(d.blankRule).toBe('review')
    expect(normalizeKeyDraft(null, f)).toEqual(emptyKeyDraft(f))
    expect(normalizeKeyDraft({ answers: 'no', cancel_policy: 'anything' }, f).cancelPolicy).toBeNull()
  })

  it('round-trips through the saved form', () => {
    const f = facts({ questionCount: 3, sectionMax: 3 })
    let d = setScoreMode(filled(f), 'custom', f)
    d = setScore(d, 2, '')
    d = toggleCancelled(d, 3)
    const payload = toKeyPayload(d)
    expect(payload.scores).toEqual([1, null, 1])
    expect(normalizeKeyDraft(JSON.parse(JSON.stringify(payload)), f)).toEqual(d)
  })

  it('edits one answer, cancels and restores a question, and drops the policy with the last cancellation', () => {
    const f = facts()
    let d = setAnswer(emptyKeyDraft(f), 3, 2)
    expect(d.answers[2]).toBe(2)
    expect(setAnswer(d, 3, 2)).toBe(d)
    d = { ...toggleCancelled(d, 5), cancelPolicy: 'full_marks' }
    d = toggleCancelled(d, 2)
    expect(d.cancelled).toEqual([2, 5])
    d = toggleCancelled(toggleCancelled(d, 2), 5)
    expect(d.cancelled).toEqual([])
    expect(d.cancelPolicy).toBeNull()
  })

  it('switching to marks per question starts from equal marks only when they are a clean number', () => {
    expect(setScoreMode(emptyKeyDraft(facts()), 'custom', facts()).scores).toEqual(Array(10).fill('0.5'))
    const thirds = facts({ questionCount: 30, sectionMax: 20 })
    expect(setScoreMode(emptyKeyDraft(thirds), 'custom', thirds).scores).toEqual(Array(30).fill(''))
    expect(setScoreMode(setScoreMode(emptyKeyDraft(facts()), 'custom', facts()), 'equal', facts()).scores).toBeNull()
  })
})

describe('answer key checks', () => {
  it('names the questions without an answer and counts the ones that are set', () => {
    const f = facts()
    const d = setAnswer(setAnswer(filled(f), 4, 0), 9, 0)
    const c = checkKey(d, f)
    expect(c.unset).toEqual([4, 9])
    expect(c.setCount).toBe(8)
    expect(c.problems.map((p) => p.message).join()).toContain('ยังไม่ได้กำหนดเฉลย 2 ข้อ')
    expect(checkKey(filled(f), f).problems).toEqual([])
  })

  it('refuses an answer outside the choices and a key of the wrong length', () => {
    const f = facts()
    expect(checkKey({ ...filled(f), answers: [...filled(f).answers.slice(0, 9), 5] }, f).problems[0].message).toContain('นอกตัวเลือก')
    expect(checkKey({ ...filled(f), answers: [1, 2] }, f).problems[0].message).toContain('เฉลยมี 2 ข้อ')
  })

  it('marks per question must be complete and add up to the full marks of the part', () => {
    const f = facts({ questionCount: 4, sectionMax: 4 })
    const base = setScoreMode(filled(f), 'custom', f)
    expect(checkKey(base, f).problems).toEqual([])
    expect(checkKey(setScore(base, 2, ''), f).problems[0].message).toContain('ข้อ 2')
    expect(checkKey(setScore(base, 2, 'abc'), f).problems[0].message).toContain('ข้อ 2')
    expect(checkKey(setScore(base, 2, '2'), f).problems[0].message).toBe('คะแนนรายข้อรวมได้ 5 แต่คะแนนเต็มส่วนปรนัยคือ 4')
    const zero = setScore(setScore(base, 1, '0'), 2, '2')
    expect(checkKey(zero, f).problems).toEqual([])
    expect(checkKey(zero, f).warnings[0].message).toContain('คะแนนเป็น 0')
    // 0.1 × 3 style drift never makes equal totals look different
    const drift = facts({ questionCount: 3, sectionMax: 0.3 })
    expect(checkKey({ ...filled(drift), scoreMode: 'custom', scores: ['0.1', '0.1', '0.1'] }, drift).problems).toEqual([])
  })

  it('a cancelled question needs a policy chosen by the teacher, and does not need an answer', () => {
    const f = facts()
    let d = toggleCancelled(setAnswer(filled(f), 7, 0), 7)
    expect(checkKey(d, f).unset).toEqual([])
    expect(checkKey(d, f).problems.map((p) => p.at)).toEqual(['cancel'])
    d = { ...d, cancelPolicy: 'drop' }
    expect(checkKey(d, f).problems).toEqual([])
    const all = { ...filled(f), cancelled: Array.from({ length: 10 }, (_, i) => i + 1), cancelPolicy: 'full_marks' as const }
    expect(checkKey(all, f).problems[0].message).toBe('ยกเลิกทุกข้อไม่ได้')
  })
})

describe('pasted answers', () => {
  const f = facts()
  it('reads Thai or Latin letters separated by spaces, commas, tabs or lines', () => {
    for (const text of ['ก ข ค ง ก ข ค ง ก ข', 'A B C D A B C D A B', 'a,b,c,d,a,b,c,d,a,b', 'ก\tข\tค\tง\tก\nข\nค\nง\nก\nข', 'กขคงกขคงกข', '  ก  ข ค ง ก ข ค ง ก ข  ']) {
      const r = parseAnswerPaste(text, f)
      expect(r.errors, text).toEqual([])
      expect(r.entries.map((e) => e.choice), text).toEqual([1, 2, 3, 4, 1, 2, 3, 4, 1, 2])
      expect(r.entries.map((e) => e.question)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      expect(r.missing).toEqual([])
    }
  })

  it('reads numbered answers in any order', () => {
    const r = parseAnswerPaste('3.ค 1.ก 2) ข\n4 ง 5:A 10=b', f)
    expect(r.mode).toBe('numbered')
    expect(r.errors).toEqual([])
    expect(r.entries.map((e) => [e.question, e.choice])).toEqual([[1, 1], [2, 2], [3, 3], [4, 4], [5, 1], [10, 2]])
    expect(r.missing).toEqual([6, 7, 8, 9])
    expect(r.warnings[0]).toContain('ข้อ 6, 7, 8, 9')
  })

  it('refuses characters that are not choices, and choices the exam does not have', () => {
    expect(parseAnswerPaste('ก ข ฮ ง', f).errors[0]).toContain('"ฮ"')
    expect(parseAnswerPaste('ก ข ? ง', f).errors[0]).toContain('"?"')
    const e = parseAnswerPaste('ก ข จ ง', f)
    expect(e.errors[0]).toContain('นอกตัวเลือก')
    expect(e.errors[0]).toContain('ตำแหน่งที่ 3')
    expect(parseAnswerPaste('ก ข จ ง', facts({ choiceCount: 5 })).errors).toEqual([])
    expect(parseAnswerPaste('1.ก 2.E', f).errors[0]).toContain('ข้อ 2: E')
  })

  it('refuses too many answers, and says so when there are too few', () => {
    expect(parseAnswerPaste('ก ข ค ง ก ข ค ง ก ข ค', f).errors[0]).toContain('วางมา 11 ข้อ')
    const few = parseAnswerPaste('ก ข ค', f)
    expect(few.errors).toEqual([])
    expect(few.warnings[0]).toContain('วางมา 3 ข้อ จาก 10 ข้อ')
    expect(few.missing).toEqual([4, 5, 6, 7, 8, 9, 10])
  })

  it('refuses a repeated or out-of-range question number and text it cannot read', () => {
    expect(parseAnswerPaste('1.ก 2.ข 2.ค', f).errors[0]).toContain('เลขข้อซ้ำ: ข้อ 2')
    expect(parseAnswerPaste('1.ก 11.ข', f).errors[0]).toContain('เกินจำนวนข้อ')
    expect(parseAnswerPaste('1.ก 2.ข สวัสดี 3', f).errors[0]).toContain('อ่านไม่ได้')
    expect(parseAnswerPaste('   ', f).errors[0]).toBe('ยังไม่ได้วางเฉลย')
  })

  it('can start at a later question, and only touches the questions it names', () => {
    const r = parseAnswerPaste('ง ง ง', f, 8)
    expect(r.entries.map((e) => e.question)).toEqual([8, 9, 10])
    expect(parseAnswerPaste('ง ง ง ง', f, 8).errors[0]).toContain('เกินจำนวนข้อที่เหลือ')
    expect(parseAnswerPaste('ง', f, 11).errors[0]).toContain('ข้อเริ่มต้น')
    const d = applyPaste(filled(f), r.entries)
    expect(d.answers).toEqual([1, 2, 3, 4, 1, 2, 3, 4, 4, 4])
  })

  it('maps both alphabets to the same choice', () => {
    expect(['ก', 'ข', 'ค', 'ง', 'จ'].map(choiceOfLetter)).toEqual([1, 2, 3, 4, 5])
    expect(['A', 'b', 'C', 'd', 'E'].map(choiceOfLetter)).toEqual([1, 2, 3, 4, 5])
    expect(choiceOfLetter('ฃ')).toBe(0)
    expect(letterOf(f, 2)).toBe('ข')
    expect(letterOf(facts({ choiceStyle: 'latin' }), 2)).toBe('B')
    expect(letterOf(f, 5)).toBe('')
  })
})

describe('marking with a key', () => {
  const f = facts({ questionCount: 40, sectionMax: 20 })
  const key = draftAsKey(filled(f), f)
  const perfect: Mark[] = key.items.map((i) => i.correct!)

  it('gives full marks for a perfect sheet and half for half', () => {
    expect(markSheet(key, perfect).score).toBe(20)
    const half = perfect.map((m, i) => (i < 20 ? m : (((m as number) % 4) + 1)))
    const r = markSheet(key, half)
    expect(r.score).toBe(10)
    expect(r.correct).toHaveLength(20)
    expect(r.wrong).toHaveLength(20)
  })

  it('a blank scores nothing; two marks or an unclear mark wait for a person and are never guessed', () => {
    const sheet: Mark[] = [...perfect]
    sheet[0] = 'blank'; sheet[1] = 'multiple'; sheet[2] = 'unclear'
    const r = markSheet(key, sheet)
    expect(r.blank).toEqual([1])
    expect(r.review).toEqual([2, 3])
    expect(r.score).toBeNull()
    expect(r.provisional).toBe(18.5)
    const strict = markSheet({ ...key, blankRule: 'review' }, sheet)
    expect(strict.review).toEqual([1, 2, 3])
    expect(markSheet(key, []).score).toBe(0)
  })

  it('equal marks that are not a round number still add up exactly', () => {
    const g = facts({ questionCount: 30, sectionMax: 20 })
    const k = draftAsKey(filled(g), g)
    const all: Mark[] = k.items.map((i) => i.correct!)
    expect(markSheet(k, all).score).toBe(20)
    expect(markSheet(k, all.map((m, i) => (i < 15 ? m : 'blank'))).score).toBe(10)
    expect(markSheet(k, all.map((m, i) => (i < 1 ? m : 'blank'))).score).toBe(0.67)
  })

  it('cancelled, full marks to everyone: the question counts as right whatever was marked', () => {
    const d = { ...toggleCancelled(toggleCancelled(filled(f), 1), 2), cancelPolicy: 'full_marks' as const }
    const k = draftAsKey(d, f)
    const sheet: Mark[] = perfect.map((m, i) => (i < 2 ? 'blank' : i < 4 ? 'multiple' : m))
    const r = markSheet(k, sheet)
    expect(r.review).toEqual([3, 4])
    expect(r.blank).toEqual([])
    expect(r.provisional).toBe(19)
    expect(markSheet(k, perfect.map(() => 'blank' as Mark)).score).toBe(1)
  })

  it('cancelled, dropped: the remaining questions carry the full marks of the part', () => {
    const d = { ...toggleCancelled(toggleCancelled(filled(f), 1), 2), cancelPolicy: 'drop' as const }
    const k = draftAsKey(d, f)
    expect(markSheet(k, perfect).score).toBe(20)
    const r = markSheet(k, perfect.map((m, i) => (i < 21 ? m : 'blank')))
    expect(r.earned).toBe(19)
    expect(r.available).toBe(38)
    expect(r.score).toBe(10)
    expect(markSheet(k, perfect.map(() => 'blank' as Mark)).score).toBe(0)
  })

  it('marks per question: each question earns its own marks', () => {
    const g = facts({ questionCount: 4, sectionMax: 10 })
    const d: KeyDraft = { ...filled(g), scoreMode: 'custom', scores: ['1', '2', '3', '4'] }
    const k = draftAsKey(d, g)
    expect(markSheet(k, [1, 2, 3, 4]).score).toBe(10)
    expect(markSheet(k, [1, 1, 3, 1]).score).toBe(4)
    const dropped = draftAsKey({ ...toggleCancelled(d, 4), cancelPolicy: 'drop' }, g)
    expect(markSheet(dropped, [1, 2, 1, 1]).score).toBe(5)
    const given = draftAsKey({ ...toggleCancelled(d, 4), cancelPolicy: 'full_marks' }, g)
    expect(markSheet(given, [2, 1, 1, 1]).score).toBe(4)
  })
})

describe('changes between versions and the regrade preview', () => {
  const f = facts()
  const v1 = draftAsKey(filled(f), f)

  it('lists exactly what changed', () => {
    expect(diffIsEmpty(diffKeys(v1, draftAsKey(filled(f), f), f))).toBe(true)
    let d = setAnswer(filled(f), 3, 1)
    d = { ...toggleCancelled(d, 5), cancelPolicy: 'drop', blankRule: 'review' }
    const diff = diffKeys(v1, draftAsKey(d, f), f)
    expect(diff.changes).toEqual([
      { question: 3, kind: 'answer', from: 'ค', to: 'ก' },
      { question: 5, kind: 'cancelled', from: 'ก', to: 'ยกเลิก' },
    ])
    expect(diff.policy).toEqual({ from: null, to: 'drop' })
    expect(diff.blankRule).toEqual({ from: 'zero', to: 'review' })
    const back = diffKeys(draftAsKey(d, f), v1, f)
    expect(back.changes.find((c) => c.question === 5)?.kind).toBe('restored')
    const scores = diffKeys(v1, draftAsKey({ ...filled(f), scoreMode: 'custom', scores: ['1', '0', '0.5', '0.5', '0.5', '0.5', '0.5', '0.5', '0.5', '0.5'] }, f), f)
    expect(scores.changes.map((c) => [c.question, c.kind, c.from, c.to])).toEqual([[1, 'score', '0.5', '1'], [2, 'score', '0.5', '0']])
    expect(scores.scoreMode).toEqual({ from: 'equal', to: 'custom' })
  })

  it('previews new scores without touching anything, and points out locked results', () => {
    const v2 = draftAsKey(setAnswer(filled(f), 1, 2), f)
    const right: Mark[] = v1.items.map((i) => i.correct!)
    const sheets = [
      { id: 'a', marks: right, locked: false },
      { id: 'b', marks: right.map((m, i) => (i === 0 ? 2 : m)), locked: true },
      { id: 'c', marks: right.map((m, i) => (i === 0 ? 'blank' as Mark : m)), locked: false },
      { id: 'd', marks: right.map((m, i) => (i === 1 ? 'unclear' as Mark : m)), locked: false },
    ]
    const before = JSON.stringify(sheets)
    const p = regradePreview(v1, v2, sheets)
    expect(JSON.stringify(sheets)).toBe(before)
    expect(p.rows.map((r) => [r.id, r.before, r.after, r.delta])).toEqual([['a', 5, 4.5, -0.5], ['b', 4.5, 5, 0.5], ['c', 4.5, 4.5, 0], ['d', null, null, null]])
    expect(p.changed).toBe(2)
    expect(p.up).toBe(1)
    expect(p.down).toBe(1)
    expect(p.lockedChanged).toBe(1)
  })
})
