#!/usr/bin/env node
// Local Rendering Service — for DEVELOPMENT AND TESTING ONLY.
//
// Runs the SAME service that is packaged for the VPS (services/render) with
// the LibreOffice installed on this machine, bound to 127.0.0.1 with no
// authentication. Every other safeguard is the real one: file validation,
// one job at a time, timeout, per-job temporary directory removed after use.
//
//   npm run render:local                       → http://127.0.0.1:8787
//   VITE_RENDER_SERVICE_URL=http://127.0.0.1:8787 npm run dev
//
// LibreOffice is not Microsoft Word: the result is a close preview, the
// authoritative page is the file opened in Word.
import { createRenderServer } from '../services/render/src/app.mjs'
import { createAuthenticator } from '../services/render/src/auth.mjs'
import { readConfig } from '../services/render/src/config.mjs'
import { convertDocx, installedFamilies } from '../services/render/src/convert.mjs'
import { validateDocx } from '../services/render/src/validate-docx.mjs'

// loopback and "none" are forced: this script can never expose an open converter
const config = readConfig({ ...process.env, RENDER_HOST: '127.0.0.1', RENDER_AUTH: 'none', RENDER_PORT: process.env.RENDER_PORT ?? '8787' })
const server = createRenderServer(config, {
  authenticate: createAuthenticator(config),
  validate: (bytes) => validateDocx(bytes),
  convert: (bytes, request) => convertDocx(bytes, request, config),
  fonts: () => installedFamilies(),
})
server.listen(config.port, config.host, () => console.log(`[local-renderer] http://${config.host}:${config.port}  (development only — LibreOffice, not Microsoft Word)`))
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => server.close(() => process.exit(0)))
