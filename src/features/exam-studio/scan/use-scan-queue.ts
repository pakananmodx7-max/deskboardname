import { useCallback, useEffect, useRef, useState } from 'react'

import { finishScanBatch, saveScanResult, startScanBatch, uploadScanImage, type ScanContext, type ScanPayload } from '@/services/exam-scan-service'
import { markOf, type GeometryCheck, type PageRead, type QuestionRead, type RgbaImage, type SheetRead, type SheetReread } from './engine'
import { checkFile, pagesOf, toJpeg } from './input'
import type { ScanProfile } from './profiles'
import type { WorkerReply, WorkerRequest } from './omr-worker'
import type { CaptureNote } from './scanner/capture-check'

export type ItemState = 'waiting' | 'working' | 'done' | 'error' | 'cancelled'
export interface QueueItem { id: number; file: File; /** how the picture was captured and checked (Scanner 2.0); absent for chosen files */ note?: CaptureNote; name: string; state: ItemState; page: number; pages: number; sheets: number; error: string | null; ms: number }
export type QueueState = 'idle' | 'running' | 'paused'

const MARK: Record<string, number> = { blank: 0, multiple: -1, unclear: -2 }

const round3 = (n: number) => Math.round(n * 1000) / 1000
const rawQuestions = (questions: QuestionRead[]) => questions.map((q) => ({ q: q.q, fill: q.bubbles.map((b) => round3(b.fill)), dark: q.bubbles.map((b) => round3(b.dark)), spread: q.bubbles.map((b) => b.spread), cls: q.cls, detected: q.detected, conf: q.conf, level: q.level, region: [q.region.x, q.region.y, q.region.w, q.region.h], ...(q.geo ? { geo: q.geo } : {}) }))
/** the geometry check as stored with a reading: the summary, the per-question worst offset and every bubble's offset (mm) */
const rawGeometry = (g: GeometryCheck | undefined) => (g ? { ...g, offsets: g.offsets.map((o) => [o.q, o.c, o.dx, o.dy]) } : null)
const answersOf = (questions: QuestionRead[]) => {
  const answers: Record<string, number> = {}
  for (const q of questions) { const m = markOf(q); answers[String(q.q)] = typeof m === 'number' ? m : MARK[m] }
  return answers
}

/** what is kept of a reading: every measurement, small enough to store for each sheet */
function rawOf(sheet: SheetRead, profile: ScanProfile, ms: number, note?: CaptureNote) {
  return {
    ...(note ? { capture: { via: note.via, auto: note.auto, rotated: note.rotated, framed: note.framed, gate: note.gate, differs: note.differs.find((d) => d.code === sheet.code)?.questions ?? [], ...(note.lit ? { lit: note.lit } : {}) } } : {}),
    schema: 'classn-scan/1', profile: profile.id, ms, quality: sheet.quality, corners: sheet.corners.map((p) => [Math.round(p.x), Math.round(p.y)]), set: sheet.set,
    geometry: rawGeometry(sheet.geometry),
    questions: rawQuestions(sheet.questions),
  }
}

/** a stored sheet read again after the teacher named whose it is (Phase 11.6): same measurements, marked as a re-read */
export function rereadPayloadOf(read: SheetReread, profile: ScanProfile, ms: number) {
  return {
    raw: { schema: 'classn-scan/1', profile: profile.id, ms, reread: true, quality: read.quality, corners: [], set: read.set, geometry: rawGeometry(read.geometry), questions: rawQuestions(read.questions) },
    answers: answersOf(read.questions), read_set: read.set?.label ?? null, quality: read.quality.warnings.length > 0,
  }
}

