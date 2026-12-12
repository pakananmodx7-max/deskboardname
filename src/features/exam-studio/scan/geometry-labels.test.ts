/** What the teacher is told when the geometry gate refuses a sheet, and what the live camera view advises. */
import { describe, expect, it } from 'vitest'
import type { GeometryCheck, PageRead } from './engine'
import { payloadOf } from './use-scan-queue'
import { profileFor } from './profiles'
import { problemDetail, PROBLEM_LABEL } from './scan-labels'
import { frameVerdict } from './scanner/verdict'

const geometry = (verdict: GeometryCheck['verdict'], reason: GeometryCheck['reason'] = verdict === 'ok' ? null : 'offset'): GeometryCheck => ({
  gate: 'geometry-gate/provisional-1', verdict, reason, toleranceMm: 0.616, bubbles: 4, located: 4, medianMm: 3.1, p95Mm: 3.4, maxMm: 3.4, shiftMm: { x: 2, y: 2 }, bendMm: 0.5, outside: 4,
  rows: [{ q: 1, mm: 3.4, located: 4, off: verdict !== 'ok' }], offsets: [{ q: 1, c: 0, x: 76.6, y: 51, dx: 2.5, dy: 2.3 }],
})
const image = { data: new Uint8ClampedArray(16), width: 2, height: 2 }
const question = (off: boolean): PageRead['sheets'][0]['questions'][0] => ({
  q: 1, bubbles: [0.05, 0.08, 0.06, 0.04].map((fill) => ({ fill, dark: fill, spread: 0 })), cls: 'blank', detected: null, conf: 0.65, level: off ? 'review' : 'high', region: { x: 0, y: 0, w: 10, h: 10 },
  ...(off ? { geo: { mm: 3.4, off: true } } : {}),
})
const sheet = (verdict: GeometryCheck['verdict']): PageRead['sheets'][0] => ({
  corners: [{ x: 10, y: 10 }, { x: 400, y: 12 }, { x: 398, y: 600 }, { x: 8, y: 598 }], quality: { pxPerMm: 9, brightness: 0.8, sharpness: 60, skewDeg: 2, warnings: [] },
  code: 'AAAAAAAAAAAAAAAAAAAA', page: 1, preview: false, problem: verdict === 'retake' ? 'frame' : null, set: null, questions: [question(verdict !== 'ok')], geometry: geometry(verdict), image,
})

describe('geometry gate — what is stored and what the teacher reads', () => {
  it('a refused sheet says why, in millimetres, and asks for a new photograph', () => {
    const text = problemDetail('frame', null, { verdict: 'retake', maxMm: 3.4 })
    expect(text).toContain('3.4 มม.')
    expect(text).toContain('ถ่ายใหม่')
    expect(text).not.toBe(PROBLEM_LABEL.frame)
  })
  it('other frame problems keep their own wording', () => {
    expect(problemDetail('frame', null, null)).toBe(PROBLEM_LABEL.frame)
    expect(problemDetail('frame', null, { verdict: 'ok', maxMm: 0.2 })).toBe(PROBLEM_LABEL.frame)
  })
  it('the stored reading of a refused sheet keeps every measurement and decides nothing — a confident "blank" becomes "unclear" (-2), never 0', () => {
    const p = payloadOf(sheet('retake'), profileFor('blue_pen', 'camera'), { name: 'a.jpg', page: 1 }, null, 10)
    expect(p.problem).toBe('frame')
    expect(p.answers).toEqual({ 1: -2 })
    const raw = p.raw as { geometry: { verdict: string; maxMm: number; offsets: unknown[] }; questions: { fill: number[]; cls: string; conf: number; geo?: { off: boolean } }[] }
    expect(raw.geometry.verdict).toBe('retake')
    expect(raw.geometry.maxMm).toBe(3.4)
    expect(raw.geometry.offsets).toEqual([[1, 0, 2.5, 2.3]])
    expect(raw.questions[0]).toMatchObject({ fill: [0.05, 0.08, 0.06, 0.04], cls: 'blank', conf: 0.65, geo: { off: true } })
  })
  it('a sheet that passes is stored as before, with the check beside it', () => {
    const p = payloadOf(sheet('ok'), profileFor('blue_pen', 'camera'), { name: 'a.jpg', page: 1 }, null, 10)
    expect(p.problem).toBeNull()
    expect(p.answers).toEqual({ 1: 0 })
    expect((p.raw as { geometry: { verdict: string } }).geometry.verdict).toBe('ok')
  })
  it('the live camera view asks for flat paper and does not fire the shutter on a bowed sheet', () => {
    const v = frameVerdict({ sheets: [sheet('retake')], quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 5, noSheet: null }, null)
    expect(v.status).toBe('adjust')
    expect(v.tips[0]).toContain('กระดาษไม่เรียบ')
    const ok = frameVerdict({ sheets: [sheet('ok')], quality: { brightness: 0.8, sharpness: 60, warnings: [] }, marksFound: 5, noSheet: null }, null)
    expect(ok.status).toBe('ready')
  })
})
