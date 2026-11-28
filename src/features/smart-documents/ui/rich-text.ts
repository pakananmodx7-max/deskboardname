/**
 * Light inline marks for `rich-text` fields. The stored value stays a plain
 * string so it goes through Document Commands, validation and the DOCX fill
 * engine unchanged; only the marks are interpreted when showing it:
 *
 *   **bold**   *italic*   __underline__   lines starting with "- " = bullets
 *
 * Nothing here renders HTML from user input: the parser returns a token
 * tree the React components draw.
 */

export interface RichSpan { text: string; bold?: boolean; italic?: boolean; underline?: boolean }
export interface RichLine { kind: 'paragraph' | 'bullet' | 'number'; spans: RichSpan[] }

const TOKEN = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/g

export function parseRichLine(text: string): RichSpan[] {
  const spans: RichSpan[] = []
  let at = 0
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0
    if (index > at) spans.push({ text: text.slice(at, index) })
    const token = match[0]
    if (token.startsWith('**')) spans.push({ text: token.slice(2, -2), bold: true })
    else if (token.startsWith('__')) spans.push({ text: token.slice(2, -2), underline: true })
    else spans.push({ text: token.slice(1, -1), italic: true })
    at = index + token.length
  }
  if (at < text.length) spans.push({ text: text.slice(at) })
  return spans.length ? spans : [{ text: '' }]
}

export function parseRichText(value: string): RichLine[] {
  return value.split(/\r?\n/).map((line) => {
    const bullet = /^\s*[-•]\s+(.*)$/.exec(line)
    if (bullet) return { kind: 'bullet' as const, spans: parseRichLine(bullet[1]) }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (numbered) return { kind: 'number' as const, spans: parseRichLine(numbered[1]) }
    return { kind: 'paragraph' as const, spans: parseRichLine(line) }
  })
}

/** text with every mark removed — what counts for length limits and search */
export function richTextToPlain(value: string): string {
  return parseRichText(value)
    .map((line) => line.spans.map((s) => s.text).join(''))
    .join('\n')
}

export type RichMark = 'bold' | 'italic' | 'underline' | 'bullet'

const WRAP: Record<Exclude<RichMark, 'bullet'>, string> = { bold: '**', italic: '*', underline: '__' }

/**
 * Applies a mark to the selection of a text box and returns the new value
 * with the new selection — so the caller can keep the cursor where it was.
 */
export function applyMark(value: string, start: number, end: number, mark: RichMark): { value: string; start: number; end: number } {
  if (mark === 'bullet') {
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const lineEnd = value.indexOf('\n', end) === -1 ? value.length : value.indexOf('\n', end)
    const lines = value.slice(lineStart, lineEnd).split('\n')
    const allBullets = lines.every((l) => /^\s*[-•]\s+/.test(l) || l.trim() === '')
    const next = lines.map((l) => (l.trim() === '' ? l : allBullets ? l.replace(/^\s*[-•]\s+/, '') : `- ${l}`)).join('\n')
    return { value: value.slice(0, lineStart) + next + value.slice(lineEnd), start: lineStart, end: lineStart + next.length }
  }
  const wrap = WRAP[mark]
  const selected = value.slice(start, end)
  if (!selected) return { value, start, end }
  const already = selected.startsWith(wrap) && selected.endsWith(wrap) && selected.length > wrap.length * 2
  const next = already ? selected.slice(wrap.length, -wrap.length) : `${wrap}${selected}${wrap}`
  return { value: value.slice(0, start) + next + value.slice(end), start, end: start + next.length }
}
