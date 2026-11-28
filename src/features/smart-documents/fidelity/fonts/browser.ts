/**
 * Which fonts the BROWSER really has. Layout measurement must not be done
 * with a substitute: if the family is not there, the result is marked
 * approximate instead of pretending it is exact (ADR-0018 §2–3).
 *
 * `document.fonts.check` reports true for a family the browser will
 * synthesise, so availability is confirmed by measuring: a family that is
 * not installed falls back to the generic family and gives exactly the
 * same width.
 */

export interface FontAvailability { family: string; available: boolean; method: 'measured' | 'loaded' | 'unknown' }

const PROBE = 'ผู้อำนวยการโรงเรียน ABCwi 0123 ก่ำ'

export function measureFontAvailable(family: string, canvas?: { getContext(id: '2d'): { font: string; measureText(text: string): { width: number } } | null }): boolean | null {
  const target = canvas ?? (typeof document === 'undefined' ? null : document.createElement('canvas'))
  const context = target?.getContext('2d')
  if (!context) return null
  const width = (font: string) => {
    context.font = font
    return context.measureText(PROBE).width
  }
  // identical to BOTH generic fallbacks ⇒ the family was not used
  const mono = width('64px monospace')
  const serif = width('64px serif')
  const withMono = width(`64px "${family}", monospace`)
  const withSerif = width(`64px "${family}", serif`)
  if (mono === serif) return withMono !== mono // degenerate environment: one comparison is all we have
  return withMono !== mono || withSerif !== serif
}

/** Asks the browser to load the families, then reports what is really usable. */
export async function detectBrowserFonts(families: string[], sizePt = 16): Promise<FontAvailability[]> {
  const fonts = typeof document === 'undefined' ? undefined : (document as Document & { fonts?: FontFaceSet }).fonts
  if (fonts?.load) {
    await Promise.all(families.map((f) => fonts.load(`${sizePt}pt "${f}"`).catch(() => undefined)))
    await fonts.ready?.catch?.(() => undefined)
  }
  return families.map((family) => {
    const measured = measureFontAvailable(family)
    if (measured !== null) return { family, available: measured, method: 'measured' as const }
    const checked = fonts?.check?.(`${sizePt}pt "${family}"`)
    return { family, available: !!checked, method: checked === undefined ? ('unknown' as const) : ('loaded' as const) }
  })
}

export interface MeasurementReadiness {
  /** every family the document needs is really in the browser */
  exact: boolean
  missing: string[]
  note: string | null
}

export function measurementReadiness(availability: FontAvailability[]): MeasurementReadiness {
  const missing = availability.filter((f) => !f.available).map((f) => f.family)
  return {
    exact: missing.length === 0,
    missing,
    note: missing.length === 0 ? null : `เบราว์เซอร์ยังไม่มีฟอนต์ ${missing.join(', ')} — ผลการวัดความกว้างเป็นเพียงค่าประมาณ และไม่ใช้ฟอนต์อื่นแทน`,
  }
}
