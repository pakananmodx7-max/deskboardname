import type { TextShaper } from '../pdf/shaping.ts'
import type { FontMeasurer } from './types.ts'

/**
 * A FontMeasurer backed by the same shaper the PDF path uses (HarfBuzz) and
 * the font files of the rendering environment. A family that is not in the
 * table cannot be measured — it is never replaced by a look-alike.
 */
export interface FontFaces { regular: Uint8Array; bold?: Uint8Array; italic?: Uint8Array; boldItalic?: Uint8Array }

export function createFontMeasurer(shaper: TextShaper, families: Record<string, FontFaces>): FontMeasurer {
  const key = (s: string) => s.replace(/\s+/g, '').toLowerCase()
  const table = new Map(Object.entries(families).map(([name, faces]) => [key(name), faces]))
  return (text, font) => {
    const faces = table.get(key(font.family))
    if (!faces) return null
    const bytes = (font.bold && font.italic ? faces.boldItalic : font.bold ? faces.bold : font.italic ? faces.italic : faces.regular) ?? faces.regular
    const shaped = shaper(text, bytes)
    return (shaped.advance * font.sizePt) / shaped.unitsPerEm
  }
}
