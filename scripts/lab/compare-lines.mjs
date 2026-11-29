// Compares the page the app draws with the PDF made from the Word file of the
// SAME layout: where does every line start?  Usage:
//   node scripts/lab/compare-lines.mjs <dir written by the consistency lab>
// Needs Playwright (Chromium) and pdftotext. Browser vs LibreOffice only —
// Microsoft Word is checked by opening the .docx files.
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright')
const dir = process.argv[2]
const clean = (s) => s.replace(/[\s.…]/g, '')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 1 })
const report = []
for (const file of readdirSync(dir).filter((f) => f.endsWith('.html')).sort()) {
  const name = file.replace(/\.html$/, '')
  await page.goto(`file://${join(dir, file)}`)
  await page.evaluate(() => document.fonts.ready)
  const font = await page.evaluate(() => document.fonts.check('16px "TH SarabunPSK"'))
  // visual lines of every paragraph: a new line starts where the top of a character box moves down
  const browserLines = await page.evaluate(() => {
    const lines = []
    for (const block of document.querySelectorAll('article p, article div[style*="grid"]')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      let top = null
      let current = ''
      const range = document.createRange()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i < node.length; i++) {
          range.setStart(node, i); range.setEnd(node, i + 1)
          const box = range.getClientRects()[0]
          if (!box || box.width === 0) { current += node.data[i]; continue }
          if (top !== null && box.top > top + box.height * 0.6) { lines.push(current); current = '' }
          top = box.top
          current += node.data[i]
        }
      }
      if (current.trim()) lines.push(current)
    }
    return lines
  })
  await page.screenshot({ path: join(dir, `${name}-browser.png`), clip: { x: 0, y: 0, width: 794, height: 1123 } })
  const pdfLines = execFileSync('pdftotext', ['-layout', join(dir, `${name}.pdf`), '-']).toString().split('\n').filter((l) => clean(l) !== '')
  // table rows are one PDF line but several browser paragraphs: compare the body text only, by line starts
  const starts = (lines) => lines.map(clean).filter((l) => l.length > 12).map((l) => l.slice(0, 10))
  const a = starts(browserLines)
  const b = new Set(starts(pdfLines))
  const same = a.filter((s) => b.has(s)).length
  const pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [join(dir, `${name}.pdf`)]).toString())?.[1])
  const height = await page.evaluate(() => document.querySelector('article').getBoundingClientRect().height)
  report.push({ case: name, browserHasFont: font, textLinesInBrowser: a.length, sameLineStartInPdf: same, pdfPages: pages, browserPages: +(height / 1123).toFixed(2) })
}
await browser.close()
writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2))
console.table(report)
