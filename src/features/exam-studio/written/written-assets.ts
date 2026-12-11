import notoBoldUrl from '@/assets/fonts/noto-sans-thai/NotoSansThai-Bold.ttf?url'
import notoRegularUrl from '@/assets/fonts/noto-sans-thai/NotoSansThai-Regular.ttf?url'
import sarabunBoldUrl from '@/assets/fonts/sarabun/Sarabun-Bold.ttf?url'
import sarabunBoldItalicUrl from '@/assets/fonts/sarabun/Sarabun-BoldItalic.ttf?url'
import sarabunItalicUrl from '@/assets/fonts/sarabun/Sarabun-Italic.ttf?url'
import sarabunRegularUrl from '@/assets/fonts/sarabun/Sarabun-Regular.ttf?url'

import type { qrMatrix } from '../omr/sheet-code'
import { makeFontSet, type FaceKey, type FontFiles, type FontSet } from './fonts'
import type { FontFamily } from './model'
import type { RenderWrittenOptions, RenderWrittenResult } from './render-pdf'

/**
 * Loads, once and only on the designer page, what a written-exam document needs: the six font
 * files shipped with the app, fontkit (text is measured with the very files that go into the PDF),
 * the PDF renderer and the QR encoder. The same font bytes are registered with the browser under
 * private family names, so the on-screen paper is drawn with the fonts the PDF embeds.
 */
type QrCreate = Parameters<typeof qrMatrix>[0]
export interface WrittenKit { fonts: FontSet; fontkit: unknown; qrCreate: QrCreate; render: (o: RenderWrittenOptions) => Promise<RenderWrittenResult> }

export const CSS_FAMILY: Record<FontFamily, string> = { sarabun: 'ClassN Written Sarabun', noto: 'ClassN Written Noto Thai' }
const URLS: Record<FaceKey, string> = {
  'sarabun-regular': sarabunRegularUrl, 'sarabun-bold': sarabunBoldUrl, 'sarabun-italic': sarabunItalicUrl, 'sarabun-bolditalic': sarabunBoldItalicUrl,
  'noto-regular': notoRegularUrl, 'noto-bold': notoBoldUrl,
}
const FACES: Record<FaceKey, { family: FontFamily; weight: string; style: string }> = {
  'sarabun-regular': { family: 'sarabun', weight: '400', style: 'normal' }, 'sarabun-bold': { family: 'sarabun', weight: '700', style: 'normal' },
  'sarabun-italic': { family: 'sarabun', weight: '400', style: 'italic' }, 'sarabun-bolditalic': { family: 'sarabun', weight: '700', style: 'italic' },
  'noto-regular': { family: 'noto', weight: '400', style: 'normal' }, 'noto-bold': { family: 'noto', weight: '700', style: 'normal' },
}

let ready: Promise<WrittenKit> | null = null

export function loadWrittenKit(): Promise<WrittenKit> {
  ready ??= (async () => {
    const keys = Object.keys(URLS) as FaceKey[]
    const [pdf, fontkitModule, qr, ...bytes] = await Promise.all([
      import('./render-pdf'), import('fontkit'), import('qrcode'),
      ...keys.map(async (k) => {
        const res = await fetch(URLS[k])
        if (!res.ok) throw new Error('โหลดฟอนต์ไม่สำเร็จ กรุณาลองใหม่')
        return new Uint8Array(await res.arrayBuffer())
      }),
    ])
    const files = Object.fromEntries(keys.map((k, i) => [k, bytes[i]])) as FontFiles
    if (typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
      await Promise.all(keys.map(async (k) => {
        const f = FACES[k]
        const face = new FontFace(CSS_FAMILY[f.family], files[k].slice().buffer, { weight: f.weight, style: f.style })
        document.fonts.add(await face.load())
      }))
    }
    const fontkit = (fontkitModule as unknown as { default?: unknown }).default ?? fontkitModule
    const qrLib = (qr as unknown as { default?: { create?: QrCreate } }).default ?? qr
    return { fonts: makeFontSet(fontkit, files), fontkit, qrCreate: (qrLib as { create: QrCreate }).create, render: pdf.renderWrittenPdf }
  })().catch((err: unknown) => {
    ready = null
    throw err
  })
  return ready
}
