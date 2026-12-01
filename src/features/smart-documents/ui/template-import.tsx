import { AlertTriangle, ArrowLeft, CheckCircle2, FileInput, Info, Loader2, Plus, Trash2, Upload } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

import { CAPABILITY_LABELS, STATUS_LABELS, type CapabilityEntry } from '../fidelity/capabilities.ts'
import type { ImportAnalysis } from '../fidelity/analyze-import.ts'
import type { ImportOptions } from '../fidelity/docx/standardize.ts'
import { autoMarks, type OrderMapping } from '../import/auto-map.ts'
import type { FieldMark } from '../import/save-template.ts'
import { BROWSER_FONT_SOURCE } from '../fidelity/fonts/installed.ts'
import { MODES, type WorkingMode } from '../fidelity/modes.ts'
import { VerificationBadge } from './document-center'
import { OrderReport } from './order-report'

/**
 * Template Import. Reads the uploaded file with the Phase 3 engine, shows
 * what it is and what a template made from it could do, lets the user
 * decide what (if anything) to standardise, pick a working mode, mark the
 * fields, and save a draft template.
 *
 * Nothing is converted on its own and no capability is promised that the
 * file type cannot deliver.
 */

export interface TemplateImportProps {
  /** analyses the chosen file (lazy-loads the engine) */
  analyze: (file: File) => Promise<ImportAnalysis>
  /** applies the chosen Import Options to a copy and reports what changed */
  applyOptions: (file: File, options: ImportOptions) => Promise<string[]>
  /** saves a draft template; returns its name */
  save: (file: File, input: { name: string; categoryKey: string; mode: WorkingMode; marks: FieldMark[]; options: ImportOptions }) => Promise<string>
  categories: { key: string; name: string }[]
  backHref: string
  /**
   * Auto Document Mapping (Word): reads the file as a committee order with the school's staff directory.
   * Returns null for other formats. Nothing is created by reading.
   */
  readOrder?: (file: File) => Promise<OrderMapping | null>
  /** creates the structured document from what was read and returns its id */
  createSmart?: (mapping: OrderMapping) => Promise<string>
}

/** how the imported Word file will be worked on */
export type UseMode = 'smart' | 'keep'

const SUPPORT_TONE: Record<CapabilityEntry['support'], string> = { yes: 'text-emerald-700', limited: 'text-amber-700', no: 'text-muted-foreground' }
const SUPPORT_LABEL: Record<CapabilityEntry['support'], string> = { yes: 'ทำได้', limited: 'ทำได้บางส่วน', no: 'ทำไม่ได้' }

