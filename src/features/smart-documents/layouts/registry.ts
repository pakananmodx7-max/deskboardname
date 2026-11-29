import type { FieldSchema, TemplateVersion } from '../core/index.ts'
import { layoutExam, layoutExamKey } from './exam.ts'
import type { LayoutContext } from './helpers.ts'
import { layoutLessonPlan } from './lesson-plan.ts'
import { layoutMemo } from './memo.ts'
import type { LayoutDocument } from './model.ts'
import { layoutOfficialLetter } from './official-letter.ts'
import { layoutOfficialOrder } from './official-order.ts'
import { resolveStyle } from './style.ts'
import type { LayoutStyle } from './model.ts'
import { applyOrphanControl } from './typography.ts'
import { applyMarks, pageFormatValue, readMarks } from '../editor/page-format.ts'

/**
 * Native layouts by key. A template names its layout in the root of its
 * field schema (`"x-layout": "official-order"`), so the choice is DATA of
 * the template version — no migration, and a new document type is a new
 * entry here plus a schema, never a change to the form or the engine.
 *
 * A template without `x-layout` (a custom form, a worksheet) has no native
 * layout: it falls back to the generic field listing, and the screens say
 * so instead of presenting that listing as an official document.
 */

export type LayoutKey = 'official-order' | 'memo' | 'official-letter' | 'exam' | 'lesson-plan'

export interface NativeLayout {
  key: LayoutKey
  label: string
  /** how this document type differs from the Default Style of official documents (layouts/style.ts) */
  style: Partial<LayoutStyle>
  build: (ctx: Omit<LayoutContext, 'style'>) => LayoutDocument
  /** a second document of the same data, laid out with the same style (the answer key of an exam) */
  buildKey?: (ctx: Omit<LayoutContext, 'style'>) => LayoutDocument
}

/** resolves the template's style, lays the page out, then applies the typography pass every layout shares */
const withStyle = (defaults: Partial<LayoutStyle>, layout: (ctx: LayoutContext) => LayoutDocument) => (ctx: Omit<LayoutContext, 'style'>): LayoutDocument =>
  // the template's style with this document's own page format on top; then the marks of its mapped fields
  applyOrphanControl(applyMarks(layout({ ...ctx, style: resolveStyle(ctx.schema, defaults, pageFormatValue(ctx.data)) }), readMarks(ctx.data)))

const define = (key: LayoutKey, label: string, style: Partial<LayoutStyle>, layout: (ctx: LayoutContext) => LayoutDocument): NativeLayout => ({ key, label, style, build: withStyle(style, layout) })

/** teaching documents: narrower margins and a smaller indent leave more room for questions and tables */
const EXAM_STYLE: Partial<LayoutStyle> = { marginsCm: { top: 2, right: 2, bottom: 2, left: 2 }, firstLineCm: 1.25 }

export const NATIVE_LAYOUTS: Record<LayoutKey, NativeLayout> = {
  'official-order': define('official-order', 'คำสั่งราชการ', {}, layoutOfficialOrder),
  memo: define('memo', 'บันทึกข้อความ', { marginsCm: { top: 1.5, right: 2, bottom: 2, left: 2.5 } }, layoutMemo),
  'official-letter': define('official-letter', 'หนังสือราชการ', {}, layoutOfficialLetter),
  // teaching documents: narrower margins and a smaller indent leave more room for questions and tables
  exam: {
    ...define('exam', 'แบบทดสอบ', EXAM_STYLE, layoutExam),
    buildKey: withStyle(EXAM_STYLE, layoutExamKey),
  },
  'lesson-plan': define('lesson-plan', 'แผนการจัดการเรียนรู้', { marginsCm: { top: 2, right: 2, bottom: 2, left: 2.5 }, firstLineCm: 1.25 }, layoutLessonPlan),
}

export function layoutKeyOf(schema: FieldSchema): LayoutKey | null {
  const key = schema['x-layout']
  return key && key in NATIVE_LAYOUTS ? (key as LayoutKey) : null
}

/** the native layout of a template version, or null when it has none */
export function nativeLayoutFor(version: Pick<TemplateVersion, 'fieldSchema' | 'renderStrategy'>): NativeLayout | null {
  if (version.renderStrategy !== 'native') return null
  const key = layoutKeyOf(version.fieldSchema)
  return key ? NATIVE_LAYOUTS[key] : null
}
