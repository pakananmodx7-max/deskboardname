import type { ReactNode } from 'react'

import { parseBlocks, type Inline } from './markdown-model'

/**
 * A small, safe subset of Markdown for what Hermes writes: paragraphs,
 * bullet and numbered lists, **bold**, `code` and plain http(s) links.
 *
 * Safe by construction: the text is only ever split into strings that
 * React renders as TEXT. No HTML is parsed, no markup is ever injected,
 * and a link is made only from a literal http(s) URL — so a reply (or a
 * note or document quoted in a reply) cannot inject markup or script.
 */

function renderInline(parts: Inline[]): ReactNode[] {
  return parts.map((part, i) => {
    if (part.type === 'bold') return <strong key={i}>{part.text}</strong>
    if (part.type === 'code') return <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{part.text}</code>
    if (part.type === 'link') {
      return (
        <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="break-all text-primary underline underline-offset-2">
          {part.text}
        </a>
      )
    }
    return <span key={i}>{part.text}</span>
  })
}

export function SafeMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words">
      {parseBlocks(text).map((block, i) => {
        if (block.type === 'p') {
          return (
            <p key={i} className="whitespace-pre-wrap">
              {block.lines.map((line, j) => (
                <span key={j}>
                  {j > 0 && '\n'}
                  {renderInline(line)}
                </span>
              ))}
            </p>
          )
        }
        const List = block.type
        return (
          <List key={i} className={block.type === 'ul' ? 'list-disc space-y-1 pl-5' : 'list-decimal space-y-1 pl-5'}>
            {block.items.map((item, j) => (
              <li key={j}>{renderInline(item)}</li>
            ))}
          </List>
        )
      })}
    </div>
  )
}
