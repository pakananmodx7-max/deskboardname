import { ArrowDown, ArrowUp, BookOpen, ClipboardPaste, FileDown, FileUp, ListChecks, ListPlus, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
import { cn } from '@/lib/utils'

import type { DataSourceRecord, DataSourceRegistry, DocumentCommand, FieldSchema, JsonObject, JsonValue } from '../core/index.ts'
import { headerFromClassN, readHeaderSources, subjectCommands, type HeaderSources } from '../exam/header.ts'
import { previousPlanEntries } from '../lesson/curriculum.ts'
import {
  addCriterionCommand, addInstrumentCommand, addPhaseCommand, addQuestionCommand, addRowCommand, addSheetCommand, addStepCommand, applyModelCommand, assessmentFromObjectives, CUSTOM_MODEL,
  INSTRUMENT_PRESETS, instrumentsOf, list, moveCriterionCommand, moveInstrumentCommand, movePhaseCommand, moveQuestionCommand, moveRowCommand, moveSheetCommand, moveStepCommand, newInstrument, newSheet,
  phasesOf, removeCriterionCommand, removeInstrumentCommand, removePhaseCommand, removeQuestionCommand, removeRowCommand, removeSheetCommand, removeStepCommand, sectionOn, setBandsCommand,
  setCriterionCommand, setInstrumentCommand, setLevelCommand, setPhaseCommand, setQuestionCommand, setScaleCommand, setSheetCommand, setStepCommand, setStudentsCommand, sheetsOf, stageNumbers,
  strings, studentsOf, text, toggleSectionCommand, transferStepCommand, type InstrumentPreset,
} from '../lesson/model.ts'
import { validateLesson, type LessonFinding } from '../lesson/validate.ts'
import { LESSON_MODELS, SHEET_KIND_LABELS, type SheetKind } from '../templates/lesson-template.ts'
import { Field, Icon } from './builder-controls'
import { ActivitiesImportDialog } from './activities-import-dialog'
import { ImageInput } from './field-inputs'
import { LessonCurriculumDialog } from './lesson-curriculum-dialog'
import { LessonImportDialog } from './lesson-import-dialog'

/**
 * Smart Lesson Plan Builder (Phase 5C, ADR-0026). Five tabs on the same plan:
 *
 *   ข้อมูลทั่วไป   the header, filled from Class N where it knows the answer
 *   หลักสูตร       standards and indicators (typed or picked — never invented),
 *                  essence, content, K P A, characteristics, competencies,
 *                  the local curriculum and career sections (on/off)
 *   กิจกรรม        the learning model, its stages and their activities
 *   วัดผล          media, the assessment table, assessment forms, the class list
 *   ชุดเอกสาร      worksheets, knowledge sheets, attachments — and the Word files
 *
 * Every action returns a Document Command from the latest data (Undo,
 * Autosave and Revision History as for any edit). Every move has a button,
 * so a phone does everything a mouse does.
 */

export type LessonBuild = (data: JsonObject) => DocumentCommand | null
export type LessonExport = { part?: 'package' | 'plan' | 'forms' | 'sheets'; sheet?: number; label: string }

export interface LessonBuilderProps {
  data: JsonObject
  schema: FieldSchema
  disabled: boolean
  registry: DataSourceRegistry | null
  documents: { id: string; title?: string; data: JsonObject; updatedAt?: string; status?: string }[]
  documentId: string
  onCommand: (build: LessonBuild, success?: string) => void
  onNotice: (message: string) => void
  onExport: (what: LessonExport) => void
}

type Tab = 'general' | 'curriculum' | 'activities' | 'assessment' | 'package'
const TABS: [Tab, string][] = [['general', 'ข้อมูลทั่วไป'], ['curriculum', 'หลักสูตร'], ['activities', 'กิจกรรม'], ['assessment', 'วัดผล'], ['package', 'ชุดเอกสาร']]

const setField = (key: string, value: JsonValue): DocumentCommand => (value === '' || value === null ? { type: 'clear_field', path: [key] } : { type: 'set_field', path: [key], value })
const row = (label: string, control: ReactNode) => <label className="grid items-center gap-1 text-sm sm:grid-cols-[9rem_1fr]"><span className="text-xs text-muted-foreground">{label}</span>{control}</label>
const Card = ({ title, children, actions, testId }: { title: ReactNode; children: ReactNode; actions?: ReactNode; testId?: string }) => (
  <section className="space-y-2 rounded-2xl border border-border bg-card p-3" data-testid={testId}>
    <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 flex-1 text-sm font-semibold">{title}</h3>{actions}</div>
    {children}
  </section>
)

export function LessonBuilder(props: LessonBuilderProps) {
  const { data } = props
  const [tab, setTab] = useState<Tab>('general')
  const [importing, setImporting] = useState<'paste' | 'file' | null>(null)
  const findings = useMemo(() => validateLesson(data), [data])
  const errors = findings.filter((f) => f.severity === 'error').length
  const [showFindings, setShowFindings] = useState(false)
  const phases = phasesOf(data)
  const steps = phases.reduce((n, p) => n + p.steps.length, 0)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="lesson-builder">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2">
        <div role="tablist" aria-label="ส่วนของตัวจัดแผนการสอน" className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-muted p-1">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={cn('shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors', tab === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
              {label}{findings.some((f) => f.tab === key && f.severity === 'error') ? ' •' : ''}
            </button>
          ))}
        </div>
        <span className="text-xs tabular-nums text-muted-foreground" data-testid="lesson-totals">{phases.length} ขั้น · {steps} กิจกรรม · {instrumentsOf(data).length} แบบประเมิน · {sheetsOf(data).length} ใบงาน/ใบความรู้</span>
        <button type="button" onClick={() => setShowFindings((v) => !v)} aria-expanded={showFindings} data-testid="lesson-check"
          className={cn('ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium', errors ? 'bg-amber-100 text-amber-900' : findings.length ? 'bg-muted text-muted-foreground' : 'bg-emerald-100 text-emerald-800')}>
          <ListChecks className="size-3.5" />{errors ? `ต้องแก้ ${errors}` : findings.length ? `ควรตรวจ ${findings.length}` : 'ตรวจแล้ว ครบถ้วน'}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5" data-testid="lesson-add-ways">
        <Button type="button" size="sm" disabled={props.disabled} onClick={() => setImporting('paste')} data-testid="open-lesson-paste"><ClipboardPaste />วางแผนการสอน</Button>
        <Button type="button" size="sm" variant="outline" disabled={props.disabled} onClick={() => setImporting('file')} data-testid="open-lesson-file"><FileUp />นำเข้าไฟล์แผน</Button>
      </div>
      {showFindings && findings.length > 0 && <Findings findings={findings} onGo={(t) => { setTab(t); setShowFindings(false) }} />}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
        {tab === 'general' && <GeneralTab {...props} />}
        {tab === 'curriculum' && <CurriculumTab {...props} />}
        {tab === 'activities' && <ActivitiesTab {...props} />}
        {tab === 'assessment' && <AssessmentTab {...props} />}
        {tab === 'package' && <PackageTab {...props} />}
      </div>
      {importing && (
        <LessonImportDialog data={data} source={importing} onClose={() => setImporting(null)}
          onImport={(command, summary) => { props.onCommand(() => command, summary); setImporting(null) }} />
      )}
    </div>
  )
}

