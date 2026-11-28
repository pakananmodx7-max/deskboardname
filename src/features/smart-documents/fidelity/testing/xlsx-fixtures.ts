import JSZip from 'jszip'

/**
 * Synthetic XLSX fixture (invented pupils): a score sheet with a merged
 * title, styled header (fill, bold, borders), number formats, custom column
 * widths and row heights, formulas (per-row total, column average, a
 * percentage), a defined name, a print area, print titles and page setup.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const MOCK_PUPILS: [string, number, number][] = [
  ['เด็กชายสมมติ ตัวอย่างดี', 18, 25],
  ['เด็กหญิงจำลอง ทดสอบกิจ', 15, 28],
  ['เด็กชายทดลอง นามสมมติ', 12, 20],
]

export async function buildScoreXlsx(pupils = MOCK_PUPILS): Promise<Uint8Array> {
  const strings: string[] = []
  const s = (text: string) => {
    let i = strings.indexOf(text)
    if (i < 0) i = strings.push(text) - 1
    return i
  }
  const str = (ref: string, text: string, style: number) => `<c r="${ref}" s="${style}" t="s"><v>${s(text)}</v></c>`
  const num = (ref: string, n: number, style: number) => `<c r="${ref}" s="${style}"><v>${n}</v></c>`
  const fx = (ref: string, formula: string, cached: number, style: number) => `<c r="${ref}" s="${style}"><f>${formula}</f><v>${cached}</v></c>`
  const first = 4
  const last = first + pupils.length - 1
  const rows: string[] = [
    `<row r="1" spans="1:6" ht="30" customHeight="1">${str('A1', 'แบบบันทึกคะแนน วิชาคณิตศาสตร์พื้นฐาน', 1)}<c r="B1" s="1"/><c r="C1" s="1"/><c r="D1" s="1"/><c r="E1" s="1"/><c r="F1" s="1"/></row>`,
    `<row r="2" spans="1:6">${str('A2', 'ปีการศึกษา', 0)}${num('B2', 2568, 0)}${str('D2', 'ภาคเรียนที่', 0)}${num('E2', 1, 0)}</row>`,
    `<row r="3" spans="1:6" ht="24" customHeight="1">${['ที่', 'ชื่อ-สกุล', 'ระหว่างภาค (20)', 'ปลายภาค (30)', 'รวม (50)', 'ร้อยละ'].map((h, i) => str(`${'ABCDEF'[i]}3`, h, 2)).join('')}</row>`,
  ]
  pupils.forEach(([name, mid, fin], i) => {
    const r = first + i
    rows.push(`<row r="${r}" spans="1:6">${num(`A${r}`, i + 1, 3)}${str(`B${r}`, name, 4)}${num(`C${r}`, mid, 3)}${num(`D${r}`, fin, 3)}${fx(`E${r}`, `C${r}+D${r}`, mid + fin, 5)}${fx(`F${r}`, `E${r}/50`, (mid + fin) / 50, 6)}</row>`)
  })
  const avg = (c: number) => pupils.reduce((t, p) => t + (p[c] as number), 0) / pupils.length
  rows.push(`<row r="${last + 1}" spans="1:6">${str(`A${last + 1}`, 'เฉลี่ย', 2)}<c r="B${last + 1}" s="2"/>${fx(`C${last + 1}`, `AVERAGE(C${first}:C${last})`, avg(1), 7)}${fx(`D${last + 1}`, `AVERAGE(D${first}:D${last})`, avg(2), 7)}${fx(`E${last + 1}`, `AVERAGE(E${first}:E${last})`, avg(1) + avg(2), 7)}<c r="F${last + 1}" s="2"/></row>`)

  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:F${last + 1}"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="21"/><cols><col min="1" max="1" width="6" customWidth="1"/><col min="2" max="2" width="34" customWidth="1"/><col min="3" max="5" width="16" customWidth="1"/><col min="6" max="6" width="11" customWidth="1"/></cols><sheetData>${rows.join('')}</sheetData><mergeCells count="2"><mergeCell ref="A1:F1"/><mergeCell ref="A${last + 1}:B${last + 1}"/></mergeCells><printOptions horizontalCentered="1"/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>`
  const border = '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>'
  const font = (b: boolean, sz: number) => `<font>${b ? '<b/>' : ''}<sz val="${sz}"/><name val="TH SarabunPSK"/></font>`
  const xf = (o: { num?: number; font: number; fill: number; border: number; center?: boolean }) =>
    `<xf numFmtId="${o.num ?? 0}" fontId="${o.font}" fillId="${o.fill}" borderId="${o.border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1"${o.num ? ' applyNumberFormat="1"' : ''}${o.center ? ' applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' : '/>'}`
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="3">${font(false, 16)}${font(true, 20)}${font(true, 16)}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F1"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>${border}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${[
    xf({ font: 0, fill: 0, border: 0 }),
    xf({ font: 1, fill: 0, border: 0, center: true }),
    xf({ font: 2, fill: 2, border: 1, center: true }),
    xf({ font: 0, fill: 0, border: 1, center: true }),
    xf({ font: 0, fill: 0, border: 1 }),
    xf({ font: 2, fill: 3, border: 1, center: true }),
    xf({ num: 164, font: 0, fill: 3, border: 1, center: true }),
    xf({ num: 2, font: 2, fill: 2, border: 1, center: true }),
  ].join('')}</cellXfs></styleSheet>`

  const zip = new JSZip()
  const date = new Date(Date.UTC(2000, 0, 1))
  const add = (path: string, data: string) => zip.file(path, data, { date })
  add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  add('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="คะแนน" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'คะแนน'!$A$1:$F$${last + 1}</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">'คะแนน'!$3:$3</definedName><definedName name="academic_year">'คะแนน'!$B$2</definedName></definedNames><calcPr calcId="191029"/></workbook>`)
  add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
  add('xl/worksheets/sheet1.xml', sheet)
  add('xl/styles.xml', styles)
  add('xl/sharedStrings.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.map((t) => `<si><t>${esc(t)}</t></si>`).join('')}</sst>`)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
