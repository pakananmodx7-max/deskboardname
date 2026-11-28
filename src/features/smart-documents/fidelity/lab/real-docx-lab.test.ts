import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { analyzeExamParagraphs, detectDocumentProfile } from '../analysis/profile.ts'
import { checkExamDocument } from '../checks/exam.ts'
import { compareDocx } from '../docx/compare.ts'
import { fillDocx, type DocxManifest, type RenderItem } from '../docx/fill.ts'
import { listDocxImages } from '../docx/images.ts'
import { inspectDocx } from '../docx/inspect.ts'
import { instrumentDocx, type AnchorSpec } from '../docx/instrument.ts'
import { applyImportOptions, detectFormatDeviations } from '../docx/standardize.ts'
import { openPackage, readPart, sameBytes, savePackage } from '../package.ts'
import { compareLayout, pixelDiff, render, toolsAvailable, type LabRender } from './render.ts'

/**
 * Real DOCX lab (PRIVATE). For every .docx in $FIDELITY_REAL_DOCX_DIR
 * (outside the repository) it runs the fidelity cases on the school's own
 * file and writes PDFs, page images, difference images and a report to
 * $FIDELITY_REAL_OUT. Nothing here contains or commits real data.
 *
 * A private plan "<file>.plan.json" next to the document says where the
 * fields and repeatable blocks are (what the mapping screen will produce):
 *
 *   { "fields": [{ "name": "sd_year", "key": "year", "paragraph": 1, "pattern": "ปีการศึกษา (\\S+)", "group": 1 }],
 *     "blocks": [{ "name": "sd_b_q", "key": "questions", "from": 42, "to": 46, "removeThrough": 56,
 *                  "fields": [{ "name": "sd_q_no", "key": "no", "offset": 0, "pattern": "^(\\d+)\\. ", "group": 1, "seq": true }, …] }] }
 *
 * Values of the identity case are READ FROM THE DOCUMENT with the same
 * patterns — the lab never needs the content typed in.
 */

const dir = process.env.FIDELITY_REAL_DOCX_DIR
const out = process.env.FIDELITY_REAL_OUT
const enabled = !!dir && !!out && toolsAvailable()

interface PlanField { name: string; key: string; paragraph?: number; offset?: number; pattern: string; group: number; seq?: boolean; part?: string }
interface PlanBlock { name: string; key: string; from: number; to: number; removeThrough?: number; fields: PlanField[] }
interface Plan { fields: PlanField[]; blocks: PlanBlock[] }

const THAI = '๐๑๒๓๔๕๖๗๘๙'
const toArabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI.indexOf(d)))
const likeDigits = (model: string, n: number) => (/[๐-๙]/.test(model) ? String(n).replace(/[0-9]/g, (d) => THAI[+d]) : String(n))

function locate(text: string, f: PlanField): { start: number; end: number; value: string } | null {
  const m = new RegExp(f.pattern, 'd').exec(text) as (RegExpExecArray & { indices: [number, number][] }) | null
  if (!m || m[f.group] === undefined) return null
  return { start: m.indices[f.group][0], end: m.indices[f.group][1], value: m[f.group] }
}

