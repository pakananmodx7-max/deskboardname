/// <reference lib="webworker" />
/**
 * The OMR reader runs here, off the page's thread, on the teacher's own device: the picture of an
 * answer sheet is not sent anywhere to be read.
 */
import { parseGeometry, type SheetGeometry } from '../omr/geometry'
import { loadCv, newPageTrace, readPage, rereadSheet, type PageRead, type Pt, type RgbaImage, type SheetReread } from './engine'
import type { ScanProfile } from './profiles'
import { captureCheck, crossCheck, summarise, type CaptureCheck } from './scanner/capture-check'
import { NO_ADJUST, renderMode } from './scanner/modes'
import { warpQuad } from './scanner/manual'
import { findPaper } from './scanner/paper'
import { frameVerdict, type FrameVerdict } from './scanner/verdict'

export type WorkerRequest =
  | { type: 'init'; codes: Record<string, string>; geometries: Record<string, string> }
  | { type: 'page'; id: number; image: RgbaImage; profile: ScanProfile }
  /** a stored straightened sheet read again with a template the teacher named (QR unreadable) */
  | { type: 'reread'; id: number; image: RgbaImage; geometry: string; page: number; profile: ScanProfile }
  /** a downscaled live-preview frame: same read, but only a verdict comes back (Smart Document Scanner) */
  | { type: 'probe'; id: number; image: RgbaImage; profile: ScanProfile }
  /** a captured still, read in full before the teacher confirms it (Scanner 2.0 review): the gate verdict and the straightened sheets come back */
  | { type: 'inspect'; id: number; image: RgbaImage; profile: ScanProfile; /** the teacher's own frame (source pixels): the picture is straightened to it first */ corners?: Pt[] }
export type WorkerReply =
  | { type: 'ready' }
  | { type: 'page'; id: number; read: PageRead; ms: number }
  | { type: 'reread'; id: number; read: SheetReread; ms: number }
  | { type: 'verdict'; id: number; verdict: FrameVerdict; ms: number }
  | { type: 'inspect'; id: number; check: CaptureCheck; sheets: RgbaImage[]; /** the picture straightened to the teacher's frame, when one was given */ framed: RgbaImage | null; ms: number }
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
      // the paper edge is looked for on its own (before the reader may change the pixels), only to tell
      // the teacher what is in view — the reader never uses it
      const paper = findPaper(cv, m.image)
      const read = readPage(cv, m.image, (code) => geometries.get(codes[code] ?? '') ?? null, m.profile, trace)
      post({ type: 'verdict', id: m.id, verdict: frameVerdict(read, trace, m.image, paper), ms: Math.round(performance.now() - t0) })
      return
    }
    if (m.type === 'inspect') {
      // a hand-framed picture is straightened ONCE from the captured pixels, then read like any other
      // picture: the reader still has to find the corner marks, the QR and the template on it
      const framed = m.corners ? warpQuad(cv, m.image, m.corners) : null
      const lookup = (code: string) => geometries.get(codes[code] ?? '') ?? null
      const picture = framed ? { data: new Uint8ClampedArray(framed.data), width: framed.width, height: framed.height } : m.image
      const read = readPage(cv, picture, lookup, m.profile)
      let check = captureCheck(read)
      // A second reading of the same picture with its lighting evened out (colour kept, nothing drawn
      // or sharpened). It never replaces the first: where the two decide a question differently the
      // question goes to the teacher. The sheets that are stored and scored are still the first reading's.
      if (read.sheets.some((s) => s.code && !s.problem)) {
        const lit = readPage(cv, renderMode(picture, 'omr_safe', NO_ADJUST).pixels, lookup, m.profile)
        check = crossCheck(check, lit.sheets.map(summarise))
      }
      const sheets = read.sheets.map((s) => s.image)
      post({ type: 'inspect', id: m.id, check, sheets, framed, ms: Math.round(performance.now() - t0) }, [...sheets.map((s) => s.data.buffer), ...(framed ? [framed.data.buffer] : [])])
      return
    }
    const read = readPage(cv, m.image, (code) => geometries.get(codes[code] ?? '') ?? null, m.profile)
    post({ type: 'page', id: m.id, read, ms: Math.round(performance.now() - t0) }, read.sheets.map((s) => s.image.data.buffer))
  } catch (err) {
    post({ type: 'error', id: m.type === 'init' ? null : m.id, message: err instanceof Error ? err.message : String(err) })
  }
}
