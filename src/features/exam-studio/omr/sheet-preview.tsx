import { HEADER, type SheetGeometry } from './geometry'
import { crossLines, emphasisPieces, halfDiscPath, markingGuideFor, tickPoints } from './marking-guide'
import { formatSheetCode, PREVIEW_SHEET_CODE } from './sheet-code'
import type { OmrSpec, SheetInstance, SheetText } from './spec'
import { PAPERS, type PaperKind } from './units'

/**
 * On-screen picture of the paper, in millimetres (the SVG viewBox is the physical page). Corner
 * marks, the QR area and every bubble are drawn from the same geometry object the PDF uses. Header
 * text is set in the page's own font, so line breaks can differ slightly from the PDF — the
 * "ดูตัวอย่าง PDF" button shows the real file.
 */
const PT = 25.4 / 72

export function SheetPreview({ geometry: g, spec, text, paper: paperKind, sheets, pageIndex, qr }: {
  geometry: SheetGeometry
  spec: OmrSpec
  text: SheetText
  paper: PaperKind
  /** what to show in each slot of the page (one or two) */
  sheets: SheetInstance[]
  pageIndex: number
  /** dark modules of a sample QR, or null while it loads */
  qr: boolean[][] | null
}) {
  const paper = PAPERS[paperKind]
  const gp = g.pages[Math.min(pageIndex, g.pages.length - 1)]
  const font = { fontFamily: '"Sarabun", "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif' }
  const meta = [spec.show.subject ? text.subject : '', spec.show.term ? text.term : '', spec.show.score ? text.score : ''].filter(Boolean).join('  ·  ')
  const T = HEADER.text
  const S = HEADER.student
  const B = HEADER.band
  const h = g.marks.size / 2
  const m = g.qr.size / g.qr.modules
  return (
    <svg viewBox={`0 0 ${paper.width} ${paper.height}`} className="block h-auto w-full bg-white text-black shadow-md ring-1 ring-black/10" role="img" aria-label="ตัวอย่างกระดาษคำตอบ" data-testid="sheet-preview" data-paper={paperKind} data-bubbles={gp.bubbles.length} data-columns={gp.columns}>
      <rect width={paper.width} height={paper.height} fill="#fff" />
      {paper.cutY !== null && <line x1={3} x2={paper.width - 3} y1={paper.cutY} y2={paper.cutY} stroke="#888" strokeWidth={0.15} strokeDasharray="1.4 1" data-testid="sheet-cut-line" />}
      {paper.slots.map((slot, i) => {
        const sheet = sheets[i]
        if (!sheet) return null
        const cols = spec.show.studentCode ? { name: [16, 80], room: [98, 28], num: [128, 16], code: [146, 21] } : { name: [16, 96], room: [114, 30], num: [146, 21], code: [0, 0] }
        const base = S.y + 6.3
        const guide = spec.show.markingGuide ? markingGuideFor(g, gp) : null
        let textX = B.x
        if (g.variant) textX = g.variant.bubbles[g.variant.bubbles.length - 1].x + g.bubbleRadius + 2.5 + (sheet.setLabel ? 13 : 0)
        return (
          <g key={i} transform={`translate(${slot.x} ${slot.y})`} style={font} data-testid="sheet-slot">
            <clipPath id={`sheet-head-${i}`}><rect x={T.x} y={T.y} width={T.w} height={T.h} /></clipPath>
            <clipPath id={`sheet-band-${i}`}><rect x={B.x} y={B.y} width={B.w} height={B.h} /></clipPath>
            <clipPath id={`sheet-name-${i}`}><rect x={cols.name[0]} y={S.y} width={cols.name[1]} height={S.h} /></clipPath>
            {[g.marks.tl, g.marks.tr, g.marks.bl, g.marks.br].map((c, k) => <rect key={k} x={c.x - h} y={c.y - h} width={g.marks.size} height={g.marks.size} data-testid="sheet-mark" />)}
            <rect x={g.marks.orientation.x} y={g.marks.orientation.y} width={g.marks.orientation.w} height={g.marks.orientation.h} data-testid="sheet-orientation" />
            <g data-testid="sheet-qr">
              {qr
                ? qr.flatMap((row, r) => row.map((dark, c) => (dark ? <rect key={`${r}-${c}`} x={g.qr.x + c * m} y={g.qr.y + r * m} width={m + 0.02} height={m + 0.02} /> : null)))
                : <rect x={g.qr.x} y={g.qr.y} width={g.qr.size} height={g.qr.size} fill="none" stroke="#999" strokeWidth={0.2} strokeDasharray="1 1" />}
            </g>
            <text x={g.qr.x + g.qr.size / 2} y={HEADER.codeText.y + 2.1} fontSize={5.5 * PT} textAnchor="middle" fill="#444">{sheet.code === PREVIEW_SHEET_CODE ? 'ตัวอย่าง' : formatSheetCode(sheet.code)}</text>

            <g clipPath={`url(#sheet-head-${i})`}>
              {spec.headerStyle === 'full' ? (
                <>
                  {spec.show.school && <text x={T.x} y={T.y + 4.6} fontSize={12 * PT} fontWeight={700}>{text.school}</text>}
                  <text x={T.x} y={T.y + 10.2} fontSize={11 * PT} fontWeight={700}>{text.examTitle}</text>
                  {meta && <text x={T.x} y={T.y + 15.2} fontSize={9 * PT}>{meta}</text>}
                </>
              ) : (
                <>
                  <text x={T.x} y={T.y + 5.6} fontSize={13 * PT} fontWeight={700}>{text.examTitle}</text>
                  <text x={T.x} y={T.y + 12.4} fontSize={9.5 * PT}>{[spec.show.school ? text.school : '', meta].filter(Boolean).join('  ·  ')}</text>
                </>
              )}
            </g>
            <text x={T.x + T.w} y={T.y + (spec.headerStyle === 'full' ? 4.6 : 5.6)} fontSize={9 * PT} textAnchor="end" fill="#333">กระดาษคำตอบ{g.pages.length > 1 ? ` หน้า ${gp.page}/${g.pages.length}` : ''}</text>

            <rect x={S.x} y={S.y} width={S.w} height={S.h} fill="none" stroke="#444" strokeWidth={0.2} />
            {sheet.kind === 'personalized' ? (
              <>
                <text x={cols.name[0]} y={base} fontSize={8.5 * PT} fill="#555">ชื่อ</text>
                <g clipPath={`url(#sheet-name-${i})`}><text x={cols.name[0] + 6} y={base} fontSize={11 * PT} fontWeight={700}>{sheet.studentName}</text></g>
                <text x={cols.room[0]} y={base} fontSize={8.5 * PT} fill="#555">ห้อง</text>
                <text x={cols.room[0] + 7} y={base} fontSize={10.5 * PT} fontWeight={700}>{sheet.classroomName}</text>
                <text x={cols.num[0]} y={base} fontSize={8.5 * PT} fill="#555">เลขที่</text>
                <text x={cols.num[0] + 8.5} y={base} fontSize={10.5 * PT} fontWeight={700}>{sheet.number ?? '–'}</text>
                {spec.show.studentCode && <><text x={cols.code[0]} y={base} fontSize={8.5 * PT} fill="#555">รหัส</text><text x={cols.code[0] + 7} y={base} fontSize={10 * PT} fontWeight={700}>{sheet.studentCode || '–'}</text></>}
              </>
            ) : (
              <>
                {([['ชื่อ-สกุล', cols.name, 13], ['ห้อง', cols.room, 7], ['เลขที่', cols.num, 8.5], ...(spec.show.studentCode ? [['รหัส', cols.code, 7] as const] : [])] as [string, number[], number][]).map(([label, box, gap]) => (
                  <g key={label}>
                    <text x={box[0]} y={base} fontSize={9 * PT}>{label}</text>
                    <line x1={box[0] + gap} x2={box[0] + box[1] - 1} y1={base + 0.4} y2={base + 0.4} stroke="#666" strokeWidth={0.18} strokeDasharray="0.3 0.6" />
                  </g>
                ))}
              </>
            )}

            {g.variant && (
              <g data-testid="sheet-variant">
                <text x={B.x} y={g.variant.bubbles[0].y + 1.1} fontSize={9 * PT} fontWeight={sheet.setLabel ? 700 : 400}>ชุดข้อสอบ</text>
                {g.variant.bubbles.map((vb) => (
                  <g key={vb.label}>
                    <circle cx={vb.x} cy={vb.y} r={g.bubbleRadius} fill={sheet.setLabel === vb.label ? '#000' : 'none'} stroke="#000" strokeWidth={0.3} />
                    {sheet.setLabel !== vb.label && <text x={vb.x} y={vb.y + 0.85} fontSize={7 * PT} textAnchor="middle" fill="#777">{vb.label}</text>}
                  </g>
                ))}
                {sheet.setLabel && <text x={textX - 13} y={g.variant.bubbles[0].y + 1.1} fontSize={10 * PT} fontWeight={700}>ชุด {sheet.setLabel}</text>}
              </g>
            )}
            {spec.show.instructions && spec.instructions.trim() && (
              <g clipPath={`url(#sheet-band-${i})`}><text x={textX} y={B.y + 4.6} fontSize={8 * PT} data-testid="sheet-instructions-text">{emphasisPieces(spec.instructions).map((p, k) => <tspan key={k} fontWeight={p.bold ? 700 : 400}>{p.text}</tspan>)}</text></g>
            )}

            {gp.heads.map((head, k) => head.xs.map((x, c) => <text key={`${k}-${c}`} x={x} y={head.y + 1} fontSize={8.5 * PT} fontWeight={700} textAnchor="middle">{g.choiceLabels[c]}</text>))}
            {gp.labels.map((l) => <text key={l.q} x={l.xRight} y={l.y + 1.05} fontSize={8.5 * PT} textAnchor="end">{l.q}</text>)}
            {gp.bubbles.map((b) => (
              <g key={`${b.q}-${b.c}`}>
                <circle cx={b.x} cy={b.y} r={g.bubbleRadius} fill="none" stroke="#000" strokeWidth={0.3} data-testid="sheet-bubble" />
                {spec.bubbleLabels === 'inside' && <text x={b.x} y={b.y + 0.8} fontSize={6.5 * PT} textAnchor="middle" fill="#8a8a8a">{g.choiceLabels[b.c]}</text>}
              </g>
            ))}
            {guide && (
              <g data-testid="sheet-marking-guide" data-layout={guide.layout}>
                <rect x={guide.box.x} y={guide.box.y} width={guide.box.w} height={guide.box.h} rx={1.4 * guide.scale} fill="#fff" stroke="#4d4d4d" strokeWidth={0.2} />
                <text x={guide.title.x} y={guide.title.y} fontSize={guide.title.sizePt * PT} fontWeight={700} textAnchor="middle">{guide.title.text}</text>
                <line x1={guide.rule.x1} x2={guide.rule.x2} y1={guide.rule.y} y2={guide.rule.y} stroke="#8c8c8c" strokeWidth={0.12} />
                {guide.rows.map((row) => (
                  <g key={row.kind}>
                    {row.circles.map((c, k) => (
                      <g key={k}>
                        {c.mark === 'half' && <path d={halfDiscPath(c.x, c.y, c.r)} fill="#000" />}
                        <circle cx={c.x} cy={c.y} r={c.r} fill={c.mark === 'correct' ? '#000' : 'none'} stroke="#000" strokeWidth={c.mark === 'correct' ? 0 : 0.21} />
                        {c.mark === 'cross' && crossLines(c.x, c.y, c.r).map(([a, b], j) => <line key={j} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="#000" strokeWidth={0.32 * guide.scale} strokeLinecap="round" />)}
                        {c.mark === 'tick' && <polyline points={tickPoints(c.x, c.y, c.r).map((p) => p.join(',')).join(' ')} fill="none" stroke="#000" strokeWidth={0.3 * guide.scale} strokeLinecap="round" strokeLinejoin="round" />}
                        {c.label && <text x={c.x} y={c.y + 0.6 * guide.scale} fontSize={4.8 * guide.scale * PT} textAnchor="middle" fill="#808080">{c.label}</text>}
                      </g>
                    ))}
                    {row.arrow && (
                      <>
                        <line x1={row.arrow.tipX + row.arrow.head * 0.6} x2={row.arrow.tailX} y1={row.arrow.y} y2={row.arrow.y} stroke="#000" strokeWidth={0.18 * guide.scale} />
                        <path d={`M ${row.arrow.tipX} ${row.arrow.y} L ${row.arrow.tipX + row.arrow.head} ${row.arrow.y - row.arrow.head * 0.55} L ${row.arrow.tipX + row.arrow.head} ${row.arrow.y + row.arrow.head * 0.55} Z`} fill="#000" />
                      </>
                    )}
                    <text x={row.label.x} y={row.label.y} fontSize={row.label.sizePt * PT} fontWeight={row.label.bold ? 700 : 400}>{row.label.text}</text>
                  </g>
                ))}
              </g>
            )}
            <text x={g.sheet.width / 2} y={g.sheet.height - 7.6} fontSize={6.5 * PT} textAnchor="middle" fill="#666">ห้ามพับ ขีดเขียน หรือทำเครื่องหมายบนสี่เหลี่ยมสีดำที่มุมกระดาษและบน QR</text>
          </g>
        )
      })}
    </svg>
  )
}
