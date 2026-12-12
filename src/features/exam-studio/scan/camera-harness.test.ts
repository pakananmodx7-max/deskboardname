/* eslint-disable no-console */
/**
 * HARNESS (temporary): sweeps phone-camera conditions far harsher than the main dataset and prints
 * the stage each failing page dies at. Run by hand:
 *   npx vitest run src/features/exam-studio/scan/camera-harness.test.ts
 */
import { beforeAll, describe, it } from 'vitest'
import { newPageTrace, noSheetStage, readPage, type CV } from './engine'
import { codeOf, geometryOf, truthSheet } from './dataset'
import { nodeCv } from './node-cv'
import { profileFor } from './profiles'
import { capture, drawSheet, type Effects } from './synth'
import QRCode from 'qrcode'

let cv: CV
beforeAll(async () => { cv = (await nodeCv()).cv }, 60000)

const qrCreate = QRCode.create as unknown as Parameters<typeof drawSheet>[2]
const g = geometryOf(40, 4)

function run(name: string, fx: Effects) {
  const ts = Array.from({ length: fx.layout === 'a4x2' ? 2 : 1 }, (_, i) => truthSheet(g, codeOf(900 + i), 'pencil', 4200 + i, false))
  const mats = ts.map((t) => drawSheet(cv, t.sheet, qrCreate))
  let image
  try { image = capture(cv, mats, fx) } finally { mats.forEach((m) => m.delete()) }
  const trace = newPageTrace()
  const read = readPage(cv, image, (code) => (ts.some((t) => t.sheet.code === code) ? g : null), profileFor('pencil', 'camera'), trace)
  const want = ts.length
  const ok = read.sheets.filter((s) => !s.problem).length
  const stage = noSheetStage(trace)
  const r = trace.quadRejected
  console.log([
    ok === want ? 'PASS' : 'FAIL',
    name.padEnd(44),
    `sheets ${ok}/${want}`,
    `cand ${trace.candidates.length}`,
    `quads ${trace.quads.length}`,
    `rej s${r.sides} a${r.aspect} z${r.sizeSpread} m${r.markSize} k${r.skew}`,
    `verify [${trace.sheets.map((s) => `${s.stage}${s.stage === 'orientation' ? ` h${s.bar.here} t${s.bar.there}` : ''}${s.stage === 'marks' ? ` ${JSON.stringify(s.marks)}` : ''}`).join(' | ')}]`,
    stage ? `← ${stage}` : '',
  ].join('  '))
  return ok === want
}

// a reporting tool, not a gate: run it with SCAN_SWEEP=1 npx vitest run src/features/exam-studio/scan/camera-harness.test.ts
describe.runIf(process.env.SCAN_SWEEP === '1')('camera sweep (simulation, reported only)', () => {
  it('prints per-stage results', () => {
    console.log('\n--- phone-camera sweep ---')
    let pass = 0; let all = 0
    const go = (name: string, fx: Effects) => { all++; if (run(name, fx)) pass++ }
    const phone: Effects = { layout: 'a5', pxPerMm: 9, desk: true, noise: 6, blur: 0.6, light: 'gradient' }
    go('baseline phone (current dataset level)', { ...phone, perspective: 0.5, skewDeg: 3 })
    for (const p of [1, 1.5, 2, 2.5, 3]) go(`perspective ${p} (far edge -${Math.round(p * 8)}%)`, { ...phone, perspective: p, skewDeg: 3 })
    for (const p of [1.5, 2.5]) go(`perspective ${p} + tilt 8°`, { ...phone, perspective: p, skewDeg: 8 })
    go('tilt 15°', { ...phone, perspective: 0.5, skewDeg: 15 })
    go('shadow 0.8', { ...phone, perspective: 0.5, skewDeg: 3, shadow: 0.8 })
    go('shadow 0.8 + perspective 2', { ...phone, perspective: 2, skewDeg: 3, shadow: 0.8 })
    go('dim + shadow', { ...phone, light: 'dark', shadow: 0.7, perspective: 1, skewDeg: 2 })
    go('blur 2.5 + perspective 1.5', { ...phone, blur: 2.5, perspective: 1.5, skewDeg: 2 })
    go('blur 3.5', { ...phone, blur: 3.5, perspective: 0.5, skewDeg: 2 })
    go('low res 5 px/mm + perspective 1.5', { ...phone, pxPerMm: 5, perspective: 1.5, skewDeg: 3 })
    go('high res 14 px/mm + perspective 2', { ...phone, pxPerMm: 14, perspective: 2, skewDeg: 3 })
    go('A4 two sheets + perspective 1.5', { ...phone, layout: 'a4x2', pxPerMm: 8, perspective: 1.5, skewDeg: 3 })
    go('A4 two sheets + perspective 2.5', { ...phone, layout: 'a4x2', pxPerMm: 8, perspective: 2.5, skewDeg: 3 })
    go('rotated 90° + perspective 1.5', { ...phone, rotate: 90, perspective: 1.5, skewDeg: 3 })
    console.log(`--- ${pass}/${all} passed ---\n`)
  }, 600000)
})
