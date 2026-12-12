import { useCallback, useEffect, useRef, useState } from 'react'

import type { Pt, RgbaImage } from '../engine'
import type { ScanProfile } from '../profiles'
import type { ScanContext } from '@/services/exam-scan-service'
import type { WorkerReply, WorkerRequest } from '../omr-worker'
import { motionBetween, STILL_BELOW, thumbnailOf } from './stability'
import { AUTO_START, nextAuto, type AutoState, type FrameVerdict } from './verdict'

/** width the preview frame is probed at — enough for the engine's marks, cheap enough for ~2 probes/s */
const PROBE_W = 1100
/** longest side of the captured still handed to the reading queue */
const SHOT_MAX = 3600

export interface ScannerState {
  /** camera not available / not allowed: the Thai message to show (null = camera fine) */
  cameraError: string | null
  ready: boolean
  verdict: FrameVerdict | null
  /** source-frame size the verdict's outlines are in (to scale the overlay) */
  frame: { w: number; h: number } | null
  /** ms left of the auto-capture countdown; null = no countdown */
  countdownLeft: number | null
  auto: boolean
  torch: 'on' | 'off' | 'unsupported'
  cameras: number
  shots: number
  engine: 'loading' | 'ready' | 'failed'
}

const NO_CAMERA = 'เบราว์เซอร์นี้เปิดกล้องในหน้าเว็บไม่ได้ ใช้ปุ่ม "เลือกไฟล์" เพื่อถ่ายภาพหรือเลือกรูปแทน'
const DENIED = 'เปิดกล้องไม่ได้ ตรวจว่าอนุญาตให้เว็บนี้ใช้กล้องแล้ว หรือใช้ปุ่ม "เลือกไฟล์" แทน'

const canOpenCamera = () => typeof navigator !== 'undefined' && 'mediaDevices' in navigator && typeof navigator.mediaDevices?.getUserMedia === 'function'

function frameOf(video: HTMLVideoElement, maxW: number): RgbaImage | null {
  if (!video.videoWidth) return null
  const k = Math.min(1, maxW / video.videoWidth)
  const w = Math.round(video.videoWidth * k); const h = Math.round(video.videoHeight * k)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h)
  c.width = 0; c.height = 0
  return { data: d.data, width: w, height: h }
}

/**
 * The Smart Document Scanner's engine-side: opens the camera, probes the live preview with the
 * real OMR engine in a worker (~2 frames/s), measures stillness, runs the auto-capture countdown
 * and hands full-size stills to `onShot` — the same File path a chosen file takes. The video
 * element stays with the caller; everything else lives here.
 */
