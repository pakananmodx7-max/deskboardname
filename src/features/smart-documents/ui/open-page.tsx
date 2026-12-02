import type { CSSProperties, ReactNode } from 'react'

import { cn } from '@/lib/utils'

import type { RunFormat } from '../open/docx-read.ts'
import type { RenderBlock, RenderModel, RenderParagraph, RenderTable } from '../open/layout.ts'

/**
 * The page of a document made from a Word file: every paragraph, table, picture, header and footer
 * of the original, drawn from the same content the Word export writes. It is an approximation of
 * Word's page (the browser breaks lines and pages itself), and says so; the file is the real page.
 *
 * `highlight` marks the parts that can be edited — the yellow is drawn here only and never reaches
 * the exported file. A highlighted paragraph or table cell can be edited on the page when
 * `onEdit` is given: the edit is reported as (path, text), the same path the form writes.
 */

const cm = (n: number) => `calc(var(--cm) * ${n.toFixed(3)})`
const pt = (n: number) => cm(n * 0.03528)
const YELLOW = 'rgb(255 242 166)'

export interface OpenPageProps {
  model: RenderModel
  highlight?: ReadonlySet<string>
  /** paths whose text changed in a pending proposal (marked, read-only) */
  changed?: ReadonlySet<string>
  onEdit?: (path: string, text: string) => void
  /** parts of a paragraph's text that are editable (character ranges), marked yellow without the rest of the paragraph */
  ranges?: ReadonlyMap<string, [number, number][]>
  /** draw the yellow marks (off for printing) */
  marks?: boolean
  className?: string
}

const runStyle = (f: RunFormat): CSSProperties => ({
  fontWeight: f.bold ? 700 : undefined,
  fontStyle: f.italic ? 'italic' : undefined,
  textDecoration: [f.underline ? 'underline' : '', f.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
  fontSize: f.sizePt ? pt(f.sizePt) : undefined,
  fontFamily: f.font ? `"${f.font}", "TH Sarabun New", "Sarabun", sans-serif` : undefined,
  color: f.color,
  verticalAlign: f.vertAlign === 'superscript' ? 'super' : f.vertAlign === 'subscript' ? 'sub' : undefined,
  // a highlight of the original file is drawn only when it is not the editor's own yellow mark
  backgroundColor: f.highlight && f.highlight !== 'yellow' ? (f.highlight.startsWith('#') ? f.highlight : f.highlight) : undefined,
})

/** text of an editable element without the parts drawn for display only (numbers, pictures) */
function editedText(el: HTMLElement): string {
  let out = ''
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) out += node.nodeValue ?? ''
    else if (node instanceof HTMLElement) {
      if (node.dataset.fixed !== undefined) return
      if (node.tagName === 'BR') out += '\n'
      node.childNodes.forEach(walk)
    }
  }
  el.childNodes.forEach(walk)
  return out.replace(/ /g, ' ')
}

