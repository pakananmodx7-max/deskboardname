import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, Copy, Download, Eye, Grid3x3, Heading, Image as ImageIcon, LayoutTemplate, ListChecks,
  Map as MapIcon, Maximize, Minus, PencilRuler, PenLine, Printer, Redo2, Rows3, Save, ScrollText, SeparatorHorizontal, Signature, SquareDashed, Table, Trash2, Type, Undo2, ZoomIn, ZoomOut,
  type LucideIcon,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { formatScore } from '@/features/exam-studio/model'
import { downloadBytes, openBytes } from '@/features/exam-studio/omr/sheet-assets'
import { learningErrorMessage } from '@/features/learning/errors'
import { ErrorState, Pill, SkeletonRows } from '@/features/student-portal-v2/ui'
import { cn } from '@/lib/utils'
import { getRoster } from '@/services/exam-sheet-service'
import type { ExamSession } from '@/services/exam-studio-service'
import {
  DraftConflictError, getWrittenDoc, getWrittenSheetSummary, issueWrittenSheets, publishWrittenDoc, saveWrittenDoc, setWrittenDocStatus, uploadExamAsset,
  type WrittenDocFull, type WrittenVersionInfo,
} from '@/services/exam-written-service'

import { layoutDoc } from './layout'
import {
  BLOCK_LABELS, BLOCK_TYPES, checkQuestions, cloneDoc, duplicateBlocks, findBlock, insertBlock, MAX_BLOCKS, moveBlocks, newBlock, normalizeDoc, numberQuestions, questionMap, removeBlocks, serializeDoc,
  totalScore, updateBlock, type Block, type BlockType, type WrittenDoc,
} from './model'
import type { WrittenSheet } from './render-pdf'
import { PREVIEW_SHEET_CODE } from './sheet-code'
import { loadWrittenKit, type WrittenKit } from './written-assets'
import { DND_TYPE } from './canvas-util'
import { WrittenCanvas } from './written-canvas'
import { loadDocImages, type LoadedImage } from './written-images'
import { BlockProps, PageProps } from './written-props'

const PX_PER_MM = 96 / 25.4
const ICONS: Record<BlockType, LucideIcon> = {
  text: Type, heading: Heading, instructions: ScrollText, question: ListChecks, lines: Rows3, box: SquareDashed, table: Table, image: ImageIcon, map: MapIcon, drawing: PencilRuler,
  score: CheckCircle2, signature: Signature, divider: Minus, break: SeparatorHorizontal,
}
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'exam'
const backupKey = (docId: string) => `classn-written-draft:${docId}`

function imageRatio(url: string): Promise<number> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1.5)
    img.onerror = () => resolve(1.5)
    img.src = url
  })
}

interface History { doc: WrittenDoc; past: WrittenDoc[]; future: WrittenDoc[] }
type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'
type ExportMode = 'preview' | 'generic' | 'personalized'

function Tool({ label, icon: Icon, onClick, disabled, testId, pressed, text }: { label: string; icon: LucideIcon; onClick: () => void; disabled?: boolean; testId?: string; pressed?: boolean; text?: boolean }) {
  return (
    <Button type="button" variant="outline" size="sm" className={cn('h-9 gap-1.5 px-2.5', pressed && 'border-primary bg-primary/10 text-primary')} aria-label={label} title={label} aria-pressed={pressed} data-testid={testId} disabled={disabled} onClick={onClick}>
      <Icon className="size-4" />{text && <span className="hidden xl:inline">{label}</span>}
    </Button>
  )
}

export function WrittenEditor({ docId, exams, onClose }: { docId: string; exams: ExamSession[]; onClose: () => void }) {
  const [boot, setBoot] = useState<{ full: WrittenDocFull; kit: WrittenKit; restored: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let alive = true
    Promise.all([getWrittenDoc(docId), loadWrittenKit()]).then(([full, kit]) => {
      if (!alive) return
      if (!full) return setError('ไม่พบเอกสารนี้ หรือคุณครูไม่มีสิทธิ์เปิดเอกสารนี้')
      // a draft typed after the last successful save (closed tab, lost connection) is kept in this browser
      let restored = false
      try {
        const raw = localStorage.getItem(backupKey(docId))
        if (raw && full.status === 'active') {
          const b = JSON.parse(raw) as { base?: string; content?: string }
          if (b.base === full.draftUpdatedAt && typeof b.content === 'string' && b.content !== serializeDoc(full.doc)) { full.doc = normalizeDoc(JSON.parse(b.content)); restored = true }
          else localStorage.removeItem(backupKey(docId))
        }
      } catch { /* a broken backup is ignored */ }
      setBoot({ full, kit, restored })
    }, (err: unknown) => { if (alive) setError(learningErrorMessage(err, 'เปิดเอกสารไม่สำเร็จ')) })
    return () => { alive = false }
  }, [docId, nonce])

  const reload = () => { setBoot(null); setError(null); setNonce((n) => n + 1) }
  if (error) return <ErrorState message={error} onRetry={reload} />
  if (!boot) return <SkeletonRows rows={6} />
  return <Editor key={`${docId}-${nonce}`} full={boot.full} kit={boot.kit} restored={boot.restored} exam={boot.full.examId ? exams.find((e) => e.id === boot.full.examId) ?? null : null} onClose={onClose} onReload={reload} />
}

