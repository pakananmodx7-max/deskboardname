import { detectBrowserFonts, measurementReadiness, type MeasurementReadiness } from './browser.ts'
import type { InstalledFont } from './policy.ts'

/**
 * What the font policy may assume inside the browser.
 *
 * The browser is **not** a certified rendering environment: it can only
 * say whether a family is really present (measured, so a silent
 * substitute is not mistaken for the real font). It cannot tell which
 * styles that family contains, which version it is, or what licence the
 * machine holds for it. So every entry here is reported with an unknown
 * version and licence, and the screens that use it say where the answer
 * came from. The authoritative render is still the user's Word or a PDF
 * (ADR-0016); nothing here upgrades a verification status.
 */

export const BROWSER_FONT_SOURCE = 'ตรวจจากเบราว์เซอร์ของเครื่องนี้ ไม่ใช่สภาพแวดล้อมการ Render ที่ได้รับการรับรอง'

export interface BrowserFontReport {
  fonts: InstalledFont[]
  readiness: MeasurementReadiness
}

/** Families the browser really has, as InstalledFont entries the policy can read. */
export async function browserFontReport(families: string[]): Promise<BrowserFontReport> {
  const wanted = [...new Set([...families, 'TH SarabunPSK'])].filter((f) => f.trim() !== '')
  const availability = await detectBrowserFonts(wanted)
  return {
    fonts: availability
      .filter((a) => a.available)
      .map((a) => ({
        family: a.family,
        // the browser cannot report faces separately; it is treated as complete
        // only for measurement, and the version/licence stay unknown on purpose
        styles: ['regular', 'bold', 'italic', 'bold-italic'],
        version: 'ไม่ทราบ (เบราว์เซอร์)',
        license: 'unknown',
      })),
    readiness: measurementReadiness(availability),
  }
}

/** Convenience for callers that only need the list. */
export async function installedFonts(families: string[] = []): Promise<InstalledFont[]> {
  return (await browserFontReport(families)).fonts
}
