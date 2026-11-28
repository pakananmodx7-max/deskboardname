import JSZip from 'jszip'

/**
 * Synthetic DOCX fixtures — invented people and content only (no real
 * school records). They imitate what Word writes for Thai official
 * documents: text split over several runs, spell-check marks, revision
 * ids, tab-aligned name lists, a table, header/footer, an image, Thai and
 * Arabic numerals, complex-script font properties.
 */

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

export const FIXTURE_FONT = 'TH SarabunPSK'
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const rPr = (o: { bold?: boolean; size?: number; underline?: boolean } = {}) =>
  `<w:rPr><w:rFonts w:ascii="${FIXTURE_FONT}" w:hAnsi="${FIXTURE_FONT}" w:cs="${FIXTURE_FONT}"/>${o.bold ? '<w:b/><w:bCs/>' : ''}${o.underline ? '<w:u w:val="single"/>' : ''}<w:sz w:val="${o.size ?? 32}"/><w:szCs w:val="${o.size ?? 32}"/></w:rPr>`

/** one run; `\t` becomes a tab element */
export function run(text: string, o: { bold?: boolean; size?: number; underline?: boolean; rsid?: string } = {}): string {
  const body = text.split('\t').map((t, i) => `${i ? '<w:tab/>' : ''}${t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''}`).join('')
  return `<w:r${o.rsid ? ` w:rsidRPr="${o.rsid}"` : ''}>${rPr(o)}${body}</w:r>`
}

export interface ParaOptions { align?: 'center' | 'both' | 'left'; indent?: number; firstLine?: number; tabs?: number[]; spacingAfter?: number; keepNext?: boolean }

export function para(runs: string | string[], o: ParaOptions = {}): string {
  const tabs = o.tabs ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="left" w:pos="${t}"/>`).join('')}</w:tabs>` : ''
  const ind = o.indent !== undefined || o.firstLine !== undefined ? `<w:ind w:left="${o.indent ?? 0}"${o.firstLine ? ` w:firstLine="${o.firstLine}"` : ''}/>` : ''
  const pPr = `<w:pPr>${o.keepNext ? '<w:keepNext/>' : ''}${tabs}<w:spacing w:after="${o.spacingAfter ?? 0}" w:line="240" w:lineRule="auto"/>${ind}${o.align && o.align !== 'left' ? `<w:jc w:val="${o.align}"/>` : ''}${rPr()}</w:pPr>`
  return `<w:p w:rsidR="00A11B22" w:rsidRDefault="00A11B22">${pPr}${Array.isArray(runs) ? runs.join('') : runs}</w:p>`
}

const cell = (content: string, width: number, shade?: string) =>
  `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : ''}</w:tcPr>${content}</w:tc>`