function Findings({ findings, onGo }: { findings: LessonFinding[]; onGo: (tab: Tab) => void }) {
  return (
    <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="lesson-findings">
      {findings.map((f, i) => (
        <li key={`${f.rule}-${i}`}><button type="button" className="text-left hover:underline" onClick={() => onGo(f.tab)}>{f.severity === 'error' ? '●' : '○'} {f.message}</button></li>
      ))}
    </ul>
  )
}

// ── ข้อมูลทั่วไป ─────────────────────────────────────────────────────

function GeneralTab({ data, disabled, registry, onCommand, onNotice }: LessonBuilderProps) {
  const [sources, setSources] = useState<HeaderSources | null>(null)
  useEffect(() => {
    let active = true
    readHeaderSources(registry).then((s) => active && setSources(s), () => active && setSources(null))
    return () => {
      active = false
    }
  }, [registry])
  const set = (key: string, value: JsonValue) => onCommand(() => setField(key, value))
  const pick = (label: string, key: string, records: DataSourceRecord[]) => (
    <div className="flex gap-1.5">
      <Field label={label} value={data[key]} disabled={disabled} className="flex-1" onCommit={(v) => set(key, v)} />
      {records.length > 0 && (
        <NativeSelect aria-label={`เลือก${label}จาก Class N`} className="h-8 w-36 text-xs" disabled={disabled} value=""
          onChange={(e) => {
            const r = records.find((x) => x.id === e.target.value)
            if (!r) return
            if (key === 'subject') onCommand(() => ({ type: 'batch', commands: subjectCommands(data, r) }), 'ใส่รายวิชาและรหัสวิชาแล้ว')
            else set(key, text(r.value.name) || r.label)
          }}>
          <option value="">จาก Class N…</option>
          {records.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </NativeSelect>
      )}
    </div>
  )
  return (
    <Card title="หัวแผนการจัดการเรียนรู้" testId="lesson-general" actions={
      <Button type="button" size="sm" variant="outline" disabled={disabled || !sources} data-testid="lesson-from-classn"
        onClick={() => {
          if (!sources) return
          const { commands, filled } = headerFromClassN(data, sources)
          if (!commands.length) return onNotice('ข้อมูลจาก Class N ใส่ครบแล้ว หรือ Class N ยังไม่มีข้อมูลที่ช่องว่างต้องการ')
          onCommand(() => ({ type: 'batch', commands }), `ใส่จาก Class N แล้ว: ${filled.join(', ')}`)
        }}><RefreshCw />ดึงข้อมูลจาก Class N</Button>
    }>
      <p className="text-xs text-muted-foreground">รายวิชา รหัสวิชา ผู้สอน ระดับชั้น ปีการศึกษา และภาคเรียนมาจาก Class N ตามสิทธิ์ของคุณ — แก้ได้ทุกช่อง · กระดาษ A4 · TH SarabunPSK 16 pt</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {row('แผนการจัดการเรียนรู้ที่', <Field label="แผนการจัดการเรียนรู้ที่" value={data.planNo} disabled={disabled} onCommit={(v) => set('planNo', v)} />)}
        {row('เวลา (นาที)', <Field label="เวลา (นาที)" type="number" value={data.minutes} disabled={disabled} onCommit={(v) => set('minutes', v ? Number(v) : null)} />)}
      </div>
      {row('เรื่อง', <Field label="เรื่อง" value={data.topic} disabled={disabled} onCommit={(v) => set('topic', v)} />)}
      {row('หน่วยการเรียนรู้', <Field label="หน่วยการเรียนรู้" value={data.unitName} disabled={disabled} onCommit={(v) => set('unitName', v)} />)}
      {row('รายวิชา', pick('รายวิชา', 'subject', sources?.subjects ?? []))}
      {row('รหัสวิชา', <Field label="รหัสวิชา" value={data.subjectCode} disabled={disabled} onCommit={(v) => set('subjectCode', v)} />)}
      {row('กลุ่มสาระการเรียนรู้', pick('กลุ่มสาระการเรียนรู้', 'learningArea', sources?.learningAreas ?? []))}
      {row('ระดับชั้น', pick('ระดับชั้น', 'classroom', sources?.classrooms ?? []))}
      {row('ผู้สอน', pick('ผู้สอน', 'teacher', sources?.profile ? [sources.profile] : []))}
      <div className="grid gap-3 sm:grid-cols-2">
        {row('ปีการศึกษา', <Field label="ปีการศึกษา" type="number" value={data.academicYear} disabled={disabled} onCommit={(v) => set('academicYear', v ? Number(v) : null)} />)}
        {row('ภาคเรียนที่', (
          <NativeSelect aria-label="ภาคเรียนที่" className="h-8 text-sm" disabled={disabled} value={text(data.semester)} onChange={(e) => set('semester', e.target.value)}>
            <option value="">—</option>{['1', '2', '3'].map((s) => <option key={s} value={s}>{s}</option>)}
          </NativeSelect>
        ))}
        {row('วันที่สอน', <Field label="วันที่สอน" type="date" value={data.teachDate} disabled={disabled} onCommit={(v) => set('teachDate', v)} />)}
      </div>
    </Card>
  )
}

// ── หลักสูตร ────────────────────────────────────────────────────────

function CodedList({ data, path, label, placeholder, disabled, onCommand }: { data: JsonObject; path: 'standards' | 'indicators'; label: string; placeholder: string; disabled: boolean; onCommand: LessonBuilderProps['onCommand'] }) {
  const items = list(data[path])
  return (
    <div className="space-y-1.5" data-testid={`lesson-${path}`}>
      <p className="text-xs font-semibold">{label}</p>
      {items.map((item, i) => (
        <div key={i} className="flex flex-wrap items-start gap-1.5 sm:flex-nowrap">
          <Field label={`รหัส${label} ${i + 1}`} value={item.code} placeholder={placeholder} disabled={disabled} className="w-full sm:w-36" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: [path, i, 'code'], value: v }))} />
          <Field label={`${label} ${i + 1}`} value={item.text} multiline disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: [path, i, 'text'], value: v }))} />
          <div className="flex">
            <Icon label="เลื่อนขึ้น" disabled={disabled || i === 0} onClick={() => onCommand((d) => moveRowCommand([path], i, i - 1, list(d[path]).length))}><ArrowUp /></Icon>
            <Icon label="เลื่อนลง" disabled={disabled || i === items.length - 1} onClick={() => onCommand((d) => moveRowCommand([path], i, i + 1, list(d[path]).length))}><ArrowDown /></Icon>
            <Icon label={`ลบ${label}`} danger disabled={disabled} onClick={() => onCommand(() => removeRowCommand([path], i))}><Trash2 /></Icon>
          </div>
        </div>
      ))}
      <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand(() => addRowCommand([path], { code: '', text: '', origin: 'typed' }))}><Plus />เพิ่ม{label}</Button>
    </div>
  )
}

