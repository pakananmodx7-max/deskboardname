import { useCallback, useEffect, useRef, useState } from 'react'

import type { Pt, RgbaImage } from '../engine'
import type { ScanProfile } from '../profiles'
import type { ScanContext } from '@/services/exam-scan-service'
import type { WorkerReply, WorkerRequest } from '../omr-worker'
import type { CaptureCheck } from './capture-check'
import { motionBetween, STILL_BELOW, thumbnailOf } from './stability'
import { AUTO_START, nextAuto, type AutoState, type FrameVerdict } from './verdict'

/**
 * longest side the preview frame is probed at. 1100 was too small for an A4 page held upright: the
 * whole page then gets about 3 px/mm, under the reader's 3.6 px/mm minimum, so the live view could
 * never confirm the sheet. At 1800 a full A4 page gets about 4.9 px/mm. The reader searches at most
 * 1500 px wide itself, so a probe costs about the same time (measured 340–420 ms in Node).
 */
export const PROBE_W = 1800
/** longest side of the captured still */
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
  /** why a running countdown was just cancelled (shown briefly); null otherwise */
  cancelled: string | null
  /** is the camera being held still (null before the second probe) */
  still: boolean | null
  auto: boolean
  torch: 'on' | 'off' | 'unsupported'
  /** can the camera be switched (two or more cameras, or a phone that only tells front/back) */
  canSwitch: boolean
  engine: 'loading' | 'ready' | 'failed'
}
/** how a still was taken, kept in the capture report (no picture content, no names) */
export interface StillSource {
  /** 'photo' = ImageCapture.takePhoto (the camera's own still); 'video' = a frame of the live video */
  method: 'photo' | 'video'
  /** the still as handed to the reader */
  width: number; height: number
  /** the camera's video size, and the size the live probe looked at */
  video: { width: number; height: number }
  probe: { width: number; height: number } | null
  /** why takePhoto was not used, when it was not */
  note?: string
}
export interface Shot { image: RgbaImage; auto: boolean; source?: StillSource }
export interface Inspection { check: CaptureCheck; sheets: RgbaImage[]; framed: RgbaImage | null; ms: number }

const NO_CAMERA = 'เบราว์เซอร์นี้เปิดกล้องในหน้าเว็บไม่ได้ ใช้ปุ่ม "เลือกภาพ" เพื่อเลือกรูปจากเครื่องแทน'
/** a Thai message for each way opening a camera fails (by the DOMException name the browser gives) */
export function cameraErrorText(name: string): string {
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'ยังไม่ได้อนุญาตให้เว็บนี้ใช้กล้อง เปิดสิทธิ์กล้องในการตั้งค่าเบราว์เซอร์ แล้วลองใหม่ หรือใช้ปุ่ม "เลือกภาพ" แทน'
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'ไม่พบกล้องในอุปกรณ์นี้ ใช้ปุ่ม "เลือกภาพ" เพื่อเลือกรูปจากเครื่องแทน'
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'กล้องกำลังถูกใช้โดยแอปอื่น ปิดแอปที่ใช้กล้องอยู่แล้วลองใหม่'
  return 'เปิดกล้องไม่สำเร็จ ลองใหม่อีกครั้ง หรือใช้ปุ่ม "เลือกภาพ" แทน'
}

const canOpenCamera = () => typeof navigator !== 'undefined' && 'mediaDevices' in navigator && typeof navigator.mediaDevices?.getUserMedia === 'function'

function frameOf(video: HTMLVideoElement, maxSide: number): RgbaImage | null {
  if (!video.videoWidth) return null
  const k = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight))
  const w = Math.round(video.videoWidth * k); const h = Math.round(video.videoHeight * k)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(video, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h)
  c.width = 0; c.height = 0
  return { data: d.data, width: w, height: h }
}

/** a photo blob (from takePhoto) as pixels, longest side at most `maxSide` */
async function blobPixels(blob: Blob, maxSide: number): Promise<RgbaImage | null> {
  if (typeof createImageBitmap !== 'function') return null
  const bmp = await createImageBitmap(blob)
  try {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * k); const h = Math.round(bmp.height * k)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(bmp, 0, 0, w, h)
    const d = ctx.getImageData(0, 0, w, h)
    c.width = 0; c.height = 0
    return { data: d.data, width: w, height: h }
  } finally { bmp.close() }
}

