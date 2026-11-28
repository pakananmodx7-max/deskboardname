import { openPackage, readPart, savePackage, writePart } from '../package.ts'
import { descendants, getAttr, parseXml, removeAttr, serializeXml, setAttr } from '../xml/lossless.ts'
import { mainDocumentParts } from './paragraph.ts'

/**
 * Import Options (ADR-0015): a source document may differ from the school
 * standard (another font, Letter paper). Nothing is converted on its own —
 * the differences are REPORTED and the user picks one of:
 *   1. keep the original format entirely
 *   2. adopt the school standard
 *   3. adopt only parts of it (font and/or paper size)
 */

export interface SchoolDocumentStandard {
  font: string
  /** body size in points */
  fontSizePt: number
  paper: 'A4'
}

export const SAKNGAM_STANDARD: SchoolDocumentStandard = { font: 'TH SarabunPSK', fontSizePt: 16, paper: 'A4' }

const PAPER = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160], F4: [12240, 18720] } as const

export function paperName(w: number, h: number): string {
  const [a, b] = w <= h ? [w, h] : [h, w]
  for (const [name, [pw, ph]] of Object.entries(PAPER)) if (Math.abs(a - pw) <= 20 && Math.abs(b - ph) <= 20) return name
  return `${(a / 1440).toFixed(2)}×${(b / 1440).toFixed(2)} in`
}

export interface FormatDeviations {
  /** font name → number of formatting records that name it (runs, styles, defaults) */
  fonts: Record<string, number>
  nonStandardFonts: string[]
  /** uses theme fonts (resolved by Word from the theme, e.g. Aptos/Calibri) */
  themeFontReferences: number
  paper: string[]
  nonStandardPaper: boolean
  /** size in pt → number of runs that set it */
  sizes: Record<string, number>
  bodySizePt: number | null
  matchesStandard: boolean
  /** plain-language notes for the import screen */
  notes: string[]
}

const FONT_ATTRS = ['w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia']
const THEME_ATTRS = ['w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme', 'w:eastAsiaTheme']
const fontParts = (order: string[]) => [...mainDocumentParts(order), ...['word/styles.xml', 'word/numbering.xml'].filter((p) => order.includes(p))]

export async function detectFormatDeviations(bytes: Uint8Array, standard: SchoolDocumentStandard = SAKNGAM_STANDARD): Promise<FormatDeviations> {
  const pkg = await openPackage(bytes)
  const fonts: Record<string, number> = {}
  const sizes: Record<string, number> = {}
  const paper = new Set<string>()
  let themeFontReferences = 0
  for (const part of fontParts(pkg.order)) {
    const doc = parseXml(readPart(pkg, part))
    const text = mainDocumentParts([part]).length > 0
    for (const el of descendants(doc.root)) {
      if (el.name === 'w:rFonts') {
        // styles.xml describes every built-in style; only fonts actually written in the text parts
        // and in the document defaults say what the document looks like
        if (!text && el.parent?.parent?.name !== 'w:rPrDefault') continue
        const names = new Set(FONT_ATTRS.map((a) => getAttr(el, a)).filter((v): v is string => !!v))
        for (const n of names) fonts[n] = (fonts[n] ?? 0) + 1
        if (THEME_ATTRS.some((a) => getAttr(el, a))) themeFontReferences++
      } else if (el.name === 'w:sz' && text) {
        const pt = String(Number(getAttr(el, 'w:val') ?? 0) / 2)
        sizes[pt] = (sizes[pt] ?? 0) + 1
      } else if (el.name === 'w:pgSz') {
        paper.add(paperName(Number(getAttr(el, 'w:w')), Number(getAttr(el, 'w:h'))))
      }
    }
  }
  const nonStandardFonts = Object.keys(fonts).filter((f) => f !== standard.font).sort()
  const body = Object.entries(sizes).sort((a, b) => b[1] - a[1])[0]
  const bodySizePt = body ? Number(body[0]) : null
  const nonStandardPaper = [...paper].some((p) => p !== standard.paper)
  const notes: string[] = []
  if (nonStandardFonts.length) notes.push(`ใช้ฟอนต์อื่นนอกจาก ${standard.font}: ${nonStandardFonts.join(', ')}`)
  if (nonStandardPaper) notes.push(`ขนาดกระดาษเป็น ${[...paper].join(', ')} (มาตรฐานโรงเรียนคือ ${standard.paper})`)
  if (bodySizePt !== null && bodySizePt !== standard.fontSizePt) notes.push(`ขนาดตัวอักษรส่วนใหญ่คือ ${bodySizePt} pt (มาตรฐานคือ ${standard.fontSizePt} pt)`)
  if (themeFontReferences) notes.push(`มีข้อความ ${themeFontReferences} จุดที่ใช้ฟอนต์ของธีม (Word เลือกฟอนต์ให้เอง)`)
  return { fonts, nonStandardFonts, themeFontReferences, paper: [...paper], nonStandardPaper, sizes, bodySizePt, matchesStandard: notes.length === 0, notes }
}

