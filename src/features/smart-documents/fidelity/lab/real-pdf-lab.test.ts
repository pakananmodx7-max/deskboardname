import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import * as fontkitModule from 'fontkit'
import { describe, expect, it } from 'vitest'

import { overlayPdf, type PdfOverlayItem } from '../pdf/fill.ts'
import { inspectPdf } from '../pdf/inspect.ts'
import { pdfChunks, pdfWords, pixelDiff, rasterize, toolsAvailable } from './render.ts'

/**
 * Real-document lab (PRIVATE). Reads the school's own PDFs from a folder
 * OUTSIDE the repository and writes every output outside it too. Nothing
 * here contains or commits real data.
 *
 *   FIDELITY_REAL_DIR=/private/originals FIDELITY_REAL_OUT=/private/out \
 *   FIDELITY_FONT_DIR=~/.fonts/th-sarabun npx vitest run src/features/smart-documents/fidelity/lab/real-pdf-lab.test.ts
 *
 * Test: Mode A on a PDF original — change ONLY the Buddhist-era year
 * (every "๒๕๖๙"/"2569"-like token becomes year+1) by fixed-area overlay
 * with the real font, then compare Original / Rendered / Difference.
 */

const dir = process.env.FIDELITY_REAL_DIR
const out = process.env.FIDELITY_REAL_OUT
const fontDir = process.env.FIDELITY_FONT_DIR
const enabled = !!dir && !!out && !!fontDir && toolsAvailable()
const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
const THAI = '๐๑๒๓๔๕๖๗๘๙'
const toArabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI.indexOf(d)))

/** year token → next year, keeping the numeral style; null when the word is not a 25xx year */
export function nextYearToken(word: string): string | null {
  const m = /^([^๐-๙0-9]*)([๐-๙]{4}|[0-9]{4})([^๐-๙0-9]*)$/.exec(word)
  if (!m) return null
  const year = Number(toArabic(m[2]))
  if (year < 2540 || year > 2600) return null
  const next = String(year + 1)
  return m[1] + (/[๐-๙]/.test(m[2]) ? next.replace(/[0-9]/g, (d) => THAI[+d]) : next) + m[3]
}

