import { openPackage, readPart, sameBytes } from '../package.ts'
import { childElements, descendants, firstChild, getAttr, parseXml, textOf } from '../xml/lossless.ts'
import { cellText, definedNames, workbookSheets } from './patch.ts'

export interface SheetInspection {
  name: string
  cells: Record<string, { value: string; style: string; formula: string | null }>
  merges: string[]
  /** "min-max:width" */
  columns: string[]
  /** row → custom height */
  rowHeights: Record<string, string>
  pageSetup: string
  pageMargins: string
  printOptions: string
  conditionalFormats: number
}

export interface XlsxInspection {
  sheets: SheetInspection[]
  definedNames: Record<string, string>
  parts: string[]
}

export async function inspectXlsx(bytes: Uint8Array): Promise<XlsxInspection> {
  const pkg = await openPackage(bytes)
  const shared = pkg.parts.has('xl/sharedStrings.xml')
    ? [...descendants(parseXml(readPart(pkg, 'xl/sharedStrings.xml')).root, 'si')].map((si) => [...descendants(si, 't')].map(textOf).join(''))
    : []
  const sheets: SheetInspection[] = []
  for (const ref of workbookSheets(pkg)) {
    const xml = readPart(pkg, ref.path)
    const doc = parseXml(xml)
    const cells: SheetInspection['cells'] = {}
    const rowHeights: Record<string, string> = {}
    for (const row of descendants(doc.root, 'row')) {
      const ht = getAttr(row, 'ht')
      if (ht) rowHeights[getAttr(row, 'r') ?? ''] = ht
      for (const c of childElements(row, 'c')) {
        const f = firstChild(c, 'f')
        cells[getAttr(c, 'r') ?? ''] = { value: cellText(c, shared), style: getAttr(c, 's') ?? '', formula: f ? textOf(f) : null }
      }
    }
    const tag = (name: string) => new RegExp(`<${name}\\b[^>]*/?>`).exec(xml)?.[0] ?? ''
    sheets.push({
      name: ref.name,
      cells,
      merges: [...descendants(doc.root, 'mergeCell')].map((m) => getAttr(m, 'ref') ?? ''),
      columns: [...descendants(doc.root, 'col')].map((c) => `${getAttr(c, 'min')}-${getAttr(c, 'max')}:${getAttr(c, 'width')}`),
      rowHeights,
      pageSetup: tag('pageSetup'),
      pageMargins: tag('pageMargins'),
      printOptions: tag('printOptions'),
      conditionalFormats: [...descendants(doc.root, 'conditionalFormatting')].length,
    })
  }
  return { sheets, definedNames: definedNames(pkg), parts: [...pkg.order] }
}

export interface XlsxComparison {
  /** styles, shared strings, theme, drawings… byte-identical */
  untouchedParts: string[]
  changedParts: string[]
  valueChanges: { sheet: string; cell: string; before: string; after: string }[]
  /** must all be empty for "format and formulas preserved" */
  styleChanges: string[]
  formulaChanges: string[]
  structureChanges: string[]
  preserved: boolean
}

export async function compareXlsx(before: Uint8Array, after: Uint8Array): Promise<XlsxComparison> {
  const [a, b] = await Promise.all([inspectXlsx(before), inspectXlsx(after)])
  const [pa, pb] = await Promise.all([openPackage(before), openPackage(after)])
  const out: XlsxComparison = { untouchedParts: [], changedParts: [], valueChanges: [], styleChanges: [], formulaChanges: [], structureChanges: [], preserved: true }
  for (const path of pa.order) (sameBytes(pa.parts.get(path), pb.parts.get(path)) ? out.untouchedParts : out.changedParts).push(path)
  for (const path of pb.order) if (!pa.parts.has(path)) out.structureChanges.push(`part added: ${path}`)
  if (JSON.stringify(a.definedNames) !== JSON.stringify(b.definedNames)) out.structureChanges.push('defined names / print areas')
  a.sheets.forEach((sa, i) => {
    const sb = b.sheets[i]
    if (!sb || sb.name !== sa.name) return void out.structureChanges.push(`sheet ${sa.name}`)
    for (const key of ['merges', 'columns', 'rowHeights', 'pageSetup', 'pageMargins', 'printOptions', 'conditionalFormats'] as const) {
      if (JSON.stringify(sa[key]) !== JSON.stringify(sb[key])) out.structureChanges.push(`${sa.name}: ${key}`)
    }
    for (const ref of new Set([...Object.keys(sa.cells), ...Object.keys(sb.cells)])) {
      const ca = sa.cells[ref]
      const cb = sb.cells[ref]
      if ((ca?.style ?? '') !== (cb?.style ?? '')) out.styleChanges.push(`${sa.name}!${ref}`)
      if ((ca?.formula ?? null) !== (cb?.formula ?? null)) out.formulaChanges.push(`${sa.name}!${ref}`)
      // a formula's cached result is not content
      if (!ca?.formula && !cb?.formula && (ca?.value ?? '') !== (cb?.value ?? '')) out.valueChanges.push({ sheet: sa.name, cell: ref, before: ca?.value ?? '', after: cb?.value ?? '' })
    }
  })
  out.preserved = out.styleChanges.length === 0 && out.formulaChanges.length === 0 && out.structureChanges.length === 0
  return out
}
