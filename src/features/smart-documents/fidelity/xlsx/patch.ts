import { openPackage, readPart, savePackage, writePart, type OoxmlPackage } from '../package.ts'
import {
  childElements, decodeXml, descendants, firstChild, fragment, getAttr, insertBefore, parseXml, removeAttr, removeNode, serializeXml, setAttr, setText,
  textOf, type XmlDocument, type XmlElement,
} from '../xml/lossless.ts'

/**
 * XLSX patch engine: writes values into cells of the original workbook by
 * editing the sheet XML directly. Styles, number formats, fills, borders,
 * merged cells, column widths, row heights, print areas, page setup and
 * formulas are not rewritten — the parts that hold them are not touched
 * (styles.xml, sharedStrings.xml, theme) or only the target cell changes.
 */

export type CellValue = string | number | boolean | null

export interface CellEdit {
  /** sheet name (default: first sheet); ignored when `name` is given */
  sheet?: string
  /** A1 address */
  cell?: string
  /** workbook defined name that refers to one cell */
  name?: string
  value: CellValue
  /** overwrite a formula cell (default: refuse — formulas are part of the template) */
  allowFormulaOverwrite?: boolean
}

export interface XlsxPatchReport {
  changes: { sheet: string; cell: string; before: string; after: string }[]
  formulasKept: number
  partsChanged: string[]
}

export interface SheetRef { name: string; path: string }

const COL_RE = /^\$?([A-Z]{1,3})\$?(\d+)$/

export function colIndex(letters: string): number {
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n
}

export function parseAddress(address: string): { col: number; row: number; ref: string } {
  const m = COL_RE.exec(address.trim().toUpperCase())
  if (!m) throw new Error(`ที่อยู่เซลล์ไม่ถูกต้อง: ${address}`)
  return { col: colIndex(m[1]), row: Number(m[2]), ref: `${m[1]}${m[2]}` }
}