describe.skipIf(!enabled)('Real documents (private): change only the year on the original PDF', () => {
  it('produces Original / Rendered / Difference pages and a report', async () => {
    mkdirSync(out!, { recursive: true })
    // each family is drawn with its own real font — never a look-alike
    const families = {
      psk: { fontkit, bytes: readFileSync(join(fontDir!, 'THSarabun.ttf')), boldBytes: readFileSync(join(fontDir!, 'THSarabun Bold.ttf')) },
      it9: { fontkit, bytes: readFileSync(join(fontDir!, 'THSarabunIT9.ttf')), boldBytes: readFileSync(join(fontDir!, 'THSarabunIT9-Bold.ttf')) },
    }
    const metrics = (fontkit as { create: (b: Uint8Array) => { ascent: number; descent: number; unitsPerEm: number } }).create(families.psk.bytes)
    const report: Record<string, unknown>[] = []
    const files = readdirSync(dir!).filter((f) => f.toLowerCase().endsWith('.pdf')).sort()
    for (const [n, file] of files.entries()) {
      const id = `doc${n + 1}`
      const bytes = new Uint8Array(readFileSync(join(dir!, file)))
      const info = await inspectPdf(bytes)
      const source = join(out!, `${id}-original.pdf`)
      writeFileSync(source, bytes)
      const original = rasterize(source, out!, 110)
      const chunks = pdfChunks(source)
      const items: Record<'psk' | 'it9', PdfOverlayItem[]> = { psk: [], it9: [] }
      // only the document's own year (the most frequent one) — years inside cited laws must stay
      const words = pdfWords(source)
      const counts = new Map<string, number>()
      for (const w of words) {
        const y = /([๐-๙]{4}|[0-9]{4})/.exec(w.text)?.[1]
        if (y && nextYearToken(y)) counts.set(toArabic(y), (counts.get(toArabic(y)) ?? 0) + 1)
      }
      const docYear = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
      const boxes: { page: number; box: [number, number, number, number] }[] = []
      const unsupportedFonts = new Set<string>()
      let skipped = 0
      for (const w of words) {
        const next = nextYearToken(w.text)
        if (!next || !toArabic(w.text).includes(docYear ?? '-')) continue
        const cx = w.x + w.w / 2
        const cy = w.y + w.h / 2
        const chunk = chunks.find((c) => c.page === w.page && cx >= c.x - 1 && cx <= c.x + c.w + 1 && cy >= c.y - 1 && cy <= c.y + c.h + 1)
        const family = (chunk?.family ?? '').replace(/^[A-Z]{6}\+/, '')
        const key = /Sarabun\s?IT/i.test(family) ? 'it9' : 'psk'
        if (!/Sarabun\s?(PSK|IT)/i.test(family)) {
          // the original uses a font this environment does not have: do NOT redraw it with a look-alike
          unsupportedFonts.add(family || '(unknown)')
          skipped++
          continue
        }
        const size = chunk?.size || 16
        const pageHeight = info.pages[w.page - 1].height
        // pdftotext boxes span ascent..descent of the font: the baseline sits |descent| above the bottom
        const scale = w.h / ((metrics.ascent - metrics.descent) / metrics.unitsPerEm)
        const baseline = pageHeight - (w.y + w.h) + (-metrics.descent / metrics.unitsPerEm) * scale
        items[key].push({ page: w.page - 1, x: w.x - 0.5, y: pageHeight - (w.y + w.h), width: w.w + 1, height: w.h, text: next, size, baseline, bold: chunk?.bold, cover: true })
        const k = 110 / 72
        boxes.push({ page: w.page, box: [Math.floor((w.x - 3) * k), Math.floor((w.y - 3) * k), Math.ceil((w.x + w.w + 3) * k), Math.ceil((w.y + w.h + 3) * k)] })
      }
      const first = await overlayPdf(bytes, items.psk, families.psk)
      const result = items.it9.length ? await overlayPdf(first.bytes, items.it9, families.it9) : first
      const overflow = first.report.overflow.length + (items.it9.length ? result.report.overflow.length : 0)
      const rendered = join(out!, `${id}-rendered.pdf`)
      writeFileSync(rendered, result.bytes)
      const after = rasterize(rendered, out!, 110)
      const pages = original.pages.map((p, i) => {
        const all = pixelDiff(p, after.pages[i], { diffOut: join(out!, `${id}-difference-p${i + 1}.png`) })
        const outside = pixelDiff(p, after.pages[i], { ignore: boxes.filter((b) => b.page === i + 1).map((b) => b.box) })
        return { page: i + 1, changedPixels: all.different, changedOutsideYearBoxes: outside.different }
      })
      report.push({
        id, kind: info.kind, creator: info.creator, pages: info.pages.length,
        pageSize: `${Math.round(info.pages[0].width)}x${Math.round(info.pages[0].height)}pt`,
        fonts: info.fonts, documentYear: docYear, yearTokensReplaced: items.psk.length + items.it9.length, overflow,
        tokensInOtherFonts: [...unsupportedFonts], tokensSkippedBecauseFontMissing: skipped, pagesSame: original.pages.length === after.pages.length, diff: pages,
        fontsAfter: after.fonts,
      })
      // the guarantee of a fixed-area overlay: nothing outside the replaced boxes changes
      expect(pages.every((p) => p.changedOutsideYearBoxes === 0), `${id}: pixels changed outside the year boxes`).toBe(true)
      expect(original.pages.length).toBe(after.pages.length)
    }
    writeFileSync(join(out!, 'real-pdf-report.json'), JSON.stringify(report, null, 2))
    expect(report.length).toBe(files.length)
  }, 600_000)
})
