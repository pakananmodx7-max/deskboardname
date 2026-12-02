import { c, p, picture, table, wordFile } from '../../open/testing/word-documents.ts'

/**
 * A Word file shaped like a school's activity order (template 002): committees as "name | position
 * | role" tables with numbered duties, a schedule and notes. The editable parts are highlighted
 * yellow, as the school marks them. Every name, school and date is invented.
 */

const Y = '<w:highlight w:val="yellow"/>'
/** a paragraph whose runs are highlighted (the school's yellow marks) */
const hp = (text: string, o: Parameters<typeof p>[1] = {}) => p(text, o).replace(/<w:rPr>/g, `<w:rPr>${Y}`)
const grid = (rows: string[][]) => table(rows.map((r) => r.map((x) => c(hp(x)))), [3600, 2600, 2800], { borders: false })

export const ACTIVITY_PEOPLE = { a: 'นายสมมติ ผู้นำ', b: 'นางสมมติ รองหนึ่ง', c: 'นางตัวอย่าง ภาษาหนึ่ง', d: 'นายตัวอย่าง คำนวณหนึ่ง', e: 'นางสาวตัวอย่าง ภาษาสอง' }

export function activityTemplateFile(): Promise<Uint8Array> {
  const P = ACTIVITY_PEOPLE
  const body = [
    p('', { align: 'center', tail: picture(3) }),
    p('คำสั่งโรงเรียนสมมติวิทยา', { align: 'center' }),
    hp('ที่ ๙๙/๒๕๖๙', { align: 'center' }),
    p('เรื่อง แต่งตั้งคณะกรรมการดำเนินกิจกรรมวันสำคัญ', { align: 'center' }),
    p('................................................................', { align: 'center' }),
    p('ด้วยวันที่ ๕ ธันวาคมของทุกปี เป็นวันสำคัญของชาติ โรงเรียนสมมติวิทยาจึงกำหนดจัดกิจกรรม ในวันศุกร์ที่ ๔ ธันวาคม พ.ศ. ๒๕๖๙ ณ หอประชุมโรงเรียนสมมติวิทยา เพื่อให้การดำเนินงานเป็นไปด้วยความเรียบร้อย จึงแต่งตั้งคณะกรรมการดังต่อไปนี้', { firstLine: 1418 }),
    hp('๑. คณะกรรมการอำนวยการ'),
    grid([[P.a, 'ผู้อำนวยการโรงเรียน', 'ประธานกรรมการ'], [P.b, 'ครู คศ.๓', 'กรรมการ']]),
    p('มีหน้าที่'),
    p('๑. อำนวยการ ให้คำปรึกษา', { left: 720 }),
    p('๒. คณะกรรมการฝ่ายอาคารสถานที่'),
    hp('๒.๑ ฝ่ายเตรียมสถานที่'),
    grid([[P.c, 'ครู คศ.๒', 'ประธานกรรมการ'], [P.d, 'ครูอัตราจ้าง', 'กรรมการ']]),
    p('มีหน้าที่'),
    p('๑. จัดเตรียมสถานที่', { left: 720 }),
    p('๒. ทำความสะอาดหลังเสร็จกิจกรรม', { left: 720 }),
    hp('๒.๒ ฝ่ายตกแต่งเวที'),
    grid([[P.e, 'ครู คศ.๑', 'ประธานกรรมการ'], ['นักเรียนชุมนุมศิลปะ', 'นักเรียน', 'กรรมการ']]),
    p('มีหน้าที่'),
    p('๑. ตกแต่งเวที', { left: 720 }),
    p(''),
    p('ทั้งนี้ ให้ผู้ที่ได้รับการแต่งตั้งปฏิบัติหน้าที่อย่างเต็มความสามารถ', { firstLine: 1418 }),
    p('สั่ง ณ วันที่ ๒ เดือน ธันวาคม พ.ศ. ๒๕๖๙', { left: 3600 }),
    p(`(${P.a})`, { align: 'center' }),
    p('ผู้อำนวยการโรงเรียนสมมติวิทยา', { align: 'center' }),
    p(['กิจกรรมวันสำคัญ\n', { t: 'วันศุกร์ที่ ๔ ธันวาคม พ.ศ. ๒๕๖๙' }, '\nณ ', { t: 'หอประชุมโรงเรียนสมมติวิทยา' }], { align: 'center', pageBreakBefore: true }),
    p('................................................................', { align: 'center' }),
    hp('เวลา ๐๗.๔๐ น.  กิจกรรมหน้าเสาธง'),
    hp('เวลา ๐๘.๓๐ น.  เริ่มพิธี\n          - กล่าวรายงาน'),
    p(''),
    p('หมายเหตุ กำหนดการเปลี่ยนแปลงได้ตามความเหมาะสม'),
    p('การแต่งกาย: ชุดปกติขาว'),
  ].join('')
  return wordFile(body, { footer: p('-  -', { align: 'center' }) })
}