function Checklist({ data, path, schema, disabled, onCommand }: { data: JsonObject; path: 'characteristics' | 'competencies'; schema: FieldSchema; disabled: boolean; onCommand: LessonBuilderProps['onCommand'] }) {
  const options = ((schema.properties?.[path] as FieldSchema | undefined)?.items?.enum ?? []).map(String)
  const chosen = new Set(strings(data[path]))
  return (
    <div className="grid gap-1 sm:grid-cols-2" data-testid={`lesson-${path}`}>
      {options.map((o) => (
        <label key={o} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={chosen.has(o)} disabled={disabled}
            onChange={(e) => onCommand((d) => {
              const now = new Set(strings(d[path]))
              if (e.target.checked) now.add(o)
              else now.delete(o)
              return { type: 'set_field', path: [path], value: options.filter((x) => now.has(x)) }
            })} />{o}
        </label>
      ))}
    </div>
  )
}

function Toggle({ label, on, disabled, onChange, testId }: { label: string; on: boolean; disabled: boolean; onChange: (on: boolean) => void; testId?: string }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm font-medium" data-testid={testId}>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}
    </label>
  )
}

function CurriculumTab({ data, schema, disabled, documents, documentId, onCommand }: LessonBuilderProps) {
  const [picking, setPicking] = useState(false)
  const previous = useMemo(() => previousPlanEntries(documents, documentId), [documents, documentId])
  const set = (key: string, value: JsonValue) => onCommand(() => setField(key, value))
  const local = sectionOn(data, 'local') ? (data.local as JsonObject) : null
  const career = sectionOn(data, 'career') ? (data.career as JsonObject) : null
  const setLocal = (key: string, value: JsonValue) => onCommand(() => ({ type: 'set_field', path: ['local', key], value }))
  return (
    <>
      <Card title="1. มาตรฐานการเรียนรู้และตัวชี้วัด" testId="lesson-standards-card" actions={
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setPicking(true)} data-testid="open-curriculum"><BookOpen />เลือกจากรายการหลักสูตร</Button>
      }>
        <p className="text-[11px] text-muted-foreground">ระบบไม่สร้างรหัสมาตรฐาน ตัวชี้วัด หรือสมรรถนะท้องถิ่น — กรอกเอง หรือเลือกจากรายการที่นำเข้า/แผนเดิมของคุณ</p>
        <CodedList data={data} path="standards" label="มาตรฐาน" placeholder="ส 4.2" disabled={disabled} onCommand={onCommand} />
        <CodedList data={data} path="indicators" label="ตัวชี้วัด" placeholder="ส 4.2 ม.4–6/1" disabled={disabled} onCommand={onCommand} />
      </Card>
      <Card title="2–4. สาระสำคัญ สาระการเรียนรู้ และจุดประสงค์ (K P A)">
        {row('สาระสำคัญ', <Field label="สาระสำคัญ" value={data.essence} multiline disabled={disabled} onCommit={(v) => set('essence', v)} />)}
        {row('สาระการเรียนรู้', <Field label="สาระการเรียนรู้" value={data.content} multiline placeholder="บรรทัดละหัวข้อ (- …) → 3.1, 3.2" disabled={disabled} onCommit={(v) => set('content', v)} />)}
        {row('ด้านความรู้ (K)', <Field label="ด้านความรู้ (K)" value={data.objectiveK} multiline disabled={disabled} onCommit={(v) => set('objectiveK', v)} />)}
        {row('ด้านทักษะและกระบวนการ (P)', <Field label="ด้านทักษะและกระบวนการ (P)" value={data.objectiveP} multiline disabled={disabled} onCommit={(v) => set('objectiveP', v)} />)}
        {row('ด้านคุณลักษณะ (A)', <Field label="ด้านคุณลักษณะและเจตคติ (A)" value={data.objectiveA} multiline disabled={disabled} onCommit={(v) => set('objectiveA', v)} />)}
      </Card>
      <Card title="5. คุณลักษณะอันพึงประสงค์"><Checklist data={data} path="characteristics" schema={schema} disabled={disabled} onCommand={onCommand} /></Card>
      <Card title="6. สมรรถนะสำคัญของผู้เรียน"><Checklist data={data} path="competencies" schema={schema} disabled={disabled} onCommand={onCommand} /></Card>
      <Card title={<Toggle label="การบูรณาการหลักสูตรท้องถิ่น" on={!!local} disabled={disabled} testId="toggle-local" onChange={(on) => onCommand((d) => toggleSectionCommand(d, 'local', on))} />}>
        {local ? (
          <div className="space-y-2" data-testid="lesson-local">
            {row('หัวข้อท้องถิ่น', <Field label="หัวข้อท้องถิ่น" value={local.topic} disabled={disabled} onCommit={(v) => setLocal('topic', v)} />)}
            <div className="flex flex-wrap gap-4">
              <Toggle label="สมรรถนะท้องถิ่น" on={local.competenciesOn !== false} disabled={disabled} testId="toggle-local-competencies" onChange={(on) => setLocal('competenciesOn', on)} />
              <Toggle label="พฤติกรรมบ่งชี้" on={local.behaviorsOn !== false} disabled={disabled} testId="toggle-behaviors" onChange={(on) => setLocal('behaviorsOn', on)} />
              <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={local.draft !== false} disabled={disabled} onChange={(e) => setLocal('draft', e.target.checked)} />พิมพ์ว่า "ข้อมูลฉบับร่าง" (ยังไม่ได้ยืนยันกับหลักสูตรสถานศึกษา)</label>
            </div>
            {local.competenciesOn !== false && list(local.competencies).map((c, i) => (
              <div key={i} className="space-y-1 rounded-xl border border-border p-2">
                <div className="flex gap-1.5">
                  <Field label={`รหัสสมรรถนะท้องถิ่น ${i + 1}`} value={c.code} placeholder="รหัส (ถ้ามี)" disabled={disabled} className="w-28" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['local', 'competencies', i, 'code'], value: v }))} />
                  <Field label={`สมรรถนะท้องถิ่น ${i + 1}`} value={c.name} disabled={disabled} className="flex-1" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['local', 'competencies', i, 'name'], value: v }))} />
                  <Icon label="ลบสมรรถนะท้องถิ่น" danger disabled={disabled} onClick={() => onCommand(() => removeRowCommand(['local', 'competencies'], i))}><Trash2 /></Icon>
                </div>
                {local.behaviorsOn !== false && (
                  <Field label={`พฤติกรรมบ่งชี้ของสมรรถนะ ${i + 1}`} value={strings(c.behaviors).join('\n')} multiline placeholder="พฤติกรรมบ่งชี้ บรรทัดละข้อ" disabled={disabled}
                    onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['local', 'competencies', i, 'behaviors'], value: v.split('\n').map((x) => x.trim()).filter(Boolean) }))} />
                )}
              </div>
            ))}
            {local.competenciesOn !== false && <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand(() => addRowCommand(['local', 'competencies'], { code: '', name: '', behaviors: [] }))}><Plus />เพิ่มสมรรถนะท้องถิ่น</Button>}
            {row('แหล่งเรียนรู้ในชุมชน', <Field label="แหล่งเรียนรู้ในชุมชน" value={strings(local.resources).join(', ')} placeholder="คั่นด้วย ," disabled={disabled} onCommit={(v) => setLocal('resources', v.split(',').map((x) => x.trim()).filter(Boolean))} />)}
          </div>
        ) : <p className="text-xs text-muted-foreground">ปิดอยู่ — ไม่ปรากฏในแผน และเลขหัวข้อจัดใหม่อัตโนมัติ</p>}
      </Card>
      <Card title={<Toggle label="การบูรณาการอาชีพ" on={!!career} disabled={disabled} testId="toggle-career" onChange={(on) => onCommand((d) => toggleSectionCommand(d, 'career', on))} />}>
        {career ? (
          <div className="space-y-2" data-testid="lesson-career">
            {row('อาชีพที่เชื่อมโยง', <Field label="อาชีพที่เชื่อมโยง" value={career.name} disabled={disabled} onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['career', 'name'], value: v }))} />)}
            {row('กิจกรรมบูรณาการ', <Field label="กิจกรรมบูรณาการอาชีพ" value={career.activity} multiline disabled={disabled} onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['career', 'activity'], value: v }))} />)}
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={career.draft !== false} disabled={disabled} onChange={(e) => onCommand(() => ({ type: 'set_field', path: ['career', 'draft'], value: e.target.checked }))} />พิมพ์ว่า "ข้อมูลฉบับร่าง"</label>
          </div>
        ) : <p className="text-xs text-muted-foreground">ปิดอยู่</p>}
      </Card>
      {picking && <LessonCurriculumDialog data={data} previous={previous} onClose={() => setPicking(false)} onApply={(build, summary) => { onCommand(build, summary); setPicking(false) }} />}
    </>
  )
}

