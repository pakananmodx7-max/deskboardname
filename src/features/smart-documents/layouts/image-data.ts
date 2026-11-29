import type { JsonValue } from '../core/index.ts'
import type { ImageData } from './model.ts'

/**
 * A picture stored in a document (`{ name, mime, data: base64 }`, as the
 * image field writes it) as page data. Only PNG and JPEG are accepted —
 * the two formats every Word version opens; anything else is refused here
 * rather than written into a file Word may not show.
 */

const bytesOf = (base64: string, max: number): Uint8Array => {
  const bin = atob(base64.slice(0, Math.ceil(max / 3) * 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** width and height in pixels from a PNG (IHDR) or JPEG (SOFn) header, or null */
export function pixelSize(bytes: Uint8Array): { width: number; height: number; mime: ImageData['mime'] } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint32(16), height: view.getUint32(20), mime: 'image/png' }
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null
      const marker = bytes[i + 1]
      const length = (bytes[i + 2] << 8) | bytes[i + 3]
      // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], mime: 'image/jpeg' }
      }
      i += 2 + length
    }
  }
  return null
}

export function imageDataOf(value: JsonValue | undefined): ImageData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.data !== 'string') return null
  try {
    // a JPEG's frame header can sit after large metadata; 256 KB covers real camera files
    const size = pixelSize(bytesOf(value.data, 256 * 1024))
    if (!size || size.width < 1 || size.height < 1) return null
    return { mime: size.mime, base64: value.data, width: size.width, height: size.height }
  } catch {
    return null
  }
}

export const imageSrc = (data: ImageData) => `data:${data.mime};base64,${data.base64}`
