import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { JsonObject } from '../../core/index.ts'
import { exportLayoutDocx } from '../../export/layout-docx.ts'
import { BUILT_IN_TEMPLATES } from '../../templates/built-in.ts'
import { LayoutPreview } from '../../ui/layout-preview.tsx'
import { NATIVE_LAYOUTS } from '../registry.ts'
import { ORDER_SAMPLES, SAMPLE_SCHOOL } from '../testing/samples.ts'

/**
 * Consistency lab — run by hand:  LAYOUT_LAB_OUT=/some/dir npm run layout:lab
 *
 * Writes the SAME LayoutDocument twice for each case: as the page the app
 * draws (static HTML of LayoutPreview) and as the Word file (then PDF and
 * page images through the local LibreOffice). The pictures are compared by
 * eye and by line starts (scripts/lab/compare-lines.mjs).
 *
 * It compares the browser with LibreOffice. It says nothing about Microsoft
 * Word — that is checked by opening the .docx files in Word.
 */

const OUT = process.env.LAYOUT_LAB_OUT
const order = BUILT_IN_TEMPLATES.find((t) => t.key === 'order')!
const base = ORDER_SAMPLES.p100
const group = (base.groups as JsonObject[])[0]
const person = (group.members as JsonObject[])[0]
const many = Array.from({ length: 28 }, (_, i) => ({ ...person, firstName: `สมมติ${i + 1}`, lastName: i % 3 === 0 ? 'ตัวอย่างนามสกุลยาวพิเศษ' : 'ตัวอย่าง', name: `นายสมมติ${i + 1} ตัวอย่าง`, role: i === 0 ? 'ประธานกรรมการ' : i === 27 ? 'กรรมการและเลขานุการ' : 'กรรมการ' }))

export const CONSISTENCY_CASES: Record<string, JsonObject> = {
  '1-short-subject': { ...base, subject: 'แต่งตั้งเวรประจำวัน' },
  '2-long-subject': { ...base, subject: 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมสัปดาห์วิทยาศาสตร์แห่งชาติ การแข่งขันทักษะทางวิชาการ และการประกวดโครงงานนักเรียนระดับมัธยมศึกษาตอนต้นและตอนปลาย ประจำปีการศึกษา 2569' },
  '3-short-paragraph': { ...base, rationale: 'ด้วยโรงเรียนกำหนดจัดกิจกรรมวันวิทยาศาสตร์', activity: undefined as unknown as JsonObject, closing: 'ทั้งนี้ ตั้งแต่บัดนี้เป็นต้นไป' },
  '4-long-paragraph': { ...base, rationale: `${base.rationale} ทั้งนี้ การจัดกิจกรรมดังกล่าวสอดคล้องกับแผนปฏิบัติการประจำปีของโรงเรียน และเปิดโอกาสให้ผู้ปกครองและชุมชนได้มีส่วนร่วมในการพัฒนาคุณภาพผู้เรียนอย่างรอบด้าน โดยคำนึงถึงความปลอดภัยของนักเรียนและการใช้ทรัพยากรอย่างคุ้มค่าเป็นสำคัญ` },
  '5-thai-english': { ...base, subject: 'แต่งตั้งคณะกรรมการจัดกิจกรรม STEM Education และ Coding Camp', rationale: 'ด้วยโรงเรียนกำหนดจัดกิจกรรม STEM Education และ Coding Camp 2026 เพื่อพัฒนาทักษะ Computational Thinking ของนักเรียนผ่านการเรียนรู้แบบ Project-Based Learning (PBL) โดยใช้แพลตฟอร์ม Scratch, Python และ micro:bit ร่วมกับเครือข่ายสถานศึกษา' },
  '6-many-members': { ...base, groups: [{ ...group, members: many }] },
}

describe.skipIf(!OUT)('preview / docx consistency lab (manual)', () => {
  for (const [name, data] of Object.entries(CONSISTENCY_CASES)) {
    it(name, async () => {
      const dir = OUT as string
      mkdirSync(dir, { recursive: true })
      const layout = NATIVE_LAYOUTS['official-order'].build({ data, schema: order.schema, formatters: order.formatters, numeralStyle: 'thai', school: SAMPLE_SCHOOL, status: 'final' })
      const html = renderToStaticMarkup(<LayoutPreview layout={layout} fontReady />)
      writeFileSync(join(dir, `${name}.html`), `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#fff}.mx-auto{margin:0 auto}.w-full{width:100%}.relative{position:relative}</style><div style="width:794px">${html}</div>`)
      writeFileSync(join(dir, `${name}.docx`), await exportLayoutDocx(layout))
      execFileSync('soffice', ['--headless', '--norestore', '--convert-to', 'pdf', '--outdir', dir, join(dir, `${name}.docx`)], { stdio: 'ignore' })
      execFileSync('pdftoppm', ['-png', '-r', '96', '-f', '1', '-l', '1', join(dir, `${name}.pdf`), join(dir, `${name}-pdf`)])
      expect(html).toContain('data-testid="layout-preview"')
    }, 120_000)
  }

  // The same long paragraphs in the three body alignments, for opening in Microsoft Word:
  // which one reads naturally there is a decision only Word can settle.
  for (const justify of ['left', 'both', 'thai-distribute'] as const) {
    it(`word calibration: ${justify}`, async () => {
      const dir = OUT as string
      mkdirSync(dir, { recursive: true })
      const data = { ...CONSISTENCY_CASES['4-long-paragraph'], subject: `ทดสอบการจัดเนื้อความแบบ ${justify}` }
      const layout = NATIVE_LAYOUTS['official-order'].build({ data, schema: { ...order.schema, 'x-style': { justify } }, formatters: order.formatters, numeralStyle: 'thai', school: SAMPLE_SCHOOL, status: 'final' })
      writeFileSync(join(dir, `word-calibration-${justify}.docx`), await exportLayoutDocx(layout))
    })
  }
})
