import { createContext, useContext, type CSSProperties } from 'react'

import { cn } from '@/lib/utils'

import { GARUDA_PNG_BASE64, GARUDA_PNG_HEIGHT, GARUDA_PNG_WIDTH } from '../assets/garuda-emblem.ts'
import { committedText } from '../editor/page-format.ts'
import { imageSrc } from '../layouts/image-data.ts'
import { CELL_PADDING_PT, cellStarts, imageBox, rowSpanOf, PAGE_CM, SINGLE_LINE_EM, resolveParagraph, type Block, type ImageBlock, type LayoutDocument, type LayoutStyle, type ParagraphBlock, type Run, type TableBlock } from '../layouts/model.ts'

/**
 * On-screen view of a Native Document Layout: the same blocks the .docx is
 * written from, drawn on an A4-proportioned sheet.
 *
 * It is an APPROXIMATION, and says so: the browser breaks lines and pages
 * differently from Microsoft Word, and it uses TH SarabunPSK only when the
 * device has it. The real page is the exported Word file (or the PDF a
 * Rendering Service makes from it) — see the "ผลลัพธ์จริง" tab.
 *
 * Every length is in container-query units, so the sheet scales with the
 * panel and 16 pt stays 16 pt relative to the paper width.
 */

// one centimetre of the paper, set on the sheet from its real width (A4 21 cm, Letter 21.59 cm)
const cm = (n: number) => `calc(var(--cm) * ${n.toFixed(3)})`
const pt = (n: number) => cm(n * 0.03528)

const GARUDA_SRC = `data:image/png;base64,${GARUDA_PNG_BASE64}`
const ALIGN: Record<NonNullable<ParagraphBlock['align']>, CSSProperties['textAlign']> = { left: 'left', center: 'center', right: 'right', justify: 'justify' }

/**
 * Editing on the page (Phase 4.3). Only runs that carry a Field Mapping
 * (`run.field`) can be edited: the edit is committed as the new value of
 * that field, so the form shows it too. Fixed wording of the template,
 * numbering, names from the staff registry and the layout itself are not
 * editable here — they are changed in the form, or in Microsoft Word after
 * export.
 */
export interface PageEditing {
  selectedField: string | null
  onCommit: (path: string, text: string) => void
  /** a mapped field was focused, or text was selected (field is null for fixed wording) */
  onSelect: (selection: { field: string | null; text: string } | null) => void
}
const Editing = createContext<PageEditing | null>(null)
/**
 * Texts of the STORED document's page, set while the page shows a proposal's preview: a run whose text
 * is not among them is new or changed, and is marked. Nothing here knows about proposals — it compares text.
 */
const Baseline = createContext<ReadonlySet<string> | null>(null)
const PROPOSED_STYLE: CSSProperties = { backgroundColor: 'rgb(254 240 138 / 0.75)', borderRadius: 2, boxShadow: '0 0 0 1px rgb(250 204 21 / 0.6)' }