describe.skipIf(!enabled)('Real DOCX (private): fidelity cases on the school\'s own Word files', () => {
  it('identity, year, table text, add/remove items, import options — Original / Rendered / Difference', async () => {
    mkdirSync(out!, { recursive: true })
    const files = readdirSync(dir!).filter((f) => f.toLowerCase().endsWith('.docx')).sort()
    const report: Record<string, unknown>[] = []
    for (const [n, file] of files.entries()) {
      const id = `docx${n + 1}`
      const original = new Uint8Array(readFileSync(join(dir!, file)))
      const planPath = join(dir!, file.replace(/\.docx$/i, '.plan.json'))
      const plan: Plan = existsSync(planPath) ? JSON.parse(readFileSync(planPath, 'utf8')) : { fields: [], blocks: [] }
      const info = await inspectDocx(original)
      const texts = info.paragraphs.map((p) => p.text)
      const pkg = await openPackage(original)
      const wordPages = Number(/<Pages>(\d+)<\/Pages>/.exec(pkg.parts.has('docProps/app.xml') ? readPart(pkg, 'docProps/app.xml') : '')?.[1] ?? 0)
      const entry: Record<string, unknown> = {
        id, paragraphs: texts.length, tables: info.tables, images: (await listDocxImages(original)).length,
        fonts: info.fonts, deviations: (await detectFormatDeviations(original)).notes, pagesAccordingToWord: wordPages || null, cases: {},
      }
      const cases = entry.cases as Record<string, unknown>
      // content checks by profile (counts only in the report; the messages go to a private file)
      const profile = detectDocumentProfile(texts)
      entry.profile = profile.profile
      if (profile.profile === 'exam') {
        const exam = analyzeExamParagraphs(texts)
        const findings = checkExamDocument(exam.data)
        const byRule: Record<string, number> = {}
        for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1
        entry.content = { ...exam.stats, findingsByRule: byRule }
        writeFileSync(join(out!, `${id}-findings.private.txt`), findings.map((f) => `[${f.severity}] ${f.rule}: ${f.message}${f.fix ? '  → แก้อัตโนมัติได้' : ''}`).join('\n'))
      }
      const base = render(original, `${id}-original.docx`, out!)
      entry.pagesRenderedByLibreOffice = base.pages.length
      entry.fontsInRenderedPdf = base.fonts
      // Font fallback must never be silent: a face in the PDF that the document does not name means the
      // renderer substituted a font it did not have (here: fonts of Microsoft Office that are not installed).
      const named = info.fonts.map((f) => f.replace(/\s/g, '').toLowerCase())
      entry.fontFallbackInRendering = base.fonts.map((f) => f.replace(/^[A-Z]{6}\+/, '')).filter((f) => !named.some((n) => f.replace(/[\s-].*$/, '').toLowerCase().startsWith(n) || f.replace(/\s/g, '').toLowerCase().startsWith(n)))

      const visual = (name: string, r: LabRender, structural?: Awaited<ReturnType<typeof compareDocx>>) => {
        const pages = Math.min(base.pages.length, r.pages.length)
        const diffs = Array.from({ length: pages }, (_, i) => pixelDiff(base.pages[i], r.pages[i], { diffOut: join(out!, `${id}-${name}-difference-p${i + 1}.png`) }))
        const layout = compareLayout(base.lines, r.lines)
        cases[name] = {
          pages: [base.pages.length, r.pages.length],
          changedPixelsPerPage: diffs.map((d) => d.different),
          linesUnchangedInPlace: layout.identical, linesOnlyMoved: layout.shiftedOnly, linesWithFormatChange: layout.formatDifferent.length,
          linesRemoved: layout.linesOnlyBefore.length, linesAdded: layout.linesOnlyAfter.length,
          ...(structural ? { structural: { textChanged: structural.textChanged.length, added: structural.added.length, removed: structural.removed.length, formatChanged: structural.formatChanged.length, formatPreserved: structural.formatPreserved, partsChanged: structural.partsChanged } } : {}),
        }
        return { diffs, layout }
      }

      // ── C0 open and save without touching anything ──
      const resaved = await savePackage(await openPackage(original))
      const again = await openPackage(resaved)
      const identicalParts = pkg.order.every((p) => sameBytes(pkg.parts.get(p), again.parts.get(p)))
      const c0 = visual('C0-resave', render(resaved, `${id}-C0-resave.docx`, out!))
      ;(cases['C0-resave'] as Record<string, unknown>).everyPartByteIdentical = identicalParts
      expect(identicalParts).toBe(true)
      expect(c0.diffs.every((d) => d.different === 0)).toBe(true)

      // ── anchors from the private plan (+ every occurrence of the document's own year) ──
      const specs: AnchorSpec[] = []
      const manifest: DocxManifest = { fields: [], blocks: [] }
      const identity: RenderItem = { fields: {}, blocks: {} }
      for (const f of plan.fields) {
        const hit = locate(texts[f.paragraph ?? 0], f)
        if (!hit) throw new Error(`${id}: plan field ${f.name} does not match paragraph ${f.paragraph}`)
        specs.push({ kind: 'field', name: f.name, part: f.part, paragraph: { index: f.paragraph ?? 0 }, start: hit.start, end: hit.end })
        manifest.fields.push({ key: f.key, bookmark: f.name })
        identity.fields[f.key] = hit.value
      }
      const yearCounts = new Map<string, number>()
      for (const t of texts) for (const m of t.matchAll(/[๐-๙]{4}|(?<![0-9])[0-9]{4}(?![0-9])/g)) if (+toArabic(m[0]) >= 2540 && +toArabic(m[0]) <= 2600) yearCounts.set(m[0], (yearCounts.get(m[0]) ?? 0) + 1)
      const docYear = [...yearCounts].sort((a, b) => b[1] - a[1])[0]?.[0]
      let yearAnchors = 0
      if (docYear && !plan.fields.some((f) => f.key === 'year')) {
        texts.forEach((t, index) => {
          let at = t.indexOf(docYear)
          let occurrence = 0
          while (at >= 0) {
            specs.push({ kind: 'field', name: `sd_year_${yearAnchors}`, paragraph: { index }, text: docYear, occurrence })
            manifest.fields.push({ key: 'year', bookmark: `sd_year_${yearAnchors++}` })
            occurrence++
            at = t.indexOf(docYear, at + 1)
          }
        })
        identity.fields.year = docYear
      }
      for (const b of plan.blocks) {
        specs.push({ kind: 'block', name: b.name, from: { index: b.from }, to: { index: b.to }, ...(b.removeThrough !== undefined ? { removeThrough: { index: b.removeThrough } } : {}) })
        manifest.blocks.push({ key: b.key, bookmark: b.name })
        const size = b.to - b.from + 1
        const items: RenderItem[] = []
        for (let start = b.from; start + size - 1 <= (b.removeThrough ?? b.to); start += size) {
          const item: RenderItem = { fields: {} }
          for (const f of b.fields) {
            const hit = locate(texts[start + (f.offset ?? 0)], f)
            if (!hit) throw new Error(`${id}: block ${b.key} item at paragraph ${start}: field ${f.name} does not match`)
            item.fields[f.key] = hit.value
            if (start === b.from) {
              specs.push({ kind: 'field', name: f.name, paragraph: { index: b.from + (f.offset ?? 0) }, start: hit.start, end: hit.end })
              manifest.fields.push({ key: f.key, bookmark: f.name, block: b.key })
            }
          }
          items.push(item)
        }
        identity.blocks![b.key] = items
      }
      entry.anchors = { fields: manifest.fields.length, blocks: manifest.blocks.length, yearOccurrences: yearAnchors, documentYear: docYear ? toArabic(docYear) : null }
      const instrumented = (await instrumentDocx(original, specs)).bytes
      const fill = async (name: string, data: RenderItem) => {
        const result = await fillDocx(instrumented, manifest, data)
        expect(result.report.missing, `${id} ${name}: anchors missing`).toEqual([])
        const structural = await compareDocx(original, result.bytes)
        return { ...visual(name, render(result.bytes, `${id}-${name}.docx`, out!), structural), structural, bytes: result.bytes }
      }
      const renumber = (b: PlanBlock, items: RenderItem[]): RenderItem[] => {
        const seq = b.fields.find((f) => f.seq)
        if (!seq) return items
        const first = Number(toArabic(items[0]?.fields[seq.key] ?? '1'))
        return items.map((it, i) => ({ ...it, fields: { ...it.fields, [seq.key]: likeDigits(items[0].fields[seq.key], first + i) } }))
      }

      // ── C1 identity: the document's own values put back through the anchors ──
      const c1 = await fill('C1-identity', identity)
      expect(c1.structural.textChanged, `${id}: identity changed text`).toEqual([])
      expect(c1.structural.added.length + c1.structural.removed.length + c1.structural.formatChanged.length).toBe(0)
      expect(c1.diffs.every((d) => d.different === 0), `${id}: identity is not pixel-identical`).toBe(true)

      // ── C2 change only the year ──
      if (identity.fields.year) {
        const next = likeDigits(identity.fields.year, Number(toArabic(identity.fields.year)) + 1)
        const c2 = await fill('C2-year', { ...identity, fields: { ...identity.fields, year: next } })
        expect(c2.structural.formatPreserved).toBe(true)
        expect(c2.layout.formatDifferent).toEqual([])
        expect(c2.layout.shiftedOnly).toBe(0)
      }

      for (const b of plan.blocks) {
        const items = identity.blocks![b.key]
        const textKey = b.fields.find((f) => !f.seq)?.key
        // ── C3 edit the text of one item (longer than the original) ──
        if (textKey) {
          const edited = items.map((it, i) => (i === 0 ? { ...it, fields: { ...it.fields, [textKey]: `${it.fields[textKey]} (ข้อความทดสอบที่ยาวกว่าต้นฉบับเพื่อดูการตัดบรรทัดในตาราง)` } } : it))
          const c3 = await fill(`C3-${b.key}-edit-text`, { ...identity, blocks: { ...identity.blocks, [b.key]: edited } })
          expect(c3.structural.formatPreserved).toBe(true)
          expect(c3.layout.formatDifferent).toEqual([])
        }
        // ── C4 add items (clones of the prototype) ──
        const more = renumber(b, [...items, ...Array.from({ length: 4 }, (_, i) => ({ fields: Object.fromEntries(b.fields.map((f) => [f.key, f.seq ? '' : `รายการทดสอบเพิ่ม ${i + 1}`])) }))])
        const c4 = await fill(`C4-${b.key}-add-4`, { ...identity, blocks: { ...identity.blocks, [b.key]: more } })
        expect(c4.structural.formatPreserved).toBe(true)
        expect(c4.structural.added.every((p) => p.formatKnown)).toBe(true)
        expect(c4.layout.formatDifferent).toEqual([])
        // ── C5 remove items ──
        const c5 = await fill(`C5-${b.key}-keep-1`, { ...identity, blocks: { ...identity.blocks, [b.key]: items.slice(0, 1) } })
        expect(c5.structural.formatPreserved).toBe(true)
        expect(c5.layout.formatDifferent).toEqual([])
      }

      // ── C6 import options: only when the user chooses — here: paper → A4 ──
      const deviations = await detectFormatDeviations(original)
      if (deviations.nonStandardPaper) {
        const a4 = await applyImportOptions(original, { paper: true })
        const r = render(a4.bytes, `${id}-C6-paper-A4.docx`, out!)
        const layout = compareLayout(base.lines, r.lines)
        cases['C6-paper-A4'] = {
          sectionsResized: a4.report.sectionsResized, pages: [base.pages.length, r.pages.length],
          linesUnchangedInPlace: layout.identical, linesOnlyMoved: layout.shiftedOnly, linesWithDifferentLeftEdgeOrHeight: layout.formatDifferent.length,
          note: 'changing the paper size is a Structural/Layout change the user asked for: reflow is expected',
        }
      }
      report.push(entry)
    }
    writeFileSync(join(out!, 'real-docx-report.json'), JSON.stringify(report, null, 2))
    expect(report.length).toBe(files.length)
  }, 900_000)
})
