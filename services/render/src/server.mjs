#!/usr/bin/env node
// Class N Rendering Service — entry point.
// docs/smart-documents/rendering/DEPLOY_ORACLE_VPS.md
import { createRenderServer } from './app.mjs'
import { createAuthenticator } from './auth.mjs'
import { readConfig } from './config.mjs'
import { convertDocx, installedFamilies } from './convert.mjs'
import { validateDocx } from './validate-docx.mjs'

let config
try {
  config = readConfig(process.env)
} catch (error) {
  console.error(`[render] refusing to start: ${error.message}`)
  process.exit(1)
}

const server = createRenderServer(config, {
  authenticate: createAuthenticator(config),
  validate: (bytes) => validateDocx(bytes),
  convert: (bytes, request) => convertDocx(bytes, request, config),
  fonts: () => installedFamilies(),
})

server.listen(config.port, config.host, async () => {
  const fonts = await installedFamilies()
  const missing = config.requiredFonts.filter((f) => !fonts.some((x) => x.replace(/[\s-]/g, '').toLowerCase() === f.replace(/[\s-]/g, '').toLowerCase()))
  console.log(JSON.stringify({ at: new Date().toISOString(), event: 'listening', host: config.host, port: config.port, auth: config.auth, concurrency: config.concurrency, maxQueue: config.maxQueue, timeoutMs: config.timeoutMs, missingFonts: missing }))
  if (missing.length) console.warn(`[render] required font(s) not installed: ${missing.join(', ')} — renders will report a font substitution until they are (see fonts/README.md)`)
})

for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)))