// ── กิจกรรม ────────────────────────────────────────────────────────

function ActivitiesTab({ data, disabled, onCommand, onNotice }: LessonBuilderProps) {
  const phases = phasesOf(data)
  const numbers = stageNumbers(phases)
  const model = text(data.model)
  const [pasting, setPasting] = useState(false)
  return (
    <>
      <Card title="7. กระบวนการจัดการเรียนรู้" testId="lesson-model" actions={
        <Button type="button" size="sm" disabled={disabled} onClick={() => setPasting(true)} data-testid="open-activities-paste"><ClipboardPaste />วางเนื้อหากิจกรรมทั้งหมด</Button>
      }>
        {row('รูปแบบการสอน', (
          <NativeSelect aria-label="รูปแบบการสอน" className="h-8 text-sm" disabled={disabled} value={model}
            onChange={(e) => {
              const next = e.target.value
              if (next) onCommand((d) => applyModelCommand(d, next), 'เปลี่ยนรูปแบบและขั้นการสอนแล้ว — กิจกรรมเดิมอยู่ในขั้นชื่อเดียวกัน')
            }}>
            <option value="">— เลือก —</option>
            {LESSON_MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
          </NativeSelect>
        ))}
        {model && (
          <Button type="button" size="sm" variant="outline" className="self-start" disabled={disabled} data-testid="apply-model-stages"
            onClick={() => onCommand((d) => applyModelCommand(d, model), 'สร้างขั้นตอนตามรูปแบบแล้ว — กิจกรรมเดิมอยู่ในขั้นชื่อเดียวกัน')}>
            <ListPlus />สร้างขั้นตอนมาตรฐานของรูปแบบนี้
          </Button>
        )}
        {model === CUSTOM_MODEL && row('ชื่อรูปแบบ', <Field label="ชื่อรูปแบบที่กำหนดเอง" value={data.modelName} disabled={disabled} onCommit={(v) => onCommand(() => setField('modelName', v))} />)}
        <p className="text-[11px] text-muted-foreground">ขั้นที่ติ๊ก "มีเลข" พิมพ์เป็น "ขั้นที่ 1, 2, …" ใต้ "ขั้นสอน" · เปลี่ยนรูปแบบแล้วกิจกรรมเดิมไม่หาย</p>
        {phases.length === 0 && <p className="rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs text-primary" data-testid="lesson-model-hint">เลือกรูปแบบการสอน ระบบสร้างขั้นการสอนให้ (ขั้นนำ · ขั้นที่ 1, 2, … · ขั้นสรุป) — หรือกด "วางเนื้อหากิจกรรมทั้งหมด" เพื่อวางกิจกรรมทั้งชุดในครั้งเดียว</p>}
      </Card>
      {pasting && (
        <ActivitiesImportDialog data={data} onClose={() => setPasting(false)}
          onImport={(command, summary) => { onCommand(() => command, summary); setPasting(false) }}
          onHermes={() => onNotice('การให้ เมนเนม แยกและจัดโครงสร้างจะเชื่อมใน Phase 6 — ตอนนี้ระบบแยกตามหัวข้อที่พบ ตรวจตัวอย่างก่อนนำเข้าได้')} />
      )}
      {phases.map((phase) => (
        <Card key={phase.index} testId="lesson-phase"
          title={<span>{numbers[phase.index] !== null ? `ขั้นที่ ${numbers[phase.index]} ` : ''}{phase.name || 'ขั้นการสอน'}</span>}
          actions={<div className="flex">
            <Icon label="เลื่อนขั้นขึ้น" disabled={disabled || phase.index === 0} onClick={() => onCommand((d) => movePhaseCommand(d, phase.index, phase.index - 1))}><ArrowUp /></Icon>
            <Icon label="เลื่อนขั้นลง" disabled={disabled || phase.index === phases.length - 1} onClick={() => onCommand((d) => movePhaseCommand(d, phase.index, phase.index + 1))}><ArrowDown /></Icon>
            <Icon label="ลบขั้นการสอน" danger disabled={disabled} onClick={() => {
              if (phase.steps.length && !window.confirm(`ลบ "${phase.name}" พร้อมกิจกรรม ${phase.steps.length} รายการ?`)) return
              onCommand(() => removePhaseCommand(phase.index), 'ลบขั้นการสอนแล้ว — ย้อนกลับได้ด้วยปุ่มเลิกทำ')
            }}><Trash2 /></Icon>
          </div>}>
          <div className="flex flex-wrap items-center gap-2">
            <Field label={`ชื่อขั้นที่ ${phase.index + 1}`} value={phase.name} disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setPhaseCommand(phase.index, 'name', v))} />
            <Field label={`เวลาของขั้นที่ ${phase.index + 1} (นาที)`} type="number" value={phase.minutes ?? ''} placeholder="นาที" disabled={disabled} className="w-20" onCommit={(v) => onCommand(() => setPhaseCommand(phase.index, 'minutes', v ? Number(v) : null))} />
            <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={phase.numbered} disabled={disabled} onChange={(e) => onCommand(() => setPhaseCommand(phase.index, 'numbered', e.target.checked))} />มีเลข</label>
          </div>
          <Field label={`ชื่อกิจกรรมของขั้นที่ ${phase.index + 1}`} value={phase.activity} placeholder='ชื่อกิจกรรม เช่น กิจกรรม “…” (ถ้ามี)' disabled={disabled} onCommit={(v) => onCommand(() => setPhaseCommand(phase.index, 'activity', v))} />
          <ol className="space-y-2">
            {phase.steps.map((step, i) => (
              <li key={i} className="space-y-1 rounded-xl border border-border p-2" data-testid="lesson-step">
                <div className="flex items-start gap-1.5">
                  <span className="mt-1.5 w-5 text-right text-xs tabular-nums text-muted-foreground">{i + 1}.</span>
                  <Field label={`กิจกรรมที่ ${i + 1} ของ${phase.name}`} value={step.text} multiline placeholder="กิจกรรม (บรรทัดที่ขึ้นต้นด้วย - เป็นรายการย่อย)" disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setStepCommand(phase.index, i, 'text', v))} />
                </div>
                <div className="flex flex-wrap items-center gap-1 pl-6">
                  <Field label={`ตัวอย่างคำตอบของกิจกรรมที่ ${i + 1}`} value={step.note} placeholder="ตัวอย่างคำตอบ / หมายเหตุ" disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setStepCommand(phase.index, i, 'note', v))} />
                  <Icon label="เลื่อนกิจกรรมขึ้น" disabled={disabled || (i === 0 && phase.index === 0)} onClick={() => onCommand((d) => moveStepCommand(d, phase.index, i, -1))}><ArrowUp /></Icon>
                  <Icon label="เลื่อนกิจกรรมลง" disabled={disabled || (i === phase.steps.length - 1 && phase.index === phases.length - 1)} onClick={() => onCommand((d) => moveStepCommand(d, phase.index, i, 1))}><ArrowDown /></Icon>
                  <NativeSelect aria-label={`ย้ายกิจกรรมที่ ${i + 1} ไปขั้นอื่น`} className="h-7 w-28 text-xs" disabled={disabled || phases.length < 2} value=""
                    onChange={(e) => { const to = Number(e.target.value); onCommand((d) => transferStepCommand(d, phase.index, i, to), 'ย้ายกิจกรรมแล้ว') }}>
                    <option value="">ย้ายไป…</option>
                    {phases.filter((p) => p.index !== phase.index).map((p) => <option key={p.index} value={p.index}>{p.name || `ขั้นที่ ${p.index + 1}`}</option>)}
                  </NativeSelect>
                  <Icon label="ลบกิจกรรม" danger disabled={disabled} onClick={() => onCommand(() => removeStepCommand(phase.index, i))}><Trash2 /></Icon>
                </div>
                <details className="space-y-1 pl-6" open={!!(step.image || step.question || step.media)}>
                  <summary className="cursor-pointer text-xs text-muted-foreground">คำถามกระตุ้นคิด · สื่อ · ภาพ{[step.question && 'คำถาม', step.media && 'สื่อ', step.image && 'ภาพ'].filter(Boolean).length ? ` (มี${[step.question && 'คำถาม', step.media && 'สื่อ', step.image && 'ภาพ'].filter(Boolean).join(' ')})` : ''}</summary>
                  <Field label={`คำถามกระตุ้นคิดของกิจกรรมที่ ${i + 1}`} value={step.question} multiline placeholder="คำถามกระตุ้นคิด" disabled={disabled} onCommit={(v) => onCommand(() => setStepCommand(phase.index, i, 'question', v))} />
                  <Field label={`สื่อของกิจกรรมที่ ${i + 1}`} value={step.media} placeholder="สื่อประกอบ" disabled={disabled} onCommit={(v) => onCommand(() => setStepCommand(phase.index, i, 'media', v))} />
                  <ImageInput value={step.image} disabled={disabled} onChange={(img) => onCommand(() => setStepCommand(phase.index, i, 'image', (img ?? null) as JsonValue))} onError={onNotice} />
                </details>
              </li>
            ))}
          </ol>
          <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand(() => addStepCommand(phase.index))} data-testid="add-step"><Plus />เพิ่มกิจกรรม</Button>
        </Card>
      ))}
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onCommand(() => addPhaseCommand('', true))}><Plus />เพิ่มขั้นที่มีเลข</Button>
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onCommand(() => addPhaseCommand('ขั้น', false))}><Plus />เพิ่มขั้นไม่มีเลข</Button>
      </div>
    </>
  )
}