function Paragraph({ block, ctx, inCell }: { block: RenderParagraph; ctx: Ctx; inCell?: boolean }) {
  const f = block.format
  const editable = !!ctx.onEdit && ctx.highlight.has(block.path)
  const marked = ctx.marks && (ctx.highlight.has(block.path) || ctx.highlightCells)
  const lineHeight = !f || f.line.rule === 'auto' ? 1.135 * (f?.line.rule === 'auto' ? f.line.value : 1) : undefined
  const style: CSSProperties = {
    // the paragraph mark's font and size first: everything below (spacing, the yellow mark) wins over it
    ...(f?.mark ? runStyle({ ...f.mark, highlight: undefined, color: undefined }) : {}),
    margin: 0,
    marginTop: f?.beforePt ? pt(f.beforePt) : undefined,
    marginBottom: f?.afterPt ? pt(f.afterPt) : undefined,
    paddingLeft: f?.leftCm ? cm(f.leftCm) : undefined,
    paddingRight: f?.rightCm ? cm(f.rightCm) : undefined,
    textIndent: f?.hangingCm ? cm(-f.hangingCm) : f?.firstLineCm ? cm(f.firstLineCm) : undefined,
    textAlign: f?.align === 'distribute' ? 'justify' : f?.align,
    lineHeight: lineHeight ?? (f && f.line.rule !== 'auto' ? pt(f.line.pt) : undefined),
    minHeight: '1em',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    tabSize: cm(1.27) as unknown as number,
    backgroundColor: marked ? YELLOW : ctx.changed.has(block.path) ? 'rgb(254 240 138 / 0.75)' : undefined,
  }
  const parts: ReactNode[] = []
  if (block.number) {
    parts.push(<span key="n" data-fixed="" contentEditable={false} style={{ display: 'inline-block', minWidth: f?.hangingCm ? cm(f.hangingCm) : undefined }}>{block.number}</span>)
  }
  const marks = ctx.marks ? ctx.ranges?.get(block.path) : undefined
  let at = 0
  block.segments.forEach((s, i) => {
    if (s.kind === 'text') {
      const run = block.runs[s.run]
      if (!run) return
      const start = at
      at += run.text.length
      if (!marks?.length) {
        parts.push(<span key={i} style={runStyle(run.format)}>{run.text}</span>)
        return
      }
      // split the run where an editable range starts or ends
      const cuts = new Set([0, run.text.length])
      for (const [a, b] of marks) for (const c of [a - start, b - start]) if (c > 0 && c < run.text.length) cuts.add(c)
      const points = [...cuts].sort((x, y) => x - y)
      points.slice(0, -1).forEach((c, k) => {
        const piece = run.text.slice(c, points[k + 1])
        const inside = marks.some(([a, b]) => start + c >= a && start + c < b)
        parts.push(<span key={`${i}.${k}`} style={{ ...runStyle(run.format), ...(inside ? { backgroundColor: YELLOW } : {}) }}>{piece}</span>)
      })
    } else if (s.kind === 'image') {
      parts.push(s.src
        ? <img key={i} data-fixed="" src={s.src} alt={s.name} style={{ width: cm(s.widthCm), height: cm(s.heightCm), display: 'inline-block', verticalAlign: 'bottom' }} />
        : <span key={i} data-fixed="" contentEditable={false} style={{ display: 'inline-block', width: cm(s.widthCm), height: cm(s.heightCm), border: '1px dashed #9ca3af' }} title={s.name} />)
    } else if (s.kind === 'field-result') parts.push(<span key={i} data-fixed="" contentEditable={false}>{s.text}</span>)
  })
  const Tag = inCell ? 'div' : 'p'
  if (!editable) return <Tag style={style} data-path={block.path}>{parts}</Tag>
  return (
    <Tag
      key={block.text}
      style={style} data-path={block.path} data-editable="" role="textbox" aria-label="ข้อความที่แก้ไขได้" tabIndex={0}
      contentEditable="plaintext-only" suppressContentEditableWarning spellCheck={false}
      className="cursor-text outline-none focus:shadow-[0_0_0_1px_rgb(56_189_248)]"
      onBlur={(event) => {
        const next = editedText(event.currentTarget)
        if (next !== block.text) ctx.onEdit!(block.path, next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.blur() }
      }}
    >
      {parts}
    </Tag>
  )
}

