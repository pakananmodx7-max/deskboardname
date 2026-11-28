import { openPackage, readPart, savePackage, sha256Hex, writePart, type OoxmlPackage } from '../package.ts'
import { closest, descendants, getAttr, parseXml, removeNode, serializeNode, serializeXml, type XmlElement } from '../xml/lossless.ts'
import { allParagraphs, mainDocumentParts, paragraphText } from './paragraph.ts'

/**
 * Pictures inside a DOCX: where they are, what they probably are, and how to
 * take them OUT OF THE FILE (not just out of the document data). Used by
 * School Adaptation: a signature, stamp or crest of another school must not
 * survive into a document of this school.
 */

export type ImageRole =
  /** near the signing block ("สั่ง ณ วันที่", "ลงชื่อ", "(ชื่อ)") */
  | 'signature_or_stamp'
  /** top of the first page / of an annex, or in a header or footer: state emblem or school crest */
  | 'emblem_or_logo'
  | 'other'

export interface DocxImage {
  /** stable id: "<part>#<n>" (n-th picture of the part) */
  id: string
  part: string
  paragraphIndex: number
  inHeaderOrFooter: boolean
  role: ImageRole
  /** media part, e.g. word/media/image2.png (null for linked/unknown pictures) */
  target: string | null
  sha256: string | null
  widthEmu: number | null
  heightEmu: number | null
  /** text of the paragraph and its neighbours — shown to the user, never used to decide silently */
  context: string
}

const SIGN_BEFORE = /(สั่ง\s*ณ\s*วันที่|ลงชื่อ|ประกาศ\s*ณ\s*วันที่|ขอแสดงความนับถือ)/
const SIGN_NAME = /^\s*\(\s*[^()]{4,80}\s*\)\s*$/

function relsPath(part: string): string {
  const at = part.lastIndexOf('/')
  return `${part.slice(0, at)}/_rels/${part.slice(at + 1)}.rels`
}

function relationships(pkg: OoxmlPackage, part: string): Map<string, string> {
  const out = new Map<string, string>()
  const path = relsPath(part)
  if (!pkg.parts.has(path)) return out
  const dir = part.slice(0, part.lastIndexOf('/'))
  for (const m of readPart(pkg, path).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\sId="([^"]+)"/.exec(m[0])?.[1]
    const target = /\sTarget="([^"]+)"/.exec(m[0])?.[1]
    if (id && target && !/TargetMode="External"/.test(m[0])) out.set(id, target.startsWith('/') ? target.slice(1) : `${dir}/${target}`)
  }
  return out
}

function pictureElements(root: XmlElement): XmlElement[] {
  return [...descendants(root)].filter((el) => el.name === 'w:drawing' || el.name === 'w:pict')
}

export async function listDocxImages(input: Uint8Array | OoxmlPackage): Promise<DocxImage[]> {
  const pkg = input instanceof Uint8Array ? await openPackage(input) : input
  const out: DocxImage[] = []
  for (const part of mainDocumentParts(pkg.order)) {
    const doc = parseXml(readPart(pkg, part))
    const paragraphs = allParagraphs(doc.root)
    const texts = paragraphs.map(paragraphText)
    const rels = relationships(pkg, part)
    const inHeaderOrFooter = /\/(header|footer)\d*\.xml$/.test(part)
    const pictures = pictureElements(doc.root)
    for (const [n, el] of pictures.entries()) {
      const p = closest(el, 'w:p')
      const index = p ? paragraphs.indexOf(p) : -1
      const xml = serializeNode(el)
      const relId = /r:(?:embed|id)="([^"]+)"/.exec(xml)?.[1]
      const target = relId ? (rels.get(relId) ?? null) : null
      const extent = [...descendants(el)].find((d) => d.name === 'wp:extent')
      const near = (from: number, to: number) => texts.slice(Math.max(0, from), Math.max(0, to + 1))
      // signature zone: a signing phrase shortly before, or a "(name)" line shortly after
      const before = near(index - 4, index).join('\n')
      const after = near(index, index + 4)
      const signing = SIGN_BEFORE.test(before) || after.some((t) => SIGN_NAME.test(t))
      const firstText = texts.findIndex((t) => t.trim() !== '')
      const top = index <= Math.max(firstText, 0) + 1 || /^(คำสั่ง|ประกาศ|บันทึกข้อความ|กำหนดการ|คำถวาย)/.test((near(index, index + 2).find((t) => t.trim()) ?? '').trim())
      const data = target ? pkg.parts.get(target) : undefined
      out.push({
        id: `${part}#${n}`,
        part,
        paragraphIndex: index,
        inHeaderOrFooter,
        role: signing && !inHeaderOrFooter ? 'signature_or_stamp' : inHeaderOrFooter || top ? 'emblem_or_logo' : 'other',
        target,
        sha256: data ? await sha256Hex(data) : null,
        widthEmu: extent ? Number(getAttr(extent, 'cx')) : null,
        heightEmu: extent ? Number(getAttr(extent, 'cy')) : null,
        context: near(index - 1, index + 2).filter((t) => t.trim()).join(' | ').slice(0, 200),
      })
    }
  }
  return out
}

