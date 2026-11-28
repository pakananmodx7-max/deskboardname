import { allParagraphs, paragraphRuns } from '../docx/paragraph.ts'
import { openPackage, readPart } from '../package.ts'
import { childElements, closest, descendants, firstChild, getAttr, parseXml, textOf, type XmlElement } from '../xml/lossless.ts'
import type { FontMeasurer, LayoutFinding } from './types.ts'

/**
 * Layout preflight for DOCX — BEFORE any renderer runs. Finds text that will
 * not fit where the template puts it:
 *   · a tab-aligned row (name ⇥ position ⇥ role) whose segment is wider than
 *     its column, so the next column is pushed out of line;
 *   · such a row wider than the line, so its last column drops to a new line;
 *   · a table wider than the page.
 * It only reports. It never shortens text, moves a tab or shrinks a font.
 */

const TWIP = 1 / 20 // pt per twip
const DEFAULT_TAB = 720

interface RunFormat { family: string; bold: boolean; italic: boolean; sizePt: number }

function defaults(stylesXml: string | null): RunFormat {
  const d: RunFormat = { family: 'Times New Roman', bold: false, italic: false, sizePt: 10 }
  if (!stylesXml) return d
  const def = /<w:rPrDefault>[\s\S]*?<\/w:rPrDefault>/.exec(stylesXml)?.[0] ?? ''
  const font = /<w:rFonts\b[^>]*>/.exec(def)?.[0]
  const family = font && (/\sw:cs="([^"]+)"/.exec(font)?.[1] ?? /\sw:ascii="([^"]+)"/.exec(font)?.[1])
  const size = /<w:szCs w:val="(\d+)"/.exec(def)?.[1] ?? /<w:sz w:val="(\d+)"/.exec(def)?.[1]
  return { ...d, family: family ?? d.family, sizePt: size ? Number(size) / 2 : d.sizePt }
}

function runFormat(run: XmlElement, base: RunFormat, thai: boolean): RunFormat {
  const rPr = firstChild(run, 'w:rPr')
  if (!rPr) return base
  const fonts = firstChild(rPr, 'w:rFonts')
  const on = (name: string) => {
    const el = firstChild(rPr, name)
    return !!el && !/w:val="(0|false)"/.test(el.open)
  }
  const family = fonts ? ((thai ? getAttr(fonts, 'w:cs') : getAttr(fonts, 'w:ascii')) ?? getAttr(fonts, 'w:cs') ?? getAttr(fonts, 'w:ascii')) : undefined
  const sz = firstChild(rPr, thai ? 'w:szCs' : 'w:sz') ?? firstChild(rPr, 'w:sz') ?? firstChild(rPr, 'w:szCs')
  return {
    family: family ?? base.family,
    bold: on(thai ? 'w:bCs' : 'w:b') || on('w:b'),
    italic: on(thai ? 'w:iCs' : 'w:i') || on('w:i'),
    sizePt: sz ? Number(getAttr(sz, 'w:val')) / 2 : base.sizePt,
  }
}

export interface PreflightOptions {
  measure: FontMeasurer
  /** smallest white space that must remain before the next column (pt, default 4) */
  minGapPt?: number
  /** only these paragraphs (0-based indexes of the main document); default: all */
  paragraphs?: number[]
}

export interface PreflightResult { findings: LayoutFinding[]; rowsChecked: number; unmeasurableFonts: string[] }

