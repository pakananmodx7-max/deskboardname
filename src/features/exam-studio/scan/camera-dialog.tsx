import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const canOpenCamera = () => typeof navigator !== 'undefined' && 'mediaDevices' in navigator && typeof navigator.mediaDevices?.getUserMedia === 'function'
const NO_CAMERA = 'เบราว์เซอร์นี้เปิดกล้องในหน้าเว็บไม่ได้ ใช้ปุ่ม "เลือกไฟล์" เพื่อถ่ายภาพหรือเลือกรูปแทน'

/**
 * Live camera with a frame to fit the answer sheet in. Each press of ถ่ายภาพ hands one full-size
 * still to the queue; the camera stays open for the next sheet. Nothing leaves the device here.
 */
export function CameraDialog({ open, onOpenChange, onShot }: { open: boolean; onOpenChange: (o: boolean) => void; onShot: (file: File) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  // the dialog is mounted afresh each time it opens (see the caller's key), so state starts clean
  const [error, setError] = useState<string | null>(() => (canOpenCamera() ? null : NO_CAMERA))
  const [ready, setReady] = useState(false)
  const [count, setCount] = useState(0)

  const stop = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setReady(false) }, [])

  useEffect(() => {
    if (!open) return
    let gone = false
    if (!canOpenCamera()) return
    navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } })
      .then((s) => {
        if (gone) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        if (video.current) { video.current.srcObject = s; void video.current.play().then(() => setReady(true)).catch(() => setReady(true)) }
      })
      .catch(() => setError('เปิดกล้องไม่ได้ ตรวจว่าอนุญาตให้เว็บนี้ใช้กล้องแล้ว หรือใช้ปุ่ม "เลือกไฟล์" แทน'))
    return () => { gone = true; stop() }
  }, [open, stop])

  const shoot = async () => {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.92))
    c.width = 0; c.height = 0
    if (!blob) return
    const n = count + 1; setCount(n)
    onShot(new File([blob], `ภาพถ่าย ${n}.jpg`, { type: 'image/jpeg' }))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-2xl" data-testid="scan-camera">
        <DialogHeader>
          <DialogTitle>ถ่ายภาพกระดาษคำตอบ</DialogTitle>
          <DialogDescription>วางกระดาษบนพื้นเรียบ ให้เห็นสี่เหลี่ยมดำทั้งสี่มุมและ QR อยู่ในกรอบ ถือกล้องให้ขนานกับกระดาษ และหลีกเลี่ยงเงามือ</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm" role="alert" data-testid="scan-camera-error">{error}</p>
        ) : (
          <div className="relative overflow-hidden rounded-xl bg-black">
            <video ref={video} playsInline muted className="block max-h-[60dvh] w-full object-contain" />
            <div aria-hidden className="pointer-events-none absolute inset-[6%] rounded-lg border-2 border-dashed border-white/80" />
          </div>
        )}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-sm text-muted-foreground" aria-live="polite">{count > 0 ? `ถ่ายแล้ว ${count} ภาพ ระบบกำลังอ่านอยู่เบื้องหลัง` : 'ถ่ายได้ต่อเนื่องหลายใบ'}</span>
          <span className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>เสร็จ</Button>
            <Button onClick={() => void shoot()} disabled={!ready || !!error} data-testid="scan-camera-shoot"><Camera className="size-4" />ถ่ายภาพ</Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
