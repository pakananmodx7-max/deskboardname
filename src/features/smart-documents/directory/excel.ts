import { read, utils } from 'xlsx'

import { autoMap, HEADER_SCAN_ROWS, TEMPLATE_EXAMPLE, TEMPLATE_HEADER } from './staff-import'
import { STAFF_TYPES, WORK_STATUSES, ACADEMIC_STANDINGS } from './types'

/**
 * Excel read/write for the staff import. Reading uses only the parts of `xlsx`
 * the student import already ships in the main bundle (read + sheet_to_json),
 * so nothing is added to it; the template is written with JSZip.
 * Only values are read — no formulas or macros are executed.
 */

/**
 * Rows of the sheet to import: the first sheet whose top rows hold a staff
 * header (so a cover sheet or the template's "ค่าที่ใช้ได้" sheet is passed
 * over), else the first sheet. Blank rows are kept so row numbers shown to the
 * user are the spreadsheet's own.
 */
export async function readSheetRows(file: File): Promise<{ sheet: string; rows: unknown[][] }> {
  const book = read(await file.arrayBuffer(), { type: 'array', cellFormula: false, cellHTML: false })
  if (!book.SheetNames.length) throw new Error('ไม่พบแผ่นงานในไฟล์')
  const load = (name: string) => utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: false, defval: '', blankrows: true })
  let sheet = book.SheetNames[0]
  let rows = load(sheet)
  if (autoMap(rows).headerIndex < 0) {
    for (const name of book.SheetNames.slice(1)) {
      const other = load(name)
      if (autoMap(other).headerIndex >= 0) {
        sheet = name
        rows = other
        break
      }
    }
  }
  const filled = rows.filter((r) => r.some((c) => String(c ?? '').trim() !== '')).length
  if (filled < 2) throw new Error('ไฟล์ไม่มีข้อมูล (ต้องมีแถวหัวตารางและข้อมูลอย่างน้อย 1 แถว)')
  if (filled > 2000 + HEADER_SCAN_ROWS) throw new Error('นำเข้าได้ครั้งละไม่เกิน 2,000 แถว')
  return { sheet, rows }
}

/** Column letters: 0 → A, 25 → Z, 26 → AA. */
function columnName(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function sheetXml(rows: string[][], widths: number[] = []): string {
  const cols = widths.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
  const body = rows
    .map((row, r) =>
      `<row r="${r + 1}">${row
        .map((v, c) => (v === '' ? '' : `<c r="${columnName(c)}${r + 1}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`))
        .join('')}</row>`,
    )
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${body}</sheetData></worksheet>`
}

/**
 * Blank import template (.xlsx) built directly as Office Open XML with JSZip,
 * so the xlsx *writer* never enters the bundle. Sheet 1: header + example row;
 * sheet 2: the allowed values.
 */
export async function buildTemplateWorkbook(options: { learningAreas: string[]; units: string[] }): Promise<Blob> {
  const { default: JSZip } = await import('jszip')
  const max = Math.max(STAFF_TYPES.length, WORK_STATUSES.length, options.learningAreas.length, options.units.length, ACADEMIC_STANDINGS.length)
  const help: string[][] = [['ประเภทบุคลากร', 'สถานะการปฏิบัติงาน', 'วิทยฐานะ', 'กลุ่มสาระการเรียนรู้', 'ฝ่ายงาน']]
  for (let i = 0; i < max; i++) {
    help.push([STAFF_TYPES[i]?.label ?? '', WORK_STATUSES[i]?.label ?? '', ACADEMIC_STANDINGS[i] ?? '', options.learningAreas[i] ?? '', options.units[i] ?? ''])
  }
  help.push([], ['คำแนะนำ: ชื่อซ้ำหรือเลขประจำตัวซ้ำกับคนที่มีอยู่ = อัปเดตข้อมูลคนเดิม · ฝ่ายงานหลายฝ่ายคั่นด้วยเครื่องหมายจุลภาค (,) · คศ. ใส่ 1–5'])

  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  )
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      `<sheet name="${xml('บุคลากร')}" sheetId="1" r:id="rId1"/><sheet name="${xml('ค่าที่ใช้ได้')}" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>',
  )
  zip.file('xl/worksheets/sheet1.xml', sheetXml([TEMPLATE_HEADER, TEMPLATE_EXAMPLE], TEMPLATE_HEADER.map((h) => Math.max(14, h.length + 6))))
  zip.file('xl/worksheets/sheet2.xml', sheetXml(help, [34, 20, 18, 30, 26]))
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
