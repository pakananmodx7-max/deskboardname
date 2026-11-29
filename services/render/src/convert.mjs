import { spawn } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { reject } from './errors.mjs'

/**
 * DOCX → PDF → page images with the LibreOffice on this machine.
 *
 * Isolation per job:
 *   • its own directory (mode 0700) under the service's temp dir, removed in
 *     `finally` whatever happens — the upload, the PDF and the images never
 *     outlive the response
 *   • its own LibreOffice profile inside that directory, written fresh with
 *     macros disabled, link updates off and untrusted links blocked
 *   • its own process group, killed as a whole on timeout
 *   • a minimal environment: PATH, HOME, TMPDIR and the locale — no proxy
 *     variables and none of the service's secrets
 *
 * The container around this is what removes the network (see
 * docker-compose.yml); this module assumes it may have none.
 */

/** LibreOffice settings for the per-job profile: nothing runs, nothing is fetched. */
const PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="CheckDocumentEvents" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="FirstRun" oor:op="fuse"><value>false</value></prop></item>
<item oor:path="/org.openoffice.Setup/Office"><prop oor:name="ooSetupInstCompleted" oor:op="fuse"><value>true</value></prop></item>
</oor:items>
`

/** runs a program in its own process group; kills the whole group on timeout */
export function run(command, args, { timeoutMs, env, cwd, maxOutput = 256 * 1024 } = {}) {
  return new Promise((resolve, rejectRun) => {
    const child = spawn(command, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch { /* already gone */ }
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      if (stdout.length < maxOutput) stdout += chunk
    })
    child.stderr.resume()
    child.on('error', (error) => {
      clearTimeout(timer)
      rejectRun(Object.assign(error, { missing: error.code === 'ENOENT' }))
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (timedOut) rejectRun(Object.assign(new Error('timeout'), { timedOut: true }))
      else if (code !== 0) rejectRun(Object.assign(new Error(`exit ${code}`), { exitCode: code }))
      else resolve(stdout)
    })
  })
}

/** family names installed on this machine */
export async function installedFamilies(timeoutMs = 10_000) {
  try {
    const out = await run('fc-list', [':', 'family'], { timeoutMs, env: process.env })
    return [...new Set(out.split('\n').flatMap((l) => l.split(',')).map((s) => s.trim()).filter(Boolean))].sort()
  } catch {
    return []
  }
}

const norm = (s) => s.replace(/[\s-]/g, '').toLowerCase()

/** "BAAAAA+THSarabunPSK-Bold" → "THSarabunPSK" */
const familyOf = (name) => name.replace(/^[A-Z]{6}\+/, '').replace(/[-,](Bold|Italic|BoldItalic|Regular|Oblique).*$/i, '')

/**
 * @param {Uint8Array} bytes  a .docx that already passed validateDocx()
 * @param {{ output: 'pdf' | 'png-preview', dpi: number, documentFonts: string[] }} request
 * @param {{ tmpDir: string, timeoutMs: number, maxPages: number }} config
 */
export async function convertDocx(bytes, request, config) {
  const started = Date.now()
  const dir = await mkdtemp(join(config.tmpDir, 'render-'))
  const deadline = () => Math.max(1_000, config.timeoutMs - (Date.now() - started))
  // Nothing from the service's own environment reaches the converter except
  // what it needs to find programs and fonts. HOME stays the service's own
  // (fontconfig looks for user fonts and its cache there; in the container
  // that is /work, a tmpfs) — the document, the LibreOffice profile and every
  // output still live in the job directory.
  const env = {
    PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? dir, TMPDIR: dir, LANG: 'C.UTF-8', SAL_USE_VCLPLUGIN: 'svp',
    ...(process.env.FONTCONFIG_FILE ? { FONTCONFIG_FILE: process.env.FONTCONFIG_FILE } : {}),
  }
  try {
    await chmod(dir, 0o700)
    await mkdir(join(dir, 'profile', 'user'), { recursive: true })
    await writeFile(join(dir, 'profile', 'user', 'registrymodifications.xcu'), PROFILE)
    await writeFile(join(dir, 'in.docx'), bytes, { mode: 0o600 })

    try {
      await run('soffice', [
        `-env:UserInstallation=file://${join(dir, 'profile')}`, '--headless', '--invisible', '--norestore', '--nolockcheck', '--nodefault', '--nologo',
        '--convert-to', 'pdf:writer_pdf_Export', '--outdir', dir, join(dir, 'in.docx'),
      ], { timeoutMs: deadline(), env, cwd: dir })
    } catch (error) {
      if (error.timedOut) throw reject(504, 'timeout', 'แปลงไฟล์นานเกินกำหนด')
      if (error.missing) throw reject(503, 'unavailable', 'บริการแปลงไฟล์ยังไม่พร้อม (ไม่พบ LibreOffice)')
      throw reject(422, 'failed', 'LibreOffice แปลงไฟล์นี้ไม่สำเร็จ')
    }

    const pdfPath = join(dir, 'in.pdf')
    let pdf
    try {
      pdf = await readFile(pdfPath)
    } catch {
      throw reject(422, 'failed', 'LibreOffice แปลงไฟล์นี้ไม่สำเร็จ')
    }

    let pageSizes = []
    try {
      const info = await run('pdfinfo', ['-l', String(config.maxPages), pdfPath], { timeoutMs: deadline(), env, cwd: dir })
      pageSizes = [...info.matchAll(/Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/g)].map((m) => ({ width: Number(m[1]), height: Number(m[2]) }))
      const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? pageSizes.length)
      if (pages > config.maxPages) throw reject(413, 'too_large', `เอกสารมี ${pages} หน้า เกินที่บริการแสดงตัวอย่างได้ (${config.maxPages} หน้า)`)
    } catch (error) {
      if (error.name === 'RenderRejection') throw error
    }

    const pages = []
    if (request.output === 'png-preview') {
      try {
        await run('pdftoppm', ['-png', '-r', String(request.dpi), '-l', String(config.maxPages), pdfPath, join(dir, 'page')], { timeoutMs: deadline(), env, cwd: dir })
      } catch (error) {
        throw error.timedOut ? reject(504, 'timeout', 'สร้างภาพหน้ากระดาษนานเกินกำหนด') : reject(500, 'failed', 'สร้างภาพหน้ากระดาษไม่สำเร็จ')
      }
      const files = (await readdir(dir)).filter((f) => /^page-\d+\.png$/.test(f)).sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
      for (const file of files) pages.push((await readFile(join(dir, file))).toString('base64'))
    }

    let fonts = []
    try {
      const out = await run('pdffonts', [pdfPath], { timeoutMs: deadline(), env, cwd: dir })
      fonts = [...new Set(out.split('\n').slice(2).map((l) => l.trim().split(/\s+/)[0]).filter(Boolean).map(familyOf))]
    } catch { /* the font list is evidence, not a requirement */ }
    const wanted = request.documentFonts.map(norm)

    return {
      renderer: 'libreoffice-service',
      pdf: pdf.toString('base64'),
      pages,
      pageCount: pageSizes.length || pages.length,
      pageSizes,
      fonts,
      // a font in the PDF that the document did not name is a substitution — always reported, never hidden
      fontFallback: wanted.length ? fonts.filter((f) => !wanted.some((w) => norm(f).includes(w) || w.includes(norm(f)))) : [],
      seconds: (Date.now() - started) / 1000,
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