export async function preflightDocxLayout(bytes: Uint8Array, options: PreflightOptions): Promise<PreflightResult> {
  const pkg = await openPackage(bytes)
  const doc = parseXml(readPart(pkg, 'word/document.xml'))
  const base = defaults(pkg.parts.has('word/styles.xml') ? readPart(pkg, 'word/styles.xml') : null)
  const sect = [...descendants(doc.root, 'w:sectPr')].pop()
  const pgSz = sect && firstChild(sect, 'w:pgSz')
  const pgMar = sect && firstChild(sect, 'w:pgMar')
  const textWidth = ((pgSz ? Number(getAttr(pgSz, 'w:w')) : 11906) - (pgMar ? Number(getAttr(pgMar, 'w:left')) + Number(getAttr(pgMar, 'w:right')) : 2880)) * TWIP
  const gap = options.minGapPt ?? 4
  const findings: LayoutFinding[] = []
  const missing = new Set<string>()
  let rowsChecked = 0

  const paragraphs = allParagraphs(doc.root)
  paragraphs.forEach((p, index) => {
    if (options.paragraphs && !options.paragraphs.includes(index)) return
    const pPr = firstChild(p, 'w:pPr')
    const tabsEl = pPr && firstChild(pPr, 'w:tabs')
    const stops = tabsEl ? childElements(tabsEl, 'w:tab').filter((t) => getAttr(t, 'w:val') !== 'clear').map((t) => Number(getAttr(t, 'w:pos')) * TWIP).sort((a, b) => a - b) : []
    // segments between tab characters, each with the width of its runs
    const segments: { text: string; width: number }[] = [{ text: '', width: 0 }]
    let measurable = true
    for (const run of paragraphRuns(p)) {
      for (const child of childElements(run)) {
        if (child.name === 'w:tab') segments.push({ text: '', width: 0 })
        else if (child.name === 'w:t') {
          const text = textOf(child)
          const format = runFormat(run, base, /[฀-๿]/.test(text))
          const width = options.measure(text, format)
          if (width === null) {
            missing.add(format.family)
            measurable = false
          } else segments[segments.length - 1].width += width
          segments[segments.length - 1].text += text
        }
      }
    }
    if (segments.length < 2 || stops.length === 0 || !measurable) return
    rowsChecked++
    const ind = pPr && firstChild(pPr, 'w:ind')
    const left = ind ? Number(getAttr(ind, 'w:left') ?? getAttr(ind, 'w:start') ?? 0) * TWIP : 0
    const first = ind ? (Number(getAttr(ind, 'w:firstLine') ?? 0) - Number(getAttr(ind, 'w:hanging') ?? 0)) * TWIP : 0
    const cell = closest(p, 'w:tc')
    const cellWidth = cell ? Number(getAttr(firstChild(firstChild(cell, 'w:tcPr') ?? cell, 'w:tcW') ?? cell, 'w:w') ?? 0) * TWIP - 10.8 : 0
    const lineWidth = cell && cellWidth > 0 ? cellWidth : textWidth
    const row = segments.map((s) => s.text).join(' ⇥ ').slice(0, 80)
    let x = left + first
    let pushed = false
    segments.forEach((segment, i) => {
      const start = i === 0 ? x : x
      const end = start + segment.width
      if (i < segments.length - 1) {
        const intended = stops[i]
        // the tab jumps to the first stop to the right of where the text ended
        const reached = stops.find((s) => s > end + 0.01) ?? Math.ceil((end + 0.01) / (DEFAULT_TAB * TWIP)) * DEFAULT_TAB * TWIP
        if (intended !== undefined && !pushed && end + gap > intended) {
          pushed = true
          findings.push({
            rule: 'column_overflow', severity: 'warning', category: 'layout_fidelity', path: ['word/document.xml', index],
            message: `"${segment.text.trim().slice(0, 40)}" กว้างเกินคอลัมน์ (ต้องการ ${(segment.width + gap).toFixed(0)} pt มี ${(intended - start).toFixed(0)} pt) — คอลัมน์ถัดไปจะเลื่อนออกนอกแนว`,
            options: ['abbreviate_prefix', 'shorten_text', 'widen_column_in_template', 'allow_wrap', 'allow_smaller_font'],
            measured: { needed: +(segment.width + gap).toFixed(1), available: +(intended - start).toFixed(1) },
          })
        }
        x = reached
      } else if (end > lineWidth + 0.5) {
        findings.push({
          rule: 'row_wraps', severity: 'warning', category: 'layout_fidelity', path: ['word/document.xml', index],
          message: `แถว "${row}" ยาวเกินบรรทัด (${end.toFixed(0)} pt จาก ${lineWidth.toFixed(0)} pt) — ช่องสุดท้าย "${segment.text.trim().slice(0, 30)}" จะตกไปบรรทัดถัดไป`,
          options: ['abbreviate_prefix', 'shorten_text', 'widen_column_in_template', 'allow_wrap', 'allow_smaller_font'],
          measured: { needed: +end.toFixed(1), available: +lineWidth.toFixed(1) },
        })
      }
    })
  })

  // tables wider than the text area
  ;[...descendants(doc.root, 'w:tbl')].forEach((tbl, n) => {
    if (closest(tbl.parent as XmlElement, 'w:tbl')) return
    const grid = firstChild(tbl, 'w:tblGrid')
    const width = grid ? childElements(grid, 'w:gridCol').reduce((t, c) => t + Number(getAttr(c, 'w:w') ?? 0), 0) * TWIP : 0
    if (width > textWidth + 1) {
      findings.push({
        rule: 'table_wider_than_page', severity: 'warning', category: 'layout_fidelity', path: ['word/document.xml', 'table', n],
        message: `ตารางที่ ${n + 1} กว้าง ${width.toFixed(0)} pt เกินพื้นที่พิมพ์ ${textWidth.toFixed(0)} pt`,
        options: ['widen_column_in_template', 'allow_smaller_font'],
        measured: { needed: +width.toFixed(1), available: +textWidth.toFixed(1) },
      })
    }
  })
  for (const family of missing) {
    findings.push({ rule: 'cannot_measure', severity: 'info', category: 'layout_fidelity', path: [], message: `ตรวจความกว้างของข้อความที่ใช้ฟอนต์ "${family}" ไม่ได้ เพราะไม่มีฟอนต์นี้ในระบบ`, options: [] })
  }
  return { findings, rowsChecked, unmeasurableFonts: [...missing] }
}
