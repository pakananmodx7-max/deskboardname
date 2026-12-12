/* eslint-disable no-console */
/**
 * DIAGNOSTIC TOOL (not a gate, changes nothing): reads ONE answer-sheet picture with the unchanged
 * engine and writes a debug overlay plus a per-question table. Run by hand:
 *
 *   SCAN_DEBUG_IMAGE=/path/sheet.png SCAN_DEBUG_SHAPE=20,4 SCAN_DEBUG_INK=blue_pen \
 *   SCAN_DEBUG_OUT=/path/out npx vitest run src/features/exam-studio/scan/debug-overlay.test.ts
 *
 * SCAN_DEBUG_IMAGE     a PNG: either the stored straightened sheet or the original photo
 * SCAN_DEBUG_GEOMETRY  the template version's geometry JSON (preferred), or
 * SCAN_DEBUG_SHAPE     "questions,choices" for a default layout
 * SCAN_DEBUG_INK       pencil | blue_pen (the mode the batch used); both are measured for comparison
 * SCAN_DEBUG_SYNTH     blue | pencil — makes a simulated photo instead of reading a file (self-test)
 * SCAN_DEBUG_CURL      mm — with SCAN_DEBUG_SYNTH: the simulated paper is bowed by this much
 */
import { describe, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import QRCode from 'qrcode'
import { PX_PER_MM, SHEET_H, SHEET_W, readPage, rereadSheet, newPageTrace, noSheetStage, type CV, type QuestionRead, type RgbaImage } from './engine'
import type { SheetGeometry } from '../omr/geometry'
import { codeOf, geometryOf, truthSheet } from './dataset'
import { nodeCv } from './node-cv'
import { profileFor, type InkMode } from './profiles'
import { capture, drawSheet } from './synth'

const env = process.env
const on = Boolean(env.SCAN_DEBUG_IMAGE || env.SCAN_DEBUG_SYNTH)
const mm = (v: number) => v * PX_PER_MM
const W = Math.round(mm(SHEET_W)); const H = Math.round(mm(SHEET_H))
const r3 = (n: number) => Math.round(n * 1000) / 1000

function geometry(): SheetGeometry {
  if (env.SCAN_DEBUG_GEOMETRY) return JSON.parse(readFileSync(env.SCAN_DEBUG_GEOMETRY, 'utf8')) as SheetGeometry
  const [q, c] = (env.SCAN_DEBUG_SHAPE ?? '20,4').split(',').map(Number)
  return geometryOf(q, c)
}

function savePng(mat: InstanceType<CV['Mat']>, path: string) {
  const png = new PNG({ width: mat.cols, height: mat.rows }); png.data = Buffer.from(mat.data); writeFileSync(path, PNG.sync.write(png))
}

describe.skipIf(!on)('OMR debug overlay (diagnostic tool)', () => {
  it('writes overlay.png and table.md', async () => {
    const { cv } = await nodeCv()
    const g = geometry()
    const ink = (env.SCAN_DEBUG_INK ?? 'pencil') as InkMode
    const out = env.SCAN_DEBUG_OUT ?? '.'; mkdirSync(out, { recursive: true })
    const lines: string[] = []
    const say = (s = '') => { lines.push(s); console.log(s) }

    let image: RgbaImage
    if (env.SCAN_DEBUG_SYNTH) {
      const t = truthSheet(g, codeOf(77), env.SCAN_DEBUG_SYNTH === 'blue' ? 'blue' : 'pencil', 4242, false)
      const m = drawSheet(cv, t.sheet, QRCode.create as unknown as Parameters<typeof drawSheet>[2])
      try { image = capture(cv, [m], { layout: 'a5', desk: true, skewDeg: 3, perspective: 1.5, pxPerMm: 9, blur: 0.6, noise: 3, seed: 11, curl: Number(env.SCAN_DEBUG_CURL ?? 0) || undefined }) } finally { m.delete() }
    } else {
      const p = PNG.sync.read(readFileSync(env.SCAN_DEBUG_IMAGE!))
      image = { data: new Uint8ClampedArray(p.data.buffer, p.data.byteOffset, p.data.length), width: p.width, height: p.height }
    }
    say(`image ${image.width}×${image.height} · template ${g.questionCount} questions × ${g.choiceCount} choices · batch ink mode: ${ink}`)

    // 1. is it already a straightened sheet? If not, find the sheet and straighten it the way the engine does.
    const straightened = Math.abs(image.width / image.height - SHEET_W / SHEET_H) <= 0.02
    const src = cv.matFromImageData(image as unknown as ImageData)
    let sheet = new cv.Mat()
    if (straightened) {
      cv.resize(src, sheet, new cv.Size(W, H), 0, 0, cv.INTER_LINEAR)
      say('input: straightened sheet (stored picture) — perspective cannot be judged from it beyond the ring offsets below')
    } else {
      const trace = newPageTrace()
      const page = readPage(cv, image, () => g, profileFor(ink, 'camera'), trace)
      const s = page.sheets[0]
      say(`input: photo · sheets found ${page.sheets.length} · stage if none: ${noSheetStage(trace) ?? '-'} · candidates ${trace.candidates.length} · quads ${trace.quads.length}`)
      if (!s) { writeFileSync(join(out, 'table.md'), lines.join('\n')); src.delete(); sheet.delete(); return }
      say(`corners (px, tl tr br bl): ${s.corners.map((p) => `(${Math.round(p.x)},${Math.round(p.y)})`).join(' ')} · problem: ${s.problem ?? 'none'} · code read: ${s.code ? 'yes' : 'no'}`)
      const d = (a: number, b: number) => Math.hypot(s.corners[a].x - s.corners[b].x, s.corners[a].y - s.corners[b].y)
      say(`perspective: top/bottom edge ${r3(d(0, 1) / d(3, 2))} · left/right edge ${r3(d(0, 3) / d(1, 2))} (1.000 = seen straight on) · quality ${JSON.stringify(s.quality)}`)
      const k = g.marks; const to = [k.tl, k.tr, k.br, k.bl]
      const a = cv.matFromArray(4, 1, cv.CV_32FC2, s.corners.flatMap((p) => [p.x, p.y]))
      const b = cv.matFromArray(4, 1, cv.CV_32FC2, to.flatMap((p) => [mm(p.x), mm(p.y)]))
      const t = cv.getPerspectiveTransform(a, b)
      cv.warpPerspective(src, sheet, t, new cv.Size(W, H), cv.INTER_LINEAR, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
      a.delete(); b.delete(); t.delete()
      const mark = src.clone(); s.corners.forEach((p, i) => { cv.circle(mark, new cv.Point(p.x, p.y), Math.max(6, image.width / 150), new cv.Scalar(255, 0, 0, 255), 3); cv.putText(mark, ['TL', 'TR', 'BR', 'BL'][i], new cv.Point(p.x + 10, p.y - 10), cv.FONT_HERSHEY_SIMPLEX, Math.max(0.8, image.width / 1200), new cv.Scalar(255, 0, 0, 255), 2) })
      savePng(mark, join(out, 'original-corners.png')); mark.delete()
    }
    savePng(sheet, join(out, 'straightened.png'))
    const flat: RgbaImage = { data: new Uint8ClampedArray(sheet.data), width: W, height: H }

    // 2. the unchanged engine, under the batch's ink mode and under the other one (comparison only)
    const used = profileFor(ink, 'camera'); const other = profileFor(ink === 'pencil' ? 'blue_pen' : 'pencil', 'camera')
    const A = rereadSheet(cv, flat, g, 1, used); const B = rereadSheet(cv, flat, g, 1, other)
    say(`engine re-read: problem ${A.problem ?? 'none'} · quality ${JSON.stringify(A.quality)}`)
    const geo = A.geometry
    if (geo) {
      say(`GEOMETRY GATE (${geo.gate}): verdict ${geo.verdict.toUpperCase()}${geo.reason ? ` (${geo.reason})` : ''} · tolerance ${geo.toleranceMm} mm · outlines found ${geo.located}/${geo.bubbles} · offset median ${geo.medianMm} / p95 ${geo.p95Mm} / max ${geo.maxMm} mm · past tolerance ${geo.outside} · whole-sheet shift ${geo.shiftMm.x},${geo.shiftMm.y} mm · bend (after flat fit) ${geo.bendMm} mm`)
      say(geo.verdict === 'retake' ? 'RESULT: RETAKE_REQUIRED — no question of this sheet is decided by rule' : geo.verdict === 'review' ? `RESULT: MANUAL_REVIEW for questions ${geo.rows.filter((r) => r.off).map((r) => r.q).join(', ')}` : 'RESULT: geometry passed — answers are decided by the bubble rule')
    }
    say(`thresholds (${used.id}): marked ≥ ${used.markAt} · blank ≤ ${used.blankBelow} · second mark ≥ ${used.ambiguousAt} → ambiguous · decides alone when conf ≥ ${used.highConfidence} · dark pixel < ${used.darkBelow}${used.blue ? ` · blue: hue ${used.blue.hueMin}–${used.blue.hueMax}, sat ≥ ${used.blue.satMin}, value < ${used.blue.lightBelow}` : ''}`)

    // 3. colour and position of each bubble, measured here on the straightened picture
    const gray = new cv.Mat(); cv.cvtColor(sheet, gray, cv.COLOR_RGBA2GRAY)
    const rgb = new cv.Mat(); cv.cvtColor(sheet, rgb, cv.COLOR_RGBA2RGB); const hsv = new cv.Mat(); cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV)
    const R = mm(g.bubbleRadius); const inner = R * used.innerRadius
    const med = (v: number[]) => { const s = [...v].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }
    const probe = (cx: number, cy: number) => {
      const hs: number[] = []; const ss: number[] = []; const vs: number[] = []; let sum = 0; let n = 0; let sx = 0; let sy = 0; let dn = 0
      const win = Math.ceil(R * 1.7)
      for (let dy = -win; dy <= win; dy++) for (let dx = -win; dx <= win; dx++) {
        const x = Math.round(cx) + dx; const y = Math.round(cy) + dy
        if (x < 0 || y < 0 || x >= W || y >= H) continue
        const gv = gray.data[y * W + x]
        if (dx * dx + dy * dy <= win * win && gv < 150) { sx += dx; sy += dy; dn++ }
        if (dx * dx + dy * dy > inner * inner) continue
        sum += gv; n++
        // the darkest part of the inside: where ink would be
        if (gv < 200) { const i = (y * W + x) * 3; hs.push(hsv.data[i]); ss.push(hsv.data[i + 1]); vs.push(hsv.data[i + 2]) }
      }
      return { gray: n ? Math.round(sum / n) : 255, inkPx: hs.length / Math.max(1, n), h: med(hs), s: med(ss), v: med(vs), offX: dn ? sx / dn / PX_PER_MM : 0, offY: dn ? sy / dn / PX_PER_MM : 0 }
    }

    const over = sheet.clone()
    const col = { marked: new cv.Scalar(220, 0, 0, 255), partial: new cv.Scalar(255, 140, 0, 255), blank: new cv.Scalar(0, 150, 0, 255), text: new cv.Scalar(0, 0, 200, 255) }
    const gp = g.pages.find((p) => p.page === 1)!
    say(); say(`| ข้อ | ผลอ่าน (${ink}) | conf | ระดับ | fill รายตัวเลือก (${ink}) | fill ถ้าอ่านอีกโหมด | ผลอีกโหมด | เทาเฉลี่ยในวง | HSV ของหมึกในวงที่เข้มสุด (H,S,V) | ระยะคลาดจาก Template มม. (มากสุดในข้อ) | Geometry |`)
    say('|---|---|---|---|---|---|---|---|---|---|---|')
    const offs: number[] = []
    const label = (q: QuestionRead) => `${q.cls}${q.detected ? `>${q.detected}` : ''}`
    for (const q of A.questions) {
      const row = gp.bubbles.filter((b) => b.q === q.q).sort((x, y) => x.c - y.c)
      const gr = geo?.rows.find((x) => x.q === q.q)
      const pr = row.map((b) => probe(mm(b.x), mm(b.y)))
      const top = q.bubbles.map((b, i) => ({ f: b.fill, i })).sort((x, y) => y.f - x.f)[0].i
      row.forEach((b, i) => {
        const f = q.bubbles[i].fill; const c = f >= used.markAt ? col.marked : f > used.blankBelow ? col.partial : col.blank
        cv.circle(over, new cv.Point(mm(b.x), mm(b.y)), Math.round(R), new cv.Scalar(0, 0, 255, 255), 1)
        cv.circle(over, new cv.Point(mm(b.x), mm(b.y)), Math.round(inner), c, 2)
        cv.putText(over, String(Math.round(f * 100)), new cv.Point(mm(b.x) - R, mm(b.y) + R + 11), cv.FONT_HERSHEY_SIMPLEX, 0.38, col.text, 1)
        const o = geo?.offsets.find((x) => x.q === b.q && x.c === b.c)
        if (o && o.dx !== null && o.dy !== null) {
          // where the printed outline really is: magenta ring, joined to the template position
          const fx = mm(b.x + o.dx); const fy = mm(b.y + o.dy)
          cv.circle(over, new cv.Point(fx, fy), Math.round(R), new cv.Scalar(230, 0, 200, 255), 2)
          cv.line(over, new cv.Point(mm(b.x), mm(b.y)), new cv.Point(fx, fy), new cv.Scalar(230, 0, 200, 255), 2)
          offs.push(Math.hypot(o.dx, o.dy))
        }
      })
      cv.putText(over, `${q.q}:${label(q)} ${q.conf}${gr?.mm !== null && gr?.mm !== undefined ? ` off ${gr.mm}mm` : ''}`, new cv.Point(q.region.x, q.region.y - 2), cv.FONT_HERSHEY_SIMPLEX, 0.36, q.level === 'high' ? col.blank : col.marked, 1)
      const o = B.questions.find((x) => x.q === q.q)
      say(`| ${q.q} | ${label(q)} | ${q.conf} | ${q.level} | ${q.bubbles.map((b) => r3(b.fill)).join(' / ')} | ${o ? o.bubbles.map((b) => r3(b.fill)).join(' / ') : '-'} | ${o ? `${label(o)} (${o.level})` : '-'} | ${pr.map((p) => p.gray).join(' / ')} | ${pr[top].h},${pr[top].s},${pr[top].v} | ${gr?.mm ?? 'ไม่พบวง'} | ${gr?.off ? 'ไม่ผ่าน' : 'ผ่าน'} |`)
    }
    const review = A.questions.filter((q) => q.level !== 'high')
    const by = (c: string) => review.filter((q) => q.cls === c).length
    say(); say(`needs review: ${review.length} of ${A.questions.length} — partial ${by('partial')}, ambiguous ${by('ambiguous')}, multiple ${by('multiple')}, single with low confidence ${by('single')}, blank with low confidence ${by('blank')}`)
    say(`other ink mode (${other.id}) would leave ${B.questions.filter((q) => q.level !== 'high').length} for review (comparison only — nothing is changed)`)
    const so = [...offs].sort((x, y) => x - y)
    say(`printed outline vs template: median ${r3(so[Math.floor(so.length / 2)] ?? 0)} mm · max ${r3(so[so.length - 1] ?? 0)} mm · bubble radius ${g.bubbleRadius} mm`)
    say('overlay: thin blue ring = where the template expects the bubble · magenta ring + line = where the printed outline was found · inner ring = measured area (red marked, orange partial, green blank) · number = fill × 100')
    savePng(over, join(out, 'overlay.png'))
    writeFileSync(join(out, 'table.md'), lines.join('\n') + '\n')
    for (const m of [src, sheet, gray, rgb, hsv, over]) m.delete()
  }, 120000)
})
