import { useMemo, useState } from 'react'
import { Archive, ArchiveRestore, Copy, Eye, FilePlus2, FileText, LayoutTemplate, PencilLine } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { ExamNotInstalled } from '@/features/exam-studio/exam-ui'
import { formatScore } from '@/features/exam-studio/model'
import { openBytes } from '@/features/exam-studio/omr/sheet-assets'
import { layoutDoc } from '@/features/exam-studio/written/layout'
import { factsOf, writtenSectionOf } from '@/features/exam-studio/written/facts'
import { cloneDoc, starterDoc, type DocKind } from '@/features/exam-studio/written/model'
import { PaperTabs } from '@/features/exam-studio/written/paper-tabs'
import { PREVIEW_SHEET_CODE } from '@/features/exam-studio/written/sheet-code'
import { loadWrittenKit } from '@/features/exam-studio/written/written-assets'
import { WrittenEditor } from '@/features/exam-studio/written/written-editor'
import { loadDocImages } from '@/features/exam-studio/written/written-images'
import { learningErrorMessage } from '@/features/learning/errors'
import { Chips, EmptyState, ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { useLoad } from '@/features/student-portal-v2/use-load'
import { listExamSessions, type ExamSession } from '@/services/exam-studio-service'
import { getWrittenDoc, listWrittenDocs, saveWrittenDoc, setWrittenDocStatus, type WrittenDocSummary } from '@/services/exam-written-service'

type Filter = 'exam' | 'template' | 'archived'
const KIND_LABEL: Record<DocKind, string> = { exam: 'ข้อสอบพร้อมพื้นที่เขียนตอบ', answer: 'กระดาษคำตอบ (ไม่มีโจทย์)' }
const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })

/** ข้อสอบ / กระดาษข้อเขียน — the library of written documents and, with ?doc=, the designer itself. */
export function ExamWrittenPage() {
  const [params, setParams] = useSearchParams()
  const docId = params.get('doc')
  const data = useLoad(async () => {
    const [exams, docs] = await Promise.all([listExamSessions(), listWrittenDocs()])
    return { exams, docs }
  }, [docId === null])

  if (data.loading) return <SkeletonRows rows={5} />
  if (data.error || !data.data) return <ErrorState message={data.error ?? 'โหลดข้อมูลไม่สำเร็จ'} onRetry={data.reload} />
  if (!data.data.exams.installed) return <ExamNotInstalled />
  if (!data.data.docs.installed) return <ExamNotInstalled needs="0049" part="เครื่องมือออกแบบข้อสอบ / กระดาษข้อเขียน" />
  const exams = data.data.exams.items
  if (docId) return <WrittenEditor key={docId} docId={docId} exams={exams} onClose={() => setParams({})} />
  return <Library exams={exams} docs={data.data.docs.items} reload={data.reload} open={(id) => setParams({ doc: id })} />
}

