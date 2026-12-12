import type { SheetReread } from '../scan/engine'
import type { WorkerReply, WorkerRequest } from '../scan/omr-worker'
import { PROFILES, profileFor, type ScanProfile } from '../scan/profiles'
import { rereadPayloadOf } from '../scan/use-scan-queue'

/** the profile a batch was read with; a stored profile that is not complete falls back to the named one */
export function profileOfBatch(batch: { ink: ScanProfile['ink']; source: ScanProfile['source']; profile: unknown }): ScanProfile {
  const base = profileFor(batch.ink, batch.source)
  const p = batch.profile as Partial<ScanProfile> | null
  if (!p || typeof p !== 'object' || typeof p.id !== 'string') return base
  const numeric = (Object.keys(PROFILES['pencil-scanner']) as (keyof ScanProfile)[]).filter((k) => typeof base[k] === 'number')
  return numeric.every((k) => typeof p[k] === 'number' && Number.isFinite(p[k] as number)) ? { ...base, ...p, ink: base.ink, source: base.source, blue: base.blue ? { ...base.blue, ...(p.blue ?? {}) } : null } as ScanProfile : base
}

async function pixelsOf(picture: Blob): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(picture)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width; canvas.height = bitmap.height
  const c = canvas.getContext('2d', { willReadFrequently: true })
  if (!c) throw new Error('เบราว์เซอร์นี้อ่านภาพไม่ได้')
  c.drawImage(bitmap, 0, 0); bitmap.close()
  const img = c.getImageData(0, 0, canvas.width, canvas.height)
  return { data: img.data, width: img.width, height: img.height }
}

export const REREAD_PROBLEM: Record<string, string> = {
  geometry: 'วงคำตอบในภาพที่เก็บไว้ไม่ตรงตำแหน่งแม่แบบ (กระดาษอาจโค้งหรืองอตอนถ่าย) ระบบจึงไม่อ่านคำตอบให้ ให้สแกนกระดาษใบนี้ใหม่',
  frame: 'ภาพที่เก็บไว้ไม่ใช่กระดาษคำตอบทั้งใบ หรือเครื่องหมายมุมไม่ครบ จึงอ่านคำตอบไม่ได้ ให้สแกนกระดาษใบนี้ใหม่',
  page: 'ภาพที่เก็บไว้เป็นคนละหน้ากับที่ระบุ ให้สแกนกระดาษใบนี้ใหม่',
}

/**
 * Reads a stored, straightened sheet again on this device with the geometry of the template the
 * server named for it. The picture is not changed and is not sent anywhere else.
 */
export async function rereadStoredSheet(picture: Blob, geometry: string, page: number, profile: ScanProfile): Promise<{ read: SheetReread; payload: ReturnType<typeof rereadPayloadOf> }> {
  const image = await pixelsOf(picture)
  const worker = new Worker(new URL('../scan/omr-worker.ts', import.meta.url), { type: 'module' })
  try {
    const reply = await new Promise<Extract<WorkerReply, { type: 'reread' }>>((done, fail) => {
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        if (e.data.type === 'reread') done(e.data)
        else if (e.data.type === 'error') fail(new Error(e.data.message))
      }
      worker.onerror = (e) => fail(new Error(e.message || 'ตัวอ่านทำงานไม่สำเร็จ'))
      worker.postMessage({ type: 'reread', id: 1, image, geometry, page, profile } satisfies WorkerRequest, [image.data.buffer])
    })
    return { read: reply.read, payload: rereadPayloadOf(reply.read, profile, reply.ms) }
  } finally {
    worker.terminate()
  }
}
