/**
 * A small, safe subset of Markdown, as data: paragraphs, lists, **bold**,
 * `code` and literal http(s) links. No HTML is ever parsed.
 */
export type Inline = { type: 'text' | 'bold' | 'code'; text: string } | { type: 'link'; text: string; href: string }
export type Block = { type: 'p'; lines: Inline[][] } | { type: 'ul' | 'ol'; items: Inline[][] }

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|https?:\/\/[^\s<>"')\]]+)/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const match of text.matchAll(INLINE)) {
    const token = match[0]
    const at = match.index ?? 0
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) })
    if (token.startsWith('**')) out.push({ type: 'bold', text: token.slice(2, -2) })
    else if (token.startsWith('`')) out.push({ type: 'code', text: token.slice(1, -1) })
    else {
      let href: string | null = null
      try {
        const url = new URL(token)
        if (url.protocol === 'http:' || url.protocol === 'https:') href = url.toString()
      } catch {
        href = null
      }
      out.push(href ? { type: 'link', text: token, href } : { type: 'text', text: token })
    }
    last = at + token.length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = []
  for (const raw of source.replace(/\r/g, '').slice(0, 20_000).split('\n')) {
    const line = raw.trimEnd()
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    const numbered = /^\s*\d{1,3}[.)]\s+(.*)$/.exec(line)
    const last = blocks[blocks.length - 1]
    if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol'
      const content = parseInline((bullet ?? numbered)![1])
      if (last && last.type === type) last.items.push(content)
      else blocks.push({ type, items: [content] })
    } else if (line.trim() === '') {
      if (last && last.type === 'p' && last.lines.length > 0) blocks.push({ type: 'p', lines: [] })
    } else {
      const content = parseInline(line.replace(/^#{1,6}\s+/, ''))
      if (last && last.type === 'p') last.lines.push(content)
      else blocks.push({ type: 'p', lines: [content] })
    }
  }
  return blocks.filter((b) => (b.type === 'p' ? b.lines.length > 0 : b.items.length > 0))
}