export interface ImportOptions {
  /** replace these fonts (default: every non-standard font) with the standard font; sizes are kept */
  font?: boolean | { only: string[] }
  /** set every section to the standard paper, keeping orientation and margins */
  paper?: boolean
}

export interface ImportOptionsReport { fontRecordsChanged: number; fontsReplaced: string[]; sectionsResized: number; partsChanged: string[] }

/** Applies ONLY what the user chose. With no option set the bytes are returned unchanged. */
export async function applyImportOptions(bytes: Uint8Array, options: ImportOptions, standard: SchoolDocumentStandard = SAKNGAM_STANDARD): Promise<{ bytes: Uint8Array; report: ImportOptionsReport }> {
  const report: ImportOptionsReport = { fontRecordsChanged: 0, fontsReplaced: [], sectionsResized: 0, partsChanged: [] }
  if (!options.font && !options.paper) return { bytes, report }
  const pkg = await openPackage(bytes)
  const only = typeof options.font === 'object' ? new Set(options.font.only) : null
  const replaced = new Set<string>()
  for (const part of fontParts(pkg.order)) {
    const source = readPart(pkg, part)
    const doc = parseXml(source)
    for (const el of descendants(doc.root)) {
      if (options.font && el.name === 'w:rFonts') {
        let changed = false
        for (const attr of FONT_ATTRS) {
          const value = getAttr(el, attr)
          if (value && value !== standard.font && (!only || only.has(value))) {
            setAttr(el, attr, standard.font)
            replaced.add(value)
            changed = true
          }
        }
        // a theme reference would override the explicit name: when everything is standardised, drop it
        if (!only && THEME_ATTRS.some((a) => getAttr(el, a))) {
          for (const a of THEME_ATTRS) removeAttr(el, a)
          for (const a of ['w:ascii', 'w:hAnsi', 'w:cs']) setAttr(el, a, standard.font)
          changed = true
        }
        if (changed) report.fontRecordsChanged++
      }
      if (options.paper && el.name === 'w:pgSz') {
        const w = Number(getAttr(el, 'w:w'))
        const h = Number(getAttr(el, 'w:h'))
        const [pw, ph] = PAPER[standard.paper]
        const landscape = w > h
        if (paperName(w, h) !== standard.paper) {
          setAttr(el, 'w:w', String(landscape ? ph : pw))
          setAttr(el, 'w:h', String(landscape ? pw : ph))
          report.sectionsResized++
        }
      }
    }
    const out = serializeXml(doc)
    if (out !== source) {
      writePart(pkg, part, out)
      report.partsChanged.push(part)
    }
  }
  report.fontsReplaced = [...replaced].sort()
  return { bytes: await savePackage(pkg), report }
}
