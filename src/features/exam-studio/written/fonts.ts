import type { FontFamily } from './model'
import type { FontStyle, Measurer } from './layout'

/**
 * The font files a written-exam document may use, all shipped with the app under the SIL Open Font
 * License: Sarabun (regular, bold, italic, bold italic) and Noto Sans Thai (regular, bold — its
 * italic is drawn by slanting the upright face). TH Sarabun PSK is not shipped, so it is not offered.
 */
export type FaceKey = 'sarabun-regular' | 'sarabun-bold' | 'sarabun-italic' | 'sarabun-bolditalic' | 'noto-regular' | 'noto-bold'
export const FACE_KEYS: FaceKey[] = ['sarabun-regular', 'sarabun-bold', 'sarabun-italic', 'sarabun-bolditalic', 'noto-regular', 'noto-bold']
export const FONT_LABELS: Record<FontFamily, string> = { sarabun: 'Sarabun', noto: 'Noto Sans Thai' }
export const SLANT = 0.2

/** which file draws a family + style, and whether it must be slanted */
export function faceFor(family: FontFamily, style: FontStyle): { key: FaceKey; slant: boolean } {
  if (family === 'sarabun') return { key: `sarabun-${style}` as FaceKey, slant: false }
  const bold = style === 'bold' || style === 'bolditalic'
  return { key: bold ? 'noto-bold' : 'noto-regular', slant: style === 'italic' || style === 'bolditalic' }
}

export interface KitFont {
  unitsPerEm: number
  layout(text: string): { glyphs: { id: number }[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] }
}
export type FontFiles = Record<FaceKey, Uint8Array>
export interface FontSet { files: FontFiles; kit: Record<FaceKey, KitFont>; measurer: Measurer }

export function makeFontSet(fontkit: unknown, files: FontFiles): FontSet {
  const create = (fontkit as { create(bytes: Uint8Array): KitFont }).create
  const kit = Object.fromEntries(FACE_KEYS.map((k) => [k, create(files[k])])) as Record<FaceKey, KitFont>
  const cache = new Map<string, number>()
  const measurer: Measurer = {
    width(text, family, style, sizePt) {
      if (!text) return 0
      const { key } = faceFor(family, style)
      const id = `${key}|${text}`
      let units = cache.get(id)
      if (units === undefined) {
        const f = kit[key]
        units = f.layout(text).positions.reduce((n, p) => n + p.xAdvance, 0) / f.unitsPerEm
        if (cache.size > 20000) cache.clear()
        cache.set(id, units)
      }
      return units * sizePt * (25.4 / 72)
    },
  }
  return { files, kit, measurer }
}