// ── วัดผล ─────────────────────────────────────────────────────────

function AssessmentTab({ data, disabled, registry, onCommand, onNotice }: LessonBuilderProps) {
  const rows = list(data.assessment)
  const instruments = instrumentsOf(data)
  const students = studentsOf(data)
  const [rooms, setRooms] = useState<DataSourceRecord[]>([])
  const [room, setRoom] = useState('')
  useEffect(() => {
    let active = true
    registry?.get('classrooms')?.search({ limit: 200 }).then((r) => {
      if (!active) return
      setRooms(r)
      setRoom((current) => current || r.find((x) => text(x.value.name) === text(data.classroom))?.id || r[0]?.id || '')
    }, () => undefined)
    return () => {
      active = false
    }
  }, [registry, data.classroom])
  const columns = [['objective', 'จุดประสงค์'], ['method', 'วิธีวัด'], ['tool', 'เครื่องมือ'], ['criteria', 'เกณฑ์การผ่าน']] as const
  return (
    <>
      <Card title="8. สื่อและแหล่งการเรียนรู้">
        <Field label="สื่อและแหล่งการเรียนรู้" value={strings(data.media).join('\n')} multiline placeholder="บรรทัดละรายการ → 8.1, 8.2" disabled={disabled}
          onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['media'], value: v.split('\n').map((x) => x.trim()).filter(Boolean) }))} />
      </Card>
      <Card title="9. การวัดและประเมินผล" testId="lesson-assessment" actions={
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onCommand((d) => assessmentFromObjectives(d), 'เพิ่มแถวตามจุดประสงค์แล้ว')} data-testid="assessment-from-objectives"><ListPlus />สร้างจากจุดประสงค์</Button>
      }>
        {rows.map((r, i) => (
          <div key={i} className="grid gap-1 rounded-xl border border-border p-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
            {columns.map(([key, label]) => <Field key={key} label={`${label} แถว ${i + 1}`} value={r[key]} placeholder={label} multiline={key === 'objective'} disabled={disabled} onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['assessment', i, key], value: v }))} />)}
            <div className="flex">
              <Icon label="เลื่อนแถวขึ้น" disabled={disabled || i === 0} onClick={() => onCommand((d) => moveRowCommand(['assessment'], i, i - 1, list(d.assessment).length))}><ArrowUp /></Icon>
              <Icon label="ลบแถว" danger disabled={disabled} onClick={() => onCommand(() => removeRowCommand(['assessment'], i))}><Trash2 /></Icon>
            </div>
          </div>
        ))}
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand(() => addRowCommand(['assessment'], { objective: '', method: '', tool: '', criteria: '' }))}><Plus />เพิ่มแถว</Button>
      </Card>
      <Card title="รายชื่อนักเรียนสำหรับแบบประเมิน" testId="lesson-students" actions={
        <div className="flex flex-wrap items-center gap-1.5">
          {rooms.length > 0 && (
            <NativeSelect aria-label="ห้องเรียนของรายชื่อ" className="h-8 w-36 text-xs" disabled={disabled} value={room} onChange={(e) => setRoom(e.target.value)}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </NativeSelect>
          )}
          <Button type="button" size="sm" variant="outline" disabled={disabled || !room} data-testid="students-from-classn"
            onClick={async () => {
              const source = registry?.get('students')
              if (!source) return onNotice('ไม่มีแหล่งข้อมูลนักเรียน')
              const records = await source.search({ filters: { classroomId: room }, limit: 200 }).catch(() => [])
              if (!records.length) return onNotice('ไม่พบนักเรียนในห้องนี้ หรือคุณไม่มีสิทธิ์ดูรายชื่อห้องนี้')
              const label = rooms.find((r) => r.id === room)?.label ?? ''
              onCommand(() => setStudentsCommand(records, label), `ดึงรายชื่อนักเรียน ${records.length} คนจาก Class N แล้ว`)
            }}><Users />ดึงรายชื่อจาก Class N</Button>
        </div>
      }>
        <p className="text-xs text-muted-foreground" data-testid="students-count">
          {students.length ? `${students.length} คน${text(data.studentsFrom) ? ` จาก ${text(data.studentsFrom)}` : ''} — เก็บไว้ในแผนนี้ (ณ วันที่ดึง) ใช้ในแบบประเมินที่เลือก "รายชื่อนักเรียน"` : 'ยังไม่มีรายชื่อ — ดึงจาก Class N ตามสิทธิ์ของคุณ หรือใช้แถวว่างในแบบประเมิน'}
        </p>
      </Card>
      <Card title="แบบประเมิน" testId="lesson-instruments" actions={
        <NativeSelect aria-label="เพิ่มแบบประเมิน" className="h-8 w-auto text-xs" disabled={disabled} value=""
          onChange={(e) => { const preset = e.target.value as InstrumentPreset; if (preset) onCommand((d) => addInstrumentCommand(newInstrument(d, preset)), `เพิ่ม${INSTRUMENT_PRESETS[preset]}แล้ว`) }}>
          <option value="">+ เพิ่มแบบประเมิน…</option>
          {(Object.keys(INSTRUMENT_PRESETS) as InstrumentPreset[]).map((k) => <option key={k} value={k}>{INSTRUMENT_PRESETS[k]}</option>)}
        </NativeSelect>
      }>
        {instruments.length === 0 && <p className="text-xs text-muted-foreground">ยังไม่มีแบบประเมิน — แบบคุณลักษณะ/สมรรถนะใช้รายการที่แผนนี้เลือกไว้</p>}
        {instruments.map((ins) => (
          <div key={ins.index} className="space-y-2 rounded-xl border border-border p-2" data-testid="lesson-instrument">
            <div className="flex flex-wrap items-center gap-1.5">
              <Field label={`ชื่อแบบประเมิน ${ins.index + 1}`} value={ins.title} disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setInstrumentCommand(ins.index, 'title', v))} />
              <NativeSelect aria-label={`จำนวนระดับของแบบประเมิน ${ins.index + 1}`} className="h-8 w-24 text-xs" disabled={disabled} value={String(ins.scale)} onChange={(e) => onCommand((d) => setScaleCommand(d, ins.index, Number(e.target.value)))}>
                {[3, 4, 5].map((n) => <option key={n} value={n}>{n} ระดับ</option>)}
              </NativeSelect>
              <Icon label="เลื่อนแบบประเมินขึ้น" disabled={disabled || ins.index === 0} onClick={() => onCommand((d) => moveInstrumentCommand(d, ins.index, ins.index - 1))}><ArrowUp /></Icon>
              <Icon label="ลบแบบประเมิน" danger disabled={disabled} onClick={() => onCommand(() => removeInstrumentCommand(ins.index), 'ลบแบบประเมินแล้ว')}><Trash2 /></Icon>
            </div>
            <p className="text-[11px] text-muted-foreground">{ins.kind === 'score-sheet' ? 'ตารางรายชื่อนักเรียน × ประเด็น + Rubric + เกณฑ์การวัด' : 'แบบประเมินรายบุคคล: รายการ × ระดับ'}</p>
            {ins.criteria.map((c, ci) => (
              <div key={ci} className="space-y-1 rounded-lg bg-muted/40 p-1.5">
                <div className="flex items-center gap-1">
                  <span className="w-5 text-right text-xs text-muted-foreground">{ci + 1}.</span>
                  <Field label={`ประเด็นที่ ${ci + 1} ของแบบประเมิน ${ins.index + 1}`} value={c.name} placeholder="ประเด็นการประเมิน" disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setCriterionCommand(ins.index, ci, v))} />
                  <Icon label="เลื่อนประเด็นขึ้น" disabled={disabled || ci === 0} onClick={() => onCommand((d) => moveCriterionCommand(d, ins.index, ci, ci - 1))}><ArrowUp /></Icon>
                  <Icon label="ลบประเด็น" danger disabled={disabled} onClick={() => onCommand(() => removeCriterionCommand(ins.index, ci))}><Trash2 /></Icon>
                </div>
                <div className="grid gap-1 pl-6 sm:grid-cols-2">
                  {Array.from({ length: ins.scale }, (_, k) => (
                    <Field key={k} label={`ระดับ ${ins.scale - k} ของประเด็น ${ci + 1}`} value={c.levels[k]} placeholder={`${ins.scale - k} คะแนน${ins.levelNotes[k] && ins.levelNotes[k].length < 12 ? ` (${ins.levelNotes[k]})` : ''}`} disabled={disabled}
                      onCommit={(v) => onCommand((d) => setLevelCommand(d, ins.index, ci, k, v))} />
                  ))}
                </div>
              </div>
            ))}
            <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand((d) => addCriterionCommand(d, ins.index))}><Plus />เพิ่มประเด็น</Button>
            <div className="grid gap-2 sm:grid-cols-2">
              {row('เกณฑ์การผ่าน', <Field label={`เกณฑ์การผ่านของแบบประเมิน ${ins.index + 1}`} value={ins.pass} disabled={disabled} onCommit={(v) => onCommand(() => setInstrumentCommand(ins.index, 'pass', v))} />)}
              {row('รายชื่อ', (
                <NativeSelect aria-label={`รายชื่อในแบบประเมิน ${ins.index + 1}`} className="h-8 text-sm" disabled={disabled} value={ins.roster} onChange={(e) => onCommand(() => setInstrumentCommand(ins.index, 'roster', e.target.value))}>
                  <option value="students">รายชื่อนักเรียน ({students.length} คน)</option><option value="blank">แถวว่าง</option>
                </NativeSelect>
              ))}
              {ins.roster === 'blank' && ins.kind === 'score-sheet' && row('จำนวนแถวว่าง', <Field label={`จำนวนแถวว่างของแบบประเมิน ${ins.index + 1}`} type="number" value={ins.blankRows} disabled={disabled} onCommit={(v) => onCommand(() => setInstrumentCommand(ins.index, 'blankRows', Number(v) || 0))} />)}
              {ins.kind === 'checklist' && <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={ins.perStudent} disabled={disabled} onChange={(e) => onCommand(() => setInstrumentCommand(ins.index, 'perStudent', e.target.checked))} />พิมพ์หนึ่งแผ่นต่อนักเรียนหนึ่งคน</label>}
            </div>
            {ins.kind === 'score-sheet' && (
              <p className="text-xs" data-testid="instrument-bands">
                เกณฑ์การวัด: {ins.bands.map((b) => `${b.range} ${b.quality}`).join(' · ') || '—'}
                {!list(list(data.instruments)[ins.index]?.bands).length && ins.bands.length > 0 && (
                  <button type="button" className="ml-2 text-primary hover:underline" disabled={disabled} onClick={() => onCommand(() => setBandsCommand(ins.index, ins.bands))}>(คำนวณอัตโนมัติ — กดเพื่อแก้เอง)</button>
                )}
              </p>
            )}
            {ins.kind === 'score-sheet' && list(list(data.instruments)[ins.index]?.bands).map((b, bi) => (
              <div key={bi} className="flex gap-1.5">
                <Field label={`ช่วงคะแนน ${bi + 1}`} value={b.range} disabled={disabled} className="w-36" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['instruments', ins.index, 'bands', bi, 'range'], value: v }))} />
                <Field label={`ระดับคุณภาพ ${bi + 1}`} value={b.quality} disabled={disabled} className="flex-1" onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['instruments', ins.index, 'bands', bi, 'quality'], value: v }))} />
              </div>
            ))}
          </div>
        ))}
      </Card>
      <Card title={<Toggle label="บันทึกหลังการสอน" on={sectionOn(data, 'reflection')} disabled={disabled} testId="toggle-reflection" onChange={(on) => onCommand((d) => toggleSectionCommand(d, 'reflection', on))} />}>
        {sectionOn(data, 'reflection') ? <Field label="บันทึกหลังการสอน" value={data.reflection} multiline placeholder="เว้นว่างไว้ได้ — แผนพิมพ์เป็นบรรทัดให้เขียน" disabled={disabled} onCommit={(v) => onCommand(() => ({ type: 'set_field', path: ['reflection'], value: v }))} /> : <p className="text-xs text-muted-foreground">ปิดอยู่</p>}
      </Card>
    </>
  )
}