/** Removes pictures from the file: the drawing, and the media part itself when nothing else uses it. */
export async function removeDocxImages(bytes: Uint8Array, ids: string[]): Promise<{ bytes: Uint8Array; removed: string[]; mediaDeleted: string[] }> {
  const pkg = await openPackage(bytes)
  const removed: string[] = []
  const candidates = new Set<string>()
  for (const part of mainDocumentParts(pkg.order)) {
    const wanted = ids.filter((id) => id.startsWith(`${part}#`)).map((id) => Number(id.slice(part.length + 1)))
    if (wanted.length === 0) continue
    const doc = parseXml(readPart(pkg, part))
    const rels = relationships(pkg, part)
    const pictures = pictureElements(doc.root)
    for (const n of wanted) {
      const el = pictures[n]
      if (!el) continue
      const xml = serializeNode(el)
      for (const m of xml.matchAll(/r:(?:embed|id|link)="([^"]+)"/g)) {
        const t = rels.get(m[1])
        if (t) candidates.add(t)
      }
      const run = closest(el, 'w:r')
      // the run goes with it when the picture is all it holds (an empty paragraph keeps the spacing)
      if (run && run.children.every((c) => c === el || c.kind !== 'element' || c.name === 'w:rPr' || c === closest(el, 'mc:AlternateContent'))) removeNode(run)
      else removeNode(closest(el, 'mc:AlternateContent') ?? el)
      removed.push(`${part}#${n}`)
    }
    writePart(pkg, part, serializeXml(doc))
  }
  // delete media that no part references any more (the bytes of a foreign signature must not stay in the package)
  const mediaDeleted: string[] = []
  for (const target of candidates) {
    let used = false
    for (const part of pkg.order.filter((p) => /^word\/[^/]+\.xml$/.test(p))) {
      const rels = relationships(pkg, part)
      const xml = readPart(pkg, part)
      for (const [id, t] of rels) if (t === target && new RegExp(`r:(?:embed|id|link)="${id}"`).test(xml)) used = true
    }
    if (used) continue
    pkg.parts.delete(target)
    pkg.order = pkg.order.filter((p) => p !== target)
    mediaDeleted.push(target)
    for (const relPath of pkg.order.filter((p) => p.endsWith('.rels'))) {
      const dir = relPath.replace(/_rels\/[^/]+$/, '')
      const xml = readPart(pkg, relPath)
      const next = xml.replace(/<Relationship\b[^>]*\/>/g, (tag) => {
        const t = /\sTarget="([^"]+)"/.exec(tag)?.[1]
        return t && (t.startsWith('/') ? t.slice(1) : `${dir}${t}`) === target ? '' : tag
      })
      if (next !== xml) writePart(pkg, relPath, next)
    }
  }
  return { bytes: await savePackage(pkg), removed, mediaDeleted }
}

/** Swaps the bytes of one picture (e.g. another school's crest → this school's crest), keeping its size and position. */
export async function replaceDocxImage(bytes: Uint8Array, id: string, image: Uint8Array, extension: 'png' | 'jpeg' | 'jpg'): Promise<Uint8Array> {
  const pkg = await openPackage(bytes)
  const target = (await listDocxImages(pkg)).find((i) => i.id === id)?.target
  if (!target) throw new Error(`ไม่พบรูป ${id} ในไฟล์`)
  const ext = target.slice(target.lastIndexOf('.') + 1).toLowerCase()
  const same = ext === extension || (ext === 'jpg' && extension === 'jpeg') || (ext === 'jpeg' && extension === 'jpg')
  if (!same) throw new Error(`รูปเดิมเป็น .${ext} — ใช้ไฟล์ชนิดเดียวกันแทน (ได้รับ .${extension})`)
  pkg.parts.set(target, image)
  return savePackage(pkg)
}