export function payloadOf(sheet: SheetRead, profile: ScanProfile, source: { name: string; page: number }, imagePath: string | null, ms: number, note?: CaptureNote): ScanPayload {
  const answers = answersOf(sheet.questions)
  // the picture as captured and the picture as the teacher re-framed it were read differently:
  // neither reading is trusted, so the sheet goes to manual review like any quality problem
  const differs = !!note?.differs.some((d) => d.code === sheet.code && d.questions.length > 0)
  const quality = sheet.quality.warnings.length > 0 || differs
  return {
    source_name: source.name, source_page: source.page, image_path: imagePath, code: sheet.code, page: sheet.page, read_set: sheet.set?.label ?? null,
    problem: sheet.problem ?? (quality ? 'quality' : null), raw: rawOf(sheet, profile, ms, note), answers,
  }
}

/**
 * The scan queue: files wait, one page is read at a time in the worker, each sheet found is stored
 * (picture to the private bucket, reading to the database) before the next page is decoded — so
 * memory stays flat however long the batch is. Pause, cancel and retry act between pages.
 */
export function useScanQueue(examId: string, context: ScanContext | null, profile: ScanProfile, onStored: () => void, onBatchDone?: (batchId: string, cancelled: boolean) => void) {
  const [items, setItems] = useState<QueueItem[]>([])
  const [state, setState] = useState<QueueState>('idle')
  const [engine, setEngine] = useState<'off' | 'loading' | 'ready' | 'failed'>('off')
  const ref = useRef({ items: [] as QueueItem[], running: false, paused: false, cancel: false, batch: null as string | null, next: 1, worker: null as Worker | null, workerFor: null as ScanContext | null, call: 1, waiting: new Map<number, { done: (r: { read: PageRead; ms: number }) => void; fail: (e: Error) => void }>() })
  const live = useRef({ profile, context, onStored, onBatchDone })
  useEffect(() => { live.current = { profile, context, onStored, onBatchDone } }, [profile, context, onStored, onBatchDone])

  const patch = useCallback((id: number, change: Partial<QueueItem>) => {
    ref.current.items = ref.current.items.map((i) => (i.id === id ? { ...i, ...change } : i)); setItems(ref.current.items)
  }, [])

  const worker = useCallback(async (): Promise<Worker> => {
    const r = ref.current
    // the worker holds one exam's sheet index: if the index changed, start a new one
    const ctx = live.current.context
    if (r.worker && r.workerFor === ctx) return r.worker
    r.worker?.terminate(); r.worker = null
    setEngine('loading')
    const w = new Worker(new URL('./omr-worker.ts', import.meta.url), { type: 'module' })
    await new Promise<void>((done, fail) => {
      w.onmessage = (e: MessageEvent<WorkerReply>) => {
        const m = e.data
        if (m.type === 'ready') done()
        else if (m.type === 'page') { r.waiting.get(m.id)?.done({ read: m.read, ms: m.ms }); r.waiting.delete(m.id) }
        else if (m.type === 'reread' || m.type === 'verdict' || m.type === 'inspect') return // not used by the scan queue
        else if (m.id === null) fail(new Error(m.message))
        else { r.waiting.get(m.id)?.fail(new Error(m.message)); r.waiting.delete(m.id) }
      }
      w.onerror = (e) => fail(new Error(e.message || 'เริ่มตัวอ่านไม่สำเร็จ'))
      w.postMessage({ type: 'init', codes: ctx?.codes ?? {}, geometries: ctx?.geometries ?? {} } satisfies WorkerRequest)
    }).catch((e) => { w.terminate(); setEngine('failed'); throw e })
    r.worker = w; r.workerFor = ctx; setEngine('ready')
    return w
  }, [])

  const read = useCallback(async (image: RgbaImage) => {
    const w = await worker(); const r = ref.current; const id = r.call++
    return new Promise<{ read: PageRead; ms: number }>((done, fail) => {
      r.waiting.set(id, { done, fail })
      w.postMessage({ type: 'page', id, image, profile: live.current.profile } satisfies WorkerRequest, [image.data.buffer])
    })
  }, [worker])

  const pump = useCallback(async () => {
    const r = ref.current
    if (r.running) return
    r.running = true; r.cancel = false; setState('running')
    try {
      for (;;) {
        const item = r.items.find((i) => i.state === 'waiting')
        if (!item || r.cancel) break
        patch(item.id, { state: 'working', error: null })
        try {
          r.batch ??= await startScanBatch(examId, live.current.profile)
          let sheets = 0; let ms = 0
          for await (const page of pagesOf(item.file)) {
            while (r.paused && !r.cancel) await new Promise((done) => setTimeout(done, 200))
            if (r.cancel) break
            // the page's pixels move to the worker; a small copy stays in case no sheet is found on it
            const keep = await toJpeg(page.image, 1400, 0.6)
            const got = await read(page.image)
            ms += got.ms
            const source = { name: item.name, page: page.page }
            const stamp = `${item.id}-${page.page}-${Date.now().toString(36)}`
            if (got.read.sheets.length === 0) {
              const path = await uploadScanImage(examId, r.batch, `${stamp}-page.jpg`, keep)
              await saveScanResult(r.batch, { source_name: source.name, source_page: source.page, image_path: path, code: null, page: null, read_set: null, problem: 'no_sheet', raw: { schema: 'classn-scan/1', profile: live.current.profile.id, quality: got.read.quality, marks_found: got.read.marksFound, no_sheet_stage: got.read.noSheet }, answers: {} })
            }
            for (const [n, sheet] of got.read.sheets.entries()) {
              const path = await uploadScanImage(examId, r.batch, `${stamp}-${n + 1}.jpg`, await toJpeg(sheet.image))
              await saveScanResult(r.batch, payloadOf(sheet, live.current.profile, source, path, got.ms, item.note))
              sheets++
            }
            patch(item.id, { page: page.page, pages: page.pages, sheets, ms })
            live.current.onStored()
          }
          patch(item.id, { state: r.cancel ? 'cancelled' : 'done' })
        } catch (e) {
          patch(item.id, { state: 'error', error: e instanceof Error ? e.message : 'อ่านไฟล์นี้ไม่สำเร็จ' })
        }
      }
      if (r.cancel) { r.items = r.items.map((i) => (i.state === 'waiting' ? { ...i, state: 'cancelled' } : i)); setItems(r.items) }
    } finally {
      r.running = false; r.paused = false; setState('idle')
      if (r.batch && !r.items.some((i) => i.state === 'waiting')) { const b = r.batch; r.batch = null; await finishScanBatch(b, r.cancel).catch(() => undefined); live.current.onStored(); live.current.onBatchDone?.(b, r.cancel) }
    }
  }, [examId, patch, read])

  const add = useCallback((files: File[], note?: CaptureNote) => {
    const r = ref.current
    const fresh = files.map((file): QueueItem => { const bad = checkFile(file); return { id: r.next++, file, note, name: file.name || `ภาพถ่าย ${r.next - 1}`, state: bad ? 'error' : 'waiting', page: 0, pages: 0, sheets: 0, error: bad, ms: 0 } })
    r.items = [...r.items, ...fresh]; setItems(r.items)
    void pump()
  }, [pump])

  const pause = useCallback(() => { ref.current.paused = true; setState('paused') }, [])
  const resume = useCallback(() => { ref.current.paused = false; setState('running') }, [])
  const cancel = useCallback(() => { ref.current.cancel = true; ref.current.paused = false }, [])
  const retry = useCallback(() => {
    const r = ref.current
    r.items = r.items.map((i) => ((i.state === 'error' && !checkFile(i.file)) || i.state === 'cancelled' ? { ...i, state: 'waiting', error: null, page: 0, sheets: 0 } : i)); setItems(r.items)
    void pump()
  }, [pump])
  const clear = useCallback(() => { const r = ref.current; if (!r.running) { r.items = []; setItems([]) } }, [])

  useEffect(() => () => { ref.current.cancel = true; ref.current.worker?.terminate(); ref.current.worker = null }, [])

  return { items, state, engine, add, pause, resume, cancel, retry, clear }
}
