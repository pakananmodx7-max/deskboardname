import type { JsonObject } from '../core/index.ts'
import { DESIRED_CHARACTERISTICS, KEY_COMPETENCIES, LEARNING_MODELS } from '../templates/shared.ts'
import { CUSTOM_MODEL } from './model.ts'

/**
 * "วางแผนการสอน" (Phase 5C): a whole lesson plan pasted as text — from Word,
 * a PDF, ChatGPT, Gemini or Hermes — split into the plan's sections by plain
 * rules, for the teacher to check in a preview before anything is imported.
 *
 *   - headings are found by their WORDS ("สาระสำคัญ", "จุดประสงค์การเรียนรู้",
 *     "ขั้นที่ 2 …"), with or without their numbers, so a plan numbered
 *     differently still splits the same way
 *   - a standard or indicator code is taken only when it is in the text
 *     ("ส 4.2", "ส 4.2 ม.4–6/1"); none is ever made up
 *   - ticked items of a checklist are taken from their marks (☑ ✓ (/) [x]);
 *     with no marks at all every listed item is taken and the preview says so
 *   - what cannot be read with certainty (a table that a PDF flattened, the
 *     rubric of a form) is reported, not guessed
 *
 * No model is called; the text never leaves the browser.
 */

export interface ParsedStep { text: string; note?: string; question?: string; media?: string }
export interface ParsedPhase { name: string; numbered: boolean; activity?: string; minutes?: number; steps: ParsedStep[] }

export interface ParseOptions {
  /**
   * 'activities': the text is only the learning activities (5C.1 "วางเนื้อหากิจกรรมทั้งหมด") —
   * every line belongs to the process section, and lines that merely start with another
   * section's words ("สื่อการเรียนรู้: …") stay with their activity
   */
  only?: 'activities'
}
export interface ParsedLesson {
  /** header fields and single values (planNo, subject, minutes, essence, objectiveK …) */
  fields: JsonObject
  standards: { code: string; text: string }[]
  indicators: { code: string; text: string }[]
  characteristics: string[] | null
  competencies: string[] | null
  local: { topic: string; competencies: { name: string; behaviors: string[] }[] } | null
  career: { name: string; activity: string } | null
  model: string | null
  modelName: string | null
  phases: ParsedPhase[]
  media: string[]
  assessment: { objective: string; method: string; tool: string; criteria: string }[]
  instruments: { title: string; kind: 'score-sheet' | 'checklist'; bands: { range: string; quality: string }[]; pass: string }[]
  sheets: { kind: 'worksheet' | 'knowledge'; title: string; instructions: string; content: string; questions: { text: string; lines: number }[] }[]
  /** the sections found, in order, with how many entries each has — for the preview */
  sections: { key: string; label: string; count: number }[]
  issues: string[]
  /** lines that went nowhere */
  unread: string[]
}

const THAI_DIGITS = '๐๑๒๓๔๕๖๗๘๙'
export const arabic = (s: string) => s.replace(/[๐-๙]/g, (d) => String(THAI_DIGITS.indexOf(d)))

/** a line as text: invisible marks out, markdown out, runs of spaces one space (a TAB is kept: it separates table cells) */
function clean(raw: string): string {
  return raw
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\u200B|\u200C|\u200D|\u2060|\uFEFF/g, '')
    .replace(/\*\*|(?<!_)__(?!_)/g, '')
    .replace(/^\s*(#{1,6}\s+|>\s*)/, '')
    .replace(/ชัน้/g, 'ชั้น') // a PDF's order of the tone mark
    .replace(/[ ]{2,}/g, ' ')
    .trim()
}

const NUMBERING = /^\s*\d+(?:\.\d+)*\s*[.)]?\s*(?=\S)/
const strip = (line: string) => arabic(line).replace(NUMBERING, '').trim()
const joinWrapped = (a: string, b: string) => (!a ? b : /[ก-๙]$/.test(a) && /^[ก-๙]/.test(b) ? `${a}${b}` : `${a} ${b}`)

