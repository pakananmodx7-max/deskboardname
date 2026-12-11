/**
 * Turns what the teacher gives (JPG, PNG, a PDF with any number of pages, a camera frame) into
 * pixel images for the reader. Everything happens in the browser.
 */
import type { RgbaImage } from './engine'

export const ACCEPT = 'image/jpeg,image/png,application/pdf'
export const MAX_FILE_BYTES = 60 * 1024 * 1024
/** a longer side than this adds nothing for the reader and only costs memory */
const MAX_SIDE = 3600
/** PDF pages are drawn at about 250 dpi (an A4 page becomes about 2070 × 2920 px) */
const PDF_PX_PER_PT = 250 / 72

export type InputKind = 'image' | 'pdf'
export const kindOf = (file: File): InputKind | null =>
  file.type === 'application/pdf' || /\.pdf$/i.test(file.name) ? 'pdf' : /^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|png)$/i.test(file.name) ? 'image' : null

export function checkFile(file: File): string | null {
  if (!kindOf(file)) return 'รองรับเฉพาะไฟล์ JPG, PNG และ PDF'
  if (file.size > MAX_FILE_BYTES) return 'ไฟล์ใหญ่เกิน 60 MB'
  if (file.size === 0) return 'ไฟล์ว่างเปล่า'
  return null
}

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  return c
}

function pixels(source: CanvasImageSource, sw: number, sh: number): RgbaImage {
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * k)); const h = Math.max(1, Math.round(sh * k))
  const c = canvasOf(w, h); const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(source, 0, 0, w, h)
  const d = ctx.getImageData(0, 0, w, h)
  c.width = 0; c.height = 0 // give the memory back now
  return { data: d.data, width: w, height: h }
}

export interface InputPage { page: number; pages: number; image: RgbaImage }

/** the pages of one file, one at a time (a 100-page PDF is never held in memory as 100 images) */
export async function* pagesOf(file: File): AsyncGenerator<InputPage> {
  if (kindOf(file) === 'image') {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    try { yield { page: 1, pages: 1, image: pixels(bmp, bmp.width, bmp.height) } } finally { bmp.close() }
    return
  }
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(PDF_PX_PER_PT, MAX_SIDE / Math.max(base.width, base.height))
      const vp = page.getViewport({ scale })
      const c = canvasOf(Math.round(vp.width), Math.round(vp.height))
      const ctx = c.getContext('2d', { willReadFrequently: true })!
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height)
      await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise
      const d = ctx.getImageData(0, 0, c.width, c.height)
      c.width = 0; c.height = 0
      page.cleanup()
      yield { page: n, pages: doc.numPages, image: { data: d.data, width: d.width, height: d.height } }
    }
  } finally { await task.destroy() }
}

/** a picture small enough to keep (JPEG), from pixels */
export async function toJpeg(image: RgbaImage, maxSide = 1700, quality = 0.72): Promise<Blob> {
  const src = canvasOf(image.width, image.height)
  src.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  const k = Math.min(1, maxSide / Math.max(image.width, image.height))
  let out = src
  if (k < 1) { out = canvasOf(Math.round(image.width * k), Math.round(image.height * k)); out.getContext('2d')!.drawImage(src, 0, 0, out.width, out.height) }
  const blob = await new Promise<Blob | null>((done) => out.toBlob(done, 'image/jpeg', quality))
  src.width = 0; src.height = 0; out.width = 0; out.height = 0
  if (!blob) throw new Error('แปลงภาพไม่สำเร็จ')
  return blob
}
