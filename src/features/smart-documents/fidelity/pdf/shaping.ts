/**
 * Thai text shaping for text drawn straight into a PDF (ADR-0015 §6).
 *
 * pdf-lib lays text out glyph by glyph from the font's default metrics; it
 * does not run the font's OpenType rules. With TH SarabunPSK that leaves
 * tone marks at their high default position ("ผู้", "น้ำ") — not acceptable
 * for official documents. HarfBuzz (the shaper inside LibreOffice, Chrome
 * and Android) applies those rules, so text drawn from its output matches
 * what a word processor shows.
 *
 * The HarfBuzz module is injected (like fontkit) so this file has no hard
 * dependency: `createHarfBuzzShaper(await import('harfbuzzjs'))`.
 */

export interface ShapedGlyph {
  /** glyph id in the font (not a character code) */
  gid: number
  /** font units */
  xAdvance: number
  xOffset: number
  yOffset: number
}

export interface ShapedText { glyphs: ShapedGlyph[]; unitsPerEm: number; advance: number }

export type TextShaper = (text: string, fontBytes: Uint8Array) => ShapedText

interface HarfBuzzModule {
  Blob: new (data: ArrayBuffer) => unknown
  Face: new (blob: unknown, index?: number) => { upem: number }
  Font: new (face: unknown) => unknown
  Buffer: new () => {
    addText(text: string): void
    guessSegmentProperties(): void
    getGlyphInfosAndPositions(): { codepoint: number; xAdvance: number; xOffset: number; yOffset: number }[]
  }
  shape(font: unknown, buffer: unknown): void
}

export function createHarfBuzzShaper(module: unknown): TextShaper {
  const hb = module as HarfBuzzModule
  const fonts = new Map<Uint8Array, { font: unknown; upem: number }>()
  return (text, fontBytes) => {
    let entry = fonts.get(fontBytes)
    if (!entry) {
      const copy = fontBytes.buffer.slice(fontBytes.byteOffset, fontBytes.byteOffset + fontBytes.byteLength) as ArrayBuffer
      const face = new hb.Face(new hb.Blob(copy), 0)
      entry = { font: new hb.Font(face), upem: face.upem }
      fonts.set(fontBytes, entry)
    }
    const buffer = new hb.Buffer()
    buffer.addText(text)
    buffer.guessSegmentProperties()
    hb.shape(entry.font, buffer)
    const glyphs = buffer.getGlyphInfosAndPositions().map((g) => ({ gid: g.codepoint, xAdvance: g.xAdvance, xOffset: g.xOffset, yOffset: g.yOffset }))
    return { glyphs, unitsPerEm: entry.upem, advance: glyphs.reduce((t, g) => t + g.xAdvance, 0) }
  }
}
