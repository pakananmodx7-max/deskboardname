import { describe, expect, it } from 'vitest'

import { docxExamText } from './import-file.ts'
import { examItems } from './model.ts'
import { parseExamText } from './parse.ts'

/** a Word file whose questions and choices use Word's automatic list numbering, the second half inside a two-cell table */
async function numberedDocx(): Promise<Uint8Array> {
  const { Document, Packer, Paragraph, Table, TableCell, TableRow, WidthType } = await import('docx')
  const question = (text: string) => new Paragraph({ text, numbering: { reference: 'exam', level: 0 } })
  const choice = (text: string) => new Paragraph({ text, numbering: { reference: 'exam', level: 1 } })
  const block = (q: number) => [question(`คำถามที่ ${q}`), ...['หนึ่ง', 'สอง', 'สาม', 'สี่'].map((c) => choice(`${c}-${q}`))]
  const doc = new Document({
    numbering: { config: [{ reference: 'exam', levels: [{ level: 0, format: 'decimal' as never, text: '%1.' }, { level: 1, format: 'thaiLetters' as never, text: '%2.' }] }] },
    sections: [{ children: [
      ...block(1), ...block(2),
      new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: [new TableRow({ children: [new TableCell({ children: [...block(3), ...block(4)] }), new TableCell({ children: [...block(5), new Paragraph('เฉลย: ค')] })] })] }),
    ] }],
  })
  return new Uint8Array(await (await Packer.toBlob(doc)).arrayBuffer())
}

describe('reading an exam from a Word file', () => {
  it('writes Word\'s automatic numbers back and keeps the reading order of a two-column table', async () => {
    const text = await docxExamText(await numberedDocx())
    expect(text.split('\n').slice(0, 5)).toEqual(['1. คำถามที่ 1', 'ก. หนึ่ง-1', 'ข. สอง-1', 'ค. สาม-1', 'ง. สี่-1'])
    const parsed = parseExamText(text, { choiceCount: 4 })
    expect(parsed.issues.filter((i) => i.severity === 'error')).toEqual([])
    const items = examItems({ parts: parsed.parts as never })
    expect(items.map((q) => q.item.text)).toEqual([1, 2, 3, 4, 5].map((n) => `คำถามที่ ${n}`))
    expect(items[4].item.answer).toBe(3)
    expect(items[2].item.choices).toEqual(['หนึ่ง', 'สอง', 'สาม', 'สี่'].map((c) => ({ text: `${c}-3` })))
  })

  it('refuses a file that is not a Word document', async () => {
    await expect(docxExamText(new TextEncoder().encode('not a zip'))).rejects.toThrow()
  })
})
