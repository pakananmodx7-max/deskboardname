import { SAKNGAM_STANDARD, type SchoolDocumentStandard } from '../docx/standardize.ts'

/**
 * Font Policy (ADR-0018). The system renders with a font only when that
 * exact font is installed in the rendering environment and may be used
 * there. A font that is missing is never replaced silently and never
 * fetched: the user is told and chooses.
 */

export type FontStyle = 'regular' | 'bold' | 'italic' | 'bold-italic'

export interface InstalledFont {
  family: string
  styles: FontStyle[]
  version: string
  /** sha256 per style, recorded in the provenance file of the environment */
  sha256?: Partial<Record<FontStyle, string>>
  /** licence the environment holds for it */
  license: 'dip-sipa-free' | 'ofl' | 'owner-licensed' | 'unknown'
}

/** fonts that ship with commercial products: the project must not download or redistribute them */
export const PROPRIETARY_FONTS = [
  'Times New Roman', 'Angsana New', 'AngsanaUPC', 'Cordia New', 'CordiaUPC', 'Browallia New', 'BrowalliaUPC', 'Calibri', 'Calibri Light', 'Cambria',
  'Arial', 'Tahoma', 'Aptos', 'Aptos Display', 'Segoe UI', 'Segoe UI Symbol', 'Courier New', 'Wingdings', 'Wingdings 2', 'Symbol', 'Leelawadee', 'Leelawadee UI',
]

export type FontChoice =
  /** leave the document as it is and hand out the DOCX: the user's Microsoft Word, which has the font, renders it */
  | 'keep_original_export_docx'
  /** Import Option: replace this font with the school standard (a confirmed, visible change) */
  | 'replace_with_school_standard'
  /** the owner installs a properly licensed copy in the rendering environment */
  | 'owner_installs_licensed_font'

export interface FontRequirement {
  family: string
  status: 'available' | 'incomplete' | 'missing'
  missingStyles: FontStyle[]
  proprietary: boolean
  message: string
  choices: FontChoice[]
}

export interface FontPolicyResult {
  requirements: FontRequirement[]
  /** true only when every font the document names is installed completely — otherwise a PDF from the service is NOT a verified rendering */
  canRenderFaithfully: boolean
  /** DOCX export is always possible: nothing is rendered by the system */
  canExportDocx: true
  warnings: string[]
}

const ALL: FontStyle[] = ['regular', 'bold', 'italic', 'bold-italic']
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase()

export function evaluateFontPolicy(requiredFamilies: string[], installed: InstalledFont[], standard: SchoolDocumentStandard = SAKNGAM_STANDARD): FontPolicyResult {
  const byName = new Map(installed.map((f) => [norm(f.family), f]))
  const requirements: FontRequirement[] = [...new Set(requiredFamilies)].sort().map((family) => {
    const have = byName.get(norm(family))
    const proprietary = PROPRIETARY_FONTS.some((p) => norm(p) === norm(family))
    if (have) {
      const missingStyles = ALL.filter((s) => !have.styles.includes(s))
      return missingStyles.length === 0
        ? { family, status: 'available' as const, missingStyles, proprietary, message: `${family} พร้อมใช้ (รุ่น ${have.version})`, choices: [] }
        : { family, status: 'incomplete' as const, missingStyles, proprietary, message: `${family} มีไม่ครบ: ขาด ${missingStyles.join(', ')} — ตัวหนา/ตัวเอียงอาจถูกสร้างเทียม`, choices: ['keep_original_export_docx', 'owner_installs_licensed_font'] as FontChoice[] }
    }
    const isStandard = norm(family) === norm(standard.font)
    return {
      family, status: 'missing' as const, missingStyles: ALL, proprietary,
      message: proprietary
        ? `ไม่มีฟอนต์ ${family} ในระบบแปลงไฟล์ (เป็นฟอนต์ลิขสิทธิ์ของผู้ผลิตซอฟต์แวร์ — ระบบไม่ดาวน์โหลดหรือแจกจ่าย)`
        : `ไม่มีฟอนต์ ${family} ในระบบแปลงไฟล์`,
      choices: isStandard ? ['owner_installs_licensed_font', 'keep_original_export_docx'] : ['keep_original_export_docx', 'replace_with_school_standard', 'owner_installs_licensed_font'],
    }
  })
  const blocking = requirements.filter((r) => r.status !== 'available')
  return {
    requirements,
    canRenderFaithfully: blocking.length === 0,
    canExportDocx: true,
    warnings: blocking.length ? [`PDF ที่ระบบสร้างจะใช้ฟอนต์อื่นแทน ${blocking.map((b) => b.family).join(', ')} — ไม่ถือเป็นผลที่รับรอง; เลือก: คงต้นฉบับแล้วส่งออก Word ให้ Microsoft Word ของท่านเป็นผู้แสดงผล หรือเปลี่ยนเป็น ${standard.font}`] : [],
  }
}

/** fonts found in a rendered PDF that the document did not ask for = a substitution happened */
export function detectFontFallback(documentFonts: string[], pdfFonts: string[]): string[] {
  const named = documentFonts.map(norm)
  return [...new Set(pdfFonts.map((f) => f.replace(/^[A-Z]{6}\+/, '')))].filter((f) => {
    const base = norm(f.replace(/[-,](Bold|Italic|BoldItalic|Regular|Oblique).*$/i, ''))
    return !named.some((n) => base === n || base.startsWith(n) || n.startsWith(base))
  })
}
