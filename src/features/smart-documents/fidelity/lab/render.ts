import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PNG } from 'pngjs'

/**
 * Fidelity Lab — Node only, NOT part of the app bundle and not run in CI.
 * Renders documents with LibreOffice headless (the candidate conversion
 * service, ADR-0015) and compares pages. Requires: soffice, pdftoppm,
 * pdftotext (poppler) and the fonts used by the documents.
 */

export interface LabRender {
  pdf: string
  pages: string[]
  lines: PageLine[]
  fonts: string[]
  seconds: number
}

export interface PageLine { page: number; x: number; y: number; w: number; h: number; text: string }

const profile = mkdtempSync(join(tmpdir(), 'sd-lo-profile-'))

export function toolsAvailable(): boolean {
  try {
    execFileSync('soffice', ['--version'], { stdio: 'pipe' })
    execFileSync('pdftoppm', ['-v'], { stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

/** bytes (docx/xlsx) → PDF → PNG pages + text lines with positions */
export function render(bytes: Uint8Array, name: string, outDir: string, dpi = 96): LabRender {
  mkdirSync(outDir, { recursive: true })
  const source = join(outDir, name)
  writeFileSync(source, bytes)
  const started = Date.now()
  execFileSync('soffice', [`-env:UserInstallation=file://${profile}`, '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', outDir, source], { stdio: 'pipe', timeout: 120_000 })
  const seconds = (Date.now() - started) / 1000
  const pdf = source.replace(/\.[a-z]+$/, '.pdf')
  return { pdf, ...rasterize(pdf, outDir, dpi), seconds }
}

export function rasterize(pdf: string, outDir: string, dpi = 96): Omit<LabRender, 'pdf' | 'seconds'> {
  mkdirSync(outDir, { recursive: true })
  const base = join(outDir, `${pdf.split('/').pop()!.replace(/\.pdf$/, '')}-p`)
  execFileSync('pdftoppm', ['-png', '-r', String(dpi), pdf, base], { stdio: 'pipe' })
  const prefix = base.split('/').pop()!
  const pages = readdirSync(outDir).filter((f) => f.startsWith(prefix) && f.endsWith('.png')).sort().map((f) => join(outDir, f))
  const fonts = execFileSync('pdffonts', [pdf], { encoding: 'utf8' }).split('\n').slice(2).map((l) => l.trim().split(/\s{2,}/)[0]).filter(Boolean)
  return { pages, lines: pdfLines(pdf), fonts }
}

/** text lines with bounding boxes in PDF points (pdftotext -bbox-layout) */
export function pdfLines(pdf: string): PageLine[] {
  const html = execFileSync('pdftotext', ['-bbox-layout', pdf, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const lines: PageLine[] = []
  let page = 0
  for (const chunk of html.split(/(?=<page |<line )/)) {
    if (chunk.startsWith('<page ')) page++
    if (!chunk.startsWith('<line ')) continue
    const a = /xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/.exec(chunk)
    if (!a) continue
    const text = [...chunk.matchAll(/<word [^>]*>([^<]*)<\/word>/g)].map((m) => m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')).join(' ')
    lines.push({ page, x: +a[1], y: +a[2], w: +a[3] - +a[1], h: +a[4] - +a[2], text })
  }
  return lines
}

export interface PixelDiff { width: number; height: number; different: number; ratio: number; box: [number, number, number, number] | null; sameSize: boolean }

/** pixel comparison of two PNG pages; `ignore` = rectangles (px) excluded from the count */
export function pixelDiff(aPath: string, bPath: string, o: { tolerance?: number; ignore?: [number, number, number, number][]; diffOut?: string } = {}): PixelDiff {
  const a = PNG.sync.read(readFileSync(aPath))
  const b = PNG.sync.read(readFileSync(bPath))
  const width = Math.min(a.width, b.width)
  const height = Math.min(a.height, b.height)
  const tol = o.tolerance ?? 24
  const out = new PNG({ width, height })
  let different = 0
  let box: [number, number, number, number] | null = null
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * a.width + x) * 4
      const j = (y * b.width + x) * 4
      const k = (y * width + x) * 4
      const d = Math.abs(a.data[i] - b.data[j]) + Math.abs(a.data[i + 1] - b.data[j + 1]) + Math.abs(a.data[i + 2] - b.data[j + 2])
      const ignored = o.ignore?.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)
      const grey = (a.data[i] + a.data[i + 1] + a.data[i + 2]) / 3
      out.data[k] = out.data[k + 1] = out.data[k + 2] = 255 - (255 - grey) / 4
      out.data[k + 3] = 255
      if (d > tol && !ignored) {
        different++
        out.data[k] = 220
        out.data[k + 1] = out.data[k + 2] = 30
        box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y]
      }
    }
  }
  if (o.diffOut) writeFileSync(o.diffOut, PNG.sync.write(out))
  return { width, height, different, ratio: different / (width * height), box, sameSize: a.width === b.width && a.height === b.height }
}

export interface LayoutComparison {
  pagesBefore: number
  pagesAfter: number
  matchedLines: number
  /** same page, same x, same y, same height */
  identical: number
  /** same x and height, only moved down/up or to another page — reflow caused by content length */
  shiftedOnly: number
  /** x or height changed for a line whose text did not change — a real format difference */
  formatDifferent: { text: string; dx: number; dh: number }[]
  linesOnlyBefore: string[]
  linesOnlyAfter: string[]
}

/**
 * Separates "the format changed" from "text moved because content got
 * longer/shorter": lines with the same text are matched in order; a matched
 * line that keeps its left edge and height but has another y/page is reflow.
 */
export function compareLayout(before: PageLine[], after: PageLine[], tolerance = 0.6): LayoutComparison {
  const n = before.length
  const m = after.length
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = before[i].text === after[j].text ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const out: LayoutComparison = {
    pagesBefore: Math.max(0, ...before.map((l) => l.page)), pagesAfter: Math.max(0, ...after.map((l) => l.page)),
    matchedLines: 0, identical: 0, shiftedOnly: 0, formatDifferent: [], linesOnlyBefore: [], linesOnlyAfter: [],
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (before[i].text === after[j].text) {
      const a = before[i++]
      const b = after[j++]
      out.matchedLines++
      const dx = b.x - a.x
      const dh = b.h - a.h
      if (Math.abs(dx) > tolerance || Math.abs(dh) > tolerance) out.formatDifferent.push({ text: a.text, dx: +dx.toFixed(2), dh: +dh.toFixed(2) })
      else if (a.page === b.page && Math.abs(b.y - a.y) <= tolerance) out.identical++
      else out.shiftedOnly++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) out.linesOnlyBefore.push(before[i++].text)
    else out.linesOnlyAfter.push(after[j++].text)
  }
  while (i < n) out.linesOnlyBefore.push(before[i++].text)
  while (j < m) out.linesOnlyAfter.push(after[j++].text)
  return out
}

export interface PdfWord { page: number; x: number; y: number; w: number; h: number; text: string }
export interface PdfChunk { page: number; x: number; y: number; w: number; h: number; size: number; family: string; bold: boolean; text: string; pageHeight: number }

const unescape = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** word boxes in PDF points, origin top-left (pdftotext -bbox) */
export function pdfWords(pdf: string): PdfWord[] {
  const html = execFileSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const words: PdfWord[] = []
  let page = 0
  for (const chunk of html.split(/(?=<page |<word )/)) {
    if (chunk.startsWith('<page ')) page++
    const m = /^<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</.exec(chunk)
    if (m) words.push({ page, x: +m[1], y: +m[2], w: +m[3] - +m[1], h: +m[4] - +m[2], text: unescape(m[5]) })
  }
  return words
}

/** text chunks with font family and size (pdftohtml -xml), coordinates scaled to PDF points */
export function pdfChunks(pdf: string): PdfChunk[] {
  const xml = execFileSync('pdftohtml', ['-xml', '-i', '-stdout', '-zoom', '1', pdf], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const fonts = new Map<string, { size: number; family: string }>()
  const out: PdfChunk[] = []
  let page = 0
  let pageHeight = 0
  for (const line of xml.split('\n')) {
    const p = /<page number="(\d+)"[^>]*height="(\d+)"/.exec(line)
    if (p) {
      page = +p[1]
      pageHeight = +p[2]
    }
    const f = /<fontspec id="(\d+)" size="(\d+)" family="([^"]*)"/.exec(line)
    if (f) fonts.set(f[1], { size: +f[2], family: f[3] })
    const t = /<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">(.*)<\/text>/.exec(line)
    if (t) {
      const font = fonts.get(t[5]) ?? { size: 0, family: '' }
      out.push({ page, y: +t[1], x: +t[2], w: +t[3], h: +t[4], size: font.size, family: font.family, bold: /bold/i.test(font.family) || /<b>/.test(t[6]), text: unescape(t[6].replace(/<[^>]+>/g, '')), pageHeight })
    }
  }
  return out
}
