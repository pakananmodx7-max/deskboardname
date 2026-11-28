import { read, utils } from 'xlsx'
import { describe, expect, it } from 'vitest'

import { openPackage, readPart } from './package.ts'
import { buildScoreXlsx } from './testing/xlsx-fixtures.ts'
import { compareXlsx, inspectXlsx } from './xlsx/inspect.ts'
import { patchXlsx } from './xlsx/patch.ts'

/** T8 — edit an Excel form while keeping formulas and formatting (synthetic fixture). */
describe('XLSX patch engine', () => {
  it('changes only the target cells; styles, merges, widths, heights, print setup and formulas stay', async () => {
    const original = await buildScoreXlsx()
    const { bytes, report } = await patchXlsx(original, [
      { name: 'academic_year', value: 2569 },
      { cell: 'E2', value: 2 },
      { cell: 'B4', value: 'เด็กหญิงเปลี่ยนชื่อ ทดสอบระบบ' },
      { cell: 'C4', value: 20 },
      { sheet: 'คะแนน', cell: 'D5', value: 30 },
    ])
    const cmp = await compareXlsx(original, bytes)
    expect(cmp.preserved).toBe(true)
    expect(cmp.styleChanges).toEqual([])
    expect(cmp.formulaChanges).toEqual([])
    expect(cmp.structureChanges).toEqual([])
    expect(cmp.valueChanges.map((c) => `${c.cell}:${c.before}→${c.after}`).sort()).toEqual(
      ['B2:2568→2569', 'B4:เด็กชายสมมติ ตัวอย่างดี→เด็กหญิงเปลี่ยนชื่อ ทดสอบระบบ', 'C4:18→20', 'D5:28→30', 'E2:1→2'].sort(),
    )
    expect(cmp.untouchedParts).toEqual(expect.arrayContaining(['xl/styles.xml', 'xl/sharedStrings.xml', '[Content_Types].xml']))
    expect(cmp.changedParts.sort()).toEqual(['xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    expect(report.formulasKept).toBe(9)
    const after = await inspectXlsx(bytes)
    expect(after.sheets[0].cells.E4.formula).toBe('C4+D4')
    expect(after.sheets[0].cells.C7.formula).toBe('AVERAGE(C4:C6)')
    expect(after.sheets[0].merges).toEqual(['A1:F1', 'A7:B7'])
    expect(after.definedNames['_xlnm.Print_Area']).toBe("'คะแนน'!$A$1:$F$7")
    expect(after.sheets[0].pageSetup).toContain('orientation="landscape"')
  })

  it('stale cached results are dropped and a full recalculation is requested', async () => {
    const { bytes } = await patchXlsx(await buildScoreXlsx(), [{ cell: 'C4', value: 20 }])
    const pkg = await openPackage(bytes)
    expect(readPart(pkg, 'xl/workbook.xml')).toContain('fullCalcOnLoad="1"')
    expect(readPart(pkg, 'xl/worksheets/sheet1.xml')).toContain('<c r="E4" s="5"><f>C4+D4</f></c>')
  })

  it('refuses to overwrite a formula unless told to', async () => {
    const original = await buildScoreXlsx()
    await expect(patchXlsx(original, [{ cell: 'E4', value: 99 }])).rejects.toThrow(/เป็นสูตร/)
    const { bytes } = await patchXlsx(original, [{ cell: 'E4', value: 99, allowFormulaOverwrite: true }])
    expect((await inspectXlsx(bytes)).sheets[0].cells.E4).toMatchObject({ value: '99', formula: null, style: '5' })
  })

  it('writes into empty cells and new rows in the right order; clears a cell but keeps its style', async () => {
    const original = await buildScoreXlsx()
    const { bytes } = await patchXlsx(original, [{ cell: 'C2', value: 'หมายเหตุ' }, { cell: 'B9', value: 'ผู้บันทึก' }, { cell: 'B5', value: null }])
    const sheet = (await inspectXlsx(bytes)).sheets[0]
    expect(sheet.cells.C2.value).toBe('หมายเหตุ')
    expect(sheet.cells.B9.value).toBe('ผู้บันทึก')
    expect(sheet.cells.B5).toMatchObject({ value: '', style: '4' })
    const xml = readPart(await openPackage(bytes), 'xl/worksheets/sheet1.xml')
    expect(xml.indexOf('r="B2"')).toBeLessThan(xml.indexOf('r="C2"'))
    expect(xml.indexOf('r="C2"')).toBeLessThan(xml.indexOf('r="D2"'))
  })

  it('an independent reader (SheetJS) opens the result and sees the new values and the formulas', async () => {
    const { bytes } = await patchXlsx(await buildScoreXlsx(), [{ cell: 'B4', value: 'เด็กชายอ่านกลับ ได้ถูกต้อง' }, { cell: 'C4', value: 19 }])
    // formula cells carry no cached result after a patch (never a stale number); a reader that
    // does not calculate sees them as empty stubs
    const book = read(bytes, { type: 'array', cellFormula: true, sheetStubs: true })
    const ws = book.Sheets[book.SheetNames[0]]
    expect(book.SheetNames).toEqual(['คะแนน'])
    expect(ws.B4.v).toBe('เด็กชายอ่านกลับ ได้ถูกต้อง')
    expect(ws.C4.v).toBe(19)
    expect(ws.E4.f).toBe('C4+D4')
    expect(utils.sheet_to_json(ws, { header: 1 }).length).toBe(7)
  })

  it('unknown sheet, name or address → clear error', async () => {
    const original = await buildScoreXlsx()
    await expect(patchXlsx(original, [{ sheet: 'ไม่มี', cell: 'A1', value: 1 }])).rejects.toThrow(/ไม่พบแผ่นงาน/)
    await expect(patchXlsx(original, [{ name: 'nope', value: 1 }])).rejects.toThrow(/ไม่พบชื่อช่วง/)
    await expect(patchXlsx(original, [{ cell: '1A', value: 1 }])).rejects.toThrow(/ที่อยู่เซลล์/)
  })
})