function Table({ block, ctx }: { block: RenderTable; ctx: Ctx }) {
  const total = block.widthsCm.reduce((a, w) => a + w, 0)
  const line = `${pt(0.75)} solid #000`
  const marked = ctx.highlight.has(block.path)
  const cellCtx: Ctx = { ...ctx, highlightCells: ctx.marks && marked, highlight: marked ? new Set([...ctx.highlight, ...cellPaths(block)]) : ctx.highlight }
  return (
    <table data-path={block.path} style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: cm(total), marginLeft: block.align === 'center' ? 'auto' : block.indentCm ? cm(block.indentCm) : undefined, marginRight: block.align === 'center' ? 'auto' : undefined, backgroundColor: ctx.marks && marked ? YELLOW : undefined }}>
      <colgroup>{block.widthsCm.map((w, i) => <col key={i} style={{ width: cm(w) }} />)}</colgroup>
      <tbody>
        {block.rows.map((row) => (
          <tr key={row.path} data-path={row.path}>
            {row.cells.map((cell, ci) => cell.mergeUp ? null : (
              <td key={ci} colSpan={cell.span > 1 ? cell.span : undefined} rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                style={{ border: block.borders ? line : undefined, verticalAlign: cell.vAlign === 'center' ? 'middle' : cell.vAlign, background: cell.shade ?? undefined, padding: `0 ${pt(5)}` }}>
                {cell.paragraphs.map((p) => <Paragraph key={p.path} block={p} ctx={{ ...cellCtx, highlightCells: false }} inCell />)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** the text cells of a table that can be edited: every column but the first (the automatic number) */
const cellPaths = (t: RenderTable) => t.rows.flatMap((r) => r.cells.slice(1).flatMap((c) => c.paragraphs.map((p) => p.path)))

interface Ctx { highlight: ReadonlySet<string>; changed: ReadonlySet<string>; onEdit?: (path: string, text: string) => void; marks: boolean; highlightCells: boolean; ranges?: ReadonlyMap<string, [number, number][]> }

const renderBlock = (b: RenderBlock, ctx: Ctx) =>
  b.kind === 'p' ? <Paragraph key={b.path} block={b} ctx={ctx} />
    : b.kind === 't' ? <Table key={b.path} block={b} ctx={ctx} />
      : <div key={b.path} className="rounded border border-dashed border-slate-300 px-1 text-slate-500" title="ส่วนพิเศษของไฟล์ แสดงตามต้นฉบับ">{b.text || '[ส่วนพิเศษของไฟล์]'}</div>

export function OpenPage({ model, highlight, changed, onEdit, ranges, marks = true, className }: OpenPageProps) {
  const ctx: Ctx = { highlight: highlight ?? new Set(), changed: changed ?? new Set(), onEdit, marks, highlightCells: false, ranges }
  return (
    <div className={cn('mx-auto w-full max-w-[880px] space-y-4', className)} data-testid="open-page">
      {model.sheets.map((sheet, si) => {
        const s = sheet.section
        return (
          <div key={si} style={{ containerType: 'inline-size', maxWidth: s.landscape ? 1180 : undefined }}>
            <article
              lang="th" data-testid="open-sheet"
              className="relative bg-white text-black shadow-sm ring-1 ring-border"
              style={{
                ['--cm' as string]: `calc(100cqw / ${s.widthCm.toFixed(3)})`,
                minHeight: cm(s.heightCm),
                padding: `${cm(s.marginsCm.top)} ${cm(s.marginsCm.right)} ${cm(s.marginsCm.bottom)} ${cm(s.marginsCm.left)}`,
                fontFamily: `"${model.fonts[0] ?? 'TH SarabunPSK'}", "TH Sarabun New", "Sarabun", sans-serif`,
                fontSize: pt(16),
                lineHeight: 1.135,
              }}
            >
              {sheet.header.length > 0 && <div className="absolute inset-x-0" style={{ top: cm(0.6), padding: `0 ${cm(s.marginsCm.right)} 0 ${cm(s.marginsCm.left)}` }}>{sheet.header.map((b) => renderBlock(b, ctx))}</div>}
              {sheet.bands.map((band, bi) => (
                <div key={bi} style={band.columns > 1 ? { columnCount: band.columns, columnGap: cm(band.gapCm) } : undefined}>
                  {band.blocks.map((b) => renderBlock(b, ctx))}
                </div>
              ))}
              {sheet.footer.length > 0 && <div className="absolute inset-x-0" style={{ bottom: cm(0.6), padding: `0 ${cm(s.marginsCm.right)} 0 ${cm(s.marginsCm.left)}` }}>{sheet.footer.map((b) => renderBlock(b, ctx))}</div>}
            </article>
          </div>
        )
      })}
    </div>
  )
}
