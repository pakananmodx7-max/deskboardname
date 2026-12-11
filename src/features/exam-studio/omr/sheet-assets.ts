import sarabunBoldUrl from '@/assets/fonts/sarabun/Sarabun-Bold.ttf?url'
import sarabunRegularUrl from '@/assets/fonts/sarabun/Sarabun-Regular.ttf?url'

import type { RenderOptions, RenderResult } from './sheet-pdf'
import type { qrMatrix } from './sheet-code'

/**
 * Loads what the browser needs to draw answer sheets — the PDF library, fontkit, the QR encoder
 * and the Sarabun font files shipped with the app (SIL Open Font License) — once, on first use, so
 * none of it weighs on other pages.
 */
type QrCreate = Parameters<typeof qrMatrix>[0]
interface Kit { render: (o: RenderOptions) => Promise<RenderResult>; fonts: RenderOptions['fonts']; qrCreate: QrCreate }

let ready: Promise<Kit> | null = null

async function font(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('โหลดฟอนต์สำหรับ PDF ไม่สำเร็จ กรุณาลองใหม่')
  return new Uint8Array(await res.arrayBuffer())
}

export function loadSheetKit(): Promise<Kit> {
  ready ??= (async () => {
    const [pdf, fontkitModule, qr, regular, bold] = await Promise.all([import('./sheet-pdf'), import('fontkit'), import('qrcode'), font(sarabunRegularUrl), font(sarabunBoldUrl)])
    const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
    const qrLib = (qr as unknown as { default?: { create?: QrCreate } }).default ?? qr
    return { render: pdf.renderSheetsPdf, fonts: { fontkit, regular, bold }, qrCreate: (qrLib as { create: QrCreate }).create }
  })().catch((err: unknown) => {
    ready = null
    throw err
  })
  return ready
}

/** only the QR encoder (for the on-screen preview) */
export async function loadQrCreate(): Promise<QrCreate> {
  const qr = await import('qrcode')
  const qrLib = (qr as unknown as { default?: { create?: QrCreate } }).default ?? qr
  return (qrLib as { create: QrCreate }).create
}

export function downloadBytes(bytes: Uint8Array, fileName: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** opens the PDF in a new tab (the browser's own viewer shows the true file and can print it) */
export function openBytes(bytes: Uint8Array): boolean {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const win = window.open(url, '_blank')
  window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000)
  return win !== null
}