export function TemplateImport({ analyze, applyOptions, save, categories, backHref, readOrder, createSmart }: TemplateImportProps) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null)
  const [options, setOptions] = useState<ImportOptions>({})
  const [optionSummary, setOptionSummary] = useState<string[] | null>(null)
  const [mode, setMode] = useState<WorkingMode>('preserve')
  const [marks, setMarks] = useState<FieldMark[]>([])
  const [name, setName] = useState('')
  const [categoryKey, setCategoryKey] = useState(categories[0]?.key ?? 'other')
  const [saved, setSaved] = useState<string | null>(null)
  const [order, setOrder] = useState<OrderMapping | null>(null)
  const [useMode, setUseMode] = useState<UseMode>('keep')

  const pick = async (chosen: File) => {
    setBusy(true)
    setFile(chosen)
    setAnalysis(null)
    setMarks([])
    setOptionSummary(null)
    setSaved(null)
    setOrder(null)
    try {
      const result = await analyze(chosen)
      setAnalysis(result)
      // Auto Document Mapping: read at once; the mode that fits is suggested, the teacher can change it
      const mapping = result.format === 'docx' && readOrder ? await readOrder(chosen).catch(() => null) : null
      setOrder(mapping)
      setUseMode(mapping?.usable ? 'smart' : 'keep')
      setName(chosen.name.replace(/\.[^.]+$/, ''))
      setMode(result.profile.profile === 'unknown' ? 'preserve' : 'repair')
      if (result.format === 'docx' && result.profile.profile === 'appointment_order') setCategoryKey('official_order')
      else if (result.profile.profile === 'exam') setCategoryKey('exam')
      else if (result.profile.profile === 'lesson_plan') setCategoryKey('lesson_plan')
      else if (result.profile.profile === 'memo') setCategoryKey('memo')
    } catch (err) {
      toast((err as Error).message || 'อ่านไฟล์ไม่สำเร็จ', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4" data-testid="template-import">
      <header className="flex flex-wrap items-center gap-3">
        <Button asChild variant="ghost" size="icon" aria-label="กลับไประบบเอกสาร">
          <Link to={backHref}><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-xl font-bold tracking-tight">นำเข้าแบบฟอร์ม</h1>
          <p className="text-xs text-muted-foreground">อ่านไฟล์ Word, Excel หรือ PDF แล้วทำเป็นแม่แบบ โดยเก็บไฟล์ต้นฉบับไว้ไม่เปลี่ยน</p>
        </div>
      </header>

      <section aria-label="เลือกไฟล์" className="rounded-xl border border-dashed border-border p-5 text-center">
        <Upload className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
        <p className="mt-2 text-sm font-medium">เลือกไฟล์แบบฟอร์ม</p>
        <p className="text-xs text-muted-foreground">.docx (รองรับครบที่สุด) · .xlsx · .pdf</p>
        <label htmlFor={inputId} className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">
          <FileInput className="size-4" aria-hidden="true" />
          เลือกไฟล์
          <input id={inputId} type="file" accept=".docx,.xlsx,.pdf" className="sr-only" disabled={busy}
            onChange={(e) => {
              const chosen = e.target.files?.[0]
              e.target.value = ''
              if (chosen) void pick(chosen)
            }} />
        </label>
        {busy && <p className="mt-2 flex items-center justify-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3 animate-spin" />กำลังวิเคราะห์ไฟล์…</p>}
      </section>

      {analysis && !saved && (
        <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="import-not-saved">
          อ่านไฟล์แล้ว แต่<strong>ยังไม่ได้เก็บไว้ในระบบ</strong> — ตรวจผลด้านล่าง แล้วกด “บันทึกเอกสารต้นฉบับ” ท้ายหน้านี้ จึงจะเรียกใช้ซ้ำได้
        </p>
      )}
      {analysis && analysis.format === 'docx' && (
        <section aria-label="ผลการอ่านอัตโนมัติ" className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3" data-testid="auto-mapping">
          <h2 className="text-sm font-semibold">ผลการอ่านอัตโนมัติ — เลือกวิธีใช้งานเอกสารนี้</h2>
          <div className="grid gap-2 md:grid-cols-2">
            <label className={cn('flex cursor-pointer gap-2 rounded-xl border bg-card p-3 text-sm', useMode === 'smart' ? 'border-primary' : 'border-border', !order?.usable && 'cursor-not-allowed opacity-60')}>
              <input type="radio" name="use-mode" className="mt-1 accent-[var(--primary)]" checked={useMode === 'smart'} disabled={!order?.usable} onChange={() => setUseMode('smart')} data-testid="mode-smart" />
              <span>
                <span className="font-medium">เอกสารอัจฉริยะ{order?.usable ? ' (แนะนำ)' : ''}</span>
                <span className="block text-xs text-muted-foreground">
                  {order?.usable
                    ? 'ระบบอ่านฝ่ายงาน รายชื่อ และหน้าที่จากไฟล์มาเป็นเอกสารที่แก้ได้ครบ ใช้ตัวจัดคณะกรรมการและเมนเนมได้ทันที — หน้ากระดาษจะเป็นรูปแบบคำสั่งมาตรฐานของ Class N ไม่ใช่หน้าตาของไฟล์เดิม'
                    : 'ใช้ได้เมื่อระบบอ่านโครงสร้างของเอกสารได้ — ตอนนี้รองรับคำสั่งแต่งตั้งคณะกรรมการ และไฟล์นี้ยังอ่านเป็นคำสั่งแต่งตั้งไม่ได้'}
                </span>
              </span>
            </label>
            <label className={cn('flex cursor-pointer gap-2 rounded-xl border bg-card p-3 text-sm', useMode === 'keep' ? 'border-primary' : 'border-border')}>
              <input type="radio" name="use-mode" className="mt-1 accent-[var(--primary)]" checked={useMode === 'keep'} onChange={() => setUseMode('keep')} data-testid="mode-keep" />
              <span>
                <span className="font-medium">รักษาต้นฉบับ{order?.usable ? '' : ' (แนะนำ)'}</span>
                <span className="block text-xs text-muted-foreground">
                  ทุกย่อหน้าและทุกช่องตาราง ({autoMarks(analysis.paragraphs).marks.length} ช่อง) แก้ข้อความได้โดยไม่ต้องกำหนดเอง ส่งออกเป็นสำเนาของไฟล์เดิม — ยังเพิ่มหรือลบย่อหน้าและแถวตารางไม่ได้ และยังไม่ได้ตรวจสอบรูปแบบกับ Word จริง
                </span>
              </span>
            </label>
          </div>
          {order?.usable && useMode === 'smart' && <OrderReport mapping={order} />}
          {order && !order.usable && order.found.length > 0 && <p className="text-xs text-muted-foreground">ที่อ่านได้: {order.found.map((f) => f.label).join(' · ')}</p>}
        </section>
      )}
      {analysis && (
        <>
          <section aria-label="ผลการวิเคราะห์ไฟล์" className="grid gap-3 md:grid-cols-2">
            <dl className="space-y-1.5 rounded-xl border border-border p-3 text-sm">
              <h2 className="text-sm font-semibold">ไฟล์</h2>
              <Row label="ชื่อไฟล์" value={analysis.fileName} />
              <Row label="ชนิด" value={analysis.format.toUpperCase()} />
              <Row label="ขนาดกระดาษ" value={analysis.pageSize ?? '—'} />
              <Row label="ประเภทเอกสารที่ระบบเดา" value={`${analysis.profile.profile === 'unknown' ? 'ไม่ทราบ' : analysis.profile.profile} — ${analysis.profile.reason}`} />
              {analysis.format === 'docx' && <Row label="ย่อหน้า" value={`${analysis.paragraphs.length} · รูป ${analysis.images.length}`} />}
              {analysis.pdf && <Row label="ชนิด PDF" value={`${analysis.pdf.kind} · ${analysis.pdf.pages.length} หน้า · ช่องฟอร์ม ${analysis.pdf.fields.length}`} />}
              {analysis.xlsx && <Row label="แผ่นงาน" value={analysis.xlsx.sheets.map((s) => s.name).join(', ')} />}
              <Row label="SHA-256" value={`${analysis.sha256.slice(0, 16)}…`} />
            </dl>

            <div className="space-y-1.5 rounded-xl border border-border p-3">
              <h2 className="text-sm font-semibold">ฟอนต์ที่เอกสารใช้</h2>
              {analysis.fonts.length === 0 && <p className="text-xs text-muted-foreground">ไม่พบข้อมูลฟอนต์ในไฟล์นี้</p>}
              <ul className="space-y-1 text-xs">
                {analysis.fontPolicy.requirements.map((r) => (
                  <li key={r.family} className="flex items-start gap-1.5">
                    {r.status === 'available' ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />}
                    <span>{r.message}</span>
                  </li>
                ))}
              </ul>
              {!analysis.fontPolicy.canRenderFaithfully && <p className="mt-1 text-xs text-muted-foreground">{analysis.fontPolicy.warnings[0]}</p>}
              <p className="mt-1 border-t border-border pt-1 text-xs text-muted-foreground">{BROWSER_FONT_SOURCE} — ผลการวัดการจัดวางจึงเป็นค่าประมาณ และระบบไม่ใช้ฟอนต์อื่นแทนให้เอง</p>
            </div>
          </section>

          <section aria-label="ความสามารถของแม่แบบนี้" className="rounded-xl border border-border p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">แม่แบบนี้จะทำอะไรได้</h2>
              <VerificationBadge status={analysis.capabilities.fidelity} />
            </div>
            <ul className="grid gap-1 text-xs sm:grid-cols-2">
              {analysis.capabilities.entries.map((entry) => (
                <li key={entry.key} className="flex items-start gap-1.5">
                  <span className={cn('w-20 shrink-0 font-medium', SUPPORT_TONE[entry.support])}>{SUPPORT_LABEL[entry.support]}</span>
                  <span className="min-w-0">
                    {CAPABILITY_LABELS[entry.key]}
                    {entry.reason && <span className="block text-muted-foreground">{entry.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
            <ul className="mt-2 space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
              {analysis.limits.map((l, i) => <li key={i} className="flex gap-1.5"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{l}</li>)}
            </ul>
            <p className="mt-2 text-xs text-muted-foreground">สถานะเริ่มต้นของแม่แบบที่นำเข้าคือ “{STATUS_LABELS.unverified}” — จะเลื่อนขึ้นเมื่อทดสอบกับไฟล์จริงและผู้ใช้ยืนยันผลลัพธ์</p>
          </section>

          {analysis.deviations && !analysis.deviations.matchesStandard && (
            <section aria-label="ตัวเลือกการนำเข้า" className="rounded-xl border border-border p-3">
              <h2 className="text-sm font-semibold">ตัวเลือกการนำเข้า</h2>
              <p className="text-xs text-muted-foreground">ไฟล์นี้ต่างจากมาตรฐานโรงเรียน (TH SarabunPSK 16 pt · A4) — ระบบจะไม่เปลี่ยนให้เองจนกว่าจะเลือก</p>
              <ul className="mt-1.5 space-y-1 text-xs text-muted-foreground">{analysis.deviations.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>
              <div className="mt-2 space-y-1.5">
                <Option checked={!options.font && !options.paper} onChange={() => setOptions({})} label="คงรูปแบบต้นฉบับทั้งหมด" detail="แนะนำเมื่อต้องการให้เอกสารเหมือนเดิมทุกประการ" />
                <Option checked={!!options.font && !!options.paper} onChange={() => setOptions({ font: true, paper: true })} label="ปรับเป็นมาตรฐานโรงเรียนสักงามวิทยา" detail="เปลี่ยนฟอนต์เป็น TH SarabunPSK และกระดาษเป็น A4 (ขนาดตัวอักษรและระยะขอบคงเดิม)" />
                <Option checked={!!options.font !== !!options.paper} onChange={() => setOptions({ font: true })} label="ปรับเฉพาะบางส่วน" detail="เลือกเองว่าจะปรับฟอนต์ หรือขนาดกระดาษ" />
                {(!!options.font !== !!options.paper) && (
                  <div className="ml-6 flex flex-wrap gap-3 text-xs">
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={!!options.font} onChange={(e) => setOptions((o) => ({ ...o, font: e.target.checked || undefined }))} />ฟอนต์เป็น TH SarabunPSK</label>
                    <label className="flex items-center gap-1.5"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={!!options.paper} onChange={(e) => setOptions((o) => ({ ...o, paper: e.target.checked || undefined }))} />กระดาษเป็น A4</label>
                  </div>
                )}
              </div>
              <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy}
                onClick={() => {
                  if (!file) return
                  setBusy(true)
                  applyOptions(file, options).then((summary) => setOptionSummary(summary), (err: unknown) => toast((err as Error).message, 'error')).finally(() => setBusy(false))
                }}>
                ดูผลของตัวเลือกนี้
              </Button>
              {optionSummary && <ul className="mt-2 space-y-1 text-xs text-emerald-700" data-testid="option-summary">{optionSummary.map((s, i) => <li key={i}>✓ {s}</li>)}</ul>}
            </section>
          )}

          <section aria-label="โหมดการทำงาน" className="rounded-xl border border-border p-3">
            <h2 className="text-sm font-semibold">โหมดการทำงานกับเอกสารนี้</h2>
            <ul className="mt-1.5 space-y-1.5">
              {MODES.map((m) => (
                <li key={m.mode}>
                  <Option checked={mode === m.mode} onChange={() => setMode(m.mode)} label={`${m.code} — ${m.label}`}
                    detail={m.needsHermes ? 'ต้องใช้ เมนเนม (จะเชื่อมใน Phase 6) — เลือกไว้ล่วงหน้าได้ แต่ยังไม่ทำงาน' : m.mode === 'custom' ? 'เลือกความสามารถเองในหน้าทำงาน' : ''} />
                </li>
              ))}
            </ul>
          </section>

          {analysis.format === 'docx' && (
            <details aria-label="กำหนดช่องข้อมูล" className="rounded-xl border border-border p-3" data-testid="manual-marks">
              <summary className="cursor-pointer text-sm font-semibold">ตั้งค่าขั้นสูง: กำหนดช่องข้อมูลเอง ({marks.length ? `${marks.length} ช่อง — ใช้แทนการสร้างช่องอัตโนมัติ` : 'ไม่จำเป็น — ระบบสร้างช่องให้ทุกย่อหน้าอยู่แล้ว'})</summary>
              <p className="text-xs text-muted-foreground">เลือกย่อหน้าแล้วระบุข้อความที่จะกลายเป็นช่องกรอก — ระบบจะติด “จุดยึด” ในสำเนาของไฟล์ ต้นฉบับไม่ถูกแก้</p>
              <MarkEditor paragraphs={analysis.paragraphs} marks={marks} onChange={setMarks} />
            </details>
          )}

          <section aria-label="บันทึกแม่แบบ" className="rounded-xl border border-border p-3">
            <h2 className="mb-2 text-sm font-semibold">บันทึกเอกสารต้นฉบับไว้ใช้ซ้ำ</h2>
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[14rem] flex-1 text-xs text-muted-foreground">
                ชื่อแม่แบบ
                <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1" aria-label="ชื่อแม่แบบ" />
              </label>
              <label className="text-xs text-muted-foreground">
                ประเภท
                <NativeSelect value={categoryKey} onChange={(e) => setCategoryKey(e.target.value)} className="mt-1" aria-label="ประเภทเอกสาร">
                  {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </NativeSelect>
              </label>
              <Button type="button" disabled={busy || !name.trim() || !file}
                onClick={() => {
                  if (!file) return
                  setBusy(true)
                  // the original is always kept, with every paragraph editable unless fields were marked by hand
                  const fields = marks.length || analysis.format !== 'docx' ? marks : autoMarks(analysis.paragraphs).marks
                  save(file, { name: name.trim(), categoryKey, mode, marks: fields, options })
                    .then(async (savedName) => {
                      setSaved(savedName)
                      if (useMode === 'smart' && order?.usable && createSmart) {
                        const documentId = await createSmart(order)
                        toast('เก็บไฟล์ต้นฉบับแล้ว และสร้างเอกสารอัจฉริยะจากเนื้อหาในไฟล์')
                        navigate(`${backHref}?doc=${documentId}`)
                      } else toast(`เก็บเอกสารต้นฉบับ “${savedName}” แล้ว`)
                    })
                    .catch((err: unknown) => toast((err as Error).message, 'error'))
                    .finally(() => setBusy(false))
                }}>
                {useMode === 'smart' && order?.usable ? 'เก็บต้นฉบับและสร้างเอกสารอัจฉริยะ' : 'บันทึกเอกสารต้นฉบับ'}
              </Button>
            </div>
            {saved && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700" data-testid="import-saved">
                <CheckCircle2 className="size-3.5" /><Link to={`${backHref}?start=source`} className="font-semibold underline underline-offset-2" data-testid="import-open-sources">เปิดเอกสารต้นฉบับของฉัน</Link> · บันทึก “{saved}” แล้ว — สถานะ {STATUS_LABELS.unverified}; ทดสอบกับไฟล์จริงและให้ผู้ใช้ยืนยันเพื่อเลื่อนสถานะ
              </p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 text-xs">
      <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{value}</dd>
    </div>
  )
}

function Option({ checked, onChange, label, detail }: { checked: boolean; onChange: () => void; label: string; detail?: string }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm', checked ? 'border-primary/40 bg-primary/5' : 'border-border hover:bg-muted/60')}>
      <input type="radio" className="mt-0.5 size-4 accent-[var(--primary)]" checked={checked} onChange={onChange} />
      <span className="min-w-0">
        <span className="block font-medium">{label}</span>
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
    </label>
  )
}

function MarkEditor({ paragraphs, marks, onChange }: { paragraphs: { index: number; text: string; inTable: boolean }[]; marks: FieldMark[]; onChange: (marks: FieldMark[]) => void }) {
  const [paragraph, setParagraph] = useState(paragraphs.findIndex((p) => p.text.trim() !== ''))
  const [text, setText] = useState('')
  const [label, setLabel] = useState('')
  const current = paragraphs.find((p) => p.index === paragraph)
  const canAdd = !!current && text.trim() !== '' && current.text.includes(text) && label.trim() !== ''

  return (
    <div className="mt-2 space-y-2">
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <NativeSelect aria-label="ย่อหน้า" value={paragraph} onChange={(e) => { setParagraph(Number(e.target.value)); setText('') }}>
          {paragraphs.filter((p) => p.text.trim() !== '').slice(0, 400).map((p) => (
            <option key={p.index} value={p.index}>{p.index + 1}. {p.text.slice(0, 70)}{p.inTable ? ' [ตาราง]' : ''}</option>
          ))}
        </NativeSelect>
      </div>
      {current && (
        <p className="rounded-lg bg-muted/60 px-2 py-1.5 text-xs" data-testid="paragraph-text">{current.text || '(ย่อหน้าว่าง)'}</p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[10rem] flex-1 text-xs text-muted-foreground">
          ข้อความที่จะกลายเป็นช่องกรอก
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="คัดลอกข้อความจากย่อหน้าด้านบน" className="mt-1" aria-label="ข้อความที่จะกลายเป็นช่องกรอก" />
        </label>
        <label className="min-w-[8rem] flex-1 text-xs text-muted-foreground">
          ชื่อช่อง
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="เช่น ปีการศึกษา" className="mt-1" aria-label="ชื่อช่อง" />
        </label>
        <Button type="button" size="sm" variant="outline" disabled={!canAdd}
          onClick={() => {
            onChange([...marks, { name: `sd_f${marks.length + 1}`, label: label.trim(), paragraph, text }])
            setText('')
            setLabel('')
          }}>
          <Plus />เพิ่มช่อง
        </Button>
      </div>
      {text.trim() !== '' && current && !current.text.includes(text) && <p className="text-xs text-destructive">ไม่พบข้อความนี้ในย่อหน้าที่เลือก</p>}
      {marks.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border" data-testid="field-marks">
          {marks.map((m, i) => (
            <li key={m.name} className="flex items-center gap-2 px-2 py-1.5 text-xs">
              <Badge variant="secondary">{m.label}</Badge>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">ย่อหน้า {m.paragraph + 1} · “{m.text}”</span>
              <Button type="button" variant="ghost" size="icon" className="size-6 text-destructive" aria-label={`ลบช่อง ${m.label}`} onClick={() => onChange(marks.filter((_, k) => k !== i))}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
