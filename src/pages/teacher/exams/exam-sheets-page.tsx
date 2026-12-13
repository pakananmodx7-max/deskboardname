import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, Eye, FileText, Info, Maximize, Printer, Save, ZoomIn, ZoomOut } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useToast } from '@/components/ui/toast'
import { ExamNotInstalled, ExamStatusPill } from '@/features/exam-studio/exam-ui'
import { EXAM_TYPE_LABEL, formatScore } from '@/features/exam-studio/model'
import { buildGeometry, checkGeometry, checkLayoutInput, parseGeometry, planLayout, serializeGeometry } from '@/features/exam-studio/omr/geometry'
import { downloadBytes, loadQrCreate, loadSheetKit, openBytes } from '@/features/exam-studio/omr/sheet-assets'
import { PREVIEW_SHEET_CODE, qrMatrix, sheetQrPayload } from '@/features/exam-studio/omr/sheet-code'
import { SheetPreview } from '@/features/exam-studio/omr/sheet-preview'
import { markingGuideFor } from '@/features/exam-studio/omr/marking-guide'
import { defaultSpec, layoutInputOf, sheetTextFor, type OmrSpec, type SheetInstance } from '@/features/exam-studio/omr/spec'
import { PAPERS, type PaperKind } from '@/features/exam-studio/omr/units'
import { objectiveOf, setsOf, templateFits } from '@/features/exam-studio/omr/template-fit'
import { STUDIO_BASE } from '@/features/exam-studio/studio-nav'
import { PaperTabs } from '@/features/exam-studio/written/paper-tabs'
import { learningErrorMessage } from '@/features/learning/errors'
import { EmptyState, ErrorState, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { cn } from '@/lib/utils'
import { getExamSheetSummary, getRoster, issueSheets, listSheetTemplates, saveSheetTemplate, type SetMode, type SheetTemplate } from '@/services/exam-sheet-service'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'

const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'exam'

/** ออกแบบกระดาษคำตอบ — choose an exam, then lay out, preview and print its objective answer sheet. */
export function ExamSheetsPage() {
  const [params, setParams] = useSearchParams()
  const examId = params.get('exam')
  const data = useLoad(async () => {
    const [exams, templates] = await Promise.all([listExamSessions(), listSheetTemplates()])
    return { exams, templates }
  })

  if (data.loading) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed) return <ExamNotInstalled />
  if (!data.data.templates.installed) return <ExamNotInstalled needs="0048" part="เครื่องมือออกแบบกระดาษคำตอบ" />

  const usable = data.data.exams.items.filter((e) => e.status !== 'archived' && objectiveOf(e))
  const exam = usable.find((e) => e.id === examId) ?? null
  if (!exam) {
    return (
      <div className="space-y-4" data-testid="sheet-exam-picker">
        <PaperTabs active="omr" />
        <div>
          <h1 className="text-lg font-semibold">ออกแบบกระดาษคำตอบ</h1>
          <p className="mt-1 text-sm text-muted-foreground">เลือกรายการสอบที่มีส่วนปรนัย ระบบจะนำจำนวนข้อ ตัวเลือก ชุดข้อสอบ และคะแนนมาจากรายการสอบ ไม่ต้องกรอกซ้ำ</p>
        </div>
        {examId && <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert">ไม่พบรายการสอบนี้ หรือรายการสอบนี้ไม่มีส่วนปรนัย</p>}
        {usable.length === 0 ? (
          <EmptyState icon={FileText} title="ยังไม่มีรายการสอบที่มีส่วนปรนัย">
            <p>สร้างรายการสอบก่อน แล้วกลับมาออกแบบกระดาษคำตอบ</p>
            <Button asChild className="mt-2"><Link to={`${STUDIO_BASE}/new`}>สร้างรายการสอบ</Link></Button>
          </EmptyState>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {usable.map((e) => {
              const sec = objectiveOf(e)!
              return (
                <li key={e.id}>
                  <button type="button" onClick={() => setParams({ exam: e.id })} className="flex w-full flex-col gap-1 rounded-2xl border border-border bg-card p-4 text-left shadow-soft transition hover:border-primary/50 focus-visible:outline-2 focus-visible:outline-primary" data-testid="sheet-exam-option">
                    <span className="flex items-start justify-between gap-2"><span className="font-semibold leading-snug">{e.title}</span><ExamStatusPill status={e.status} /></span>
                    <span className="text-sm text-muted-foreground">{e.subjectName}{e.subjectCode ? ` (${e.subjectCode})` : ''} · {EXAM_TYPE_LABEL[e.examType]}</span>
                    <span className="text-sm">ปรนัย {sec.questionCount} ข้อ · {sec.choiceCount ?? 4} ตัวเลือก · {formatScore(sec.maxScore)} คะแนน{setsOf(e).length ? ` · ชุด ${setsOf(e).join(', ')}` : ''}</span>
                    <span className="text-xs text-muted-foreground">{e.rooms.length} ห้องเรียน</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    )
  }
  return <Designer key={exam.id} exam={exam} templates={data.data.templates.items} initialTemplateId={params.get('template')} onPickExam={() => setParams({})} />
}

type Target = 'personalized' | 'generic'
interface Saved { templateId: string; versionId: string; version: number; name: string; specJson: string; geometry: string }

function Designer({ exam, templates: loaded, initialTemplateId, onPickExam }: { exam: ExamSession; templates: SheetTemplate[]; initialTemplateId: string | null; onPickExam: () => void }) {
  const { toast } = useToast()
  const note = (m: { title: string; description?: string; variant: 'success' | 'error' | 'info' }) => toast(m.description ? `${m.title} · ${m.description}` : m.title, m.variant)
  // templates saved on this screen are added here, so the page never has to reload (and lose the form)
  const [templates, setTemplates] = useState(loaded)
  const sec = objectiveOf(exam)!
  const sets = setsOf(exam)
  const fitting = useMemo(() => templates.filter((t) => t.status === 'active' && templateFits(t, exam)), [templates, exam])
  const fresh = useMemo(() => defaultSpec({ questionCount: sec.questionCount, choiceCount: sec.choiceCount ?? 4, choiceStyle: sec.choiceStyle ?? 'thai', setLabels: sets }), [sec, sets])
  const start = fitting.find((t) => t.id === initialTemplateId) ?? null

  const savedOf = (t: SheetTemplate): Saved => ({ templateId: t.id, versionId: t.versions[0].id, version: t.versions[0].version, name: t.name, specJson: JSON.stringify(t.versions[0].spec), geometry: t.versions[0].geometry })
  const [saved, setSaved] = useState<Saved | null>(start ? savedOf(start) : null)
  const [name, setName] = useState(start?.name ?? `กระดาษคำตอบ ${sec.questionCount} ข้อ ${sec.choiceCount ?? 4} ตัวเลือก`)
  const [spec, setSpec] = useState<OmrSpec>(start ? start.versions[0].spec : fresh)
  const [paper, setPaper] = useState<PaperKind>('a4x2')
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [pageIndex, setPageIndex] = useState(0)
  const [target, setTarget] = useState<Target>('personalized')
  const [roomIds, setRoomIds] = useState<string[]>(exam.rooms.map((r) => r.classroomId))
  const [picked, setPicked] = useState<Record<string, string[] | undefined>>({})
  const [setMode, setSetMode] = useState<SetMode>(sets.length ? 'rotate' : 'none')
  const [split, setSplit] = useState(false)
  const [copies, setCopies] = useState('2')
  const [reissue, setReissue] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | { replaced: number; run: () => void }>(null)
  const [qr, setQr] = useState<boolean[][] | null>(null)

  const roster = useLoad(() => getRoster(exam.rooms.map((r) => r.classroomId)), [exam.id])
  const summary = useLoad(() => getExamSheetSummary(exam.id), [exam.id])

  useEffect(() => {
    let alive = true
    loadQrCreate().then((create) => alive && setQr(qrMatrix(create, sheetQrPayload(PREVIEW_SHEET_CODE, 1)))).catch(() => undefined)
    return () => { alive = false }
  }, [])

  const patch = (p: Partial<OmrSpec>) => setSpec((s) => ({ ...s, ...p }))
  const input = layoutInputOf(spec)
  const layoutIssues = checkLayoutInput(input)
  const blocked = layoutIssues.some((i) => i.level === 'error')
  const inputKey = JSON.stringify(input)
  const geometry = useMemo(() => (blocked ? null : buildGeometry(input)), [blocked, inputKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const problems = geometry ? checkGeometry(geometry) : []
  const plan = blocked ? null : planLayout(input)
  const text = sheetTextFor({ title: exam.title, subjectName: exam.subjectName, subjectCode: exam.subjectCode, semester: exam.semester, academicYear: exam.academicYear, questionCount: sec.questionCount, objectiveMax: sec.maxScore }, spec)
  const dirty = !saved || saved.name !== name.trim() || saved.specJson !== JSON.stringify(spec)
  const canExport = geometry !== null && problems.length === 0 && name.trim().length > 0

  const rooms = exam.rooms.map((r) => ({ ...r, students: roster.data?.find((x) => x.classroomId === r.classroomId)?.students ?? [] }))
  const chosenRooms = rooms.filter((r) => roomIds.includes(r.classroomId))
  const chosenStudents = (roomId: string) => {
    const all = rooms.find((r) => r.classroomId === roomId)?.students ?? []
    const only = picked[roomId]
    return only ? all.filter((s) => only.includes(s.id)) : all
  }
  const studentTotal = chosenRooms.reduce((n, r) => n + chosenStudents(r.classroomId).length, 0)
  const roomKey = JSON.stringify(roomIds)
  const pickedKey = JSON.stringify(picked)
  const sample: SheetInstance[] = useMemo(() => {
    const first = chosenRooms.flatMap((r) => chosenStudents(r.classroomId).map((s) => ({ s, r }))).slice(0, 2)
    if (target === 'generic') return [{ code: PREVIEW_SHEET_CODE, kind: 'generic' }, { code: PREVIEW_SHEET_CODE, kind: 'generic' }]
    const people: SheetInstance[] = first.map(({ s, r }, i) => ({ code: PREVIEW_SHEET_CODE, kind: 'personalized', studentName: s.name, studentCode: s.studentCode, classroomName: r.classroomName, number: s.number, setLabel: setMode === 'none' || !sets.length ? null : setMode === 'rotate' ? sets[i % sets.length] : setMode }))
    return people.length ? people : [{ code: PREVIEW_SHEET_CODE, kind: 'personalized', studentName: 'ชื่อ นามสกุล (ตัวอย่าง)', studentCode: '00000', classroomName: exam.rooms[0]?.classroomName ?? 'ห้อง', number: 1, setLabel: null }]
  }, [target, roomKey, pickedKey, setMode, roster.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const fail = (err: unknown) => toast(learningErrorMessage(err, 'ทำรายการไม่สำเร็จ กรุณาลองใหม่'), 'error')

  async function save(): Promise<Saved | null> {
    if (!geometry || !canExport) { note({ title: 'ยังบันทึกไม่ได้', description: problems[0] ?? layoutIssues.find((i) => i.level === 'error')?.message ?? 'กรุณาตั้งชื่อแม่แบบ', variant: 'error' }); return null }
    const geometryText = serializeGeometry(geometry)
    const res = await saveSheetTemplate(saved?.templateId ?? null, name.trim(), spec, geometryText)
    const next: Saved = { templateId: res.templateId, versionId: res.versionId, version: res.version, name: name.trim(), specJson: JSON.stringify(spec), geometry: geometryText }
    setSaved(next)
    setTemplates((list) => {
      const old = list.find((t) => t.id === res.templateId)
      const version = { id: res.versionId, version: res.version, spec, geometry: geometryText, checksum: res.checksum, createdAt: new Date().toISOString(), sheetCount: 0 }
      const item: SheetTemplate = { id: res.templateId, name: name.trim(), status: 'active', updatedAt: version.createdAt, versions: [version, ...(old?.versions ?? []).filter((v) => v.id !== res.versionId)] }
      return [item, ...list.filter((t) => t.id !== res.templateId)]
    })
    note({ title: res.newVersion && res.version > 1 ? `บันทึกเป็นเวอร์ชัน ${res.version} แล้ว` : 'บันทึกแม่แบบแล้ว', description: res.newVersion && res.version > 1 ? 'กระดาษที่พิมพ์จากเวอร์ชันก่อนหน้ายังอ่านได้ตามตำแหน่งเดิม' : undefined, variant: 'success' })
    return next
  }

  async function run(label: string, job: () => Promise<void>) {
    if (busy) return
    setBusy(label)
    try { await job() } catch (err) { fail(err) } finally { setBusy(null) }
  }

  async function previewPdf() {
    if (!geometry) return
    const kit = await loadSheetKit()
    const out = await kit.render({ geometry, spec, text, sheets: sample.slice(0, PAPERS[paper].slots.length), paper, fonts: kit.fonts, qrCreate: kit.qrCreate })
    if (!openBytes(out.bytes)) downloadBytes(out.bytes, `ตัวอย่าง-${fileSafe(exam.title)}.pdf`)
  }

  async function produce(mode: 'download' | 'print') {
    const use = dirty ? await save() : saved
    if (!use) return
    // sheets are always drawn from the geometry stored with the saved version
    const g = parseGeometry(use.geometry)
    const kit = await loadSheetKit()
    const files: { name: string; sheets: SheetInstance[] }[] = []
    if (target === 'generic') {
      const [sheet] = await issueSheets({ examId: exam.id, versionId: use.versionId, kind: 'generic', reissue })
      const n = Math.min(200, Math.max(1, Number.parseInt(copies, 10) || 1))
      files.push({ name: `กระดาษคำตอบเปล่า-${fileSafe(exam.title)}.pdf`, sheets: Array.from({ length: n }, () => ({ code: sheet.code, kind: 'generic' as const })) })
    } else {
      const ids = chosenRooms.flatMap((r) => chosenStudents(r.classroomId).map((s) => s.id))
      const everyone = chosenRooms.every((r) => !picked[r.classroomId])
      const issued = await issueSheets({ examId: exam.id, versionId: use.versionId, kind: 'personalized', classroomIds: chosenRooms.map((r) => r.classroomId), studentIds: everyone ? null : ids, setMode, reissue })
      const byStudent = new Map(issued.map((s) => [s.studentId, s]))
      const perRoom = chosenRooms.map((r) => ({
        room: r,
        sheets: chosenStudents(r.classroomId).flatMap((s): SheetInstance[] => {
          const it = byStudent.get(s.id)
          return it ? [{ code: it.code, kind: 'personalized', studentName: s.name, studentCode: s.studentCode, classroomName: r.classroomName, number: s.number, setLabel: it.setLabel }] : []
        }),
      })).filter((x) => x.sheets.length)
      if (split) for (const x of perRoom) files.push({ name: `กระดาษคำตอบ-${fileSafe(exam.title)}-${fileSafe(x.room.classroomName)}.pdf`, sheets: x.sheets })
      else files.push({ name: `กระดาษคำตอบ-${fileSafe(exam.title)}.pdf`, sheets: perRoom.flatMap((x) => x.sheets) })
    }
    let total = 0
    const shortened = new Set<string>()
    for (const f of files) {
      if (!f.sheets.length) continue
      const out = await kit.render({ geometry: g, spec: JSON.parse(use.specJson) as OmrSpec, text, sheets: f.sheets, paper, fonts: kit.fonts, qrCreate: kit.qrCreate })
      total += out.sheetsDrawn
      out.shortened.forEach((s) => shortened.add(s))
      if (mode === 'print' && files.length === 1) { if (!openBytes(out.bytes)) downloadBytes(out.bytes, f.name) } else downloadBytes(out.bytes, f.name)
    }
    setReissue(false)
    summary.reload()
    if (total === 0) note({ title: 'ไม่มีนักเรียนในห้องที่เลือก', variant: 'error' })
    else note({ title: mode === 'print' ? 'เปิดไฟล์สำหรับพิมพ์แล้ว' : `สร้าง PDF แล้ว ${total} แผ่นคำตอบ`, description: `พิมพ์ที่ขนาดจริง 100% (Actual size) ห้ามใช้ Fit to page${shortened.size ? ` · ข้อความที่ยาวเกินถูกย่อ: ${[...shortened].join(', ')}` : ''}`, variant: 'success' })
  }

  function askProduce(mode: 'download' | 'print') {
    if (!canExport) { note({ title: 'ยังสร้าง PDF ไม่ได้', description: problems[0] ?? 'กรุณาตรวจการตั้งค่า', variant: 'error' }); return }
    if (target === 'personalized' && studentTotal === 0) { note({ title: 'ยังไม่ได้เลือกนักเรียน', description: 'เลือกห้องเรียนที่มีนักเรียนอย่างน้อย 1 คน หรือใช้กระดาษคำตอบเปล่า', variant: 'error' }); return }
    const go = () => void run(mode, () => produce(mode))
    const already = summary.data?.studentIds ?? []
    const ids = target === 'personalized' ? chosenRooms.flatMap((r) => chosenStudents(r.classroomId).map((s) => s.id)) : []
    const willChange = saved && !dirty ? !(summary.data?.versionIds ?? []).includes(saved.versionId) : true
    const replaced = target === 'personalized' ? ids.filter((id) => already.includes(id)).length : 0
    if (replaced > 0 && (reissue || willChange)) setConfirm({ replaced, run: go })
    else go()
  }

  const maxZoom = 6
  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2 shadow-soft" data-testid="sheet-toolbar">
      <Button type="button" size="sm" variant={dirty ? 'default' : 'outline'} disabled={busy !== null || !canExport} onClick={() => void run('save', async () => { await save() })} data-testid="sheet-save"><Save />{busy === 'save' ? 'กำลังบันทึก…' : 'บันทึกแม่แบบ'}</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy !== null || !geometry} onClick={() => void run('preview', previewPdf)} data-testid="sheet-preview-pdf"><Eye />{busy === 'preview' ? 'กำลังสร้าง…' : 'ดูตัวอย่าง PDF'}</Button>
      <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
      <div className="hidden items-center gap-1 sm:flex">
        <Button type="button" size="sm" variant="ghost" aria-label="ย่อ" onClick={() => setZoom((z) => Math.max(1.5, (z === 'fit' ? 3 : z) - 0.5))} data-testid="sheet-zoom-out"><ZoomOut /></Button>
        <span className="w-14 text-center text-xs tabular-nums text-muted-foreground" data-testid="sheet-zoom-label">{zoom === 'fit' ? 'พอดี' : `${Math.round((zoom / 3.78) * 100)}%`}</span>
        <Button type="button" size="sm" variant="ghost" aria-label="ขยาย" onClick={() => setZoom((z) => Math.min(maxZoom, (z === 'fit' ? 3 : z) + 0.5))} data-testid="sheet-zoom-in"><ZoomIn /></Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setZoom('fit')} data-testid="sheet-zoom-fit"><Maximize />พอดีหน้ากระดาษ</Button>
      </div>
      <span className="ml-auto flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => askProduce('print')} data-testid="sheet-print"><Printer />พิมพ์</Button>
        <Button type="button" size="sm" disabled={busy !== null} onClick={() => askProduce('download')} data-testid="sheet-download"><Download />{busy === 'download' ? 'กำลังสร้าง PDF…' : 'ดาวน์โหลด PDF'}</Button>
      </span>
    </div>
  )

  return (
    <div className="space-y-3" data-testid="sheet-designer">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-snug">ออกแบบกระดาษคำตอบ</h1>
          <p className="mt-0.5 text-sm text-muted-foreground"><span className="font-medium text-foreground">{exam.title}</span> · {exam.subjectName}{exam.subjectCode ? ` (${exam.subjectCode})` : ''}</p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onPickExam} data-testid="sheet-change-exam">เปลี่ยนรายการสอบ</Button>
      </div>
      {toolbar}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[19rem_minmax(0,1fr)_20rem]">
        {/* left: settings */}
        <section className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 shadow-soft xl:order-1" aria-label="ตั้งค่ากระดาษ" data-testid="sheet-settings">
          <div className="rounded-xl bg-muted/60 p-3 text-sm" data-testid="sheet-exam-facts">
            <p className="font-medium">จากรายการสอบ</p>
            <p className="mt-1 text-muted-foreground">ปรนัย {sec.questionCount} ข้อ · {sec.choiceCount ?? 4} ตัวเลือก ({(geometry?.choiceLabels ?? []).join(' ')}) · {formatScore(sec.maxScore)} คะแนน{sets.length ? ` · ชุด ${sets.join(', ')}` : ''}</p>
            <Link to={`${STUDIO_BASE}/${exam.id}/edit`} className="mt-1 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline">แก้จำนวนข้อหรือคะแนนที่รายการสอบ</Link>
          </div>
          <Lab label="แม่แบบ">
            <NativeSelect
              value={saved?.templateId ?? ''}
              onChange={(e) => {
                const t = fitting.find((x) => x.id === e.target.value)
                if (t) { setSaved(savedOf(t)); setName(t.name); setSpec(t.versions[0].spec) } else { setSaved(null); setSpec(fresh); setName(`กระดาษคำตอบ ${sec.questionCount} ข้อ ${sec.choiceCount ?? 4} ตัวเลือก`) }
                setPageIndex(0)
              }}
              data-testid="sheet-template"
            >
              <option value="">แม่แบบใหม่</option>
              {fitting.map((t) => <option key={t.id} value={t.id}>{t.name} (v{t.versions[0].version})</option>)}
            </NativeSelect>
          </Lab>
          <Lab label="ชื่อแม่แบบ"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} data-testid="sheet-name" /></Lab>
          {saved && (
            <p className="text-xs text-muted-foreground" data-testid="sheet-version">
              เวอร์ชัน {saved.version}{dirty ? ' · มีการแก้ไขที่ยังไม่บันทึก' : ' · บันทึกแล้ว'}
            </p>
          )}
          <Lab label="ขนาดกระดาษ">
            <NativeSelect value={paper} onChange={(e) => setPaper(e.target.value as PaperKind)} data-testid="sheet-paper">
              {(Object.keys(PAPERS) as PaperKind[]).map((k) => <option key={k} value={k}>{PAPERS[k].label}</option>)}
            </NativeSelect>
          </Lab>
          <Lab label="จำนวนคอลัมน์" hint={plan ? `ใช้ได้ ${plan.minColumns}–${plan.maxColumns} คอลัมน์ (ตอนนี้ ${plan.columns} คอลัมน์ × ${plan.rows} แถว)` : undefined}>
            <NativeSelect value={String(spec.columns)} onChange={(e) => patch({ columns: e.target.value === 'auto' ? 'auto' : Number(e.target.value) })} data-testid="sheet-columns">
              <option value="auto">อัตโนมัติ</option>
              {plan && Array.from({ length: plan.maxColumns - plan.minColumns + 1 }, (_, i) => plan.minColumns + i).map((n) => <option key={n} value={n}>{n} คอลัมน์</option>)}
            </NativeSelect>
          </Lab>
          <Lab label="รูปแบบหัวกระดาษ">
            <NativeSelect value={spec.headerStyle} onChange={(e) => patch({ headerStyle: e.target.value as OmrSpec['headerStyle'] })} data-testid="sheet-header-style">
              <option value="full">เต็ม — ชื่อโรงเรียน ชื่อการสอบ รายวิชา</option>
              <option value="compact">กระชับ — ชื่อการสอบเด่น</option>
            </NativeSelect>
          </Lab>
          <Lab label="ชื่อโรงเรียน"><Input value={spec.schoolName} onChange={(e) => patch({ schoolName: e.target.value })} maxLength={80} data-testid="sheet-school" /></Lab>
          <Lab label="ตัวอักษรตัวเลือก">
            <NativeSelect value={spec.bubbleLabels} onChange={(e) => patch({ bubbleLabels: e.target.value as OmrSpec['bubbleLabels'] })} data-testid="sheet-bubble-labels">
              <option value="inside">ในวงคำตอบ (สีจาง) และหัวคอลัมน์</option>
              <option value="header">เฉพาะหัวคอลัมน์</option>
            </NativeSelect>
          </Lab>
          <Lab label="คำชี้แจง" hint="ไม่เกิน 2 บรรทัด ข้อความที่ยาวกว่านั้นจะถูกย่อใน PDF">
            <Textarea value={spec.instructions} onChange={(e) => patch({ instructions: e.target.value })} rows={2} maxLength={300} data-testid="sheet-instructions" />
          </Lab>
          <fieldset className="space-y-1.5 text-sm">
            <legend className="font-medium">แสดงบนกระดาษ</legend>
            <p className="text-xs text-muted-foreground">ส่วนเหล่านี้ไม่ใช้ในการสแกน จึงซ่อนได้ ส่วนเครื่องหมายมุม QR และวงคำตอบย้ายไม่ได้</p>
            {([['school', 'ชื่อโรงเรียน'], ['subject', 'รายวิชาและรหัสวิชา'], ['term', 'ภาคเรียนและปีการศึกษา'], ['score', 'จำนวนข้อและคะแนนเต็ม'], ['studentCode', 'รหัสนักเรียน'], ['instructions', 'คำชี้แจง'], ['markingGuide', 'ตัวอย่างการฝน']] as [keyof OmrSpec['show'], string][]).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-primary" checked={spec.show[key]} onChange={(e) => patch({ show: { ...spec.show, [key]: e.target.checked } })} data-testid={`sheet-show-${key}`} />
                {label}
              </label>
            ))}
            {spec.show.markingGuide && geometry && geometry.pages.some((p) => !markingGuideFor(geometry, p)) && (
              <p className="text-xs text-muted-foreground" data-testid="sheet-guide-no-room">แบบนี้มีวงคำตอบเต็มพื้นที่ จึงไม่มีที่ว่างพอสำหรับตัวอย่างการฝน{geometry.pages.length > 1 ? 'ในบางหน้า' : ''} ระบบไม่ย่อวงคำตอบเพื่อเพิ่มที่ จึงไม่พิมพ์กล่องนี้</p>
            )}
          </fieldset>
        </section>

        {/* centre: the paper */}
        <section className="min-w-0 xl:order-2" aria-label="ตัวอย่างกระดาษ">
          <div className="sm:hidden">{/* phone: the toolbar's zoom is hidden; the paper always fits the screen */}</div>
          {geometry && geometry.pages.length > 1 && (
            <div className="mb-2 flex flex-wrap items-center gap-1 text-sm" data-testid="sheet-pages">
              {geometry.pages.map((p, i) => (
                <button key={p.page} type="button" onClick={() => setPageIndex(i)} className={cn('rounded-lg px-3 py-1', i === pageIndex ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>หน้า {p.page} (ข้อ {p.firstQuestion}–{p.lastQuestion})</button>
              ))}
            </div>
          )}
          <div className="overflow-auto rounded-2xl border border-border bg-muted/50 p-3 sm:p-5" data-testid="sheet-canvas">
            {geometry ? (
              <div className="mx-auto" style={zoom === 'fit' ? { maxWidth: paper === 'a4x2' ? '34rem' : '46rem' } : { width: `${PAPERS[paper].width * zoom}px` }}>
                <SheetPreview geometry={geometry} spec={spec} text={text} paper={paper} sheets={sample} pageIndex={pageIndex} qr={qr} />
              </div>
            ) : (
              <p className="p-6 text-center text-sm text-destructive" role="alert">{layoutIssues.find((i) => i.level === 'error')?.message}</p>
            )}
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />ภาพนี้วาดจากตำแหน่งชุดเดียวกับไฟล์ PDF · QR ในภาพเป็นตัวอย่าง ไฟล์ที่ดาวน์โหลดจะมีรหัสจริงของกระดาษแต่ละใบ · กด “ดูตัวอย่าง PDF” เพื่อดูไฟล์จริง</p>
        </section>

        {/* right: who to print for, checks */}
        <section className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 shadow-soft xl:order-3" aria-label="พิมพ์และตรวจสอบ" data-testid="sheet-output">
          <div>
            <p className="text-sm font-medium">ตรวจสอบก่อนพิมพ์</p>
            <ul className="mt-2 space-y-1.5 text-sm" data-testid="sheet-checks" data-ok={canExport && !blocked}>
              {[...layoutIssues.map((i) => ({ ok: false, warn: i.level === 'warning', text: i.message })), ...problems.map((p) => ({ ok: false, warn: false, text: p }))].map((c, i) => (
                <li key={i} className={cn('flex items-start gap-2', c.warn ? 'text-warning-foreground' : 'text-destructive')} data-testid={c.warn ? 'sheet-warning' : 'sheet-problem'}><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{c.text}</li>
              ))}
              {geometry && problems.length === 0 && (
                <>
                  <Ok>วงคำตอบครบ {geometry.questionCount} ข้อ × {geometry.choiceCount} ตัวเลือก ไม่ทับกัน ขนาด {geometry.bubbleRadius * 2} มม.</Ok>
                  <Ok>เครื่องหมายมุม 4 จุดและแถบบอกทิศทางอยู่ในระยะที่เครื่องพิมพ์พิมพ์ได้</Ok>
                  <Ok>QR ขนาด {geometry.qr.size} มม. มีพื้นที่ว่างรอบ {geometry.qr.quiet} มม.</Ok>
                  <Ok>คะแนนเต็มปรนัย {formatScore(sec.maxScore)} คะแนน ตรงกับรายการสอบ</Ok>
                </>
              )}
            </ul>
          </div>

          <fieldset className="space-y-2 text-sm">
            <legend className="font-medium">พิมพ์ให้ใคร</legend>
            <label className="flex items-start gap-2"><input type="radio" name="target" className="mt-1 accent-primary" checked={target === 'personalized'} onChange={() => setTarget('personalized')} data-testid="sheet-target-personalized" /><span>รายบุคคล<span className="block text-xs text-muted-foreground">พิมพ์ชื่อ ห้อง เลขที่ และ QR ของนักเรียนแต่ละคนไว้แล้ว</span></span></label>
            <label className="flex items-start gap-2"><input type="radio" name="target" className="mt-1 accent-primary" checked={target === 'generic'} onChange={() => setTarget('generic')} data-testid="sheet-target-generic" /><span>กระดาษคำตอบเปล่า<span className="block text-xs text-muted-foreground">นักเรียนเขียนชื่อเอง ครูจับคู่กับรายชื่อตอนตรวจ ถ่ายเอกสารเพิ่มได้</span></span></label>
          </fieldset>

          {target === 'personalized' ? (
            <div className="space-y-2" data-testid="sheet-rooms">
              {roster.loading && <p className="text-sm text-muted-foreground">กำลังโหลดรายชื่อ…</p>}
              {roster.error && <p className="text-sm text-destructive" role="alert">{roster.error}</p>}
              {rooms.map((r) => {
                const on = roomIds.includes(r.classroomId)
                const only = picked[r.classroomId]
                return (
                  <div key={r.classroomId} className={cn('rounded-xl border p-2.5 text-sm', on ? 'border-primary/50 bg-primary/5' : 'border-border')} data-testid="sheet-room">
                    <label className="flex items-center gap-2 font-medium">
                      <input type="checkbox" className="size-4 accent-primary" checked={on} onChange={(e) => setRoomIds((ids) => (e.target.checked ? [...ids, r.classroomId] : ids.filter((x) => x !== r.classroomId)))} data-testid="sheet-room-check" />
                      <span className="min-w-0 flex-1 break-words">{r.classroomName}</span>
                      <span className="shrink-0 text-xs font-normal text-muted-foreground">{only ? `${only.length}/` : ''}{r.students.length} คน</span>
                    </label>
                    {on && r.students.length > 0 && (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-xs text-primary" data-testid="sheet-room-pick">เลือกเฉพาะบางคน</summary>
                        <div className="mt-1.5 flex gap-2 text-xs">
                          <button type="button" className="underline" onClick={() => setPicked((p) => ({ ...p, [r.classroomId]: undefined }))}>ทุกคน</button>
                          <button type="button" className="underline" onClick={() => setPicked((p) => ({ ...p, [r.classroomId]: [] }))}>ไม่เลือก</button>
                        </div>
                        <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto pr-1">
                          {r.students.map((s) => (
                            <li key={s.id}>
                              <label className="flex items-center gap-2 py-0.5">
                                <input type="checkbox" className="size-4 accent-primary" checked={!only || only.includes(s.id)} onChange={(e) => setPicked((p) => { const base = p[r.classroomId] ?? r.students.map((x) => x.id); return { ...p, [r.classroomId]: e.target.checked ? [...base, s.id] : base.filter((x) => x !== s.id) } })} data-testid="sheet-student-check" />
                                <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{s.number ?? '–'}</span>
                                <span className="min-w-0 break-words">{s.name}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )
              })}
              {sets.length > 0 && (
                <Lab label="ชุดข้อสอบของแต่ละคน">
                  <NativeSelect value={setMode} onChange={(e) => setSetMode(e.target.value as SetMode)} data-testid="sheet-set-mode">
                    <option value="rotate">สลับตามเลขที่ ({sets.join(', ')}, …)</option>
                    <option value="none">ไม่กำหนด — นักเรียนฝนชุดเอง</option>
                    {sets.map((s) => <option key={s} value={s}>ทุกคนใช้ชุด {s}</option>)}
                  </NativeSelect>
                </Lab>
              )}
              {chosenRooms.length > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={split} onChange={(e) => setSplit(e.target.checked)} data-testid="sheet-split" />แยกไฟล์ PDF ตามห้อง</label>}
              <p className="text-sm" data-testid="sheet-count">จะสร้าง <span className="font-semibold">{studentTotal}</span> คน{plan && plan.pages > 1 ? ` × ${plan.pages} หน้า` : ''}{paper === 'a4x2' && plan ? ` = A4 ${Math.ceil((studentTotal * plan.pages) / 2)} แผ่น` : ''}</p>
            </div>
          ) : (
            <Lab label="จำนวนชุดในไฟล์" hint="A4 หนึ่งแผ่นมี 2 ชุด พิมพ์ 1 แผ่นแล้วถ่ายเอกสารเพิ่มได้">
              <Input value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, '').slice(0, 3))} inputMode="numeric" data-testid="sheet-copies" />
            </Lab>
          )}

          <div className="space-y-1.5 rounded-xl bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground" data-testid="sheet-issued">
            <p>{summary.data ? `ออกรหัสกระดาษของรายการสอบนี้แล้ว: รายบุคคล ${summary.data.personalized} ใบ · กระดาษเปล่า ${summary.data.generic} แบบ${summary.data.voided ? ` · ยกเลิกแล้ว ${summary.data.voided} ใบ` : ''}` : 'กำลังตรวจกระดาษที่ออกไปแล้ว…'}</p>
            <p>ดาวน์โหลดซ้ำด้วยแม่แบบเดิมจะได้รหัสเดิม (พิมพ์ซ้ำได้) การดาวน์โหลดเป็นการบันทึกแม่แบบและออกรหัสกระดาษ ไม่มีการบันทึกคะแนนหรือแจ้งเตือนนักเรียน</p>
            <label className="flex items-start gap-2 text-foreground"><input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={reissue} onChange={(e) => setReissue(e.target.checked)} data-testid="sheet-reissue" /><span>ออกรหัสใหม่ (กระดาษที่พิมพ์ไปแล้วของนักเรียนที่เลือกจะถือว่าเป็นฉบับเก่า)</span></label>
          </div>
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 text-xs leading-relaxed" data-testid="sheet-print-advice">
            <p className="font-medium">คำแนะนำการพิมพ์</p>
            <p className="mt-1">ตั้งค่าเครื่องพิมพ์เป็น <strong>ขนาดจริง 100% (Actual size)</strong> ห้ามเลือก Fit to page หรือย่อ-ขยาย ใช้กระดาษขาว A4 80 แกรม พิมพ์ขาวดำได้ แล้วตัดตามเส้นประกลางแผ่น</p>
          </div>
          <div className="flex flex-col gap-2 sm:hidden">
            <Button type="button" disabled={busy !== null} onClick={() => askProduce('download')} data-testid="sheet-download-mobile"><Download />ดาวน์โหลด PDF</Button>
          </div>
        </section>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title="มีกระดาษคำตอบที่ออกไปแล้ว"
        description={`นักเรียน ${confirm?.replaced ?? 0} คนมีกระดาษคำตอบของรายการสอบนี้อยู่แล้ว การดำเนินการนี้จะออกรหัสใหม่ให้ และกระดาษที่พิมพ์ไปก่อนหน้าจะถือเป็นฉบับเก่า (ระบบยังจำได้และจะแจ้งเมื่อสแกนพบ) ต้องการดำเนินการต่อหรือไม่`}
        confirmLabel="ออกรหัสใหม่และสร้าง PDF"
        onConfirm={() => { const go = confirm?.run; setConfirm(null); go?.() }}
      />
    </div>
  )
}

function Lab({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <span className="mt-1 block">{children}</span>
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

function Ok({ children }: { children: React.ReactNode }) {
  return <li className="flex items-start gap-2 text-foreground" data-testid="sheet-check-ok"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />{children}</li>
}
