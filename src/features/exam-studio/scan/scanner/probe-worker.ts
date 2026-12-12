/// <reference lib="webworker" />
/**
 * The live-preview probe: a downscaled camera frame is read here with the SAME engine (same
 * geometry, same profiles) that reads the final capture, so the overlay never promises what the
 * reader would not see. Runs off the page's thread; nothing leaves the device. The reply carries
 * outlines and quality only — never the frame's pixels back.
 */
import { parseGeometry, type SheetGeometry } from '../../omr/geometry'
import { loadCv, newPageTrace, readPage, type RgbaImage } from '../engine'
import type { ScanProfile } from '../profiles'
import { frameVerdict, type FrameVerdict } from './verdict'

export type ProbeRequest =
  | { type: 'init'; codes: Record<string, string>; geometries: Record<string, string> }
  | { type: 'probe'; id: number; image: RgbaImage; profile: ScanProfile }
export type ProbeReply =
  | { type: 'ready' }
  | { type: 'verdict'; id: number; verdict: FrameVerdict; ms: number }
  | { type: 'error'; id: number | null; message: string }

let codes: Record<string, string> = {}
const geometries = new Map<string, SheetGeometry>()
const post = (m: ProbeReply) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m)

self.onmessage = async (e: MessageEvent<ProbeRequest>) => {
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
    const trace = newPageTrace()
    const read = readPage(cv, m.image, (code) => { const id = codes[code]; return id ? geometries.get(id) ?? null : null }, m.profile, trace)
    post({ type: 'verdict', id: m.id, verdict: frameVerdict(read, trace), ms: Math.round(performance.now() - t0) })
  } catch (err) {
    post({ type: 'error', id: m.type === 'probe' ? m.id : null, message: err instanceof Error ? err.message : String(err) })
  }
}