/** every text a layout shows (for Baseline) */
export function layoutTexts(layout: unknown): Set<string> {
  const out = new Set<string>()
  const visit = (node: unknown, depth: number) => {
    if (depth > 12 || node === null || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach((n) => visit(n, depth + 1))
    const record = node as Record<string, unknown>
    if (typeof record.text === 'string' && record.text.trim()) out.add(record.text.trim())
    Object.values(record).forEach((v) => visit(v, depth + 1))
  }
  visit(layout, 0)
  return out
}

const runStyle = (run: Run): CSSProperties => ({
  fontWeight: run.bold ? 700 : undefined,
  fontStyle: run.italic ? 'italic' : undefined,
  textDecoration: run.underline ? 'underline' : undefined,
  fontSize: run.sizePt ? pt(run.sizePt) : undefined,
  color: run.blank ? '#6b7280' : undefined,
  whiteSpace: 'pre-wrap',
})

function Span({ run }: { run: Run }) {
  const edit = useContext(Editing)
  const baseline = useContext(Baseline)
  if (baseline) {
    const proposed = !run.blank && run.text.trim() !== '' && !baseline.has(run.text.trim())
    return <span style={proposed ? { ...runStyle(run), ...PROPOSED_STYLE } : runStyle(run)} {...(proposed ? { 'data-proposed': '' } : {})}>{run.text}</span>
  }
  if (!edit || !run.field) return <span style={runStyle(run)}>{run.text}</span>
  const field = run.field
  return (
    <span
      // remounted when the stored text changes, so the page never shows a stale edit
      key={run.text}
      data-field={field} role="textbox" aria-label="ข้อความที่แก้ไขได้" tabIndex={0} spellCheck={false}
      contentEditable="plaintext-only" suppressContentEditableWarning
      className={cn('cursor-text rounded-[2px] outline-none transition-colors hover:bg-sky-100 focus:bg-sky-100', edit.selectedField === field ? 'bg-sky-50 shadow-[0_0_0_1px_rgb(56_189_248)]' : 'shadow-[inset_0_-1px_0_rgb(186_230_253)]')}
      style={runStyle(run)}
      onFocus={() => edit.onSelect({ field, text: run.text })}
      onBlur={(event) => {
        const next = committedText(event.currentTarget.textContent ?? '')
        // an emptied field is restored: removing content is a decision made in the form, not a slip of the keyboard
        if (next === '') event.currentTarget.textContent = run.text
        else if (next !== run.text) edit.onCommit(field, next)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        } else if (event.key === 'Escape') {
          event.currentTarget.textContent = run.text
          event.currentTarget.blur()
        }
      }}
    >
      {run.text}
    </span>
  )
}

/** runs split at tab characters: one group of runs per tab column */
function tabColumns(runs: Run[]): Run[][] {
  const columns: Run[][] = [[]]
  for (const run of runs) {
    run.text.split('\t').forEach((piece, i) => {
      if (i > 0) columns.push([])
      // a piece of a field is not the field: only a run without tabs stays editable
      if (piece !== '') columns[columns.length - 1].push({ ...run, text: piece, field: run.text.includes('\t') ? undefined : run.field })
    })
  }
  return columns
}

function Paragraph({ block, style }: { block: ParagraphBlock; style: LayoutStyle }) {
  const r = resolveParagraph(block, style)
  const box: CSSProperties = {
    margin: 0,
    marginTop: r.beforePt ? pt(r.beforePt) : undefined,
    marginBottom: r.afterPt ? pt(r.afterPt) : undefined,
    borderBottom: block.ruleBelow ? `${pt(0.9)} solid #000` : undefined,
    minHeight: pt(style.fontSizePt * SINGLE_LINE_EM * style.lineSpacing),
    // "keep with next" of the Word file: a question stays with its choices, also across a column break
    breakAfter: r.keepNext ? 'avoid' : undefined,
    overflowWrap: 'break-word',
  }
  // tab stops: the text before the first tab starts at the hanging position, each later piece at its stop
  if (block.tabsCm?.length && block.runs.some((run) => run.text.includes('\t'))) {
    const start = r.leftCm - r.hangingCm
    const stops = [start, ...block.tabsCm]
    const columns = tabColumns(block.runs)
    const template = columns.map((_, i) => (i < columns.length - 1 ? cm(Math.max(0.2, (stops[i + 1] ?? stops[i] + 1) - stops[i])) : '1fr')).join(' ')
    return (
      <div style={{ ...box, display: 'grid', gridTemplateColumns: template, paddingLeft: cm(start), textAlign: r.align === 'justify' ? 'justify' : r.align }}>
        {columns.map((column, i) => <span key={i}>{column.map((run, k) => <Span key={k} run={run} />)}</span>)}
      </div>
    )
  }
  return (
    // Justify stretches spaces; only a template that opts into Thai Distributed spreads the letters
    <p style={{ ...box, textAlign: ALIGN[r.align], textJustify: r.align === 'justify' ? (style.justify === 'thai-distribute' ? 'inter-character' : 'inter-word') : undefined, paddingLeft: cm(r.leftCm), textIndent: r.hangingCm ? cm(-r.hangingCm) : r.firstLineCm ? cm(r.firstLineCm) : undefined }}>
      {block.runs.map((run, i) => <Span key={i} run={run} />)}
    </p>
  )
}

