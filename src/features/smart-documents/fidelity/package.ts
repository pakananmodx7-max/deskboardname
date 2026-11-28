import JSZip from 'jszip'

/**
 * An OOXML package (DOCX/XLSX) as a map of part path → bytes. Parts that
 * are not edited keep their exact bytes, so "nothing else changed" can be
 * checked by hashing parts (compare.ts).
 */
export interface OoxmlPackage {
  /** part paths in the order of the source archive */
  order: string[]
  parts: Map<string, Uint8Array>
}

const decoder = new TextDecoder('utf-8')
const encoder = new TextEncoder()

export async function openPackage(bytes: Uint8Array | ArrayBuffer): Promise<OoxmlPackage> {
  const zip = await JSZip.loadAsync(bytes)
  const order: string[] = []
  const parts = new Map<string, Uint8Array>()
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue
    order.push(path)
    parts.set(path, await entry.async('uint8array'))
  }
  if (!parts.has('[Content_Types].xml')) throw new Error('ไม่ใช่ไฟล์ Office Open XML (ไม่พบ [Content_Types].xml)')
  return { order, parts }
}

export async function savePackage(pkg: OoxmlPackage): Promise<Uint8Array> {
  const zip = new JSZip()
  // fixed timestamp → identical input gives identical output bytes
  const date = new Date(Date.UTC(2000, 0, 1))
  for (const path of pkg.order) {
    const data = pkg.parts.get(path)
    if (data) zip.file(path, data, { date, createFolders: false })
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

export function readPart(pkg: OoxmlPackage, path: string): string {
  const data = pkg.parts.get(path)
  if (!data) throw new Error(`ไม่พบส่วน ${path} ในไฟล์`)
  return decoder.decode(data)
}

export function hasPart(pkg: OoxmlPackage, path: string): boolean {
  return pkg.parts.has(path)
}

export function writePart(pkg: OoxmlPackage, path: string, text: string): void {
  if (!pkg.parts.has(path)) pkg.order.push(path)
  pkg.parts.set(path, encoder.encode(text))
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function sameBytes(a: Uint8Array | undefined, b: Uint8Array | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