function Library({ exams, docs, reload, open }: { exams: ExamSession[]; docs: WrittenDocSummary[]; reload: () => void; open: (id: string) => void }) {
  const { toast } = useToast()
  const [filter, setFilter] = useState<Filter>('exam')
  const [busy, setBusy] = useState(false)
  const usable = useMemo(() => exams.filter((e) => e.status !== 'archived' && writtenSectionOf(e)), [exams])
  const examById = useMemo(() => new Map(exams.map((e) => [e.id, e])), [exams])
  const templates = docs.filter((d) => d.isTemplate && d.status === 'active')

  // new document
  const [target, setTarget] = useState<string>(usable[0]?.id ?? 'template')
  const [kind, setKind] = useState<DocKind>('exam')
  const [source, setSource] = useState('starter')
  const [name, setName] = useState('')
  // "use a template with an exam"
  const [useTpl, setUseTpl] = useState<WrittenDocSummary | null>(null)
  const [useExam, setUseExam] = useState<string>(usable[0]?.id ?? '')

  const run = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true)
    try { await fn() } catch (err) { toast(learningErrorMessage(err, fail), 'error') } finally { setBusy(false) }
  }

  const create = () => run(async () => {
    const exam = target === 'template' ? null : examById.get(target) ?? null
    let doc = starterDoc(kind, exam ? factsOf(exam) : null)
    if (source !== 'starter') {
      const tpl = await getWrittenDoc(source)
      if (!tpl) throw new Error('ไม่พบแม่แบบนี้')
      doc = { ...cloneDoc(tpl.doc), kind }
    }
    const title = name.trim() || (exam ? `${kind === 'exam' ? 'ข้อสอบข้อเขียน' : 'กระดาษคำตอบข้อเขียน'} — ${exam.title}` : kind === 'exam' ? 'แม่แบบข้อสอบข้อเขียน' : 'แม่แบบกระดาษคำตอบข้อเขียน')
    const saved = await saveWrittenDoc({ docId: null, examId: exam?.id ?? null, name: title.slice(0, 160), isTemplate: !exam, doc: { ...doc, title: doc.title || title } })
    open(saved.docId)
  }, 'สร้างเอกสารไม่สำเร็จ')

  const copy = (d: WrittenDocSummary, as: { examId: string | null; isTemplate: boolean; suffix: string }, then: 'open' | 'stay') => run(async () => {
    const full = await getWrittenDoc(d.id)
    if (!full) throw new Error('ไม่พบเอกสารนี้')
    const saved = await saveWrittenDoc({ docId: null, examId: as.examId, name: `${d.name}${as.suffix}`.slice(0, 160), isTemplate: as.isTemplate, doc: cloneDoc(full.doc) })
    toast(as.isTemplate ? 'บันทึกเป็นแม่แบบแล้ว' : 'ทำสำเนาแล้ว', 'success')
    if (then === 'open') open(saved.docId)
    else reload()
  }, 'ทำสำเนาไม่สำเร็จ')

  const setStatus = (d: WrittenDocSummary, status: 'active' | 'archived') => run(async () => {
    await setWrittenDocStatus(d.id, status)
    toast(status === 'archived' ? 'เก็บเอกสารแล้ว (กู้คืนได้)' : 'กู้คืนเอกสารแล้ว', 'success')
    reload()
  }, 'เปลี่ยนสถานะไม่สำเร็จ')

  const preview = (d: WrittenDocSummary) => run(async () => {
    const [full, kit] = await Promise.all([getWrittenDoc(d.id), loadWrittenKit()])
    if (!full) throw new Error('ไม่พบเอกสารนี้')
    const images = await loadDocImages(full.doc, new Map())
    const out = await kit.render({ layout: layoutDoc(full.doc, kit.fonts.measurer), fonts: kit.fonts, fontkit: kit.fontkit, qrCreate: kit.qrCreate, sheets: [{ code: PREVIEW_SHEET_CODE }], title: d.name,
      images: Object.fromEntries([...images].map(([k, v]) => [k, { bytes: v.bytes, type: v.type }])) })
    if (!openBytes(out.bytes)) toast('เบราว์เซอร์ปิดกั้นหน้าต่างใหม่ กรุณาอนุญาตป๊อปอัปแล้วลองอีกครั้ง', 'error')
  }, 'สร้างตัวอย่างไม่สำเร็จ')

  const shown = docs.filter((d) => (filter === 'archived' ? d.status === 'archived' : d.status === 'active' && (filter === 'template' ? d.isTemplate : !d.isTemplate)))
  const count = (f: Filter) => docs.filter((d) => (f === 'archived' ? d.status === 'archived' : d.status === 'active' && (f === 'template' ? d.isTemplate : !d.isTemplate))).length

  return (
    <div className="space-y-5" data-testid="written-library">
      <div className="space-y-3">
        <PaperTabs active="written" />
        <div>
          <h1 className="text-lg font-semibold">ข้อสอบและกระดาษข้อเขียน</h1>
          <p className="mt-1 text-sm text-muted-foreground">ออกแบบข้อสอบอัตนัยและกระดาษคำตอบอัตนัยได้ในระบบ จัดวางบนกระดาษขนาดจริง แล้วพิมพ์เป็น PDF รายบุคคลพร้อม QR ทุกหน้า คะแนนยังไม่ถูกบันทึกหรือเผยแพร่ในขั้นตอนนี้</p>
        </div>
      </div>

      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft" aria-labelledby="new-written" data-testid="written-new">
        <h2 id="new-written" className="flex items-center gap-2 text-sm font-semibold"><FilePlus2 className="size-4 text-primary" />สร้างเอกสารใหม่</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">ใช้กับ
            <NativeSelect data-testid="new-target" value={target} onChange={(e) => setTarget(e.target.value)} className="h-10 w-full min-w-0 text-sm text-foreground">
              {usable.map((e) => { const s = writtenSectionOf(e)!; return <option key={e.id} value={e.id}>{e.title} — อัตนัย {s.questionCount} ข้อ {formatScore(s.maxScore)} คะแนน</option> })}
              <option value="template">แม่แบบ (ยังไม่ผูกกับรายการสอบ)</option>
            </NativeSelect>
          </label>
          <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">รูปแบบเอกสาร
            <NativeSelect data-testid="new-kind" value={kind} onChange={(e) => setKind(e.target.value as DocKind)} className="h-10 w-full min-w-0 text-sm text-foreground">
              <option value="exam">{KIND_LABEL.exam}</option><option value="answer">{KIND_LABEL.answer}</option>
            </NativeSelect>
          </label>
          <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">เริ่มจาก
            <NativeSelect data-testid="new-source" value={source} onChange={(e) => setSource(e.target.value)} className="h-10 w-full min-w-0 text-sm text-foreground">
              <option value="starter">โครงเริ่มต้นตามรายการสอบ</option>
              {templates.map((t) => <option key={t.id} value={t.id}>แม่แบบ: {t.name}</option>)}
            </NativeSelect>
          </label>
          <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">ชื่อเอกสาร (ไม่บังคับ)
            <Input data-testid="new-name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} className="h-10 w-full min-w-0 text-sm text-foreground" />
          </label>
        </div>
        {usable.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีรายการสอบที่มีส่วนอัตนัย จึงสร้างได้เฉพาะแม่แบบ เมื่อมีรายการสอบแล้วนำแม่แบบไปใช้ได้ทันที</p>}
        <Button type="button" data-testid="new-create" disabled={busy} onClick={create}><FilePlus2 className="size-4" />สร้างและเปิดตัวออกแบบ</Button>
      </section>

      <Chips label="กลุ่มเอกสาร" value={filter} onChange={setFilter} options={[{ key: 'exam', label: 'เอกสารของรายการสอบ', count: count('exam') }, { key: 'template', label: 'แม่แบบ', count: count('template') }, { key: 'archived', label: 'เก็บถาวร', count: count('archived') }]} />

      {shown.length === 0 ? (
        <EmptyState icon={FileText} title={filter === 'template' ? 'ยังไม่มีแม่แบบ' : filter === 'archived' ? 'ไม่มีเอกสารที่เก็บถาวร' : 'ยังไม่มีเอกสารข้อเขียน'} testId="written-empty">
          <p>{filter === 'template' ? 'เปิดเอกสารแล้วเลือก "บันทึกเป็นแม่แบบ" เพื่อใช้ซ้ำกับรายวิชาอื่น' : 'เริ่มจาก "สร้างเอกสารใหม่" ด้านบน'}</p>
        </EmptyState>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2" data-testid="written-doc-list">
          {shown.map((d) => {
            const exam = d.examId ? examById.get(d.examId) : null
            const latest = d.versions[0]
            const papers = d.versions.reduce((n, v) => n + v.sheetCount, 0)
            return (
              <li key={d.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-soft" data-testid="written-doc-card" data-doc-id={d.id}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{d.name}</p>
                  <Pill tone={d.status === 'archived' ? 'muted' : d.isTemplate ? 'blue' : 'primary'}>{d.status === 'archived' ? 'เก็บถาวร' : d.isTemplate ? 'แม่แบบ' : 'เอกสารสอบ'}</Pill>
                </div>
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{KIND_LABEL[d.kind]}{exam ? ` · ${exam.title}` : ''}</p>
                <p className="text-xs text-muted-foreground">แก้ไขล่าสุด {when(d.updatedAt)} · {latest ? `เวอร์ชันพิมพ์ล่าสุด v${latest.version} (${latest.pageCount} หน้า)` : 'ยังเป็นฉบับร่าง'}{papers ? ` · ออกกระดาษแล้ว ${papers} ชุด` : ''}</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Button type="button" size="sm" data-testid="doc-open" disabled={busy} onClick={() => open(d.id)}><PencilLine className="size-4" />{d.status === 'archived' ? 'เปิดดู' : 'เปิดแก้ไข'}</Button>
                  <Button type="button" size="sm" variant="outline" data-testid="doc-preview" disabled={busy} onClick={() => preview(d)}><Eye className="size-4" />ดูตัวอย่าง</Button>
                  <Button type="button" size="sm" variant="outline" data-testid="doc-duplicate" disabled={busy} onClick={() => copy(d, { examId: d.examId, isTemplate: d.isTemplate, suffix: ' (สำเนา)' }, 'stay')}><Copy className="size-4" />ทำสำเนา</Button>
                  {!d.isTemplate && <Button type="button" size="sm" variant="outline" data-testid="doc-as-template" disabled={busy} onClick={() => copy(d, { examId: null, isTemplate: true, suffix: ' (แม่แบบ)' }, 'stay')}><LayoutTemplate className="size-4" />บันทึกเป็นแม่แบบ</Button>}
                  {d.isTemplate && d.status === 'active' && <Button type="button" size="sm" variant="outline" data-testid="doc-use" disabled={busy || usable.length === 0} onClick={() => setUseTpl(d)}><FilePlus2 className="size-4" />ใช้กับรายการสอบ</Button>}
                  {d.status === 'active'
                    ? <Button type="button" size="sm" variant="outline" data-testid="doc-archive" disabled={busy} onClick={() => setStatus(d, 'archived')}><Archive className="size-4" />เก็บถาวร</Button>
                    : <Button type="button" size="sm" variant="outline" data-testid="doc-restore" disabled={busy} onClick={() => setStatus(d, 'active')}><ArchiveRestore className="size-4" />กู้คืน</Button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Dialog open={useTpl !== null} onOpenChange={(o) => { if (!o) setUseTpl(null) }}>
        <DialogContent data-testid="use-template-dialog">
          <DialogHeader>
            <DialogTitle>ใช้แม่แบบกับรายการสอบ</DialogTitle>
            <DialogDescription>ระบบจะทำสำเนาแม่แบบ "{useTpl?.name}" เป็นเอกสารของรายการสอบที่เลือก แม่แบบเดิมไม่ถูกแก้ไข</DialogDescription>
          </DialogHeader>
          <label className="block min-w-0 space-y-1 text-xs font-medium text-muted-foreground">รายการสอบ
            <NativeSelect data-testid="use-exam" value={useExam} onChange={(e) => setUseExam(e.target.value)} className="h-10 w-full min-w-0 text-sm text-foreground">
              {usable.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </NativeSelect>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setUseTpl(null)}>ยกเลิก</Button>
            <Button type="button" data-testid="use-confirm" disabled={busy || !useExam} onClick={() => { const t = useTpl; setUseTpl(null); if (t) void copy(t, { examId: useExam, isTemplate: false, suffix: ` — ${examById.get(useExam)?.title ?? ''}` }, 'open') }}>ทำสำเนาและเปิด</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
