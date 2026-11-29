import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildDocumentDocx, layoutOf, type OutputOptions } from '../../export/build-document.ts'
import { LESSON_TEMPLATE } from '../../templates/lesson-template.ts'
import { LESSON_SAMPLES, SAMPLE_SCHOOL } from '../testing/samples.ts'

/**
 * Lesson plan package lab — run by hand:  LAYOUT_LAB_OUT=/some/dir npm run layout:lab
 * Writes the invented sample plan as the whole package and as its parts,
 * converts each with the local LibreOffice and renders the pages to PNG.
 * Evidence to look at — LibreOffice is not Microsoft Word.
 */
const OUT = process.env.LAYOUT_LAB_OUT
const version = { fieldSchema: LESSON_TEMPLATE.schema, formatters: LESSON_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: LESSON_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }

describe.skipIf(!OUT)('lesson plan package lab (manual)', () => {
  for (const [name, options] of [['lesson-package', {}], ['lesson-plan-only', { part: 'plan' }], ['lesson-forms', { part: 'forms' }], ['lesson-sheets', { part: 'sheets' }]] as [string, OutputOptions][]) {
    it(name, async () => {
      const dir = OUT as string
      mkdirSync(dir, { recursive: true })
      const doc = { data: LESSON_SAMPLES.p100, numeralStyle: 'thai' as const, status: 'final' as const, title: name }
      const layout = layoutOf(doc, version, SAMPLE_SCHOOL, options)!
      const breaks = layout.blocks.filter((b) => b.kind === 'page-break').length
      const { bytes } = await buildDocumentDocx(doc, version, SAMPLE_SCHOOL, undefined, options)
      writeFileSync(join(dir, `${name}.docx`), bytes)
      execFileSync('soffice', ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, `${name}.docx`)], { stdio: 'ignore' })
      execFileSync('pdftoppm', ['-png', '-r', '60', join(dir, `${name}.pdf`), join(dir, name)])
      const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [join(dir, `${name}.pdf`)]).toString())![1])
      writeFileSync(join(dir, `${name}.txt`), `page-breaks=${breaks} pages=${pages}\n`)
      // every part that starts on a new page is there
      expect(pages).toBeGreaterThan(breaks)
    }, 180_000)
  }
})
