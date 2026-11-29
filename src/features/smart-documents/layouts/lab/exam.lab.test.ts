import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, it } from 'vitest'

import type { JsonObject } from '../../core/index.ts'
import { DEMO_EXAM_DRAFT } from '../../demo/demo-templates.ts'
import { buildDocumentDocx, type OutputOptions } from '../../export/build-document.ts'
import { EXAM_TEMPLATE } from '../../templates/exam-template.ts'
import { SAMPLE_SCHOOL } from '../testing/samples.ts'

/**
 * Exam lab — run by hand:  LAYOUT_LAB_OUT=/some/dir npm run layout:lab
 * Writes the demo exam as paper and key, set A and B, one and two columns,
 * A4 and Letter, then converts each with the local LibreOffice. Evidence to
 * look at — LibreOffice is not Microsoft Word.
 */
const OUT = process.env.LAYOUT_LAB_OUT
const version = { fieldSchema: EXAM_TEMPLATE.schema, formatters: EXAM_TEMPLATE.formatters, renderStrategy: 'native' as const, repeatableBlocks: EXAM_TEMPLATE.repeatableBlocks, mappings: [], sourceFileId: null, instrumentedFileId: null }
const data: JsonObject = { ...DEMO_EXAM_DRAFT, variants: [{ label: 'B', seed: 20261129, shuffleQuestions: true, shuffleChoices: true }] }
const CASES: [string, JsonObject, OutputOptions][] = [
  ['exam-A-paper', data, {}],
  ['exam-A-key', data, { output: 'key' }],
  ['exam-B-paper', data, { set: 'B' }],
  ['exam-B-key', data, { set: 'B', output: 'key' }],
  ['exam-2col-letter', { ...data, columns: 2, paperSize: 'Letter' }, {}],
]

describe.skipIf(!OUT)('exam render lab (manual)', () => {
  for (const [name, input, options] of CASES) {
    it(name, async () => {
      const dir = OUT as string
      mkdirSync(dir, { recursive: true })
      const { bytes } = await buildDocumentDocx({ data: input, numeralStyle: 'thai', status: 'final', title: name }, version, SAMPLE_SCHOOL, undefined, options)
      writeFileSync(join(dir, `${name}.docx`), bytes)
      execFileSync('soffice', ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, `${name}.docx`)], { stdio: 'ignore' })
      execFileSync('pdftoppm', ['-png', '-r', '80', join(dir, `${name}.pdf`), join(dir, name)])
    }, 120_000)
  }
})