export function useDocScanner(open: boolean, context: ScanContext | null, profile: ScanProfile, onShot: (file: File) => void) {
  const video = useRef<HTMLVideoElement>(null)
  const r = useRef({
    stream: null as MediaStream | null, worker: null as Worker | null, probing: false, thumb: null as Uint8Array | null,
    auto: AUTO_START as AutoState, autoOn: true, shots: 0, gone: false, deviceIndex: 0, devices: [] as string[], call: 1,
  })
  const [state, setState] = useState<ScannerState>({ cameraError: canOpenCamera() ? null : NO_CAMERA, ready: false, verdict: null, frame: null, countdownLeft: null, auto: true, torch: 'unsupported', cameras: 1, shots: 0, engine: 'loading' })
  const patch = useCallback((p: Partial<ScannerState>) => setState((s) => ({ ...s, ...p })), [])

  const stopStream = useCallback(() => { r.current.stream?.getTracks().forEach((t) => t.stop()); r.current.stream = null; patch({ ready: false, torch: 'unsupported' }) }, [patch])

  const openStream = useCallback(async (deviceId?: string) => {
    stopStream()
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? { deviceId: { exact: deviceId }, width: { ideal: 2560 }, height: { ideal: 1440 } } : { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } })
      if (r.current.gone) { s.getTracks().forEach((t) => t.stop()); return }
      r.current.stream = s
      const track = s.getVideoTracks()[0]
      const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean } : null
      patch({ torch: caps?.torch ? 'off' : 'unsupported' })
      // continuous focus where offered; a camera without it simply keeps its default
      const adv = caps && 'focusMode' in caps && Array.isArray((caps as { focusMode?: string[] }).focusMode) && (caps as { focusMode?: string[] }).focusMode!.includes('continuous') ? [{ focusMode: 'continuous' } as MediaTrackConstraintSet] : []
      if (adv.length) await track.applyConstraints({ advanced: adv }).catch(() => undefined)
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined) }
      patch({ ready: true, cameraError: null })
      const devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput').map((d) => d.deviceId)
      r.current.devices = devices
      patch({ cameras: Math.max(1, devices.length) })
    } catch {
      patch({ cameraError: DENIED })
    }
  }, [patch, stopStream])

  // worker lifecycle: created when the scanner opens, with the exam's sheet index
  useEffect(() => {
    if (!open) return
    const self = r.current
    self.gone = false
    if (!canOpenCamera()) return
    void openStream()
    // the same worker script (and the same ~11 MB OpenCV chunk) as the reading queue — its own
    // instance, so a slow probe never queues behind a page read
    const w = new Worker(new URL('../omr-worker.ts', import.meta.url), { type: 'module' })
    self.worker = w
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data
      if (m.type === 'ready') patch({ engine: 'ready' })
      else if (m.type === 'verdict') {
        r.current.probing = false
        const v = video.current
        const still = (() => {
          if (!v) return false
          const f = frameOf(v, 220); if (!f) return false
          const t = thumbnailOf(f); const moved = motionBetween(r.current.thumb, t); r.current.thumb = t
          return moved < STILL_BELOW
        })()
        const next = nextAuto(r.current.auto, m.verdict.status, still, Date.now())
        r.current.auto = next.state
        patch({ verdict: m.verdict, countdownLeft: r.current.autoOn ? next.countdownLeft : null })
        if (next.fire && r.current.autoOn) void shoot()
      } else if (m.id === null) patch({ engine: 'failed' })
    }
    w.onerror = () => patch({ engine: 'failed' })
    w.postMessage({ type: 'init', codes: context?.codes ?? {}, geometries: context?.geometries ?? {} } satisfies WorkerRequest)
    return () => { self.gone = true; stopStream(); w.terminate(); self.worker = null; self.thumb = null; self.auto = AUTO_START }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // the probe loop: one frame in flight, about twice a second
  useEffect(() => {
    if (!open) return
    const tick = setInterval(() => {
      const { worker, probing } = r.current
      const v = video.current
      if (!worker || probing || !v || !v.videoWidth || state.engine !== 'ready') return
      const image = frameOf(v, PROBE_W)
      if (!image) return
      r.current.probing = true
      patch({ frame: { w: image.width, h: image.height } })
      worker.postMessage({ type: 'probe', id: r.current.call++, image, profile } satisfies WorkerRequest, [image.data.buffer])
    }, 450)
    return () => clearInterval(tick)
  }, [open, state.engine, profile, patch])

  const shoot = useCallback(async () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const image = frameOf(v, SHOT_MAX)
    if (!image) return
    const c = document.createElement('canvas'); c.width = image.width; c.height = image.height
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92))
    c.width = 0; c.height = 0
    if (!blob) return
    const n = ++r.current.shots
    r.current.auto = AUTO_START
    patch({ shots: n, countdownLeft: null })
    onShot(new File([blob], `ภาพถ่าย ${n}.jpg`, { type: 'image/jpeg' }))
  }, [onShot, patch])

  const setAuto = useCallback((on: boolean) => { r.current.autoOn = on; r.current.auto = AUTO_START; patch({ auto: on, countdownLeft: null }) }, [patch])

  const toggleTorch = useCallback(async () => {
    const track = r.current.stream?.getVideoTracks()[0]
    if (!track) return
    const want = state.torch !== 'on'
    try {
      await track.applyConstraints({ advanced: [{ torch: want } as MediaTrackConstraintSet] })
      patch({ torch: want ? 'on' : 'off' })
    } catch { patch({ torch: 'unsupported' }) }
  }, [patch, state.torch])

  const switchCamera = useCallback(() => {
    const d = r.current.devices
    if (d.length < 2) return
    r.current.deviceIndex = (r.current.deviceIndex + 1) % d.length
    void openStream(d[r.current.deviceIndex])
  }, [openStream])

  /** overlay points scaled from probe-frame pixels to the drawn video size */
  const scalePoints = useCallback((pts: Pt[], drawnW: number, drawnH: number): Pt[] => {
    const f = state.frame
    if (!f) return []
    return pts.map((p) => ({ x: (p.x / f.w) * drawnW, y: (p.y / f.h) * drawnH }))
  }, [state.frame])

  return { video, state, shoot, setAuto, toggleTorch, switchCamera, scalePoints }
}
