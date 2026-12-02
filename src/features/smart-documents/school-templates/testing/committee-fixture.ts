import { c, p, picture, table, wordFile } from '../../open/testing/word-documents.ts'

/**
 * A Word file shaped like a school's curriculum-committee orders (two orders in one file, a list
 * table under each heading, Thai numerals, a date line and a signature block). Every name, school
 * and number is invented: the school's real file is never stored in the repository.
 */

const row = (n: string, name: string, position: string, role: string) => [c(n), c(name), c(position), c(role, { width: 2600 })]
const TABS = [700, 3300, 3100, 2600]
const grid = (rows: string[][]) => table(rows.map(([n, name, position, role]) => row(n, name, position, role)), TABS, { borders: false })

export const FIXTURE_PEOPLE = {
  director: 'นายสมมติ ผู้นำ',
  deputy: 'นางสมมติ รองหนึ่ง',
  a: 'นางตัวอย่าง ภาษาหนึ่ง',
  b: 'นายตัวอย่าง คำนวณหนึ่ง',
  c: 'นางสาวตัวอย่าง ภาษาสอง',
  d: 'ว่าที่ ร.ต.หญิงจำลอง ทั่วไปหนึ่ง',
  outside: 'นายภายนอก ผู้ทรงคุณวุฒิ',
}

export function committeeTemplateFile(): Promise<Uint8Array> {
  const P = FIXTURE_PEOPLE
  const body = [
    p('', { align: 'center', tail: picture(3) }),
    p('คำสั่งโรงเรียนสมมติวิทยา', { align: 'center' }),
    p('ที่     ๑๑๑   /๒๕๖๙', { align: 'center' }),
    p('เรื่อง  แต่งตั้งคณะกรรมการบริหารหลักสูตร', { align: 'center' }),
    p('____________________________', { align: 'center' }),
    p('ตามพระราชบัญญัติการศึกษาแห่งชาติ จึงแต่งตั้งคณะกรรมการบริหารหลักสูตรและงานวิชาการสถานศึกษา ดังนี้', { firstLine: 1418 }),
    grid([['๑.', P.director, 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'], ['๒.', P.deputy, 'รองผู้อำนวยการโรงเรียน', 'รองประธานกรรมการ'], ['๓.', P.a, 'หัวหน้ากลุ่มสาระฯ ภาษาไทย', 'กรรมการ'], ['๔.', P.b, 'หัวหน้าฝ่ายวิชาการ', 'กรรมการและเลขานุการ']]),
    p('หน้าที่ของคณะกรรมการบริหารหลักสูตร'),
    p('๑.\tวางแผนดำเนินงานวิชาการ', { tabs: [1134] }),
    p('สั่ง ณ วันที่ ๒๔ มิถุนายน พ.ศ. ๒๕๖๙', { left: 3600 }),
    p(''),
    p(`(${P.director})`, { left: 4320, align: 'center' }),
    p('ผู้อำนวยการโรงเรียนสมมติวิทยา', { left: 4320, align: 'center', pageBreakBefore: false }),
    p('คำสั่งโรงเรียนสมมติวิทยา', { align: 'center', pageBreakBefore: true }),
    p('ที่      ๑๑๒      /๒๕๖๙', { align: 'center' }),
    p('เรื่อง  แต่งตั้งคณะกรรมการปรับปรุงหลักสูตร', { align: 'center' }),
    p('ตามหลักสูตรแกนกลาง โรงเรียนจึงแต่งตั้งคณะกรรมการ ดังนี้', { firstLine: 1418 }),
    p('๑. คณะกรรมการที่ปรึกษา'),
    grid([['๑.๑', P.outside, 'ผู้ทรงคุณวุฒิ', 'ประธานกรรมการ'], ['๑.๒', P.director, 'ผู้อำนวยการโรงเรียน', 'กรรมการและเลขานุการ']]),
    p('มีหน้าที่ให้คำปรึกษา'),
    p('๓. คณะกรรมการดำเนินงาน'),
    p('๓.๑ กลุ่มสาระการเรียนรู้ภาษาไทย'),
    grid([['๓.๑.๑', P.a, 'ครูชำนาญการพิเศษ', 'หัวหน้ากลุ่มสาระการเรียนรู้'], ['๓.๑.๒', P.d, 'ครู', 'กรรมการ']]),
    p('๓.๒ กลุ่มสาระการเรียนรู้คณิตศาสตร์'),
    grid([['๓.๒.๑', P.b, 'ครูชำนาญการ', 'หัวหน้ากลุ่มสาระการเรียนรู้'], ['๓.๒.๒', P.c, 'ครูผู้ช่วย', 'กรรมการ']]),
    p('ทั้งนี้ ตั้งแต่บัดนี้เป็นต้นไป'),
    p('สั่ง ณ วันที่ ๒๔ มิถุนายน พ.ศ. ๒๕๖๙', { left: 3600 }),
    p(`(${P.director})`, { left: 4320, align: 'center' }),
  ].join('')
  return wordFile(body, { footer: p('') })
}
