import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces'

import { a4Document, bodyCell, createPdfBlob, GRID_LAYOUT, headerCell, keepTogether, signatureBlock, th } from '@/lib/export/thai-pdf'

import { formatCents } from '../written-scores/model'
import { fullName, objectiveText, REASON_LABEL, statusText, writtenText, type CenterStudent } from './model'

/**
 * รายงานผลคะแนนสอบเป็น PDF (A4 แนวนอน, ฟอนต์ไทยฝังในไฟล์) ให้ครูพิมพ์หรือส่งต่อเอง
 * เช่น วิชาที่ไม่ได้อยู่ในรายวิชาของครูในระบบ จึงบันทึกลงสมุดคะแนนหรือเผยแพร่ผ่านระบบไม่ได้
 *
 * ใช้ข้อมูลชุดเดียวกับตารางและไฟล์ CSV ของหน้าจัดการคะแนน: คะแนนรวมแสดงเฉพาะเมื่อครบทุกส่วน
 * คะแนนเบื้องต้นที่ยังไม่ครบไม่ถูกพิมพ์เป็นคะแนน ไฟล์นี้ไม่เขียนอะไรลงฐานข้อมูลและไม่เผยแพร่คะแนน
 * แต่ละห้องขึ้นหน้าใหม่ เพื่อแยกส่งให้แต่ละห้องหรือแต่ละครูได้
 */

export interface ScoreReportMeta {
  title: string
  subjectName: string | null
  subjectCode: string | null
  examTypeLabel: string | null
  termLabel: string | null
  examDate: string | null // ISO date
  maxScore: number // hundredths
  objectiveMax: number | null
  writtenMax: number | null
  teacherName: string | null
  generatedOn: Date
}

const thaiDate = (d: Date) => d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })

function headLines(meta: ScoreReportMeta, room: string): Content[] {
  const subject = meta.subjectName ? `รายวิชา ${meta.subjectName}${meta.subjectCode ? ` (${meta.subjectCode})` : ''}` : null
  const parts = [
    meta.objectiveMax !== null ? `ปรนัย ${formatCents(meta.objectiveMax)}` : null,
    meta.writtenMax !== null ? `อัตนัย ${formatCents(meta.writtenMax)}` : null,
  ].filter(Boolean)
  const lines = [
    [subject, `ห้อง ${room}`].filter(Boolean).join(' | '),
    [meta.examTypeLabel, meta.termLabel, meta.examDate ? `สอบวันที่ ${keepTogether(thaiDate(new Date(`${meta.examDate}T00:00:00`)))}` : null].filter(Boolean).join(' | '),
    `คะแนนเต็ม ${formatCents(meta.maxScore)}${parts.length ? ` (${parts.join(' + ')})` : ''}`,
  ].filter((l) => l.trim().length > 0)
  return [
    th('รายงานผลคะแนนสอบ', { fontSize: 16, bold: true, alignment: 'center' }),
    th(meta.title, { fontSize: 14, bold: true, alignment: 'center', margin: [0, 2, 0, 6] }),
    ...lines.map((l) => th(l, { alignment: 'center' })),
    th(`จัดทำเมื่อ ${keepTogether(thaiDate(meta.generatedOn))}`, { alignment: 'center', fontSize: 10, color: '#555555', margin: [0, 2, 0, 8] }),
  ]
}

/** the note column: why a row has no total, in short words */
function noteOf(s: CenterStudent): string {
  if (s.total !== null) return s.status === 'REVIEWED' ? '' : 'ยังไม่ยืนยัน'
  const status = statusText(s)
  const extra = s.reasons.filter((r) => r !== 'absent' && r !== 'makeup').map((r) => REASON_LABEL[r])
  return [status, ...extra].join(' · ')
}

function roomTable(rows: CenterStudent[], meta: ScoreReportMeta): Content {
  const hasObj = meta.objectiveMax !== null
  const hasWr = meta.writtenMax !== null
  const head = [
    headerCell('เลขที่'), headerCell('รหัส'), headerCell('ชื่อ–นามสกุล', 'left'),
    ...(hasObj ? [headerCell(`ปรนัย (${formatCents(meta.objectiveMax!)})`)] : []),
    ...(hasWr ? [headerCell(`อัตนัย (${formatCents(meta.writtenMax!)})`)] : []),
    headerCell(`รวม (${formatCents(meta.maxScore)})`), headerCell('หมายเหตุ', 'left'),
  ]
  const body: TableCell[][] = [head]
  for (const s of rows) {
    body.push([
      bodyCell(s.number === null ? '-' : String(s.number), { alignment: 'center' }),
      bodyCell(s.studentCode ?? '-', { alignment: 'center' }),
      bodyCell(fullName(s)),
      ...(hasObj ? [bodyCell(objectiveText(s), { alignment: 'center' })] : []),
      ...(hasWr ? [bodyCell(writtenText(s), { alignment: 'center' })] : []),
      bodyCell(s.total === null ? '-' : formatCents(s.total), { alignment: 'center', bold: true }),
      bodyCell(noteOf(s)),
    ])
  }
  // fixed widths for the short columns so a long note never squeezes the student's name
  const widths = [34, 46, '*', ...(hasObj ? [74] : []), ...(hasWr ? [74] : []), 48, 200]
  return { table: { headerRows: 1, dontBreakRows: true, widths, body }, layout: GRID_LAYOUT }
}

function roomSummary(rows: CenterStudent[], meta: ScoreReportMeta): Content {
  const totals = rows.map((s) => s.total).filter((t): t is number => t !== null)
  const parts = [`นักเรียน ${rows.length} คน`, `มีคะแนนรวมครบ ${totals.length} คน`]
  if (totals.length > 0) {
    const mean = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length)
    parts.push(`เฉลี่ย ${formatCents(mean)}`, `สูงสุด ${formatCents(Math.max(...totals))}`, `ต่ำสุด ${formatCents(Math.min(...totals))}`, `จากคะแนนเต็ม ${formatCents(meta.maxScore)}`)
  }
  return th(parts.join(' · '), { margin: [0, 6, 0, 0] })
}

/** Rows keep the order the teacher sees; rooms appear in the order they first occur. */
export function buildScoreReportDefinition(rows: CenterStudent[], meta: ScoreReportMeta): TDocumentDefinitions {
  const rooms = new Map<string, CenterStudent[]>()
  for (const s of rows) {
    const list = rooms.get(s.classroomName) ?? []
    list.push(s)
    rooms.set(s.classroomName, list)
  }
  const content: Content[] = []
  let first = true
  for (const [room, list] of rooms) {
    const section: Content[] = [
      ...headLines(meta, room),
      roomTable(list, meta),
      roomSummary(list, meta),
      th('คะแนนรวมแสดงเฉพาะนักเรียนที่มีคะแนนครบทุกส่วน · "ยังไม่ยืนยัน" คือคะแนนครบแล้วแต่ครูยังไม่ได้กดยืนยันในระบบ', { fontSize: 10, color: '#555555', margin: [0, 4, 0, 0] }),
      signatureBlock(meta.teacherName),
    ]
    content.push(first ? { stack: section } : { stack: section, pageBreak: 'before' })
    first = false
  }
  if (content.length === 0) content.push(...headLines(meta, '-'), th('ไม่มีนักเรียนในรายการที่เลือก'))
  return a4Document({ title: `รายงานผลคะแนนสอบ ${meta.title}`, orientation: 'landscape', content })
}

export function createScoreReportPdf(rows: CenterStudent[], meta: ScoreReportMeta): Promise<Blob> {
  return createPdfBlob(buildScoreReportDefinition(rows, meta))
}