type PhotoCapture = { takePhoto(): Promise<Blob> }
/** the camera's own still where the browser has ImageCapture (Chrome on Android); null elsewhere (Safari) */
async function takePhoto(track: MediaStreamTrack | undefined, maxSide: number): Promise<{ image: RgbaImage | null; note?: string }> {
  const Ctor = (globalThis as unknown as { ImageCapture?: new (t: MediaStreamTrack) => PhotoCapture }).ImageCapture
  if (!track || !Ctor) return { image: null, note: 'เบราว์เซอร์นี้ไม่มี ImageCapture ใช้ภาพจากวิดีโอแทน' }
  try {
    const blob = await Promise.race([new Ctor(track).takePhoto(), new Promise<never>((_, no) => setTimeout(() => no(new Error('timeout')), 2500))])
    const image = await blobPixels(blob, maxSide)
    return image ? { image } : { image: null, note: 'แปลงภาพจาก takePhoto ไม่ได้ ใช้ภาพจากวิดีโอแทน' }
  } catch (e) {
    return { image: null, note: `takePhoto ใช้ไม่ได้ (${e instanceof Error ? e.message : 'ไม่ทราบสาเหตุ'}) ใช้ภาพจากวิดีโอแทน` }
  }
}

/**
 * The Smart OMR Scanner's engine side. `active` keeps one reader worker alive for the whole
 * scanner session (OpenCV is loaded once); `live` runs the camera and the live probe — it is
 * false while a capture is being reviewed, so the camera is released and no frames are processed.
 *
 * The live probe is the real OMR engine on a downscaled frame, about twice a second, one frame in
 * flight. A capture is handed to `onShot` as pixels; nothing is read or stored until the teacher
 * confirms it in the review.
 */