export function workbookSheets(pkg: OoxmlPackage): SheetRef[] {
  const wb = readPart(pkg, 'xl/workbook.xml')
  const rels = readPart(pkg, 'xl/_rels/workbook.xml.rels')
  const targets = new Map<string, string>()
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\sId="([^"]+)"/.exec(m[0])?.[1]
    const target = /\sTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`)
  }
  const out: SheetRef[] = []
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = decodeXml(/\sname="([^"]*)"/.exec(m[0])?.[1] ?? '')
    const rid = /\sr:id="([^"]+)"/.exec(m[0])?.[1] ?? ''
    const path = targets.get(rid)
    if (path) out.push({ name, path })
  }
  return out
}

export function definedNames(pkg: OoxmlPackage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of readPart(pkg, 'xl/workbook.xml').matchAll(/<definedName\b([^>]*)>([^<]*)<\/definedName>/g)) {
    const name = /\sname="([^"]+)"/.exec(m[1])?.[1]
    if (name) out[name] = decodeXml(m[2])
  }
  return out
}

function resolveTarget(pkg: OoxmlPackage, sheets: SheetRef[], edit: CellEdit): { sheet: SheetRef; ref: string } {
  if (edit.name) {
    const target = definedNames(pkg)[edit.name]
    const m = target && /^'?([^'!]+)'?!(\$?[A-Z]{1,3}\$?\d+)$/.exec(target)
    if (!m) throw new Error(`ไม่พบชื่อช่วง "${edit.name}" หรือชื่อนี้ไม่ได้ชี้ไปที่เซลล์เดียว`)
    const sheet = sheets.find((s) => s.name === m[1])
    if (!sheet) throw new Error(`ชื่อช่วง "${edit.name}" ชี้ไปที่แผ่นงานที่ไม่มีอยู่`)
    return { sheet, ref: parseAddress(m[2]).ref }
  }
  const sheet = edit.sheet ? sheets.find((s) => s.name === edit.sheet) : sheets[0]
  if (!sheet) throw new Error(`ไม่พบแผ่นงาน "${edit.sheet ?? ''}"`)
  if (!edit.cell) throw new Error('ต้องระบุเซลล์ (cell) หรือชื่อช่วง (name)')
  return { sheet, ref: parseAddress(edit.cell).ref }
}

function sharedStrings(pkg: OoxmlPackage): string[] {
  if (!pkg.parts.has('xl/sharedStrings.xml')) return []
  const doc = parseXml(readPart(pkg, 'xl/sharedStrings.xml'))
  return [...descendants(doc.root, 'si')].map((si) => [...descendants(si, 't')].map(textOf).join(''))
}

export function cellText(c: XmlElement, shared: string[]): string {
  const t = getAttr(c, 't')
  if (t === 'inlineStr') return [...descendants(c, 't')].map(textOf).join('')
  const v = firstChild(c, 'v')
  if (!v) return ''
  const raw = textOf(v)
  return t === 's' ? (shared[Number(raw)] ?? '') : raw
}

function findOrCreateCell(doc: XmlDocument, ref: string): XmlElement {
  const { col, row } = parseAddress(ref)
  const data = [...descendants(doc.root, 'sheetData')][0]
  if (!data) throw new Error('แผ่นงานไม่มี sheetData')
  if (data.selfClosing) {
    data.selfClosing = false
    data.open = data.open.replace(/\s*\/>$/, '>')
    data.close = '</sheetData>'
  }
  let rowEl = childElements(data, 'row').find((r) => Number(getAttr(r, 'r')) === row)
  if (!rowEl) {
    rowEl = fragment(`<row r="${row}"></row>`)
    const next = childElements(data, 'row').find((r) => Number(getAttr(r, 'r')) > row)
    insertBefore(data, rowEl, next ?? null)
  } else if (rowEl.selfClosing) {
    rowEl.selfClosing = false
    rowEl.open = rowEl.open.replace(/\s*\/>$/, '>')
    rowEl.close = '</row>'
  }
  const cells = childElements(rowEl, 'c')
  let cell = cells.find((c) => getAttr(c, 'r') === ref)
  if (!cell) {
    cell = fragment(`<c r="${ref}"/>`)
    const next = cells.find((c) => parseAddress(getAttr(c, 'r') ?? 'A1').col > col)
    insertBefore(rowEl, cell, next ?? null)
  }
  return cell
}

function writeCell(cell: XmlElement, value: CellValue): void {
  for (const child of childElements(cell)) if (child.name === 'v' || child.name === 'is' || child.name === 'f') removeNode(child)
  removeAttr(cell, 't')
  if (cell.selfClosing) {
    if (value === null || value === '') return
    cell.selfClosing = false
    cell.open = cell.open.replace(/\s*\/>$/, '>')
    cell.close = '</c>'
  }
  if (value === null || value === '') return
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('ค่าตัวเลขไม่ถูกต้อง')
    const v = fragment('<v></v>')
    setText(v, String(value))
    insertBefore(cell, v, null)
  } else if (typeof value === 'boolean') {
    setAttr(cell, 't', 'b')
    insertBefore(cell, fragment(`<v>${value ? 1 : 0}</v>`), null)
  } else {
    // inline string: the shared-strings table stays byte-identical
    setAttr(cell, 't', 'inlineStr')
    const is = fragment('<is><t xml:space="preserve"></t></is>')
    setText(childElements(is, 't')[0], value)
    insertBefore(cell, is, null)
  }
}

/** Excel recalculates every formula when the file is opened (cached results may be stale after edits). */
function requestFullRecalc(pkg: OoxmlPackage): void {
  let wb = readPart(pkg, 'xl/workbook.xml')
  if (/<calcPr\b[^>]*fullCalcOnLoad="1"/.test(wb)) return
  if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"')
  else {
    const after = ['</definedNames>', '</externalReferences>', '</functionGroups>', '</sheets>'].find((t) => wb.includes(t))
    if (!after) return
    wb = wb.replace(after, `${after}<calcPr fullCalcOnLoad="1"/>`)
  }
  writePart(pkg, 'xl/workbook.xml', wb)
}

export async function patchXlsx(original: Uint8Array, edits: CellEdit[], options: { keepFormulaCache?: boolean } = {}): Promise<{ bytes: Uint8Array; report: XlsxPatchReport }> {
  const pkg = await openPackage(original)
  if (!pkg.parts.has('xl/workbook.xml')) throw new Error('ไม่ใช่ไฟล์ Excel (.xlsx)')
  const sheets = workbookSheets(pkg)
  const shared = sharedStrings(pkg)
  const docs = new Map<string, XmlDocument>()
  const report: XlsxPatchReport = { changes: [], formulasKept: 0, partsChanged: [] }
  for (const edit of edits) {
    const { sheet, ref } = resolveTarget(pkg, sheets, edit)
    let doc = docs.get(sheet.path)
    if (!doc) docs.set(sheet.path, (doc = parseXml(readPart(pkg, sheet.path))))
    const cell = findOrCreateCell(doc, ref)
    if (firstChild(cell, 'f') && !edit.allowFormulaOverwrite) {
      throw new Error(`เซลล์ ${sheet.name}!${ref} เป็นสูตร — ไม่เขียนทับสูตรของแม่แบบ`)
    }
    const before = cellText(cell, shared)
    writeCell(cell, edit.value)
    const after = edit.value === null ? '' : String(edit.value)
    if (before !== after) report.changes.push({ sheet: sheet.name, cell: ref, before, after })
  }
  if (docs.size > 0) {
    // cached formula results would be stale: drop them (formulas themselves stay) and ask for a recalculation
    for (const sheet of sheets) {
      let doc = docs.get(sheet.path)
      const source = readPart(pkg, sheet.path)
      if (!doc) doc = parseXml(source)
      for (const c of descendants(doc.root, 'c')) {
        if (!firstChild(c, 'f')) continue
        report.formulasKept++
        if (options.keepFormulaCache) continue
        const v = firstChild(c, 'v')
        if (v) removeNode(v)
        if (getAttr(c, 't') === 'str' || getAttr(c, 't') === 'e') removeAttr(c, 't')
      }
      const out = serializeXml(doc)
      if (out !== source) {
        writePart(pkg, sheet.path, out)
        report.partsChanged.push(sheet.path)
      }
    }
    requestFullRecalc(pkg)
    report.partsChanged.push('xl/workbook.xml')
    // a calculation chain lists formula cells in order; it stays valid because no formula was added or removed
  }
  return { bytes: await savePackage(pkg), report }
}
