import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { BUILT_IN_TEMPLATES } from '../../templates/built-in.ts'
import { exportLayoutDocx } from '../../export/layout-docx.ts'
import { NATIVE_LAYOUTS, layoutKeyOf } from '../registry.ts'
import { EXAM_SAMPLES, LESSON_SAMPLES, LETTER_SAMPLES, MEMO_SAMPLES, ORDER_SAMPLES, SAMPLE_SCHOOL } from '../testing/samples.ts'

/**
 * Render lab — run by hand:  LAYOUT_LAB_OUT=/some/dir npm run layout:lab
 *
 * Writes every built-in document type at ~10 %, ~50 % and 100 % of its
 * form as .docx, converts each with the LOCAL LibreOffice to PDF and to
 * page images, and checks which fonts the PDF really embedded. Needs
 * soffice, pdftoppm and pdffonts; never part of CI.
 *
 * The output is evidence to look at, not a pass/fail verdict on fidelity:
 * LibreOffice is not Microsoft Word.
 */

const OUT = process.env.LAYOUT_LAB_OUT
const SAMPLES = { order: ORDER_SAMPLES, memo: MEMO_SAMPLES, letter: LETTER_SAMPLES, exam: EXAM_SAMPLES, lesson_plan: LESSON_SAMPLES } as const

describe.skipIf(!OUT)('layout render lab (manual)', () => {
  for (const template of BUILT_IN_TEMPLATES) {
    for (const level of ['p10', 'p50', 'p100'] as const) {
      it(`${template.key} ${level}`, async () => {
        const dir = OUT as string
        mkdirSync(dir, { recursive: true })
        const layout = NATIVE_LAYOUTS[layoutKeyOf(template.schema)!].build({
          data: SAMPLES[template.key as keyof typeof SAMPLES][level], schema: template.schema, formatters: template.formatters, numeralStyle: 'thai', school: SAMPLE_SCHOOL, status: 'final',
        })
        const name = `${template.key}-${level}`
        writeFileSync(join(dir, `${name}.docx`), await exportLayoutDocx(layout))
        execFileSync('soffice', ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, `${name}.docx`)], { stdio: 'ignore' })
        execFileSync('pdftoppm', ['-png', '-r', '80', join(dir, `${name}.pdf`), join(dir, name)])
        const fonts = execFileSync('pdffonts', [join(dir, `${name}.pdf`)]).toString()
        // every embedded font must be the document's own: a substitute is a failed render, not a pass
        const families = fonts.split('\n').slice(2).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean)
        expect(families.length).toBeGreaterThan(0)
        expect(families.filter((f) => !/THSarabun/i.test(f))).toEqual([])
      }, 120_000)
    }
  }
})