export function useDocScanner(active: boolean, live: boolean, context: ScanContext | null, profile: ScanProfile, onShot: (shot: Shot) => void) {
  const video = useRef<HTMLVideoElement>(null)
  const r = useRef({
    stream: null as MediaStream | null, worker: null as Worker | null, probing: false, thumb: null as Uint8Array | null,
    auto: AUTO_START as AutoState, autoOn: true, gone: false, facing: 'environment' as 'environment' | 'user', deviceIndex: -1, devices: [] as string[], call: 1,
    inspecting: new Map<number, { done: (i: Inspection) => void; fail: (e: Error) => void }>(), live: false, shooting: false, probeSize: null as { width: number; height: number } | null,
  })
  const [state, setState] = useState<ScannerState>({ cameraError: canOpenCamera() ? null : NO_CAMERA, ready: false, verdict: null, frame: null, countdownLeft: null, cancelled: null, still: null, auto: true, torch: 'unsupported', canSwitch: false, engine: 'loading' })
  const patch = useCallback((p: Partial<ScannerState>) => setState((s) => ({ ...s, ...p })), [])
  const onShotRef = useRef(onShot)
  useEffect(() => { onShotRef.current = onShot }, [onShot])

  const stopStream = useCallback(() => {
    r.current.stream?.getTracks().forEach((t) => t.stop()); r.current.stream = null
    if (video.current) video.current.srcObject = null
    r.current.thumb = null; r.current.auto = AUTO_START
    patch({ ready: false, torch: 'unsupported', verdict: null, countdownLeft: null, still: null })
  }, [patch])

  const openStream = useCallback(async () => {
    stopStream()
    const self = r.current
    const size = { width: { ideal: 2560 }, height: { ideal: 1440 } }
    const deviceId = self.deviceIndex >= 0 ? self.devices[self.deviceIndex] : undefined
    const wanted: MediaTrackConstraints = deviceId ? { deviceId: { exact: deviceId }, ...size } : { facingMode: { ideal: self.facing }, ...size }
    try {
      let s: MediaStream
      try { s = await navigator.mediaDevices.getUserMedia({ audio: false, video: wanted }) }
      catch (e) {
        // a camera that cannot give the asked size or lens: ask for any camera instead of failing
        if (!(e instanceof DOMException) || (e.name !== 'OverconstrainedError' && e.name !== 'ConstraintNotSatisfiedError')) throw e
        s = await navigator.mediaDevices.getUserMedia({ audio: false, video: true })
      }
      if (self.gone || !self.live) { s.getTracks().forEach((t) => t.stop()); return }
      self.stream = s
      const track = s.getVideoTracks()[0]
      // capabilities are asked, never assumed: Safari on iOS has no getCapabilities for torch or focus
      const caps = typeof track?.getCapabilities === 'function' ? track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[]; exposureMode?: string[]; whiteBalanceMode?: string[] } : null
      const advanced: MediaTrackConstraintSet[] = []
      for (const key of ['focusMode', 'exposureMode', 'whiteBalanceMode'] as const) {
        if (caps && Array.isArray(caps[key]) && caps[key]!.includes('continuous')) advanced.push({ [key]: 'continuous' } as MediaTrackConstraintSet)
      }
      if (advanced.length) await track.applyConstraints({ advanced }).catch(() => undefined)
      track?.addEventListener('ended', () => { if (!self.gone && self.live) patch({ ready: false, cameraError: cameraErrorText('NotReadableError') }) })
      if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined) }
      const devices = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => d.deviceId)
      self.devices = devices
      patch({ ready: true, cameraError: null, torch: caps?.torch ? 'off' : 'unsupported', canSwitch: devices.length > 1 || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) })
    } catch (e) {
      patch({ ready: false, cameraError: cameraErrorText(e instanceof DOMException ? e.name : '') })
    }
  }, [patch, stopStream])

  const shoot = useCallback(async (auto = false) => {
    const v = video.current
    const self = r.current
    if (!v || !v.videoWidth || self.shooting) return
    self.shooting = true
    self.auto = AUTO_START
    patch({ countdownLeft: null })
    try {
      // the still that is read is the camera's own photo where the browser offers one, else a full
      // video frame — never the downscaled probe frame. Nothing found on the probe is reused on it:
      // the still is searched and read again from scratch.
      const videoSize = { width: v.videoWidth, height: v.videoHeight }
      const photo = await takePhoto(self.stream?.getVideoTracks()[0], SHOT_MAX)
      const image = photo.image ?? frameOf(v, SHOT_MAX)
      if (!image) return
      const source: StillSource = { method: photo.image ? 'photo' : 'video', width: image.width, height: image.height, video: videoSize, probe: self.probeSize, ...(photo.note ? { note: photo.note } : {}) }
      onShotRef.current({ image, auto, source })
    } finally { self.shooting = false }
  }, [patch])

  // the reader worker: one for the whole scanner session, started with the exam's sheet index
  const startWorker = useCallback(() => {
    const self = r.current
    self.worker?.terminate()
    for (const w of self.inspecting.values()) w.fail(new Error('ตัวอ่านหยุดทำงาน ลองอีกครั้ง'))
    self.inspecting.clear(); self.probing = false
    patch({ engine: 'loading' })
    const w = new Worker(new URL('../omr-worker.ts', import.meta.url), { type: 'module' })
    self.worker = w
    const failAll = (message: string) => {
      for (const p of self.inspecting.values()) p.fail(new Error(message))
      self.inspecting.clear(); self.probing = false
      patch({ engine: 'failed', countdownLeft: null })
    }
    w.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data
      if (m.type === 'ready') patch({ engine: 'ready' })
      else if (m.type === 'inspect') { self.inspecting.get(m.id)?.done({ check: m.check, sheets: m.sheets, framed: m.framed, ms: m.ms }); self.inspecting.delete(m.id) }
      else if (m.type === 'verdict') {
        self.probing = false
        if (!self.live) return
        const v = video.current
        const f = v ? frameOf(v, 220) : null
        let still = false
        if (f) { const t = thumbnailOf(f); still = motionBetween(self.thumb, t) < STILL_BELOW; self.thumb = t }
        const counting = self.auto.readyAt !== null
        const next = nextAuto(self.auto, m.verdict.status, still, Date.now())
        self.auto = next.state
        // a countdown that stops says why: the teacher should not wonder what happened
        const cancelled = counting && self.autoOn && next.countdownLeft === null && !next.fire ? (m.verdict.status !== 'ready' ? m.verdict.tips[0] ?? 'ภาพยังไม่พร้อม' : 'กล้องขยับ ถือให้นิ่ง') : null
        patch({ verdict: m.verdict, still, countdownLeft: self.autoOn ? next.countdownLeft : null, cancelled })
        if (next.fire && self.autoOn) void shoot(true)
      } else if (m.type === 'error') {
        if (m.id === null) failAll(m.message)
        else if (self.inspecting.has(m.id)) { self.inspecting.get(m.id)!.fail(new Error(m.message)); self.inspecting.delete(m.id) }
        else self.probing = false
      }
    }
    // a crashed worker (out of memory on a small phone, for one) must not leave the scanner waiting forever
    w.onerror = () => failAll('ตัวอ่านหยุดทำงาน (หน่วยความจำอาจไม่พอ) ลองอีกครั้ง')
    w.postMessage({ type: 'init', codes: context?.codes ?? {}, geometries: context?.geometries ?? {} } satisfies WorkerRequest)
  }, [context, patch, shoot])

  useEffect(() => {
    if (!active) return
    const self = r.current
    self.gone = false
    startWorker()
    return () => { self.gone = true; self.worker?.terminate(); self.worker = null; self.inspecting.clear() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  // the camera: only while the live view is showing and the tab is visible
  useEffect(() => {
    const self = r.current
    self.live = active && live
    if (!self.live || !canOpenCamera()) return
    void openStream()
    // a hidden tab (screen locked, app switched) releases the camera; coming back opens it again
    const onVisibility = () => { if (document.hidden) stopStream(); else if (self.live && !self.stream) void openStream() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { self.live = false; document.removeEventListener('visibilitychange', onVisibility); stopStream() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, live])

  // the probe loop: one frame in flight, about twice a second
  useEffect(() => {
    if (!active || !live) return
    const tick = setInterval(() => {
      const { worker, probing, inspecting } = r.current
      const v = video.current
      if (!worker || probing || r.current.shooting || inspecting.size > 0 || !v || !v.videoWidth || state.engine !== 'ready' || document.hidden) return
      const image = frameOf(v, PROBE_W)
      if (!image) return
      r.current.probing = true
      r.current.probeSize = { width: image.width, height: image.height }
      patch({ frame: { w: image.width, h: image.height } })
      worker.postMessage({ type: 'probe', id: r.current.call++, image, profile } satisfies WorkerRequest, [image.data.buffer])
    }, 450)
    return () => clearInterval(tick)
  }, [active, live, state.engine, profile, patch])

  /** read a captured picture in full (the same read the scan queue does) and return the gate verdict; the picture given is kept */
  const inspect = useCallback((image: RgbaImage, corners?: Pt[]) => new Promise<Inspection>((done, fail) => {
    const self = r.current
    if (!self.worker || state.engine === 'failed') { fail(new Error('ตัวอ่านยังไม่พร้อม ลองอีกครั้ง')); return }
    const id = self.call++
    const copy: RgbaImage = { data: new Uint8ClampedArray(image.data), width: image.width, height: image.height }
    self.inspecting.set(id, { done, fail })
    self.worker.postMessage({ type: 'inspect', id, image: copy, profile, corners } satisfies WorkerRequest, [copy.data.buffer])
  }), [profile, state.engine])

  const setAuto = useCallback((on: boolean) => { r.current.autoOn = on; r.current.auto = AUTO_START; patch({ auto: on, countdownLeft: null, cancelled: null }) }, [patch])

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
    const self = r.current
    // by device where the browser lists them; otherwise flip between the back and the front lens
    if (self.devices.length > 1) self.deviceIndex = (self.deviceIndex + 1) % self.devices.length
    else self.facing = self.facing === 'environment' ? 'user' : 'environment'
    void openStream()
  }, [openStream])

  const retryCamera = useCallback(() => { if (canOpenCamera()) { patch({ cameraError: null }); void openStream() } }, [openStream, patch])

  /** overlay points scaled from probe-frame pixels to the drawn video size */
  const scalePoints = useCallback((pts: Pt[], drawnW: number, drawnH: number): Pt[] => {
    const f = state.frame
    if (!f) return []
    return pts.map((p) => ({ x: (p.x / f.w) * drawnW, y: (p.y / f.h) * drawnH }))
  }, [state.frame])

  return { video, state, shoot, inspect, setAuto, toggleTorch, switchCamera, retryCamera, restartEngine: startWorker, scalePoints }
}
