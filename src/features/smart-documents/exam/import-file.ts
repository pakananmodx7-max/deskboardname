import { allParagraphs, paragraphText } from '../fidelity/docx/paragraph.ts'
import { openPackage, readPart } from '../fidelity/package.ts'
import { childElements, descendants, firstChild, getAttr, parseXml, type XmlElement } from '../fidelity/xml/lossless.ts'

/**
 * "นำเข้าไฟล์ข้อสอบ" (Phase 5B.1): a file as exam TEXT for the same parser
 * the paste uses. Read in the browser; the file is not uploaded or stored.
 *
 *   .txt / .md   read as UTF-8
 *   .docx        paragraphs in reading order (a two-column exam table is
 *                read left cell, then right cell). Word's automatic list
 *                numbering is not in the text, so it is written back in front
 *                of the paragraph from numbering.xml: "12. " for a numbered
 *                question, "ค. " for a lettered choice.
 *   .doc         refused with a reason (the old binary format)
 */

const THAI_CHOICES = ['ก', 'ข', 'ค', 'ง', 'จ', 'ฉ', 'ช', 'ซ']

interface Level { format: string; start: number }

/** numId → ilvl → numbering format and start */
function readNumbering(xml: string | null): Map<string, Map<number, Level>> {
  const out = new Map<string, Map<number, Level>>()
  if (!xml) return out
  const root = parseXml(xml).root
  const abstracts = new Map<string, Map<number, Level>>()
  for (const abstract of descendants(root, 'w:abstractNum')) {
    const levels = new Map<number, Level>()
    for (const lvl of childElements(abstract, 'w:lvl')) {
      const fmt = firstChild(lvl, 'w:numFmt')
      const start = firstChild(lvl, 'w:start')
      levels.set(Number(getAttr(lvl, 'w:ilvl') ?? 0), { format: (fmt && getAttr(fmt, 'w:val')) || 'decimal', start: Number((start && getAttr(start, 'w:val')) || 1) })
    }
    abstracts.set(getAttr(abstract, 'w:abstractNumId') ?? '', levels)
  }
  for (const num of descendants(root, 'w:num')) {
    const ref = firstChild(num, 'w:abstractNumId')
    const levels = abstracts.get((ref && getAttr(ref, 'w:val')) ?? '')
    if (levels) out.set(getAttr(num, 'w:numId') ?? '', levels)
  }
  return out
}

const numberOf = (p: XmlElement): { numId: string; ilvl: number } | null => {
  const pPr = firstChild(p, 'w:pPr')
  const numPr = pPr && firstChild(pPr, 'w:numPr')
  if (!numPr) return null
  const id = firstChild(numPr, 'w:numId')
  const lvl = firstChild(numPr, 'w:ilvl')
  const numId = (id && getAttr(id, 'w:val')) ?? ''
  return numId && numId !== '0' ? { numId, ilvl: Number((lvl && getAttr(lvl, 'w:val')) ?? 0) } : null
}

const LETTER_FORMATS = /thaiLetters|thaiCounting|upperLetter|lowerLetter|aiueo|iroha/

export async function docxExamText(bytes: Uint8Array): Promise<string> {
  const pkg = await openPackage(bytes)
  if (!pkg.parts.has('word/document.xml')) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์ Word (.docx)')
  const numbering = readNumbering(pkg.parts.has('word/numbering.xml') ? readPart(pkg, 'word/numbering.xml') : null)
  const counters = new Map<string, number[]>()
  const lines: string[] = []
  for (const p of allParagraphs(parseXml(readPart(pkg, 'word/document.xml')).root)) {
    const text = paragraphText(p).trim()
    const n = numberOf(p)
    const level = n ? numbering.get(n.numId)?.get(n.ilvl) : undefined
    if (!n || !level || level.format === 'bullet' || level.format === 'none') {
      lines.push(text)
      continue
    }
    // counters per list and level; a higher level restarts the ones below it
    const levels = counters.get(n.numId) ?? []
    levels[n.ilvl] = (levels[n.ilvl] ?? level.start - 1) + 1
    levels.length = n.ilvl + 1
    counters.set(n.numId, levels)
    const count = levels[n.ilvl]
    if (!text) continue
    if (LETTER_FORMATS.test(level.format)) {
      const letter = /thai/.test(level.format) ? THAI_CHOICES[count - 1] : String.fromCharCode((/upper/.test(level.format) ? 64 : 96) + count)
      lines.push(`${letter ?? count}. ${text}`)
    } else if (n.ilvl === 0) lines.push(`${count}. ${text}`)
    else lines.push(`${THAI_CHOICES[count - 1] ?? count}. ${text}`)
  }
  return lines.join('\n')
}

export async function examTextFromFile(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.doc')) throw new Error('ไฟล์ .doc แบบเก่ายังนำเข้าไม่ได้ — เปิดใน Microsoft Word แล้วบันทึกเป็น .docx หรือคัดลอกข้อความมาวาง')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (name.endsWith('.docx')) return docxExamText(bytes)
  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) return new TextDecoder('utf-8').decode(bytes)
  throw new Error('รองรับไฟล์ .docx, .txt และ .md')
}
