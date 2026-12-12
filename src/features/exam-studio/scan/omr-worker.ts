/// <reference lib="webworker" />
/**
 * The OMR reader runs here, off the page's thread, on the teacher's own device: the picture of an
 * answer sheet is not sent anywhere to be read.
 */
import { parseGeometry, type SheetGeometry } from '../omr/geometry'
import { loadCv, newPageTrace, readPage, rereadSheet, type PageRead, type RgbaImage, type SheetReread } from './engine'
import type { ScanProfile } from './profiles'
import { frameVerdict, type FrameVerdict } from './scanner/verdict'

export type WorkerRequest =
  | { type: 'init'; codes: Record<string, string>; geometries: Record<string, string> }
  | { type: 'page'; id: number; image: RgbaImage; profile: ScanProfile }
  /** a stored straightened sheet read again with a template the teacher named (QR unreadable) */
  | { type: 'reread'; id: number; image: RgbaImage; geometry: string; page: number; profile: ScanProfile }
  /** a downscaled live-preview frame: same read, but only a verdict comes back (Smart Document Scanner) */
  | { type: 'probe'; id: number; image: RgbaImage; profile: ScanProfile }
export type WorkerReply =
  | { type: 'ready' }
  | { type: 'page'; id: number; read: PageRead; ms: number }
  | { type: 'reread'; id: number; read: SheetReread; ms: number }
  | { type: 'verdict'; id: number; verdict: FrameVerdict; ms: number }
  | { type: 'error'; id: number | null; message: string }

let codes: Record<string, string> = {}
const geometries = new Map<string, SheetGeometry>()
const post = (m: WorkerReply, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer)

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const m = e.data
  try {
    if (m.type === 'init') {
      codes = m.codes; geometries.clear()
      for (const [id, text] of Object.entries(m.geometries)) geometries.set(id, parseGeometry(text))
      await loadCv()
      post({ type: 'ready' })
      return
    }
    const cv = await loadCv()
    const t0 = performance.now()
    if (m.type === 'reread') {
      const read = rereadSheet(cv, m.image, parseGeometry(m.geometry), m.page, m.profile)
      post({ type: 'reread', id: m.id, read, ms: Math.round(performance.now() - t0) })
      return
    }
    if (m.type === 'probe') {
      const trace = newPageTrace()
      const read = readPage(cv, m.image, (code) => geometries.get(codes[code] ?? '') ?? null, m.profile, trace)
      post({ type: 'verdict', id: m.id, verdict: frameVerdict(read, trace), ms: Math.round(performance.now() - t0) })
      return
    }
    const read = readPage(cv, m.image, (code) => geometries.get(codes[code] ?? '') ?? null, m.profile)
    post({ type: 'page', id: m.id, read, ms: Math.round(performance.now() - t0) }, read.sheets.map((s) => s.image.data.buffer))
  } catch (err) {
    post({ type: 'error', id: m.type === 'init' ? null : m.id, message: err instanceof Error ? err.message : String(err) })
  }
}