function Editor({ full, kit, restored, exam, onClose, onReload }: { full: WrittenDocFull; kit: WrittenKit; restored: boolean; exam: ExamSession | null; onClose: () => void; onReload: () => void }) {
  const { toast } = useToast()
  const docId = full.id
  const [archived, setArchived] = useState(full.status === 'archived')
  const readOnly = archived

  // ── document + undo history ──
  const [hist, setHist] = useState<History>({ doc: full.doc, past: [], future: [] })
  const histRef = useRef(hist)
  const lastEdit = useRef({ key: '', at: 0 })
  const doc = hist.doc
  const apply = (h: History) => { histRef.current = h; setHist(h) }
  /** `key` joins quick successive edits of one field (typing) into a single undo step */
  const commit = useCallback((next: WrittenDoc, key?: string) => {
    const h = histRef.current
    if (next === h.doc) return
    const now = Date.now()
    const merge = !!key && lastEdit.current.key === key && now - lastEdit.current.at < 1200 && h.past.length > 0
    lastEdit.current = { key: key ?? '', at: now }
    apply({ doc: next, past: merge ? h.past : [...h.past.slice(-99), h.doc], future: [] })
  }, [])
  const undo = useCallback(() => { const h = histRef.current; if (!h.past.length) return; lastEdit.current = { key: '', at: 0 }; apply({ doc: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.doc, ...h.future] }) }, [])
  const redo = useCallback(() => { const h = histRef.current; if (!h.future.length) return; lastEdit.current = { key: '', at: 0 }; apply({ doc: h.future[0], past: [...h.past, h.doc], future: h.future.slice(1) }) }, [])

  const [name, setName] = useState(full.name)
  const [selection, setSelection] = useState<string[]>([])
  const [zoomPct, setZoomPct] = useState<number | 'fit'>('fit')
  const [grid, setGrid] = useState(false)
  const [margins, setMargins] = useState(true)
  const [versions, setVersions] = useState<WrittenVersionInfo[]>(full.versions)

  // ── layout: the same engine the PDF uses ──
  const layout = useMemo(() => layoutDoc(doc, kit.fonts.measurer), [doc, kit])
  const facts = useMemo(() => { const s = exam?.sections.find((x) => x.kind === 'written'); return s ? { questionCount: s.questionCount, maxScore: s.maxScore, questionScores: s.questionScores } : null }, [exam])
  const problems = useMemo(() => [...checkQuestions(doc, facts), ...layout.problems], [doc, facts, layout])
  const errors = problems.filter((p) => p.level === 'error')
  const numbers = useMemo(() => new Map(numberQuestions(doc).map((q) => [q.blockId, q.number])), [doc])
  const selected = selection.length === 1 ? findBlock(doc, selection[0]) : null
  const contentWidth = layout.pages[0]?.content.w ?? 180

  // ── pictures ──
  const imageCache = useRef(new Map<string, LoadedImage>())
  const [images, setImages] = useState<Record<string, string>>({})
  const [uploading, setUploading] = useState(false)
  const imagePaths = useMemo(() => doc.blocks.flatMap((b) => ((b.type === 'image' || b.type === 'map') && b.path ? [b.path] : [])).join('|'), [doc])
  useEffect(() => {
    let alive = true
    void loadDocImages(histRef.current.doc, imageCache.current).then((m) => { if (alive) setImages(Object.fromEntries([...m].map(([k, v]) => [k, v.url]))) })
    return () => { alive = false }
  }, [imagePaths])

  // ── saving: autosave to the server draft, with a copy in this browser until it lands ──
  const [saveState, setSaveState] = useState<SaveState>(restored ? 'dirty' : 'saved')
  const base = useRef(full.draftUpdatedAt)
  const savedContent = useRef(restored ? '' : serializeDoc(full.doc))
  const savedName = useRef(full.name)
  const saving = useRef<Promise<boolean> | null>(null)
  const latest = useRef({ doc, name })
  useEffect(() => { latest.current = { doc, name } })

  const saveNow = useCallback(async (force = false): Promise<boolean> => {
    if (saving.current) await saving.current
    const { doc: d, name: n } = latest.current
    const content = serializeDoc(d)
    const title = n.trim() || 'เอกสารข้อเขียน'
    if (!force && content === savedContent.current && title === savedName.current) { setSaveState('saved'); return true }
    setSaveState('saving')
    const job = (async () => {
      try {
        const res = await saveWrittenDoc({ docId, examId: full.examId, name: title, isTemplate: full.isTemplate, doc: d, base: force ? null : base.current })
        base.current = res.draftUpdatedAt
        savedContent.current = content
        savedName.current = title
        const now = latest.current
        if (serializeDoc(now.doc) === content) { try { localStorage.removeItem(backupKey(docId)) } catch { /* private mode */ } setSaveState((now.name.trim() || 'เอกสารข้อเขียน') === title ? 'saved' : 'dirty') }
        else setSaveState('dirty')
        return true
      } catch (err) {
        if (err instanceof DraftConflictError) setSaveState('conflict')
        else { setSaveState('error'); toast(learningErrorMessage(err, 'บันทึกไม่สำเร็จ การแก้ไขยังเก็บไว้ในเครื่องนี้'), 'error') }
        return false
      } finally { saving.current = null }
    })()
    saving.current = job
    return job
  }, [docId, full.examId, full.isTemplate, toast])

  useEffect(() => {
    if (readOnly) return
    const content = serializeDoc(doc)
    const dirty = content !== savedContent.current || (name.trim() || 'เอกสารข้อเขียน') !== savedName.current
    if (!dirty) {
      // edited and put back (or undone) before the save ran: nothing is pending any more
      setSaveState((s) => (s === 'dirty' || s === 'error' ? 'saved' : s))
      try { localStorage.removeItem(backupKey(docId)) } catch { /* private mode */ }
      return
    }
    setSaveState((s) => (s === 'conflict' ? s : 'dirty'))
    try { localStorage.setItem(backupKey(docId), JSON.stringify({ base: base.current, content })) } catch { /* storage full or private mode: the server save still runs */ }
    const t = window.setTimeout(() => { void saveNow() }, 1500)
    return () => window.clearTimeout(t)
  }, [doc, name, docId, readOnly, saveNow])

  useEffect(() => {
    if (saveState === 'saved') return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  useEffect(() => { if (restored) toast('กู้คืนการแก้ไขล่าสุดที่ยังไม่ได้บันทึกจากเครื่องนี้แล้ว', 'info') }, [restored, toast])

  // ── editing commands ──
  const patchBlock = (id: string, patch: Partial<Block>, key?: string) => commit(updateBlock(doc, id, patch), key)
  const addBlock = (type: BlockType, index?: number) => {
    if (readOnly) return
    if (doc.blocks.length >= MAX_BLOCKS) return toast(`เอกสารหนึ่งมีองค์ประกอบได้ไม่เกิน ${MAX_BLOCKS} ชิ้น`, 'error')
    const b = newBlock(type)
    const last = selection.length ? Math.max(...selection.map((id) => doc.blocks.findIndex((x) => x.id === id))) : -1
    commit(insertBlock(doc, b, index ?? (last >= 0 ? last + 1 : doc.blocks.length)))
    setSelection([b.id])
  }
  const duplicate = () => { if (readOnly || !selection.length) return; const r = duplicateBlocks(doc, selection); commit(r.doc); setSelection(r.newIds) }
  const remove = () => { if (readOnly || !selection.length) return; commit(removeBlocks(doc, selection)); setSelection([]) }
  const shift = (d: -1 | 1) => {
    if (readOnly || !selection.length) return
    const idx = selection.map((id) => doc.blocks.findIndex((b) => b.id === id)).filter((i) => i >= 0)
    const to = d < 0 ? Math.max(0, Math.min(...idx) - 1) : Math.min(doc.blocks.length, Math.max(...idx) + 2)
    commit(moveBlocks(doc, selection, to))
  }
  const alignSelection = (how: 'left' | 'center' | 'right') => {
    if (readOnly) return
    let next = doc
    for (const p of layout.pages) for (const b of p.blocks) {
      if (!selection.includes(b.id) || b.continued) continue
      const x = how === 'left' ? 0 : how === 'center' ? (p.content.w - b.w) / 2 : p.content.w - b.w
      const blk = findBlock(next, b.id)
      if (blk) next = updateBlock(next, b.id, { x: Math.max(0, Math.round(x * 10) / 10), w: blk.w === 0 && how !== 'left' ? Math.round(b.w) : blk.w } as Partial<Block>)
    }
    commit(next)
  }

  const upload = async (file: File) => {
    if (!selected || (selected.type !== 'image' && selected.type !== 'map')) return
    setUploading(true)
    try {
      const up = await uploadExamAsset(docId, file)
      const url = URL.createObjectURL(new Blob([up.bytes as BlobPart], { type: up.type === 'png' ? 'image/png' : 'image/jpeg' }))
      imageCache.current.set(up.path, { bytes: up.bytes, type: up.type, url })
      const ratio = await imageRatio(url)
      setImages((m) => ({ ...m, [up.path]: url }))
      patchBlock(selected.id, { path: up.path, ratio: Math.round(ratio * 1000) / 1000 } as Partial<Block>)
    } catch (err) { toast(learningErrorMessage(err, 'อัปโหลดรูปภาพไม่สำเร็จ'), 'error') } finally { setUploading(false) }
  }

  // ── keyboard ──
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null
    const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
    const mod = e.ctrlKey || e.metaKey
    const k = e.key.toLowerCase()
    if (mod && k === 's') { e.preventDefault(); void saveNow().then((ok) => { if (ok) toast('บันทึกแล้ว', 'success') }); return }
    if (document.querySelector('[role="dialog"]')) return
    if (typing) { if (e.key === 'Escape') { t?.blur(); setSelection([]) } return }
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
    else if (mod && k === 'y') { e.preventDefault(); redo() }
    else if (mod && k === 'd') { e.preventDefault(); duplicate() }
    else if (mod && k === 'a') { e.preventDefault(); setSelection(doc.blocks.map((b) => b.id)) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { if (selection.length) { e.preventDefault(); remove() } }
    else if (e.key === 'Escape') setSelection([])
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); shift(-1) }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); shift(1) }
    else if (selected && !readOnly && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); patchBlock(selected.id, { x: Math.max(0, Math.min(contentWidth - 20, selected.x + (e.key === 'ArrowLeft' ? -1 : 1))) } as Partial<Block>, `${selected.id}:x`) }
  }
  useEffect(() => { keyRef.current = onKey })
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  // ── zoom + page navigation ──
  const scroller = useRef<HTMLDivElement>(null)
  const pageEls = useRef(new Map<number, HTMLDivElement>())
  const [fitWidth, setFitWidth] = useState(0)
  const [page, setPage] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setFitWidth(el.clientWidth))
    ro.observe(el)
    setFitWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const pageW = layout.pages[0]?.w ?? 210
  const zoom = zoomPct === 'fit' ? Math.max(1.2, Math.min(PX_PER_MM * 1.25, (fitWidth - 40) / pageW)) : (PX_PER_MM * zoomPct) / 100
  const shownPct = Math.round((zoom / PX_PER_MM) * 100)
  const stepZoom = (d: number) => setZoomPct(Math.max(30, Math.min(300, Math.round((shownPct + d) / 10) * 10)))
  const goPage = (i: number) => { const n = Math.max(0, Math.min(layout.pages.length - 1, i)); setPage(n); pageEls.current.get(n)?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }
  const onScroll = () => {
    const top = scroller.current?.getBoundingClientRect().top ?? 0
    let best = 0
    for (const [i, el] of pageEls.current) if (el.getBoundingClientRect().top - top < 160) best = Math.max(best, i)
    if (best !== page) setPage(best)
  }

  // ── PDF ──
  const [busy, setBusy] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [mode, setMode] = useState<ExportMode>(full.isTemplate || !exam ? 'preview' : 'personalized')
  const [rooms, setRooms] = useState<string[]>(exam?.rooms.map((r) => r.classroomId) ?? [])
  const [oneStudent, setOneStudent] = useState('')
  const [roster, setRoster] = useState<Awaited<ReturnType<typeof getRoster>> | null>(null)
  const [combine, setCombine] = useState(true)
  const [confirm, setConfirm] = useState<{ count: number; go: () => void } | null>(null)
  useEffect(() => {
    if (!exportOpen || !exam || roster) return
    void getRoster(exam.rooms.map((r) => r.classroomId)).then(setRoster, () => setRoster([]))
  }, [exportOpen, exam, roster])

  const render = async (sheets: WrittenSheet[]) => {
    const cache = await loadDocImages(doc, imageCache.current)
    const missing = doc.blocks.some((b) => (b.type === 'image' || b.type === 'map') && b.path && !cache.has(b.path))
    if (missing) throw new Error('โหลดรูปภาพในเอกสารไม่สำเร็จ กรุณาลองใหม่')
    return kit.render({ layout, fonts: kit.fonts, fontkit: kit.fontkit, qrCreate: kit.qrCreate, sheets, title: name, images: Object.fromEntries([...cache].map(([k, v]) => [k, { bytes: v.bytes, type: v.type }])) })
  }
  const deliver = (bytes: Uint8Array, fileName: string, action: 'download' | 'open') => {
    if (action === 'download') downloadBytes(bytes, fileName)
    else if (!openBytes(bytes)) toast('เบราว์เซอร์ปิดกั้นหน้าต่างใหม่ กรุณาอนุญาตป๊อปอัปแล้วลองอีกครั้ง', 'error')
  }
  const guard = async (fn: () => Promise<void>, fail: string) => {
    setBusy(true)
    try { await fn() } catch (err) { toast(learningErrorMessage(err, fail), 'error') } finally { setBusy(false) }
  }
  const preview = (action: 'download' | 'open' = 'open') => guard(async () => {
    const out = await render([{ code: PREVIEW_SHEET_CODE }])
    deliver(out.bytes, `${fileSafe(name)}-ตัวอย่าง.pdf`, action)
  }, 'สร้างตัวอย่างไม่สำเร็จ')

  /** saves, freezes a version, then issues real papers from that version */
  const exportReal = (action: 'download' | 'open', confirmed = false) => guard(async () => {
    if (!exam) throw new Error('แม่แบบพิมพ์สอบจริงไม่ได้ กรุณาใช้แม่แบบกับรายการสอบก่อน')
    if (errors.length) throw new Error('ยังมีรายการที่ต้องแก้ไขก่อนพิมพ์สอบ ดูที่ "ตรวจสอบเอกสาร"')
    if (!(await saveNow())) throw new Error('บันทึกเอกสารไม่สำเร็จ จึงยังพิมพ์ไม่ได้')
    const pub = await publishWrittenDoc(docId, questionMap(doc), layout.regions, layout.pages.length)
    const refreshed = await getWrittenDoc(docId)
    if (refreshed) setVersions(refreshed.versions)
    const stem = fileSafe(name)
    if (mode === 'generic') {
      const [sheet] = await issueWrittenSheets({ examId: exam.id, versionId: pub.versionId, kind: 'generic' })
      const out = await render([{ code: sheet.code }])
      deliver(out.bytes, `${stem}-ไม่ระบุชื่อ-v${pub.version}.pdf`, action)
      toast(`สร้างกระดาษไม่ระบุชื่อ (เวอร์ชัน ${pub.version}) แล้ว`, 'success')
      return
    }
    const list = roster ?? await getRoster(exam.rooms.map((r) => r.classroomId))
    const picked = list.filter((r) => rooms.includes(r.classroomId))
    const targets = picked.flatMap((r) => r.students.filter((s) => !oneStudent || s.id === oneStudent).map((s) => ({ room: r.classroomId, s })))
    if (!targets.length) throw new Error('ไม่มีนักเรียนในห้องเรียนที่เลือก')
    if (!confirmed) {
      const held = await getWrittenSheetSummary(docId)
      const ids = new Set(targets.map((t) => t.s.id))
      const replaced = held.active.filter((a) => a.kind === 'personalized' && a.studentId && ids.has(a.studentId) && a.versionId !== pub.versionId).length
      if (replaced > 0) { setConfirm({ count: replaced, go: () => { setConfirm(null); void exportReal(action, true) } }); return }
    }
    const issued = await issueWrittenSheets({ examId: exam.id, versionId: pub.versionId, kind: 'personalized', classroomIds: [...new Set(targets.map((t) => t.room))], studentIds: targets.map((t) => t.s.id) })
    const codeOf = new Map(issued.map((i) => [i.studentId, i.code]))
    const roomName = new Map(exam.rooms.map((r) => [r.classroomId, r.classroomName]))
    const sheetsOf = (roomId: string | null): WrittenSheet[] => targets.filter((t) => (roomId === null || t.room === roomId) && codeOf.has(t.s.id))
      .map((t) => ({ code: codeOf.get(t.s.id)!, studentName: t.s.name, studentCode: t.s.studentCode ?? '', classroomName: roomName.get(t.room) ?? '', number: t.s.number }))
    const groups = combine || oneStudent ? [null] : [...new Set(targets.map((t) => t.room))]
    let shortened = false
    for (const g of groups) {
      const sheets = sheetsOf(g)
      if (!sheets.length) continue
      const out = await render(sheets)
      shortened ||= out.shortened.length > 0
      deliver(out.bytes, `${stem}-${g ? fileSafe(roomName.get(g) ?? 'ห้อง') : oneStudent ? 'รายบุคคล' : 'ทุกห้อง'}-v${pub.version}.pdf`, action)
    }
    toast(`สร้างกระดาษ ${issued.length} ชุด (ออกรหัสใหม่ ${issued.filter((i) => !i.reused).length} ชุด) เวอร์ชัน ${pub.version}${shortened ? ' — ชื่อที่ยาวมากถูกย่อให้พอดีช่อง' : ''}`, 'success')
  }, 'สร้าง PDF ไม่สำเร็จ')

  const saveAsTemplate = () => guard(async () => {
    await saveWrittenDoc({ docId: null, examId: null, name: `${name.trim() || 'เอกสารข้อเขียน'} (แม่แบบ)`.slice(0, 160), isTemplate: true, doc: cloneDoc(doc) })
    toast('บันทึกเป็นแม่แบบแล้ว ดูได้ที่กลุ่ม "แม่แบบ"', 'success')
  }, 'บันทึกเป็นแม่แบบไม่สำเร็จ')
  const restore = () => guard(async () => { await setWrittenDocStatus(docId, 'active'); setArchived(false); toast('กู้คืนเอกสารแล้ว', 'success') }, 'กู้คืนไม่สำเร็จ')
  const close = async () => { if (!readOnly && saveState !== 'saved' && saveState !== 'conflict') await saveNow(); onClose() }

  const usedVersion = versions.find((v) => v.sheetCount > 0)
  const SAVE_LABEL: Record<SaveState, string> = { saved: 'บันทึกแล้ว', dirty: 'ยังไม่ได้บันทึก', saving: 'กำลังบันทึก…', error: 'บันทึกไม่สำเร็จ', conflict: 'มีการแก้ไขจากที่อื่น' }
  return (
    <div className="space-y-3" data-testid="written-editor" data-save-state={saveState}>
      {/* title row */}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" className="h-9 px-2" onClick={() => { void close() }} data-testid="written-back"><ArrowLeft className="size-4" />รายการเอกสาร</Button>
        <Input aria-label="ชื่อเอกสาร" data-testid="written-name" value={name} maxLength={160} disabled={readOnly} onChange={(e) => setName(e.target.value)} className="h-9 min-w-0 flex-1 basis-56 font-semibold" />
        <Pill tone={full.isTemplate ? 'blue' : 'primary'}>{full.isTemplate ? 'แม่แบบ' : 'เอกสารสอบ'}</Pill>
        <span role="status" data-testid="written-save-state" className={cn('text-xs', saveState === 'saved' ? 'text-muted-foreground' : saveState === 'error' || saveState === 'conflict' ? 'text-destructive' : 'text-warning')}>{readOnly ? 'เก็บถาวร (อ่านอย่างเดียว)' : SAVE_LABEL[saveState]}</span>
      </div>
      {exam && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{exam.title} · {exam.subjectName}{facts ? ` · อัตนัย ${facts.questionCount} ข้อ ${formatScore(facts.maxScore)} คะแนน` : ''}</p>}

      {archived && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm" role="status">
          <span>เอกสารนี้ถูกเก็บถาวร จึงเปิดดูได้อย่างเดียว</span>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={restore}>กู้คืนเพื่อแก้ไข</Button>
        </div>
      )}
      {saveState === 'conflict' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm" role="alert" data-testid="written-conflict">
          <span>เอกสารนี้ถูกบันทึกจากหน้าต่างหรืออุปกรณ์อื่นหลังจากที่เปิดหน้านี้ ระบบจึงยังไม่บันทึกทับ</span>
          <span className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => { try { localStorage.removeItem(backupKey(docId)) } catch { /* ignore */ } onReload() }}>โหลดฉบับล่าสุด</Button>
            <Button type="button" size="sm" onClick={() => { void saveNow(true) }}>บันทึกฉบับนี้ทับ</Button>
          </span>
        </div>
      )}
      {usedVersion && !readOnly && (
        <p className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground" data-testid="written-version-note">
          เวอร์ชัน {usedVersion.version} ถูกใช้พิมพ์สอบแล้ว {usedVersion.sheetCount} ชุด และจะไม่ถูกแก้ไข การแก้ไขต่อจากนี้เป็นฉบับร่าง เมื่อพิมพ์ครั้งถัดไประบบจะสร้างเวอร์ชันใหม่
        </p>
      )}

      {/* toolbar */}
      <div className="z-20 flex flex-wrap lg:sticky lg:top-0 items-center gap-1.5 rounded-xl border border-border bg-card/95 p-2 shadow-soft backdrop-blur" role="toolbar" aria-label="เครื่องมือเอกสาร" data-testid="written-toolbar">
        <Tool label="เลิกทำ (Ctrl+Z)" icon={Undo2} onClick={undo} disabled={readOnly || !hist.past.length} testId="tb-undo" />
        <Tool label="ทำซ้ำ (Ctrl+Shift+Z)" icon={Redo2} onClick={redo} disabled={readOnly || !hist.future.length} testId="tb-redo" />
        <Tool label="บันทึก (Ctrl+S)" icon={Save} onClick={() => { void saveNow().then((ok) => { if (ok) toast('บันทึกแล้ว', 'success') }) }} disabled={readOnly || saveState === 'saving'} testId="tb-save" text={true} />
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />
        <Tool label="ทำสำเนาองค์ประกอบ (Ctrl+D)" icon={Copy} onClick={duplicate} disabled={readOnly || !selection.length} testId="tb-duplicate" />
        <Tool label="ลบ (Delete)" icon={Trash2} onClick={remove} disabled={readOnly || !selection.length} testId="tb-delete" />
        <Tool label="เลื่อนขึ้น (Alt+↑)" icon={ArrowUp} onClick={() => shift(-1)} disabled={readOnly || !selection.length} testId="tb-up" />
        <Tool label="เลื่อนลง (Alt+↓)" icon={ArrowDown} onClick={() => shift(1)} disabled={readOnly || !selection.length} testId="tb-down" />
        <NativeSelect aria-label="จัดแนวองค์ประกอบที่เลือก" data-testid="tb-align" disabled={readOnly || !selection.length} value="" onChange={(e) => { if (e.target.value) alignSelection(e.target.value as 'left' | 'center' | 'right') }} className="h-9 w-28 text-xs">
          <option value="">จัดแนว…</option><option value="left">ชิดขอบซ้าย</option><option value="center">กึ่งกลางหน้า</option><option value="right">ชิดขอบขวา</option>
        </NativeSelect>
        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden />
        <Tool label="ย่อ" icon={ZoomOut} onClick={() => stepZoom(-10)} testId="tb-zoom-out" />
        <span className="w-12 text-center text-xs tabular-nums" data-testid="tb-zoom-value">{shownPct}%</span>
        <Tool label="ขยาย" icon={ZoomIn} onClick={() => stepZoom(10)} testId="tb-zoom-in" />
        <Tool label="พอดีความกว้าง" icon={Maximize} onClick={() => setZoomPct('fit')} pressed={zoomPct === 'fit'} testId="tb-zoom-fit" />
        <Tool label="เส้นกริด 5 มม." icon={Grid3x3} onClick={() => setGrid((g) => !g)} pressed={grid} testId="tb-grid" />
        <Tool label="แสดงระยะขอบ" icon={SquareDashed} onClick={() => setMargins((m) => !m)} pressed={margins} testId="tb-margins" />
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          <Tool label="ดูตัวอย่าง" icon={Eye} onClick={() => { void preview('open') }} disabled={busy} testId="tb-preview" text={true} />
          {!full.isTemplate && <Tool label="บันทึกเป็นแม่แบบ" icon={LayoutTemplate} onClick={() => { void saveAsTemplate() }} disabled={busy} testId="tb-as-template" />}
          <Tool label="พิมพ์" icon={Printer} onClick={() => setExportOpen(true)} disabled={busy} testId="tb-print" />
          <Button type="button" size="sm" className="h-9" data-testid="tb-download" disabled={busy} onClick={() => setExportOpen(true)}><Download className="size-4" />ดาวน์โหลด PDF</Button>
        </span>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[11rem_minmax(0,1fr)_19rem]">
        {/* toolbox */}
        <aside aria-label="กล่องเครื่องมือ" className="lg:sticky lg:top-20 lg:self-start" data-testid="written-toolbox">
          <div className="flex gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-2 lg:max-h-[calc(100vh-10rem)] lg:flex-col lg:overflow-y-auto lg:overflow-x-visible">
            <p className="hidden px-1 text-xs font-semibold text-muted-foreground lg:block">ลากไปวางบนกระดาษ หรือกดเพื่อเพิ่ม</p>
            {BLOCK_TYPES.map((t) => {
              const Icon = ICONS[t]
              return (
                <button key={t} type="button" draggable={!readOnly} disabled={readOnly} data-testid={`tool-${t}`} onClick={() => addBlock(t)}
                  onDragStart={(e) => { e.dataTransfer.setData(DND_TYPE, t); e.dataTransfer.effectAllowed = 'copy' }}
                  className="flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-left text-sm transition hover:border-primary/50 hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-50">
                  <Icon className="size-4 shrink-0 text-primary" /><span className="whitespace-nowrap">{BLOCK_LABELS[t]}</span>
                </button>
              )
            })}
          </div>
        </aside>

        {/* paper */}
        <section aria-label="กระดาษ" className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span data-testid="written-page-size">{doc.page.size.toUpperCase()} {doc.page.orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'} · {layout.pages[0]?.w} × {layout.pages[0]?.h} มม. · {layout.pages.length} หน้า · รวม {formatScore(totalScore(doc))} คะแนน</span>
            <span className="flex items-center gap-1" role="group" aria-label="เลือกหน้า">
              <Button type="button" variant="outline" size="icon" className="size-8" aria-label="หน้าก่อนหน้า" disabled={page <= 0} onClick={() => goPage(page - 1)}><ChevronLeft className="size-4" /></Button>
              <span className="w-16 text-center tabular-nums" data-testid="written-page-indicator">หน้า {page + 1}/{layout.pages.length}</span>
              <Button type="button" variant="outline" size="icon" className="size-8" aria-label="หน้าถัดไป" data-testid="written-page-next" disabled={page >= layout.pages.length - 1} onClick={() => goPage(page + 1)}><ChevronRight className="size-4" /></Button>
            </span>
          </div>
          <div ref={scroller} onScroll={onScroll} className="max-h-[calc(100vh-11rem)] min-h-80 overflow-auto rounded-xl border border-border bg-muted/60 p-5 pt-8" data-testid="written-scroller">
            <WrittenCanvas doc={doc} layout={layout} kit={kit} zoom={zoom} selection={selection} images={images} grid={grid} margins={margins} readOnly={readOnly}
              onSelect={setSelection} onMove={(ids, index) => commit(moveBlocks(doc, ids, index))} onPatch={(id, patch) => patchBlock(id, patch)} onInsert={(t, index) => addBlock(t, index)}
              pageRef={(i, el) => { if (el) pageEls.current.set(i, el); else pageEls.current.delete(i) }} />
          </div>
        </section>

        {/* properties + checks */}
        <aside aria-label="คุณสมบัติ" className="space-y-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-10rem)] lg:self-start lg:overflow-y-auto" data-testid="written-side">
          <div className="rounded-xl border border-border bg-card p-3">
            {selected
              ? <BlockProps block={selected} number={numbers.get(selected.id) ?? null} disabled={readOnly} uploading={uploading} contentWidth={contentWidth} onPatch={(patch, key) => patchBlock(selected.id, patch, key)} onUpload={(f) => { void upload(f) }} />
              : selection.length > 1
                ? <p className="text-sm" data-testid="written-multi">เลือกอยู่ {selection.length} องค์ประกอบ — ย้าย ทำสำเนา ลบ หรือจัดแนวพร้อมกันได้จากแถบเครื่องมือ</p>
                : <PageProps doc={doc} disabled={readOnly} onChange={(next, key) => commit(next, key)} />}
          </div>
          <div className="rounded-xl border border-border bg-card p-3" data-testid="written-checks">
            <p className="flex items-center gap-2 text-sm font-semibold"><PenLine className="size-4 text-primary" />ตรวจสอบเอกสาร</p>
            {problems.length === 0 ? (
              <p className="mt-2 flex items-start gap-2 text-sm text-success" data-testid="written-checks-ok"><CheckCircle2 className="mt-0.5 size-4 shrink-0" />{facts ? 'เลขข้อและคะแนนตรงกับรายการสอบ' : 'ไม่พบปัญหา'}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {problems.map((p, i) => (
                  <li key={i}>
                    <button type="button" disabled={!p.blockId} onClick={() => { if (p.blockId) setSelection([p.blockId]) }} data-testid="written-problem" data-level={p.level}
                      className={cn('flex w-full items-start gap-2 rounded-lg p-1.5 text-left text-sm', p.level === 'error' ? 'text-destructive' : 'text-warning', p.blockId && 'hover:bg-accent')}>
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" /><span className="[overflow-wrap:anywhere]">{p.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* export */}
      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent data-testid="written-export">
          <DialogHeader>
            <DialogTitle>ดาวน์โหลดหรือพิมพ์ PDF</DialogTitle>
            <DialogDescription>PDF สร้างจากเอกสารฉบับล่าสุดในขนาดกระดาษจริง เวลาพิมพ์ให้เลือกขนาด 100% (Actual size) ไม่ใช้ Fit to page</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-muted-foreground">ประเภทไฟล์</legend>
            {([['preview', 'ตัวอย่างสำหรับตรวจทาน', 'มีลายน้ำรหัสตัวอย่าง ใช้สอบจริงไม่ได้ ไม่ออกรหัสกระดาษ'], ['personalized', 'รายบุคคลตามรายชื่อ', 'พิมพ์ชื่อ ห้อง เลขที่ และ QR ของแต่ละคนทุกหน้า'], ['generic', 'ไม่ระบุชื่อ (สำรอง)', 'นักเรียนเขียนชื่อเอง ใช้รหัสกระดาษเดียวกันทุกแผ่น']] as const).map(([k, label, hint]) => (
              <label key={k} className={cn('flex items-start gap-2 rounded-lg border p-2.5 text-sm', mode === k ? 'border-primary bg-primary/5' : 'border-border', k !== 'preview' && !exam && 'opacity-50')}>
                <input type="radio" name="export-mode" className="mt-1 accent-[var(--primary)]" data-testid={`export-${k}`} disabled={k !== 'preview' && !exam} checked={mode === k} onChange={() => setMode(k)} />
                <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
              </label>
            ))}
            {!exam && <p className="text-xs text-muted-foreground">แม่แบบพิมพ์ได้เฉพาะตัวอย่าง หากต้องการพิมพ์สอบจริง ให้ใช้แม่แบบกับรายการสอบจากหน้ารายการเอกสาร</p>}
          </fieldset>
          {mode === 'personalized' && exam && (
            <div className="space-y-2">
              <fieldset className="space-y-1">
                <legend className="text-xs font-medium text-muted-foreground">ห้องเรียน</legend>
                <div className="flex flex-wrap gap-2">
                  {exam.rooms.map((r) => (
                    <label key={r.classroomId} className="flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-sm">
                      <input type="checkbox" className="accent-[var(--primary)]" data-testid="export-room" checked={rooms.includes(r.classroomId)} onChange={(e) => { setOneStudent(''); setRooms(e.target.checked ? [...rooms, r.classroomId] : rooms.filter((x) => x !== r.classroomId)) }} />
                      {r.classroomName}{roster ? ` (${roster.find((x) => x.classroomId === r.classroomId)?.students.length ?? 0})` : ''}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">นักเรียน
                <NativeSelect data-testid="export-student" value={oneStudent} onChange={(e) => setOneStudent(e.target.value)} className="h-10 w-full min-w-0 text-sm text-foreground">
                  <option value="">ทุกคนในห้องที่เลือก</option>
                  {(roster ?? []).filter((r) => rooms.includes(r.classroomId)).flatMap((r) => r.students.map((s) => <option key={s.id} value={s.id}>{exam.rooms.find((x) => x.classroomId === r.classroomId)?.classroomName} เลขที่ {s.number ?? '-'} {s.name}</option>))}
                </NativeSelect>
              </label>
              {!oneStudent && rooms.length > 1 && (
                <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--primary)]" data-testid="export-combine" checked={combine} onChange={(e) => setCombine(e.target.checked)} />รวมทุกห้องเป็นไฟล์เดียว (ไม่เลือก = แยกไฟล์ตามห้อง)</label>
              )}
            </div>
          )}
          {mode !== 'preview' && errors.length > 0 && <p className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-sm text-destructive" role="alert" data-testid="export-blocked">ยังพิมพ์สอบไม่ได้: {errors[0].message}{errors.length > 1 ? ` (และอีก ${errors.length - 1} รายการ)` : ''}</p>}
          {mode !== 'preview' && <p className="text-xs text-muted-foreground">ระบบจะบันทึกเอกสาร ตรึงเป็นเวอร์ชันสำหรับพิมพ์ และออกรหัสกระดาษ ไม่มีการบันทึกหรือเผยแพร่คะแนนในขั้นตอนนี้</p>}
          <DialogFooter>
            <Button type="button" variant="outline" data-testid="export-open" disabled={busy || (mode !== 'preview' && (errors.length > 0 || (mode === 'personalized' && rooms.length === 0)))} onClick={() => { void (mode === 'preview' ? preview('open') : exportReal('open')) }}><Printer className="size-4" />เปิดเพื่อพิมพ์</Button>
            <Button type="button" data-testid="export-download" disabled={busy || (mode !== 'preview' && (errors.length > 0 || (mode === 'personalized' && rooms.length === 0)))} onClick={() => { void (mode === 'preview' ? preview('download') : exportReal('download')) }}><Download className="size-4" />{busy ? 'กำลังสร้าง…' : 'ดาวน์โหลด PDF'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null) }} title="มีกระดาษฉบับก่อนหน้าที่ออกไปแล้ว"
        description={`นักเรียน ${confirm?.count ?? 0} คนมีกระดาษจากเวอร์ชันก่อนหน้าอยู่แล้ว หากพิมพ์เวอร์ชันใหม่ รหัสกระดาษเดิมของนักเรียนกลุ่มนี้จะถูกยกเลิก และต้องใช้กระดาษชุดใหม่ในการสอบ`}
        confirmLabel="ออกกระดาษชุดใหม่" destructive onConfirm={() => confirm?.go()} />
    </div>
  )
}
