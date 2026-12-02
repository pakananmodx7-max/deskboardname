import JSZip from 'jszip'

/**
 * Word files shaped like the documents a Thai school really uses, for the Open Document tests.
 * Everything in them is invented (schools, people, numbers). They are written the way Microsoft
 * Word writes them: text split into several runs, complex-script font properties, styles with
 * inheritance, automatic numbering, tab stops, merged table cells, pictures, header and footer,
 * several sections (landscape, two newspaper columns) and page breaks.
 */

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export interface R { t: string; b?: boolean; i?: boolean; u?: boolean; sz?: number; font?: string }
type Runs = string | (string | R)[]

const rPr = (r: Partial<R>) =>
  `<w:rPr>${r.font ? `<w:rFonts w:ascii="${r.font}" w:hAnsi="${r.font}" w:cs="${r.font}"/>` : ''}${r.b ? '<w:b/><w:bCs/>' : ''}${r.i ? '<w:i/><w:iCs/>' : ''}${r.u ? '<w:u w:val="single"/>' : ''}${r.sz ? `<w:sz w:val="${r.sz * 2}"/><w:szCs w:val="${r.sz * 2}"/>` : ''}<w:cs/></w:rPr>`

/** Word splits text at spell-check and revision marks: long plain runs are split in two here as well */
function runXml(r: R): string {
  const body = (t: string) => t.split(/(\t|\n)/).map((x) => (x === '\t' ? '<w:tab/>' : x === '\n' ? '<w:br/>' : x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('')
  const half = r.t.length > 24 && !/[\t\n]/.test(r.t) ? r.t.indexOf(' ', Math.floor(r.t.length / 2)) : -1
  if (half > 0) return `<w:r w:rsidR="00B2C3D4">${rPr(r)}${body(r.t.slice(0, half))}</w:r><w:proofErr w:type="spellStart"/><w:r w:rsidRPr="00E5F6A7">${rPr(r)}${body(r.t.slice(half))}</w:r><w:proofErr w:type="spellEnd"/>`
  return `<w:r>${rPr(r)}${body(r.t)}</w:r>`
}

export interface P {
  align?: 'center' | 'both' | 'right' | 'thaiDistribute'
  left?: number; firstLine?: number; hanging?: number
  tabs?: number[]
  before?: number; after?: number
  style?: string
  num?: { id: number; level?: number }
  keepNext?: boolean
  pageBreakBefore?: boolean
  /** extra XML placed after the runs (a picture, a section break) */
  tail?: string
  /** a section ends with this paragraph (its sectPr) */
  section?: string
}

export function p(runs: Runs, o: P = {}): string {
  const list = typeof runs === 'string' ? [runs] : runs
  const pPr = [
    o.style ? `<w:pStyle w:val="${o.style}"/>` : '',
    o.keepNext ? '<w:keepNext/>' : '',
    o.pageBreakBefore ? '<w:pageBreakBefore/>' : '',
    o.num ? `<w:numPr><w:ilvl w:val="${o.num.level ?? 0}"/><w:numId w:val="${o.num.id}"/></w:numPr>` : '',
    o.tabs ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join('')}</w:tabs>` : '',
    o.before !== undefined || o.after !== undefined ? `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 0}"/>` : '',
    o.left !== undefined || o.firstLine !== undefined || o.hanging !== undefined ? `<w:ind w:left="${o.left ?? 0}"${o.firstLine ? ` w:firstLine="${o.firstLine}"` : ''}${o.hanging ? ` w:hanging="${o.hanging}"` : ''}/>` : '',
    o.align ? `<w:jc w:val="${o.align}"/>` : '',
    o.section ?? '',
  ].join('')
  return `<w:p w:rsidR="00A1B2C3" w:rsidRDefault="00A1B2C3">${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${list.map((x) => (typeof x === 'string' ? (x.startsWith('<w:') ? x : runXml({ t: x })) : runXml(x))).join('')}${o.tail ?? ''}</w:p>`
}

