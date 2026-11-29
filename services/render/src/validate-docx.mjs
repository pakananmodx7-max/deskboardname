import JSZip from 'jszip'

import { reject } from './errors.mjs'

/**
 * Refuses a file before LibreOffice ever opens it.
 *
 * A .docx is a zip of XML. The dangerous ones are: not a zip at all, a zip
 * bomb, a macro-enabled document, embedded OLE objects, and — the one that
 * turns a converter into a network client — parts that are LINKED instead
 * of embedded (a remote image, an attached template, a sub-document). Any
 * of those is rejected with a reason; nothing is "cleaned" and passed on.
 *
 * Hyperlinks are text, not fetched resources, so they are allowed.
 */

export const DOCX_LIMITS = {
  maxEntries: 2000,
  /** total size after decompression */
  maxUncompressedBytes: 200 * 1024 * 1024,
  /** a single part */
  maxPartBytes: 60 * 1024 * 1024,
  /** uncompressed / compressed, for the whole file */
  maxRatio: 150,
}

const EXTERNAL_OK = new Set(['http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink'])

/** central directory of a zip: names and sizes, without decompressing anything */
function centralDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // End Of Central Directory: scan back from the end (comment ≤ 65535 bytes)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw reject(400, 'unsupported', 'ไม่ใช่ไฟล์ .docx ที่อ่านได้')
  const count = view.getUint16(eocd + 10, true)
  let offset = view.getUint32(eocd + 16, true)
  if (count === 0xffff || offset === 0xffffffff) throw reject(413, 'too_large', 'ไฟล์ใหญ่เกินกว่าที่บริการรับได้')
  const entries = []
  for (let i = 0; i < count; i++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) throw reject(400, 'unsupported', 'ไฟล์ .docx เสียหาย')
    const compressed = view.getUint32(offset + 20, true)
    const uncompressed = view.getUint32(offset + 24, true)
    const nameLength = view.getUint16(offset + 28, true)
    const extraLength = view.getUint16(offset + 30, true)
    const commentLength = view.getUint16(offset + 32, true)
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength))
    entries.push({ name, compressed, uncompressed })
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/**
 * @param {Uint8Array} bytes
 * @returns {Promise<{ entries: number, uncompressedBytes: number }>}
 */
export async function validateDocx(bytes, limits = DOCX_LIMITS) {
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw reject(400, 'unsupported', 'ไม่ใช่ไฟล์ .docx')
  const entries = centralDirectory(bytes)
  if (entries.length > limits.maxEntries) throw reject(413, 'too_large', 'ไฟล์มีส่วนประกอบมากเกินไป')

  let total = 0
  for (const entry of entries) {
    if (entry.name.startsWith('/') || entry.name.includes('\\') || entry.name.split('/').includes('..')) throw reject(400, 'unsupported', 'ไฟล์ .docx มีชื่อส่วนประกอบที่ไม่ปลอดภัย')
    if (entry.uncompressed > limits.maxPartBytes) throw reject(413, 'too_large', 'ไฟล์มีส่วนประกอบใหญ่เกินไป')
    total += entry.uncompressed
  }
  if (total > limits.maxUncompressedBytes || total > Math.max(bytes.length, 1) * limits.maxRatio) throw reject(413, 'too_large', 'ไฟล์ขยายตัวใหญ่เกินไปเมื่อแตกออก')

  const names = new Set(entries.map((e) => e.name))
  if (!names.has('[Content_Types].xml') || !names.has('word/document.xml')) throw reject(400, 'unsupported', 'ไม่ใช่เอกสาร Word (.docx)')
  if ([...names].some((n) => /vbaProject|vbaData/i.test(n))) throw reject(422, 'unsupported', 'ไฟล์มีมาโคร บริการไม่แปลงไฟล์ที่มีมาโคร')
  if ([...names].some((n) => /^word\/(embeddings|activeX)\//i.test(n))) throw reject(422, 'unsupported', 'ไฟล์มีวัตถุฝัง (OLE/ActiveX) บริการไม่แปลงไฟล์ประเภทนี้')
  if ([...names].some((n) => /\.(exe|dll|bat|cmd|js|vbs|ps1|sh)$/i.test(n))) throw reject(422, 'unsupported', 'ไฟล์มีส่วนประกอบที่ไม่ใช่เอกสาร')

  let zip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw reject(400, 'unsupported', 'ไฟล์ .docx เสียหาย')
  }
  const types = await zip.file('[Content_Types].xml').async('string')
  if (/macroEnabled/i.test(types)) throw reject(422, 'unsupported', 'ไฟล์มีมาโคร บริการไม่แปลงไฟล์ที่มีมาโคร')

  // linked (not embedded) parts would make the converter fetch something
  for (const entry of entries) {
    if (!entry.name.endsWith('.rels')) continue
    if (entry.uncompressed > 2 * 1024 * 1024) throw reject(413, 'too_large', 'ไฟล์มีความสัมพันธ์ภายในมากเกินไป')
    const xml = await zip.file(entry.name).async('string')
    for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const tag = match[0]
      if (!/TargetMode\s*=\s*["']External["']/i.test(tag)) continue
      const type = /Type\s*=\s*["']([^"']+)["']/.exec(tag)?.[1] ?? ''
      if (!EXTERNAL_OK.has(type)) throw reject(422, 'unsupported', 'ไฟล์อ้างถึงทรัพยากรภายนอก (รูป แม่แบบ หรือเอกสารอื่นที่ลิงก์ไว้) บริการไม่ดึงข้อมูลจากภายนอก')
    }
  }
  const body = entries.find((e) => e.name === 'word/document.xml')
  if (body && body.uncompressed <= limits.maxPartBytes) {
    const xml = await zip.file('word/document.xml').async('string')
    if (/<w:altChunk\b|<w:subDoc\b/.test(xml)) throw reject(422, 'unsupported', 'ไฟล์ฝังเอกสารอื่นไว้ภายใน บริการไม่แปลงไฟล์ประเภทนี้')
  }
  return { entries: entries.length, uncompressedBytes: total }
}