function Picture({ block, logo }: { block: ImageBlock; logo?: string | null }) {
  const box = block.asset === 'data' && block.data ? imageBox(block, block.data.width / block.data.height) : null
  const src = block.asset === 'garuda' ? GARUDA_SRC : block.asset === 'data' ? (block.data ? imageSrc(block.data) : null) : logo
  if (!src) return null
  const width = box ? box.widthCm : block.asset === 'garuda' ? (block.heightCm * GARUDA_PNG_WIDTH) / GARUDA_PNG_HEIGHT : undefined
  return (
    <div style={{ textAlign: ALIGN[block.align ?? 'center'], marginBottom: block.afterPt ? pt(block.afterPt) : undefined, paddingLeft: block.leftCm ? cm(block.leftCm) : undefined, lineHeight: 0, breakInside: 'avoid' }}>
      <img src={src} alt={block.asset === 'garuda' ? 'ตราครุฑ' : block.asset === 'data' ? 'ภาพประกอบ' : 'ตราโรงเรียน'} style={{ height: cm(box ? box.heightCm : block.heightCm), width: width ? cm(width) : 'auto', display: 'inline-block' }} />
    </div>
  )
}

function Table({ block, style, logo }: { block: TableBlock; style: LayoutStyle; logo?: string | null }) {
  const ruled = block.border !== 'none'
  const lined = block.border === 'grid' || block.border === 'box'
  const total = block.widthsCm.reduce((a, w) => a + w, 0)
  const line = `${pt(0.75)} solid #000`
  return (
    <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width: cm(total), marginLeft: cm(block.leftCm ?? 0), marginBottom: block.afterPt ? pt(block.afterPt) : undefined, breakInside: block.keepTogether ? 'avoid' : undefined }}>
      <colgroup>{block.widthsCm.map((w, i) => <col key={i} style={{ width: cm(w) }} />)}</colgroup>
      <tbody>
        {block.rows.map((r, ri) => (
          <tr key={ri}>
            {r.cells.map((c, ci) => c.mergeUp ? null : (
              <td
                key={ci}
                colSpan={c.span}
                rowSpan={rowSpanOf(block.rows, ri, cellStarts(r)[ci]) > 1 ? rowSpanOf(block.rows, ri, cellStarts(r)[ci]) : undefined}
                style={{
                  verticalAlign: c.vAlign === 'bottom' ? 'bottom' : c.vAlign === 'center' ? 'middle' : 'top',
                  border: lined ? line : undefined,
                  borderBottom: c.bottom === 'dotted' ? `${pt(0.75)} dotted #000` : c.bottom === 'single' || lined ? line : undefined,
                  padding: (['top', 'right', 'bottom', 'left'] as const).map((side) => pt((block.paddingPt ?? CELL_PADDING_PT[ruled ? 'ruled' : 'plain'])[side])).join(' '),
                  background: c.shade ? '#f2f2f2' : undefined,
                }}
              >
                {c.blocks.map((x, bi) => (x.kind === 'image' ? <Picture key={bi} block={x} logo={logo} /> : x.kind === 'table' ? <Table key={bi} block={x} style={style} logo={logo} /> : <Paragraph key={bi} block={x} style={style} />))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const renderBlock = (block: Block, i: number, style: LayoutStyle, logo?: string | null) =>
  block.kind === 'paragraph' ? <Paragraph key={i} block={block} style={style} />
    : block.kind === 'image' ? <Picture key={i} block={block} logo={logo} />
      : block.kind === 'table' ? <Table key={i} block={block} style={style} logo={logo} />
        : <hr key={i} style={{ border: 0, borderTop: `${pt(1)} dashed #9ca3af`, margin: `${pt(14)} 0` }} aria-label="ขึ้นหน้าใหม่" />

export function LayoutPreview({ layout, schoolLogo, fontReady, className, editing, wide, baseline }: {
  /** texts of the stored document: set to mark what a proposal's preview adds or changes (the page is then read-only) */
  baseline?: ReadonlySet<string> | null
  layout: LayoutDocument; schoolLogo?: string | null
  /** false when the device lacks the layout's font */
  fontReady?: boolean
  className?: string
  /** set to let the user edit mapped text on the page */
  editing?: PageEditing | null
  /** the large page of the editing mode */
  wide?: boolean
}) {
  const m = layout.page.marginsCm
  const reportSelection = (root: HTMLElement) => {
    if (!editing) return
    const selection = window.getSelection()
    const text = selection?.toString().trim() ?? ''
    if (!selection || !text || !selection.anchorNode || !root.contains(selection.anchorNode)) return
    const holder = (selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode.parentElement)?.closest('[data-field]')
    editing.onSelect({ field: holder?.getAttribute('data-field') ?? null, text })
  }
  return (
    <div className={cn('mx-auto w-full', wide ? 'max-w-[960px]' : 'max-w-[794px]', className)} data-testid="layout-preview" data-layout={layout.layout} data-editing={editing ? 'true' : undefined}>
      <div style={{ containerType: 'inline-size' }}>
        <article
          lang="th"
          onMouseUp={(event) => reportSelection(event.currentTarget)}
          onKeyUp={(event) => reportSelection(event.currentTarget)}
          className="relative bg-white text-black shadow-sm ring-1 ring-border"
          style={{
            ['--cm' as string]: `calc(100cqw / ${PAGE_CM[layout.page.size].width})`,
            minHeight: cm(PAGE_CM[layout.page.size].height),
            padding: `${cm(m.top)} ${cm(m.right)} ${cm(m.bottom)} ${cm(m.left)}`,
            fontFamily: `"${layout.font.family}", "TH Sarabun New", "Sarabun", sans-serif`,
            fontSize: pt(layout.font.sizePt),
            lineHeight: SINGLE_LINE_EM * layout.style.lineSpacing,
          }}
        >
          {layout.watermark && (
            <span className="pointer-events-none absolute select-none" style={{ top: cm(0.5), right: cm(m.right), fontSize: pt(12), color: '#9ca3af' }}>
              {layout.watermark} — ยังไม่ใช่เอกสารที่ลงนาม
            </span>
          )}
          <Baseline.Provider value={baseline ?? null}>
          <Editing.Provider value={baseline ? null : (editing ?? null)}>
            {(layout.columns ? layout.blocks.slice(0, layout.columns.fromBlock) : layout.blocks).map((block, i) => renderBlock(block, i, layout.style, schoolLogo))}
            {layout.columns && (
              <div style={{ columnCount: layout.columns.count, columnGap: cm(layout.columns.gapCm) }} data-testid="layout-columns">
                {layout.blocks.slice(layout.columns.fromBlock).map((block, i) => renderBlock(block, i + layout.columns!.fromBlock, layout.style, schoolLogo))}
              </div>
            )}
          </Editing.Provider>
          </Baseline.Provider>
        </article>
      </div>
      {fontReady === false && (
        <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-[11px] text-amber-800 dark:bg-amber-950/30" data-testid="font-warning">
          อุปกรณ์นี้ไม่มีฟอนต์ {layout.font.family} — ตัวอย่างนี้ใช้ฟอนต์อื่นแสดงแทนชั่วคราว การตัดบรรทัดจึงต่างจากไฟล์จริง (ไฟล์ Word ที่ส่งออกยังกำหนดเป็น {layout.font.family} {layout.font.sizePt} pt)
        </p>
      )}
    </div>
  )
}
