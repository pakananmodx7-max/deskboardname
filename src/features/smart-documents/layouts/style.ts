import type { FieldSchema, JsonValue } from '../core/index.ts'
import type { LayoutStyle } from './model.ts'

/**
 * Default Style of official documents created in the system:
 * TH SarabunPSK 16 pt · line spacing 1.0 · 0 pt before/after ordinary
 * paragraphs · first line indented 2.5 cm · A4 with the margins of the
 * ระเบียบงานสารบรรณ (left 3 cm, right 2 cm, top 1.5 cm to the emblem,
 * bottom 2 cm).
 *
 * A template changes any of it in its own data:
 *
 *   "x-style": { "lineSpacing": 1.15, "paragraphAfterPt": 6, "marginsCm": { "left": 2.5 } }
 *
 * Imported templates do not use this at all: they keep the formatting of
 * their own file unless the user chooses an Import Option.
 */
export const OFFICIAL_STYLE: LayoutStyle = {
  fontFamily: 'TH SarabunPSK',
  fontSizePt: 16,
  lineSpacing: 1,
  paragraphBeforePt: 0,
  paragraphAfterPt: 0,
  firstLineCm: 2.5,
  sectionGapPt: 6,
  signatureGapPt: 54,
  orphanControl: true,
  marginsCm: { top: 1.5, right: 2, bottom: 2, left: 3 },
}

const clamp = (value: JsonValue | undefined, min: number, max: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/**
 * The style a template asks for: the document type's defaults with the
 * template's "x-style" on top. Values are clamped to what still prints on
 * A4, and anything unreadable falls back to the default — a bad setting can
 * never produce an unprintable page.
 */
export function resolveStyle(schema: FieldSchema, defaults: Partial<LayoutStyle> = {}): LayoutStyle {
  const base: LayoutStyle = { ...OFFICIAL_STYLE, ...defaults, marginsCm: { ...OFFICIAL_STYLE.marginsCm, ...defaults.marginsCm } }
  const raw = schema['x-style']
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const o = raw as Record<string, JsonValue>
  const m = (o.marginsCm && typeof o.marginsCm === 'object' && !Array.isArray(o.marginsCm) ? o.marginsCm : {}) as Record<string, JsonValue>
  return {
    fontFamily: typeof o.fontFamily === 'string' && o.fontFamily.trim() ? o.fontFamily.trim() : base.fontFamily,
    fontSizePt: clamp(o.fontSizePt, 10, 28, base.fontSizePt),
    lineSpacing: clamp(o.lineSpacing, 0.8, 3, base.lineSpacing),
    paragraphBeforePt: clamp(o.paragraphBeforePt, 0, 48, base.paragraphBeforePt),
    paragraphAfterPt: clamp(o.paragraphAfterPt, 0, 48, base.paragraphAfterPt),
    firstLineCm: clamp(o.firstLineCm, 0, 5, base.firstLineCm),
    sectionGapPt: clamp(o.sectionGapPt, 0, 48, base.sectionGapPt),
    signatureGapPt: clamp(o.signatureGapPt, 12, 120, base.signatureGapPt),
    orphanControl: typeof o.orphanControl === 'boolean' ? o.orphanControl : base.orphanControl,
    marginsCm: {
      top: clamp(m.top, 0.5, 6, base.marginsCm.top),
      right: clamp(m.right, 0.5, 6, base.marginsCm.right),
      bottom: clamp(m.bottom, 0.5, 6, base.marginsCm.bottom),
      left: clamp(m.left, 0.5, 6, base.marginsCm.left),
    },
  }
}