const THAI_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม']
/** "22 กรกฎาคม พ.ศ.2569" → "2026-07-22"; anything else → null */
export function thaiDate(value: string): string | null {
  const m = /(\d{1,2})\s*([ก-๙.]+?)\s*(?:พ\.?\s?ศ\.?)?\s*(\d{4})/.exec(arabic(value))
  if (!m) return null
  const month = THAI_MONTHS.findIndex((name) => m[2].replace(/\./g, '').startsWith(name.slice(0, 4)) || name === m[2])
  if (month < 0) return null
  const year = Number(m[3]) > 2400 ? Number(m[3]) - 543 : Number(m[3])
  const day = Number(m[1])
  if (day < 1 || day > 31) return null
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// ── header labels (several may share a line of a PDF) ──
const HEADER_LABELS: [RegExp, string][] = [
  [/แผนการจัดการเรียนรู้ที่/, 'planNo'],
  [/หน่วยการเรียนรู้(?:ที่\s*\d+)?/, 'unitName'],
  [/กลุ่มสาระการเรียนรู้/, 'learningArea'],
  [/รหัสวิชา/, 'subjectCode'],
  [/รายวิชา/, 'subject'],
  [/ภาคเรียนที่/, 'semester'],
  [/ปีการศึกษา/, 'academicYear'],
  [/ระดับชั้น|ชั้น(?=\s|มัธยม|ประถม|ม\.|ป\.)/, 'classroom'],
  [/เรื่อง/, 'topic'],
  [/เวลา/, 'minutes'],
  [/ชื่อผู้สอน|ครูผู้สอน|ผู้สอน/, 'teacher'],
  [/วันที่สอน|วันที่|(?<=\s|^)ที่(?=\s*[\d๐-๙]{1,2}\s*[ก-ฮ])/, 'teachDate'],
]

function readHeaderLine(line: string, fields: JsonObject, issues: string[]): boolean {
  const hits: { at: number; end: number; key: string }[] = []
  for (const [re, key] of HEADER_LABELS) {
    // a label starts the line or follows a space ("กู้คืนเรื่องราว" holds no label)
    const g = new RegExp(`(?<=^|\\s)(?:${re.source})`, 'g')
    for (let m = g.exec(line); m; m = g.exec(line)) {
      if (!hits.some((h) => m!.index < h.end && m!.index + m![0].length > h.at)) hits.push({ at: m.index, end: m.index + m[0].length, key })
    }
  }
  if (!hits.length) return false
  hits.sort((a, b) => a.at - b.at)
  // a header line starts with a label (a sentence that merely mentions "เรื่อง" is not one)
  if (hits[0].at > 2) return false
  hits.forEach((h, i) => {
    const value = line.slice(h.end, hits[i + 1]?.at ?? line.length).replace(/^[\s:：]+|[\s:：]+$/g, '').trim()
    if (!value || fields[h.key] !== undefined) return
    const v = arabic(value)
    switch (h.key) {
      case 'planNo': fields.planNo = v.split(/\s/)[0]; break
      case 'minutes': {
        const hours = /(\d+(?:\.\d+)?)\s*ชั่วโมง/.exec(v)
        const minutes = /(\d+)\s*นาที/.exec(v) ?? /^(\d+)$/.exec(v)
        if (hours) fields.minutes = Math.round(Number(hours[1]) * 60) + (minutes && hours ? 0 : 0)
        else if (minutes) fields.minutes = Number(minutes[1])
        break
      }
      case 'semester': {
        const m = /^(\d)(?:\s*\/\s*(\d{4}))?/.exec(v)
        if (m) {
          fields.semester = m[1]
          if (m[2] && fields.academicYear === undefined) fields.academicYear = Number(m[2])
        }
        break
      }
      case 'academicYear': {
        const m = /(\d{4})/.exec(v)
        if (m) fields.academicYear = Number(m[1])
        break
      }
      case 'teachDate': {
        const iso = thaiDate(v)
        if (iso) fields.teachDate = iso
        else issues.push(`วันที่ "${value}" อ่านเป็นวันที่ไม่ได้ — กรอกในหัวแผนเอง`)
        break
      }
      default: fields[h.key] = value
    }
  })
  return true
}

// ── section headings ──
type Mode = 'header' | 'standards' | 'indicators' | 'essence' | 'content' | 'objectives' | 'characteristics' | 'competencies'
  | 'local' | 'localCompetency' | 'behaviors' | 'career' | 'process' | 'media' | 'assessment' | 'reflection' | 'instrument' | 'sheet' | 'skip'

const HEADINGS: [RegExp, Mode][] = [
  [/^มาตรฐานการเรียนรู้\s*(?:และ|\/)\s*ตัวชี้วัด/, 'standards'],
  [/^มาตรฐาน(?:การเรียนรู้)?$/, 'standards'],
  [/^(?:ตัวชี้วัด|ผลการเรียนรู้)(?:\s*\/\s*ผลการเรียนรู้(?:ที่คาดหวัง)?)?$/, 'indicators'],
  [/^(?:สาระสำคัญ|ความคิดรวบยอด)$/, 'essence'],
  [/^(?:สาระการเรียนรู้ท้องถิ่น|(?:การ)?บูรณาการ(?:กับ)?หลักสูตรท้องถิ่น|หลักสูตรท้องถิ่น)/, 'local'],
  [/^สาระการเรียนรู้$/, 'content'],
  [/^จุดประสงค์(?:การเรียนรู้)?$/, 'objectives'],
  [/^คุณลักษณะอันพึงประสงค์/, 'characteristics'],
  [/^สมรรถนะสำคัญ(?:ของผู้เรียน)?/, 'competencies'],
  [/^สมรรถนะท้องถิ่น/, 'localCompetency'],
  [/^พฤติกรรมบ่งชี้/, 'behaviors'],
  [/^(?:การ)?บูรณาการ(?:กับ)?อาชีพ/, 'career'],
  [/^(?:กระบวนการ|กิจกรรม|ขั้นตอน)(?:การ)?(?:จัด)?(?:การ)?เรียนรู้|^กิจกรรมการเรียนการสอน|^การจัดกิจกรรมการเรียนรู้/, 'process'],
  [/^สื่อ(?:และ|\/)?\s*(?:แหล่ง)?(?:การ)?เรียนรู้|^สื่อการเรียนรู้|^สื่อ\s*\/\s*แหล่งเรียนรู้/, 'media'],
  [/^การวัด(?:และ)?(?:การ)?ประเมินผล/, 'assessment'],
  [/^(?:บันทึกหลัง(?:การ)?สอน|ข้อเสนอแนะ(?:หลังการสอน)?|ผลการจัดการเรียนรู้)/, 'reflection'],
  [/^แบบ(?:ประเมิน|สังเกต)/, 'instrument'],
  [/^(?:ใบงาน|ใบความรู้|ใบกิจกรรม)/, 'sheet'],
  [/^(?:ความคิดเห็น(?:ของ)?(?:ผู้บริหาร|หัวหน้า)|ลงชื่อ|ลงนาม)/, 'skip'],
]

const LABELS: Partial<Record<Mode, string>> = {
  header: 'ข้อมูลทั่วไป', standards: 'มาตรฐานการเรียนรู้', indicators: 'ตัวชี้วัด', essence: 'สาระสำคัญ', content: 'สาระการเรียนรู้', objectives: 'จุดประสงค์ K P A',
  characteristics: 'คุณลักษณะอันพึงประสงค์', competencies: 'สมรรถนะสำคัญ', local: 'หลักสูตรท้องถิ่น', localCompetency: 'สมรรถนะท้องถิ่น', behaviors: 'พฤติกรรมบ่งชี้',
  career: 'การบูรณาการอาชีพ', process: 'กระบวนการจัดการเรียนรู้', media: 'สื่อและแหล่งเรียนรู้', assessment: 'การวัดและประเมินผล', reflection: 'บันทึกหลังการสอน',
  instrument: 'แบบประเมิน', sheet: 'ใบงาน / ใบความรู้',
}

/** a known model from the words of a heading or a line */
export function modelFrom(textValue: string): { model: string; name: string | null } | null {
  const s = textValue.toLowerCase()
  if (/pbl|problem|ปัญหาเป็นฐาน/.test(s)) return { model: LEARNING_MODELS[0], name: null }
  if (/project|โครงงาน/.test(s)) return { model: LEARNING_MODELS[1], name: null }
  if (/5\s?e|สืบเสาะ/.test(s)) return { model: LEARNING_MODELS[2], name: null }
  if (/game|เกม/.test(s)) return { model: LEARNING_MODELS[4], name: null }
  if (/cooperative|ร่วมมือ/.test(s)) return { model: LEARNING_MODELS[5], name: null }
  if (/active/.test(s)) return { model: LEARNING_MODELS[3], name: null }
  const named = textValue.replace(/^(?:รูปแบบ(?:การสอน|การจัดการเรียนรู้)?|วิธีการจัดการเรียนรู้|วิธีสอน)(?:แบบ)?\s*/, '').trim()
  return named ? { model: CUSTOM_MODEL, name: named } : null
}

// ── codes: only what is written ──
const STANDARD_CODE = /^([ก-ฮ]{1,2}\s?\d+(?:\.\d+)+)\s+(.+)$/
const INDICATOR_CODE = /^((?:[ก-ฮ]{1,2}\s?\d+(?:\.\d+)+\s*)?[มป]\.\s?\d+(?:\s?[–-]\s?\d+)?\/\d+(?:\s?,\s?\d+)*)\s+(.+)$/

const CHECKED = /☑|✓|✔|☒|\(\s*\/\s*\)|\[\s*[xX/✓]\s*\]|■/
const MARK = /☑|✓|✔|☒|☐|□|\(\s*\/?\s*\)|\[\s*[xX/✓]?\s*\]|■/g

function pickOptions(lines: string[], options: string[], label: string, issues: string[]): string[] {
  const norm = (s: string) => s.replace(/[\s()/[\]☑✓✔☒☐□■]/g, '')
  const marked = lines.some((l) => CHECKED.test(l))
  const chosen = new Set<string>()
  for (const line of lines) {
    // a line may carry two items (a two-column checklist): split at the marks
    const pieces = line.split(MARK).map((p) => p.trim())
    const marks = line.match(MARK) ?? []
    const items = marks.length ? marks.map((m, i) => ({ checked: CHECKED.test(m), text: pieces[i + 1] ?? '' })) : [{ checked: false, text: line }]
    if (pieces[0] && marks.length) items.unshift({ checked: false, text: pieces[0] })
    for (const item of items) {
      if (!item.text) continue
      if (marked && !item.checked) continue
      const hit = options.find((o) => norm(item.text).includes(norm(o)) || (norm(item.text).length >= 6 && norm(o).includes(norm(item.text))))
      if (hit) chosen.add(hit)
      else if (item.checked || !marked) issues.push(`${label}: "${item.text}" ไม่ตรงกับรายการของแม่แบบ — ไม่ได้นำเข้า`)
    }
  }
  if (!marked && chosen.size) issues.push(`${label}: ไม่พบเครื่องหมายเลือก — นำเข้าทุกรายการที่พบ (${chosen.size}) โปรดตรวจอีกครั้ง`)
  return options.filter((o) => chosen.has(o))
}

export function parseLessonText(input: string, options: ParseOptions = {}): ParsedLesson {
  const raw = input.replace(/\r\n?/g, '\n').split('\n')
  // a PDF's text keeps its layout: wrapped lines of a paragraph come one after another, its first line indented
  const indented = raw.filter((l) => /^ {3,}\S/.test(l)).length
  const wrapped = indented >= 3 && raw.some((l) => / {6,}\S/.test(l.trim()))

  const out: ParsedLesson = {
    fields: {}, standards: [], indicators: [], characteristics: null, competencies: null, local: null, career: null, model: null, modelName: null,
    phases: [], media: [], assessment: [], instruments: [], sheets: [], sections: [], issues: [], unread: [],
  }
  const seen = new Map<Mode, number>()
  const count = (mode: Mode, by = 1) => seen.set(mode, (seen.get(mode) ?? 0) + by)
  const activitiesOnly = options.only === 'activities'
  let mode: Mode = activitiesOnly ? 'process' : 'header'
  if (activitiesOnly) seen.set('process', 0)
  let objective: 'objectiveK' | 'objectiveP' | 'objectiveA' | null = null
  let objectiveGuessed = false
  const checklist: Record<'characteristics' | 'competencies', string[]> = { characteristics: [], competencies: [] }
  const paragraphs: Record<string, string[]> = {}
  const addText = (key: string, line: string, newParagraph: boolean) => {
    const list = (paragraphs[key] ??= [])
    if (!newParagraph && wrapped && list.length) list[list.length - 1] = joinWrapped(list[list.length - 1], line)
    else list.push(line)
  }
  const items = (target: string[], line: string, newItem: boolean) => {
    if (!newItem && target.length) target[target.length - 1] = joinWrapped(target[target.length - 1], line)
    else target.push(line)
  }
  let phase: ParsedPhase | null = null
  /** where a continuation line of the current activity goes */
  let into: 'text' | 'note' | 'question' | 'media' = 'text'
  /** "ขั้นสอน" was written: stages under it are its sub-stages; activities right under it go into a stage of that name */
  let teaching = false
  let looseActivities = false
  const ensurePhase = () => {
    if (!phase) {
      phase = { name: teaching ? 'ขั้นสอน' : 'ขั้นนำ', numbered: false, steps: [] }
      out.phases.push(phase)
      if (!teaching) looseActivities = true
    }
    return phase
  }
  const assessmentLines: string[] = []
  let instrumentTitle = ''

  for (const rawLine of raw) {
    const line = clean(rawLine)
    if (!line || /^[-–—_=.…\s]{5,}$/.test(line)) continue
    const fresh = /^ {3,}\S/.test(rawLine) || /^\s*[\d๐-๙]+(?:\.[\d๐-๙]+)*\s*[.)]?\s/.test(rawLine) || /^\s*[-•o▪●◦]\s/.test(rawLine)
    const bare = strip(line)

    // a heading: short, its words at the start — never a sub-numbered entry ("8.4 ใบความรู้ …" is an item of its list)
    const subNumbered = /^\s*\d+\.\d+/.test(arabic(line))
    if (bare.length <= 90 && (!subNumbered || mode === 'standards' || mode === 'indicators' || mode === 'header')) {
      const found = HEADINGS.find(([re]) => re.test(bare))
      // among the activities a heading is a line of its own ("8. สื่อและแหล่งการเรียนรู้"), never "สื่อการเรียนรู้: ใบงาน"
      const whole = !!found && (found[0].exec(bare)?.[0].length ?? 0) >= bare.replace(/[\s:：]+$/, '').length - 1
      const hit: [RegExp, Mode] | undefined = activitiesOnly ? undefined : mode === 'process' && found && found[1] !== 'process' && !whole ? undefined : found
      if (hit && !(mode === 'objectives' && /^(?:ด้าน)?(?:ความรู้|ทักษะ|คุณลักษณะ|เจตคติ)/.test(bare) && hit[1] !== 'characteristics')) {
        const next: Mode = hit[1]
        if (next === 'standards' && /ตัวชี้วัด/.test(bare)) count('standards', 0)
        mode = next
        count(mode, 0)
        phase = null
        if (mode === 'process') {
          const m = modelFrom(bare.replace(HEADINGS.find(([, k]) => k === 'process')![0], '').trim())
          if (m) [out.model, out.modelName] = [m.model, m.name]
        }
        if (mode === 'local' && !out.local) out.local = { topic: '', competencies: [] }
        if ((mode === 'localCompetency' || mode === 'behaviors') && !out.local) out.local = { topic: '', competencies: [] }
        if (mode === 'career') out.career ??= { name: '', activity: '' }
        if (mode === 'instrument') instrumentTitle = ''
        if (mode === 'instrument') out.instruments.push({ title: bare, kind: /คุณลักษณะ|สมรรถนะ|พฤติกรรม/.test(bare) ? 'checklist' : 'score-sheet', bands: [], pass: '' })
        if (mode === 'sheet') out.sheets.push({ kind: /ใบความรู้/.test(bare) ? 'knowledge' : 'worksheet', title: bare, instructions: '', content: '', questions: [] })
        // the rest of a heading line is its first entry ("สาระสำคัญ อารยธรรม…")
        continue
      }
    }

    switch (mode) {
      case 'header':
        if (readHeaderLine(arabic(line), out.fields, out.issues)) count('header')
        else out.unread.push(line)
        break
      case 'skip':
        break
      case 'standards':
      case 'indicators': {
        const body = arabic(line)
        if (/^\d+\.\d+\s*ตัวชี้วัด|^ตัวชี้วัด/.test(body.replace(NUMBERING, (m) => m)) && bare.length < 40) {
          mode = 'indicators'
          break
        }
        if (/^\d+\.\d+\s*มาตรฐาน(?:การเรียนรู้)?\s*$/.test(body) || /^มาตรฐานการเรียนรู้$/.test(bare)) {
          mode = 'standards'
          break
        }
        const text = bare.replace(/^มาตรฐาน(?:การเรียนรู้)?\s*/, '')
        const target = mode === 'standards' ? out.standards : out.indicators
        const re = mode === 'standards' ? STANDARD_CODE : INDICATOR_CODE
        const coded = re.exec(text)
        if (coded) {
          target.push({ code: coded[1].replace(/\s+/g, ' ').trim(), text: coded[2].trim() })
          count(mode)
        } else if (target.length && wrapped && !fresh) target[target.length - 1].text = joinWrapped(target[target.length - 1].text, text)
        else {
          target.push({ code: '', text })
          count(mode)
        }
        break
      }
      case 'essence':
      case 'reflection':
        addText(mode, line, fresh)
        count(mode, paragraphs[mode]?.length === 1 ? 1 : 0)
        break
      case 'content':
      case 'media': {
        const target = (paragraphs[mode] ??= [])
        items(target, bare.replace(/^[-•o▪●◦]\s*/, ''), fresh || !wrapped)
        break
      }
      case 'objectives': {
        const sub = /^(?:ด้าน)?(ความรู้|ทักษะ|คุณลักษณะ|เจตคติ)[^ก-๙]*(?:และ[ก-๙]+)*\s*(?:\((K|P|A)\))?\s*:?\s*(.*)$/.exec(bare)
        if (sub && bare.length < 50 + sub[3].length && (/^ด้าน/.test(bare) || /\((K|P|A)\)/.test(bare))) {
          objective = sub[2] === 'P' || sub[1] === 'ทักษะ' ? 'objectiveP' : sub[2] === 'A' || sub[1] === 'คุณลักษณะ' || sub[1] === 'เจตคติ' ? 'objectiveA' : 'objectiveK'
          if (sub[3]) addText(objective, sub[3], true)
          break
        }
        if (!objective) {
          objective = 'objectiveK'
          objectiveGuessed = true
        }
        addText(objective, line.replace(NUMBERING, ''), fresh)
        break
      }
      case 'characteristics':
      case 'competencies':
        checklist[mode].push(line)
        break
      case 'local':
        if (!out.local!.topic) out.local!.topic = bare.replace(/^หัวข้อ(?:ท้องถิ่น)?\s*:?\s*/, '')
        else out.local!.topic = joinWrapped(out.local!.topic, bare)
        break
      case 'localCompetency': {
        const name = bare.replace(/^[-•o▪●◦]\s*/, '')
        if (fresh || !out.local!.competencies.length) out.local!.competencies.push({ name, behaviors: [] })
        else {
          const last = out.local!.competencies[out.local!.competencies.length - 1]
          last.name = joinWrapped(last.name, name)
        }
        count(mode)
        break
      }
      case 'behaviors': {
        if (!out.local!.competencies.length) out.local!.competencies.push({ name: '', behaviors: [] })
        const behaviors = out.local!.competencies[out.local!.competencies.length - 1].behaviors
        items(behaviors, bare.replace(/^[-•o▪●◦]\s*/, ''), fresh || !wrapped)
        count(mode)
        break
      }
      case 'career':
        if (!out.career!.name) out.career!.name = bare.replace(/^อาชีพ(?:ที่เชื่อมโยง|ที่เกี่ยวข้อง)?\s*:?\s*/, '')
        else out.career!.activity = out.career!.activity ? joinWrapped(out.career!.activity, bare) : bare
        break
      case 'process': {
        // a stage: "ขั้นที่ ๑ …", "ขั้นนำ (10 นาที)", "ขั้นสรุป" — its time is read from the heading and kept
        const timed = (name: string): { name: string; minutes?: number } => {
          const t = /\s*[(（]?\s*(?:เวลา\s*)?([0-9๐-๙]+)\s*นาที\s*[)）]?\s*$/.exec(name)
          return t && t.index > 0 ? { name: name.slice(0, t.index).replace(/\s*[:：]$/, '').trim(), minutes: Number(arabic(t[1])) } : { name: name.replace(/\s*[:：]$/, '').trim() }
        }
        const numbered = /^ขั้นที่\s*([0-9๐-๙]+)\s*[.:：)]?\s*(.*)$/.exec(line)
        if (numbered) {
          const t = timed(numbered[2])
          phase = { name: t.name || `ขั้นที่ ${numbered[1]}`, numbered: true, steps: [], ...(t.minutes ? { minutes: t.minutes } : {}) }
          out.phases.push(phase)
          into = 'text'
          break
        }
        const stageLine = /^(?:[0-9๐-๙]+\s*[.)]\s*)?(ขั้น[ก-๙][^]*)$/.exec(line)
        if (stageLine && timed(stageLine[1]).name.length <= 50 && !/[.?!]$/.test(stageLine[1])) {
          const t = timed(stageLine[1])
          if (/^ขั้นสอน$/.test(t.name)) {
            // the label over the numbered stages ("ขั้นสอน (35 นาที)" keeps its time on the stage that will hold loose activities)
            teaching = true
            phase = null
            if (t.minutes) {
              phase = { name: 'ขั้นสอน', numbered: false, steps: [], minutes: t.minutes }
              out.phases.push(phase)
            }
            into = 'text'
            break
          }
          const closing = /^ขั้น(?:สรุป|ประเมิน|ยุติ)/.test(t.name)
          // under "ขั้นสอน", a stage named by the model ("ขั้นสำรวจและค้นหา") is one of its numbered stages
          const sub = teaching && !closing
          if (closing) teaching = false
          phase = { name: sub ? t.name.replace(/^ขั้น\s*/, '') : t.name, numbered: sub, steps: [], ...(t.minutes ? { minutes: t.minutes } : {}) }
          if (phase && out.phases.length && out.phases[out.phases.length - 1].name === 'ขั้นสอน' && out.phases[out.phases.length - 1].steps.length === 0 && sub) {
            // the time written on "ขั้นสอน" stays with the first sub-stage rather than an empty stage
            const empty = out.phases.pop()!
            if (empty.minutes && !phase.minutes) phase.minutes = empty.minutes
          }
          out.phases.push(phase!)
          into = 'text'
          break
        }
        if (/^(?:รูปแบบ|วิธีการจัดการเรียนรู้|วิธีสอน)/.test(line) && !out.model && line.length <= 90) {
          const m = modelFrom(line)
          if (m) {
            ;[out.model, out.modelName] = [m.model, m.name]
            break
          }
        }
        const current = ensurePhase()
        const last = current.steps[current.steps.length - 1]
        const time = /^(?:ระยะ)?เวลา\s*[:：]?\s*([0-9๐-๙]+)\s*นาที\s*$/.exec(line)
        if (time && !last && !current.minutes) {
          current.minutes = Number(arabic(time[1]))
          break
        }
        if ((/^กิจกรรม\s*[“"«']/.test(line) || /^ชื่อกิจกรรม\s*[:：]/.test(line)) && current.steps.length === 0 && !current.activity) {
          current.activity = line.replace(/^ชื่อกิจกรรม\s*[:：]\s*/, '')
          break
        }
        const stepStart = /^([0-9๐-๙]+)\s*[.)]\s*(.*)$/.exec(line)
        if (stepStart && !/^[0-9๐-๙]+\.[0-9๐-๙]/.test(line)) {
          current.steps.push({ text: stepStart[2] })
          into = 'text'
          break
        }
        // labelled parts of an activity: its example answer, its think question, its media
        const labelled: [RegExp, 'note' | 'question' | 'media'][] = [
          [/^(?:ตัวอย่างคำตอบ|แนวคำตอบ|คำตอบที่คาดหวัง)\s*[:：]?\s*([^]*)$/, 'note'],
          [/^(?:คำถามกระตุ้น(?:การ)?คิด|คำถามชวนคิด|คำถามนำ|คำถามสำคัญ)\s*[:：]?\s*([^]*)$/, 'question'],
          [/^คำถาม\s*[:：]\s*([^]*)$/, 'question'],
          [/^(?:สื่อ(?:ประกอบ|การเรียนรู้|และแหล่ง(?:การ)?เรียนรู้|\/แหล่งเรียนรู้)?|อุปกรณ์)\s*[:：]\s*([^]*)$/, 'media'],
          [/^สื่อประกอบ\s+([^]*)$/, 'media'],
        ]
        const label = labelled.map(([re, key]) => [re.exec(line), key] as const).find(([m]) => m)
        if (label) {
          const [m, key] = label
          let step = last
          if (!step) {
            step = { text: '' }
            current.steps.push(step)
          }
          step[key] = step[key] ? `${step[key]}\n${m![1]}` : m![1]
          into = key
          break
        }
        const bullet = /^\s*[-•o▪●◦]\s+(.*)$/.exec(rawLine.replace(/\u00A0/g, ' ').trim()) ?? /^[-•o▪●◦]\s+(.*)$/.exec(line)
        if (!last) {
          current.steps.push({ text: bullet ? `- ${bullet[1]}` : line })
          into = 'text'
          break
        }
        const piece = bullet ? `- ${bullet[1]}` : line
        const value = last[into] ?? ''
        // a PDF's wrapped line continues its sentence; anything else keeps its own line
        last[into] = !value ? piece : wrapped && !bullet && !/^ {3,}/.test(rawLine) ? joinWrapped(value, line) : `${value}\n${piece}`
        break
      }
      case 'assessment':
        assessmentLines.push(rawLine.includes('\t') || rawLine.includes('|') ? rawLine : line)
        break
      case 'instrument': {
        let ins = out.instruments[out.instruments.length - 1]
        const band = /^(\d+)\s*[–-]\s*(\d+)\s*คะแนน\s+(\S+)/.exec(arabic(line))
        if (/^กิจกรรม|^แบบ/.test(line) && line.length <= 80) instrumentTitle = line
        if (band) {
          const range = `${band[1]}–${band[2]} คะแนน`
          // the same score range again: the bands of the NEXT form (its title is the line that named an activity)
          if (ins.bands.some((x) => x.range === range)) {
            out.instruments.push({ title: instrumentTitle || 'แบบประเมิน (จากข้อความ)', kind: 'score-sheet', bands: [], pass: '' })
            ins = out.instruments[out.instruments.length - 1]
          }
          ins.bands.push({ range, quality: band[3] })
        }
        const pass = /^เกณฑ์\s*(?:การ)?ผ่าน\s*:?\s*(.*)$/.exec(line)
        if (pass) ins.pass = pass[1]
        break
      }
      case 'sheet': {
        const sheet = out.sheets[out.sheets.length - 1]
        const q = /^(\d+)\s*[.)]\s*(.*)$/.exec(arabic(line))
        if (sheet.kind === 'worksheet' && q) sheet.questions.push({ text: q[2], lines: 3 })
        else if (/^[.…_]{8,}/.test(line)) break
        else if (sheet.kind === 'worksheet' && sheet.questions.length) sheet.questions[sheet.questions.length - 1].text = joinWrapped(sheet.questions[sheet.questions.length - 1].text, line)
        else if (sheet.kind === 'worksheet') sheet.instructions = sheet.instructions ? `${sheet.instructions}\n${line}` : line
        else sheet.content = sheet.content ? (wrapped && !fresh ? joinWrapped(sheet.content, line) : `${sheet.content}\n${line}`) : line
        break
      }
    }
  }

  // ── what the lines became ──
  for (const key of ['essence', 'reflection', 'objectiveK', 'objectiveP', 'objectiveA'] as const) if (paragraphs[key]?.length) out.fields[key] = paragraphs[key].join('\n')
  if (paragraphs.content?.length) out.fields.content = paragraphs.content.length === 1 ? paragraphs.content[0] : paragraphs.content.map((x) => `- ${x}`).join('\n')
  out.media = paragraphs.media ?? []
  if (seen.has('characteristics')) out.characteristics = pickOptions(checklist.characteristics, DESIRED_CHARACTERISTICS, 'คุณลักษณะอันพึงประสงค์', out.issues)
  if (seen.has('competencies')) out.competencies = pickOptions(checklist.competencies, KEY_COMPETENCIES, 'สมรรถนะสำคัญ', out.issues)
  if (seen.has('reflection') && out.fields.reflection === undefined) out.fields.reflection = ''
  if (objectiveGuessed) out.issues.push('จุดประสงค์ไม่ได้แยกด้าน K P A — นำเข้าไว้ในด้านความรู้ (K) โปรดแยกเอง')

  // the assessment table: only rows whose cells are separated (a tab or "|") can be read with certainty
  const rows = assessmentLines.map((l) => (l.includes('|') ? l.split('|') : l.split('\t')).map((c) => clean(c))).filter((cells) => cells.filter(Boolean).length >= 2)
  for (const cells of rows) {
    if (/^จุดประสงค์|^วิธี/.test(cells[0]) && cells.some((c) => /เครื่องมือ/.test(c))) continue // the header row
    const [objective = '', method = '', tool = '', criteria = ''] = cells.filter((c, i) => c || i < 4)
    out.assessment.push({ objective, method, tool, criteria })
  }
  if (seen.has('assessment') && !out.assessment.length && assessmentLines.length) out.issues.push('ตารางการวัดและประเมินผลอ่านจากข้อความไม่ได้แน่นอน (คอลัมน์ไม่ได้คั่นด้วย Tab หรือ |) — กรอกในตัวจัดแผนเอง หรือกด "สร้างจากจุดประสงค์"')
  for (const ins of out.instruments) out.issues.push(`${ins.title}: นำเข้าเฉพาะชื่อ${ins.bands.length ? ' และเกณฑ์การวัด' : ''} — ประเด็นการประเมินและคำอธิบายระดับ (Rubric) กรอกในแท็บวัดผล`)
  for (const s of out.standards.concat(out.indicators)) if (!s.code) {
    out.issues.push('มาตรฐาน/ตัวชี้วัดบางรายการไม่มีรหัสในข้อความ — ระบบไม่สร้างรหัสให้ กรอกหรือเลือกจากรายการหลักสูตร')
    break
  }
  if (out.phases.some((p) => p.steps.some((s) => !s.text))) out.issues.push('มีตัวอย่างคำตอบ คำถาม หรือสื่อที่ไม่มีกิจกรรมนำหน้า — ตรวจในแท็บกิจกรรม')
  if (looseActivities) out.issues.push(out.phases.length === 1 ? 'ไม่พบหัวข้อขั้นการสอน — นำเข้าทุกกิจกรรมไว้ใน "ขั้นนำ" โปรดย้ายไปขั้นที่ถูกต้อง หรือสร้างขั้นตามรูปแบบก่อนแล้ววางใหม่' : 'มีกิจกรรมก่อนหัวข้อขั้นแรก — นำเข้าไว้ใน "ขั้นนำ" โปรดตรวจ')

  const sizes: Partial<Record<Mode, number>> = {
    header: Object.keys(out.fields).filter((k) => !['essence', 'reflection', 'content', 'objectiveK', 'objectiveP', 'objectiveA'].includes(k)).length,
    standards: out.standards.length, indicators: out.indicators.length, essence: out.fields.essence ? 1 : 0, content: paragraphs.content?.length ?? 0,
    objectives: ['objectiveK', 'objectiveP', 'objectiveA'].filter((k) => out.fields[k]).length,
    characteristics: out.characteristics?.length ?? 0, competencies: out.competencies?.length ?? 0,
    local: out.local ? 1 : 0, localCompetency: out.local?.competencies.filter((c) => c.name).length ?? 0, behaviors: out.local?.competencies.reduce((n, c) => n + c.behaviors.length, 0) ?? 0,
    career: out.career ? 1 : 0, process: out.phases.length, media: out.media.length, assessment: out.assessment.length, reflection: out.fields.reflection ? 1 : 0,
    instrument: out.instruments.length, sheet: out.sheets.length,
  }
  const order: Mode[] = ['header', 'standards', 'indicators', 'essence', 'content', 'objectives', 'characteristics', 'competencies', 'local', 'localCompetency', 'behaviors', 'career', 'process', 'media', 'assessment', 'instrument', 'sheet', 'reflection']
  out.sections = order.filter((m) => (m === 'header' ? (sizes.header ?? 0) > 0 : seen.has(m) || (sizes[m] ?? 0) > 0)).map((m) => ({ key: m, label: LABELS[m] ?? m, count: sizes[m] ?? 0 }))
  return out
}