// ── ชุดเอกสาร ──────────────────────────────────────────────────────

function PackageTab({ data, disabled, onCommand, onNotice, onExport }: LessonBuilderProps) {
  const sheets = sheetsOf(data)
  const add = (kind: SheetKind) => onCommand((d) => addSheetCommand(newSheet(kind, sheetsOf(d).filter((s) => s.kind === kind).length + 1)), `เพิ่ม${SHEET_KIND_LABELS[kind]}แล้ว`)
  return (
    <>
      <Card title="ส่งออก Word" testId="lesson-export">
        <p className="text-xs text-muted-foreground">แผน แบบประเมิน และใบงานเป็นชุดเดียวกัน — ส่งออกรวมหรือแยกได้ ไฟล์เปิดแก้ต่อใน Microsoft Word ได้ (A4 · TH SarabunPSK 16 pt)</p>
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" onClick={() => onExport({ part: 'package', label: 'ทั้งชุด' })} data-testid="export-package"><FileDown />ทั้งชุด</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => onExport({ part: 'plan', label: 'แผน' })} data-testid="export-plan"><FileDown />เฉพาะแผน</Button>
          <Button type="button" size="sm" variant="outline" disabled={!instrumentsOf(data).length} onClick={() => onExport({ part: 'forms', label: 'แบบประเมิน' })} data-testid="export-forms"><FileDown />แบบประเมิน</Button>
          <Button type="button" size="sm" variant="outline" disabled={!sheets.length} onClick={() => onExport({ part: 'sheets', label: 'ใบงานและใบความรู้' })} data-testid="export-sheets"><FileDown />ใบงานและใบความรู้</Button>
        </div>
      </Card>
      <div className="flex flex-wrap gap-1.5">
        {(['worksheet', 'knowledge', 'attachment'] as SheetKind[]).map((k) => <Button key={k} type="button" size="sm" variant="outline" disabled={disabled} onClick={() => add(k)} data-testid={`add-${k}`}><Plus />{SHEET_KIND_LABELS[k]}</Button>)}
      </div>
      {sheets.map((sheet) => {
        const s = sheet.item
        const set = (key: string, value: JsonValue) => onCommand(() => setSheetCommand(sheet.index, key, value))
        return (
          <Card key={sheet.index} testId="lesson-sheet" title={<span><span className="mr-1 rounded bg-muted px-1.5 py-0.5 text-[11px]">{SHEET_KIND_LABELS[sheet.kind]}</span>{sheet.title}</span>} actions={<div className="flex">
            <Icon label="ส่งออกเอกสารนี้" onClick={() => onExport({ sheet: sheet.index, label: sheet.title || SHEET_KIND_LABELS[sheet.kind] })}><FileDown /></Icon>
            <Icon label="เลื่อนขึ้น" disabled={disabled || sheet.index === 0} onClick={() => onCommand((d) => moveSheetCommand(d, sheet.index, sheet.index - 1))}><ArrowUp /></Icon>
            <Icon label="เลื่อนลง" disabled={disabled || sheet.index === sheets.length - 1} onClick={() => onCommand((d) => moveSheetCommand(d, sheet.index, sheet.index + 1))}><ArrowDown /></Icon>
            <Icon label="ลบเอกสาร" danger disabled={disabled} onClick={() => onCommand(() => removeSheetCommand(sheet.index), 'ลบแล้ว — ย้อนกลับได้ด้วยปุ่มเลิกทำ')}><Trash2 /></Icon>
          </div>}>
            {row('ชื่อเอกสาร', <Field label={`ชื่อเอกสาร ${sheet.index + 1}`} value={s.title} disabled={disabled} onCommit={(v) => set('title', v)} />)}
            {sheet.kind === 'worksheet' && row('คำชี้แจง', <Field label={`คำชี้แจง ${sheet.index + 1}`} value={s.instructions} multiline disabled={disabled} onCommit={(v) => set('instructions', v)} />)}
            {row('เนื้อหา', <Field label={`เนื้อหา ${sheet.index + 1}`} value={s.content} multiline disabled={disabled} onCommit={(v) => set('content', v)} />)}
            <ImageInput value={s.image} disabled={disabled} onChange={(img) => set('image', (img ?? null) as JsonValue)} onError={onNotice} />
            {sheet.kind === 'worksheet' && (
              <>
                {list(s.questions).map((q, qi) => (
                  <div key={qi} className="flex items-start gap-1">
                    <span className="mt-1.5 w-5 text-right text-xs text-muted-foreground">{qi + 1}.</span>
                    <Field label={`คำถามที่ ${qi + 1} ของ${sheet.title}`} value={q.text} multiline disabled={disabled} className="min-w-0 flex-1" onCommit={(v) => onCommand(() => setQuestionCommand(sheet.index, qi, 'text', v))} />
                    <Field label={`บรรทัดตอบของคำถามที่ ${qi + 1}`} type="number" value={q.lines ?? 4} disabled={disabled} className="w-16" onCommit={(v) => onCommand(() => setQuestionCommand(sheet.index, qi, 'lines', Math.max(0, Math.min(30, Number(v) || 0))))} />
                    <Icon label="เลื่อนคำถามขึ้น" disabled={disabled || qi === 0} onClick={() => onCommand((d) => moveQuestionCommand(d, sheet.index, qi, qi - 1))}><ArrowUp /></Icon>
                    <Icon label="ลบคำถาม" danger disabled={disabled} onClick={() => onCommand(() => removeQuestionCommand(sheet.index, qi))}><Trash2 /></Icon>
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => onCommand(() => addQuestionCommand(sheet.index))}><Plus />เพิ่มคำถาม</Button>
                  <label className="flex items-center gap-1.5 text-xs">บรรทัดชื่อสมาชิกกลุ่ม
                    <Field label={`บรรทัดชื่อสมาชิกกลุ่มของ${sheet.title}`} type="number" value={s.memberLines ?? 0} disabled={disabled} className="w-16" onCommit={(v) => set('memberLines', Math.max(0, Math.min(10, Number(v) || 0)))} />
                  </label>
                </div>
              </>
            )}
          </Card>
        )
      })}
    </>
  )
}