export interface Cell { paras: string[]; span?: number; vMerge?: 'restart' | 'continue'; shade?: string; width?: number }
export const c = (content: string | string[], o: Omit<Cell, 'paras'> = {}): Cell => ({ paras: (Array.isArray(content) ? content : [content]).map((x) => (x.startsWith('<w:p') ? x : p(x))), ...o })

export function table(rows: (Cell | string)[][], widths: number[], o: { borders?: boolean; headerRow?: boolean } = {}): string {
  const borders = o.borders === false ? '' : `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')}</w:tblBorders>`
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  const body = rows.map((row, ri) => {
    let col = 0
    const cells = row.map((raw) => {
      const cell = typeof raw === 'string' ? c(raw) : raw
      const w = cell.width ?? widths.slice(col, col + (cell.span ?? 1)).reduce((a, b) => a + b, 0)
      col += cell.span ?? 1
      const tcPr = `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${cell.span ? `<w:gridSpan w:val="${cell.span}"/>` : ''}${cell.vMerge ? `<w:vMerge${cell.vMerge === 'restart' ? ' w:val="restart"' : ''}/>` : ''}${cell.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${cell.shade}"/>` : ''}</w:tcPr>`
      return `<w:tc>${tcPr}${cell.paras.join('') || '<w:p/>'}</w:tc>`
    }).join('')
    return `<w:tr w:rsidR="00A1B2C3">${o.headerRow && ri === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells}</w:tr>`
  }).join('')
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/>${borders}<w:tblLook w:val="04A0"/></w:tblPr>${grid}${body}</w:tbl>`
}

/** an inline picture (the image part is rId20) */
export const picture = (cm = 3) => {
  const emu = Math.round(cm * 360000)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu}" cy="${emu}"/><wp:docPr id="1" name="ตราครุฑ"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="garuda.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId20"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

/** a PAGE field, as Word writes it */
export const pageField = '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkqAcAAIUAgUW0RjgAAAAASUVORK5CYII='), (ch) => ch.charCodeAt(0))

export const sectPr = (o: { landscape?: boolean; cols?: number; type?: 'continuous' | 'nextPage'; header?: boolean; footer?: boolean; margins?: [number, number, number, number] } = {}) => {
  const [top, right, bottom, left] = o.margins ?? [1440, 1134, 1134, 1701]
  return `<w:sectPr>${o.header ? '<w:headerReference w:type="default" r:id="rId11"/>' : ''}${o.footer ? '<w:footerReference w:type="default" r:id="rId12"/>' : ''}${o.type ? `<w:type w:val="${o.type}"/>` : ''}${o.landscape ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>'}<w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="709" w:footer="709" w:gutter="0"/>${o.cols ? `<w:cols w:num="${o.cols}" w:space="425"/>` : '<w:cols w:space="708"/>'}</w:sectPr>`
}

const STYLES = (font: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:eastAsia="Times New Roman" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="th-TH"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="60"/></w:pPr><w:rPr><w:b/><w:bCs/><w:sz w:val="34"/><w:szCs w:val="34"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="auto"/></w:tblBorders></w:tblPr></w:style>
</w:styles>`

/** numId 1: "1." / "1.1" decimal; numId 2: Thai digits "๑)" ; numId 3: bullet; numId 4: Thai letters "ก." */
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1.%2"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1080" w:hanging="500"/></w:pPr></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="thaiNumbers"/><w:lvlText w:val="%1)"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1134" w:hanging="425"/></w:pPr></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1080" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="thaiLetters"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="1134" w:hanging="425"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="3"/></w:num>
</w:numbering>`

export async function wordFile(body: string, o: { header?: string; footer?: string; font?: string; finalSection?: string } = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  const date = new Date(Date.UTC(2000, 0, 1))
  const add = (path: string, data: string | Uint8Array) => zip.file(path, data, { date })
  const font = o.font ?? 'TH SarabunPSK'
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>${o.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${o.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}</Types>`)
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  add('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId20" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>${o.header ? '<Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${o.footer ? '<Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>`)
  add('word/styles.xml', STYLES(font))
  add('word/numbering.xml', NUMBERING)
  add('word/media/image1.png', PNG)
  if (o.header) add('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}>${o.header}</w:hdr>`)
  if (o.footer) add('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${NS}>${o.footer}</w:ftr>`)
  add('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${body}${o.finalSection ?? sectPr({ header: !!o.header, footer: !!o.footer })}</w:body></w:document>`)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// ───────────────────────── 1. คำสั่งแต่งตั้งคณะกรรมการ ─────────────────────────

export const ORDER_PEOPLE = [
  ['นายสมมติ ผู้นำ', 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'],
  ['นางสมมติ รองหนึ่ง', 'รองผู้อำนวยการโรงเรียน', 'รองประธานกรรมการ'],
  ['นางตัวอย่าง ภาษาหนึ่ง', 'ครู วิทยฐานะครูชำนาญการพิเศษ', 'กรรมการ'],
  ['นายตัวอย่าง คำนวณหนึ่ง', 'ครู วิทยฐานะครูชำนาญการ', 'กรรมการและเลขานุการ'],
] as const

export function orderDocument(): Promise<Uint8Array> {
  const tabs = [1134, 4253, 7088]
  const person = (n: string, [name, position, role]: readonly string[]) => p([`${n}\t${name}`, `\t${position}\t${role}`], { tabs, left: 567 })
  const body = [
    p([''], { align: 'center', tail: picture(3) }),
    p([{ t: 'คำสั่งโรงเรียนสมมติวิทยา', b: true, sz: 18 }], { align: 'center' }),
    p([{ t: 'ที่ ', b: true }, { t: '๑๒๓/๒๕๖๙', b: true }], { align: 'center' }),
    p([{ t: 'เรื่อง ', b: true }, { t: 'แต่งตั้งคณะกรรมการดำเนินงานจัดงานวันวิทยาศาสตร์ ประจำปีการศึกษา ๒๕๖๙', b: true }], { align: 'center' }),
    p('-------------------------------', { align: 'center', after: 120 }),
    p('ด้วยโรงเรียนสมมติวิทยา กำหนดจัดงานวันวิทยาศาสตร์ ในวันที่ ๑๘ สิงหาคม ๒๕๖๙ ณ หอประชุมโรงเรียน เพื่อส่งเสริมให้นักเรียนมีเจตคติที่ดีต่อวิทยาศาสตร์', { align: 'thaiDistribute', firstLine: 1418 }),
    p('อาศัยอำนาจตามความในมาตรา ๓๙ แห่งพระราชบัญญัติระเบียบบริหารราชการกระทรวงศึกษาธิการ พ.ศ. ๒๕๔๖ จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังนี้', { align: 'thaiDistribute', firstLine: 1418, after: 120 }),
    p([{ t: '๑. คณะกรรมการอำนวยการ', b: true }], { left: 567 }),
    ...ORDER_PEOPLE.map((x, i) => person(`๑.${'๑๒๓๔'[i]}`, x)),
    p([{ t: 'มีหน้าที่', b: true }, ' ให้คำปรึกษา แนะนำ อำนวยความสะดวก และแก้ไขปัญหาในการดำเนินงาน'], { left: 567, firstLine: 567, after: 120 }),
    p([{ t: '๒. คณะกรรมการฝ่ายสถานที่', b: true }], { left: 567 }),
    table(
      [
        [c('ที่', { shade: 'D9D9D9' }), c('ชื่อ - สกุล', { shade: 'D9D9D9' }), c('ตำแหน่ง', { shade: 'D9D9D9' }), c('หน้าที่', { shade: 'D9D9D9' })],
        ['๑', 'นายจำลอง ทั่วไปสอง', 'ครู', 'ประธานกรรมการ'],
        ['๒', 'นางจำลอง ทั่วไปหนึ่ง', 'ครู', 'กรรมการ'],
        ['๓', 'นางสาวตัวอย่าง ภาษาสอง', 'ครูผู้ช่วย', 'กรรมการและเลขานุการ'],
      ],
      [700, 3300, 2700, 2300], { headerRow: true },
    ),
    p([{ t: 'มีหน้าที่', b: true }, ' จัดเตรียมสถานที่ เวที เครื่องเสียง และดูแลความเรียบร้อยหลังเสร็จงาน'], { left: 567, firstLine: 567, before: 120, after: 120 }),
    p('ทั้งนี้ ตั้งแต่บัดนี้เป็นต้นไป', { firstLine: 1418 }),
    p('สั่ง ณ วันที่ ๑ สิงหาคม พ.ศ. ๒๕๖๙', { left: 3600, before: 240 }),
    p('', { after: 600 }),
    p('(นายสมมติ ผู้นำ)', { left: 4320, align: 'center' }),
    p('ผู้อำนวยการโรงเรียนสมมติวิทยา', { left: 4320, align: 'center' }),
  ].join('')
  return wordFile(body)
}

// ───────────────────────── 2. หนังสือราชการภายนอก ─────────────────────────

export function letterDocument(): Promise<Uint8Array> {
  const body = [
    p([{ t: 'ที่ ศธ ๐๔๐๙๙.๙๙/๕๕๕' }, '\t'], { tabs: [5670], tail: picture(3) }),
    p('โรงเรียนสมมติวิทยา', { left: 5670 }),
    p('ตำบลตัวอย่าง อำเภอเมือง', { left: 5670 }),
    p('จังหวัดสมมติ ๙๙๐๐๐', { left: 5670, after: 120 }),
    p('๒ ธันวาคม ๒๕๖๙', { left: 4536, after: 120 }),
    p([{ t: 'เรื่อง', b: false }, '\tขอความอนุเคราะห์ใช้สถานที่จัดกิจกรรมค่ายวิทยาศาสตร์'], { tabs: [567], after: 120 }),
    p(['เรียน', '\tผู้อำนวยการศูนย์วิทยาศาสตร์ตัวอย่าง'], { tabs: [567], after: 120 }),
    p(['สิ่งที่ส่งมาด้วย', '\tโครงการค่ายวิทยาศาสตร์ จำนวน ๑ ชุด'], { tabs: [1418], after: 120 }),
    p('ด้วยโรงเรียนสมมติวิทยา มีกำหนดจัดกิจกรรมค่ายวิทยาศาสตร์สำหรับนักเรียนชั้นมัธยมศึกษาปีที่ ๓ จำนวน ๑๒๐ คน ระหว่างวันที่ ๑๕ – ๑๖ มกราคม ๒๕๗๐ เพื่อให้นักเรียนได้เรียนรู้จากการปฏิบัติจริง', { align: 'thaiDistribute', firstLine: 1418 }),
    p('ในการนี้ โรงเรียนจึงขอความอนุเคราะห์ใช้ห้องปฏิบัติการและลานกิจกรรมของศูนย์ฯ ตามวันเวลาดังกล่าว', { align: 'thaiDistribute', firstLine: 1418, after: 120 }),
    p('จึงเรียนมาเพื่อโปรดพิจารณาให้ความอนุเคราะห์ ขอขอบคุณมา ณ โอกาสนี้', { firstLine: 1418, after: 240 }),
    p('ขอแสดงความนับถือ', { left: 4536, align: 'center', after: 600 }),
    p('(นายสมมติ ผู้นำ)', { left: 4536, align: 'center' }),
    p('ผู้อำนวยการโรงเรียนสมมติวิทยา', { left: 4536, align: 'center', after: 480 }),
    p('กลุ่มบริหารวิชาการ'),
    p('โทร. ๐ ๙๙๙๙ ๙๙๙๙'),
  ].join('')
  return wordFile(body, { footer: p([{ t: 'สร้างสรรค์ศิษย์ให้เป็นคนดี', i: true, sz: 12 }], { align: 'center' }) })
}

// ───────────────────────── 3. แบบเสนอโครงการ (numbering, a budget table, a landscape page) ─────────────────────────

export function proposalDocument(): Promise<Uint8Array> {
  const body = [
    p('แบบเสนอโครงการ', { style: 'Title' }),
    p([{ t: 'ชื่อโครงการ', b: true }, '\tพัฒนาทักษะการอ่านภาษาไทย'], { tabs: [2268] }),
    p([{ t: 'สนองกลยุทธ์', b: true }, '\tกลยุทธ์ที่ ๒ พัฒนาคุณภาพผู้เรียน'], { tabs: [2268] }),
    p([{ t: 'ผู้รับผิดชอบ', b: true }, '\tนางตัวอย่าง ภาษาหนึ่ง'], { tabs: [2268] }),
    p([{ t: 'ระยะเวลา', b: true }, '\tพฤษภาคม ๒๕๖๙ – มีนาคม ๒๕๗๐'], { tabs: [2268], after: 120 }),
    p('หลักการและเหตุผล', { style: 'Heading1', num: { id: 1 } }),
    p('การอ่านเป็นทักษะพื้นฐานของการเรียนรู้ทุกสาระ ผลการประเมินปีที่ผ่านมาพบว่านักเรียนบางส่วนยังอ่านจับใจความไม่คล่อง โรงเรียนจึงจัดทำโครงการนี้ขึ้น', { align: 'thaiDistribute', firstLine: 720 }),
    p('วัตถุประสงค์', { style: 'Heading1', num: { id: 1 } }),
    p('เพื่อพัฒนาทักษะการอ่านจับใจความของนักเรียน', { num: { id: 2 } }),
    p('เพื่อส่งเสริมนิสัยรักการอ่าน', { num: { id: 2 } }),
    p('เป้าหมาย', { style: 'Heading1', num: { id: 1 } }),
    p('เชิงปริมาณ นักเรียนชั้น ม.๑ – ม.๓ จำนวน ๓๖๐ คน', { num: { id: 1, level: 1 } }),
    p('เชิงคุณภาพ นักเรียนร้อยละ ๘๐ มีผลการอ่านผ่านเกณฑ์', { num: { id: 1, level: 1 } }),
    p('กิจกรรมและงบประมาณ', { style: 'Heading1', num: { id: 1 }, section: sectPr() }),
    table(
      [
        [c('ที่', { vMerge: 'restart', shade: 'D9D9D9' }), c('กิจกรรม', { vMerge: 'restart', shade: 'D9D9D9' }), c('งบประมาณ (บาท)', { span: 3, shade: 'D9D9D9' }), c('ระยะเวลา', { vMerge: 'restart', shade: 'D9D9D9' })],
        [c('', { vMerge: 'continue' }), c('', { vMerge: 'continue' }), c('ค่าตอบแทน', { shade: 'D9D9D9' }), c('ค่าใช้สอย', { shade: 'D9D9D9' }), c('ค่าวัสดุ', { shade: 'D9D9D9' }), c('', { vMerge: 'continue' })],
        ['๑', 'อ่านทุกวันวันละ ๑๕ นาที', '-', '-', '๕,๐๐๐', 'ตลอดปี'],
        ['๒', 'ประกวดเล่าเรื่องจากหนังสือ', '๒,๐๐๐', '๑,๐๐๐', '๑,๕๐๐', 'สิงหาคม ๒๕๖๙'],
        [c('รวม', { span: 2 }), '๒,๐๐๐', '๑,๐๐๐', '๖,๕๐๐', ''],
      ],
      [700, 4800, 2000, 2000, 2000, 2800], { headerRow: true },
    ),
    p('', { section: sectPr({ landscape: true, type: 'nextPage' }) }),
    p('การประเมินผล', { style: 'Heading1', num: { id: 1 } }),
    p('ประเมินจากแบบทดสอบการอ่านก่อนและหลังเข้าร่วมกิจกรรม', { num: { id: 3 } }),
    p('ผลที่คาดว่าจะได้รับ', { style: 'Heading1', num: { id: 1 } }),
    p('นักเรียนอ่านจับใจความได้ดีขึ้นและรักการอ่าน', { firstLine: 720, after: 480 }),
    p(['ลงชื่อ', '..................................', 'ผู้เสนอโครงการ'], { align: 'center' }),
    p('(นางตัวอย่าง ภาษาหนึ่ง)', { align: 'center' }),
  ].join('')
  return wordFile(body, { header: p([{ t: 'โครงการปีงบประมาณ ๒๕๗๐', sz: 12 }], { align: 'right' }), footer: p(['หน้า ', pageField], { align: 'center' }) })
}

// ───────────────────────── 4. เอกสารตาราง (multi-page duty roster) ─────────────────────────

export const ROSTER_NAMES = ['นายสมมติ ผู้นำ', 'นางสมมติ รองหนึ่ง', 'นางตัวอย่าง ภาษาหนึ่ง', 'นายตัวอย่าง คำนวณหนึ่ง', 'นางสาวตัวอย่าง ภาษาสอง', 'นายจำลอง ทั่วไปสอง', 'นางจำลอง ทั่วไปหนึ่ง']

export function rosterDocument(): Promise<Uint8Array> {
  const days = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์']
  const rows: (Cell | string)[][] = [[c('สัปดาห์ที่', { shade: 'BFBFBF' }), c('วัน', { shade: 'BFBFBF' }), c('ครูเวรประจำวัน', { shade: 'BFBFBF' }), c('จุดดูแล', { shade: 'BFBFBF' }), c('ลงชื่อ', { shade: 'BFBFBF' })]]
  for (let week = 1; week <= 8; week++) {
    days.forEach((day, d) => rows.push([d === 0 ? c(String(week), { vMerge: 'restart' }) : c('', { vMerge: 'continue' }), day, ROSTER_NAMES[(week + d) % ROSTER_NAMES.length], d % 2 ? 'ประตูหลัง' : 'ประตูหน้า', '']))
  }
  const body = [
    p([{ t: 'ตารางเวรประจำวัน ภาคเรียนที่ ๒ ปีการศึกษา ๒๕๖๙', b: true, sz: 18 }], { align: 'center' }),
    p('โรงเรียนสมมติวิทยา', { align: 'center', after: 120 }),
    table(rows, [1300, 1500, 3200, 1800, 1500], { headerRow: true }),
    p('หมายเหตุ หากไม่สามารถอยู่เวรได้ ให้แลกเวรและแจ้งฝ่ายบริหารทั่วไปล่วงหน้า', { before: 120 }),
  ].join('')
  return wordFile(body, { header: p([{ t: 'ฝ่ายบริหารทั่วไป', sz: 12 }], { align: 'right' }) })
}

// ───────────────────────── 5. ข้อสอบสองคอลัมน์ + กระดาษคำตอบ ─────────────────────────

export const EXAM_QUESTIONS = [
  { q: 'ข้อใดเป็นสิ่งมีชีวิต', ch: ['ก้อนหิน', 'ต้นมะม่วง', 'น้ำ', 'อากาศ'] },
  { q: 'พืชสร้างอาหารได้จากกระบวนการใด', ch: ['การหายใจ', 'การคายน้ำ', 'การสังเคราะห์ด้วยแสง', 'การลำเลียง'] },
  { q: 'หน่วยที่เล็กที่สุดของสิ่งมีชีวิตคือข้อใด', ch: ['เซลล์', 'อวัยวะ', 'เนื้อเยื่อ', 'ระบบอวัยวะ'] },
  { q: 'ข้อใดเป็นแหล่งพลังงานหลักของโลก', ch: ['ดวงจันทร์', 'ดวงอาทิตย์', 'ลม', 'น้ำ'] },
  { q: 'น้ำเดือดที่อุณหภูมิกี่องศาเซลเซียส', ch: ['๕๐', '๘๐', '๑๐๐', '๑๒๐'] },
  { q: 'สารใดละลายน้ำได้ดีที่สุด', ch: ['น้ำตาล', 'ทราย', 'น้ำมัน', 'ดินเหนียว'] },
]

export function examDocument(): Promise<Uint8Array> {
  const thai = (n: number) => String(n).replace(/\d/g, (d) => '๐๑๒๓๔๕๖๗๘๙'[Number(d)])
  const header = table(
    [
      [c([p([{ t: 'แบบทดสอบกลางภาค วิชาวิทยาศาสตร์ ว๒๑๑๐๑', b: true }], { align: 'center' })], { span: 3 })],
      ['ชั้นมัธยมศึกษาปีที่ ๑', 'เวลา ๖๐ นาที', 'คะแนนเต็ม ๒๐ คะแนน'],
      [c('ชื่อ – สกุล ..............................................', { span: 2 }), 'เลขที่ ........ ห้อง ........'],
    ],
    [3600, 2700, 2700],
  )
  const questions = EXAM_QUESTIONS.flatMap((x, i) => [
    p(`${thai(i + 1)}. ${x.q}`, { keepNext: true, hanging: 397, left: 397 }),
    ...x.ch.map((choice, k) => p(`${'กขคง'[k]}. ${choice}`, { left: 680, keepNext: k < 3, after: k === 3 ? 80 : 0 })),
  ])
  const sheet = table(
    [['ข้อ', 'ก', 'ข', 'ค', 'ง'], ...EXAM_QUESTIONS.map((_, i) => [thai(i + 1), '', '', '', ''])],
    [1200, 900, 900, 900, 900], { headerRow: true },
  )
  const body = [
    p([{ t: 'โรงเรียนสมมติวิทยา', b: true, sz: 18 }], { align: 'center' }),
    header,
    p([{ t: 'คำชี้แจง', b: true, u: true }], { before: 120 }),
    p('ข้อสอบมี ๒ ตอน รวม ๒๐ คะแนน', { num: { id: 2 } }),
    p('ตอนที่ ๑ ให้เลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว แล้วทำเครื่องหมาย × ลงในกระดาษคำตอบ', { num: { id: 2 } }),
    p('ห้ามนำเอกสารใด ๆ เข้าห้องสอบ', { num: { id: 2 } }),
    p([{ t: 'ตอนที่ ๑ แบบเลือกตอบ', b: true }, { t: ' (๖ ข้อ ๖ คะแนน)', b: true }], { before: 120, keepNext: true, section: sectPr({ type: 'continuous', margins: [1134, 1134, 1134, 1134] }) }),
    ...questions,
    p('', { section: sectPr({ type: 'continuous', cols: 2, margins: [1134, 1134, 1134, 1134] }) }),
    p([{ t: 'ตอนที่ ๒ แบบเขียนตอบ', b: true }, { t: ' (๒ ข้อ ๑๔ คะแนน)', b: true }], { before: 120 }),
    p('๑. จงอธิบายความแตกต่างระหว่างเซลล์พืชและเซลล์สัตว์ (๗ คะแนน)'),
    p('............................................................................................................................................'),
    p('๒. จงยกตัวอย่างการนำความรู้เรื่องการละลายไปใช้ในชีวิตประจำวัน (๗ คะแนน)'),
    p('............................................................................................................................................'),
    p([{ t: 'กระดาษคำตอบ ตอนที่ ๑', b: true, sz: 18 }], { align: 'center', pageBreakBefore: true }),
    p('ชื่อ – สกุล .................................................. เลขที่ ........', { align: 'center', after: 120 }),
    sheet,
    p('คะแนนที่ได้ ........ / ๖', { before: 120, align: 'right' }),
  ].join('')
  return wordFile(body, { footer: p([{ t: 'ข้อสอบวิทยาศาสตร์ ม.๑', sz: 12 }], { align: 'center' }), finalSection: sectPr({ footer: true, margins: [1134, 1134, 1134, 1134] }) })
}

export const WORD_DOCUMENTS = {
  order: orderDocument,
  letter: letterDocument,
  proposal: proposalDocument,
  roster: rosterDocument,
  exam: examDocument,
} as const
export type WordDocumentKind = keyof typeof WORD_DOCUMENTS