export function table(rows: string[][], widths: number[], headerShade = 'D9E2F3'): string {
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  const grid = `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`
  const body = rows
    .map((r, i) => `<w:tr w:rsidR="00A11B22"><w:trPr><w:trHeight w:val="420"/></w:trPr>${r.map((c, j) => cell(c.startsWith('<w:p') ? c : para(run(c, { bold: i === 0 })), widths[j], i === 0 ? headerShade : undefined)).join('')}</w:tr>`)
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${grid}${body}</w:tbl>`
}

/** 1×1 px grey PNG stretched as the emblem placeholder */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkqAcAAIUAgUW0RjgAAAAASUVORK5CYII='), (c) => c.charCodeAt(0))

const emblem = (rid: string, emu = 540000) =>
  `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu}" cy="${emu}"/><wp:docPr id="1" name="emblem"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="emblem.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`

/** a second, different picture (2×1 px) used as a mock signature / foreign crest */
export const PNG_SIGNATURE = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR42mNkYPhfz8DAwAAABQABAKf1yQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))

/** an inline picture run; `rid` must be a relationship of the part it is placed in */
export const picture = (rid: string, emu = 540000) => emblem(rid, emu)

export async function buildDocx(body: string, o: { header?: string; footer?: string; letter?: boolean; signature?: boolean; headerLogo?: boolean } = {}): Promise<Uint8Array> {
  const zip = new JSZip()
  const date = new Date(Date.UTC(2000, 0, 1))
  const add = (path: string, data: string | Uint8Array) => zip.file(path, data, { date })
  const size = o.letter ? '<w:pgSz w:w="12240" w:h="15840"/>' : '<w:pgSz w:w="11906" w:h="16838"/>'
  const refs = `${o.header ? '<w:headerReference w:type="default" r:id="rId3"/>' : ''}${o.footer ? '<w:footerReference w:type="default" r:id="rId4"/>' : ''}`
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${o.header ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}${o.footer ? '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' : ''}</Types>`)
  add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  add('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>${o.signature ? '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/>' : ''}${o.header ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}${o.footer ? '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' : ''}</Relationships>`)
  add('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FIXTURE_FONT}" w:hAnsi="${FIXTURE_FONT}" w:cs="${FIXTURE_FONT}"/><w:sz w:val="32"/><w:szCs w:val="32"/><w:lang w:val="en-US" w:bidi="th-TH"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`)
  add('word/media/image1.png', PNG)
  if (o.signature || o.headerLogo) add('word/media/image2.png', PNG_SIGNATURE)
  if (o.headerLogo && o.header) add('word/_rels/header1.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image2.png"/></Relationships>')
  if (o.header) add('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${W}>${o.header}</w:hdr>`)
  if (o.footer) add('word/footer1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr ${W}>${o.footer}</w:ftr>`)
  add('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}<w:sectPr w:rsidR="00A11B22">${refs}${size}<w:pgMar w:top="1440" w:right="1134" w:bottom="1134" w:left="1701" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

// ── Fixture 1: committee appointment order (tab-aligned lists, like the school's orders) ──

export interface MockMember { name: string; surname: string; position: string; role: string }
export interface MockGroup { title: string; members: MockMember[]; duties: string[] }

export const MOCK_GROUPS: MockGroup[] = [
  {
    title: 'คณะกรรมการอำนวยการ',
    members: [
      { name: 'นายสมมติ', surname: 'ตัวอย่างดี', position: 'ผู้อำนวยการโรงเรียน', role: 'ประธานกรรมการ' },
      { name: 'นางสาวจำลอง', surname: 'ทดสอบกิจ', position: 'ครู ชำนาญการพิเศษ', role: 'กรรมการ' },
      { name: 'ว่าที่ร้อยตรีทดลอง', surname: 'สมมุติฐาน', position: 'ครู ชำนาญการ', role: 'กรรมการและเลขานุการ' },
    ],
    duties: ['วางแผน กำกับ ดูแล และให้คำปรึกษาแก่คณะกรรมการฝ่ายต่าง ๆ', 'แก้ไขปัญหาอุปสรรคให้การดำเนินงานเป็นไปด้วยความเรียบร้อย'],
  },
  {
    title: 'คณะกรรมการฝ่ายสถานที่',
    members: [
      { name: 'นายตัวอย่าง', surname: 'ไม่มีจริง', position: 'ครู', role: 'ประธานกรรมการ' },
      { name: 'นางสมมุติ', surname: 'นามสมมติ', position: 'ครูผู้ช่วย', role: 'กรรมการและเลขานุการ' },
    ],
    duties: ['จัดเตรียมสถานที่ โต๊ะ เก้าอี้ และเครื่องเสียงให้พร้อม'],
  },
]

const TABS = [3686, 6521]
const memberPara = (g: number, i: number, m: MockMember) =>
  // name is deliberately split over three runs with a spell-check mark, as Word does
  para([run(`${g}.${i} `), run(m.name.slice(0, 3), { rsid: '00C3D4E5' }), '<w:proofErr w:type="spellStart"/>', run(m.name.slice(3)), '<w:proofErr w:type="spellEnd"/>', run(` ${m.surname}`), run(`\t${m.position}`), run(`\t${m.role}`)], { indent: 720, tabs: TABS })

export function orderBody(groups: MockGroup[] = MOCK_GROUPS, o: { school?: string; number?: string; year?: string; date?: string; signer?: string; signerPosition?: string } = {}): string {
  const school = o.school ?? 'โรงเรียนตัวอย่างวิทยา'
  const year = o.year ?? '๒๕๖๘'
  const out: string[] = [
    para(emblem('rId2'), { align: 'center' }),
    para(run(`คำสั่ง${school}`), { align: 'center' }),
    para([run('ที่ '), run(o.number ?? '๔๕'), run(' / '), run(year)], { align: 'center' }),
    para([run('เรื่อง  แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมวันสำคัญ ประจำปีการศึกษา '), run(year)], { align: 'center' }),
    para(run('......................................'), { align: 'center' }),
    para([run('ด้วย '), run(school), run(' กำหนดจัดกิจกรรมวันสำคัญ ประจำปีการศึกษา '), run(year), run(' ในวันที่ '), run(o.date ?? '๑๒ สิงหาคม พ.ศ. ๒๕๖๘'), run(' เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดำเนินงาน ดังนี้')], { align: 'both', firstLine: 1134 }),
  ]
  groups.forEach((g, gi) => {
    out.push(para(run(`${gi + 1}. ${g.title}`, { bold: true }), { keepNext: true }))
    g.members.forEach((m, mi) => out.push(memberPara(gi + 1, mi + 1, m)))
    out.push(para(run('มีหน้าที่', { bold: true, underline: true }), { indent: 720 }))
    g.duties.forEach((d, di) => out.push(para([run(`${di + 1}. `), run(d)], { indent: 1440, align: 'both' })))
  })
  out.push(
    para(run('ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ เพื่อให้เกิดผลดีแก่ทางราชการ'), { align: 'both', firstLine: 1134 }),
    para([run('สั่ง ณ วันที่ '), run(o.date ?? '๑ สิงหาคม พ.ศ. ๒๕๖๘')], { indent: 2835, spacingAfter: 480 }),
    para([run('('), run(o.signer ?? 'นายสมมติ ตัวอย่างดี'), run(')')], { align: 'center' }),
    para(run(o.signerPosition ?? `ผู้อำนวยการ${school}`), { align: 'center' }),
  )
  return out.join('')
}

export function buildOrderDocx(o: Parameters<typeof orderBody>[1] & { groups?: MockGroup[] } = {}): Promise<Uint8Array> {
  return buildDocx(orderBody(o.groups, o), {
    header: para(run(o.school ?? 'โรงเรียนตัวอย่างวิทยา', { size: 24 }), { align: 'center' }),
    footer: para([run('ปีการศึกษา ', { size: 24 }), run(o.year ?? '๒๕๖๘', { size: 24 })], { align: 'center' }),
  })
}

// ── Fixture 2: exam paper (header table + numbered questions with four choices) ──

export interface MockQuestion { text: string; choices: string[]; score?: number }

export const MOCK_QUESTIONS: MockQuestion[] = [
  { text: 'ข้อใดเป็นจำนวนเฉพาะ', choices: ['4', '6', '7', '9'] },
  { text: 'ผลบวกของ 12 กับ 30 เท่ากับเท่าใด', choices: ['32', '42', '52', '62'] },
  { text: 'รูปสามเหลี่ยมมีมุมภายในรวมกันกี่องศา', choices: ['90', '180', '270', '360'] },
]

export function examBody(questions: MockQuestion[] = MOCK_QUESTIONS, o: { school?: string; year?: string; subject?: string; fullScore?: string } = {}): string {
  const head = table(
    [
      ['รายการ', 'รายละเอียด'],
      ['วิชา', o.subject ?? 'คณิตศาสตร์พื้นฐาน'],
      ['ปีการศึกษา', o.year ?? '2568'],
      ['คะแนนเต็ม', o.fullScore ?? '3'],
    ],
    [2600, 6400],
  )
  const out = [
    para(run(`แบบทดสอบปลายภาค ${o.school ?? 'โรงเรียนตัวอย่างวิทยา'}`, { bold: true, size: 36 }), { align: 'center', spacingAfter: 120 }),
    head,
    para(run('คำชี้แจง ให้นักเรียนเลือกคำตอบที่ถูกต้องที่สุดเพียงข้อเดียว', { bold: true }), { spacingAfter: 120 }),
  ]
  questions.forEach((q, i) => {
    out.push(para([run(`${i + 1}. `), run(q.text)], { indent: 0, keepNext: true }))
    out.push(para(q.choices.map((c, k) => run(`${k ? '\t' : ''}${'กขคง'[k]}. ${c}`)), { indent: 567, tabs: [2800, 5000, 7200], spacingAfter: 120 }))
  })
  return out.join('')
}

export function buildExamDocx(o: Parameters<typeof examBody>[1] & { questions?: MockQuestion[] } = {}): Promise<Uint8Array> {
  return buildDocx(examBody(o.questions, o), { footer: para(run('หน้า 1', { size: 24 }), { align: 'center' }) })
}
