import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

// What the worker is NOT allowed to be, checked on its own source and
// manifest: no database, no project key, no listener, no schedule, no
// hard-coded model.

const srcDir = new URL('../src/', import.meta.url).pathname
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
const sources = files(srcDir).map((path) => ({ path, text: readFileSync(path, 'utf8') }))
const code = sources.map((s) => s.text).join('\n')
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { dependencies: Record<string, string> }

describe('worker source guards', () => {
  it('has no runtime dependency at all — so no database driver and no Supabase SDK', () => {
    expect(manifest.dependencies).toEqual({})
    expect(code).not.toMatch(/from ['"](pg|postgres|@supabase\/|mysql|knex|prisma)/)
    expect(code).not.toMatch(/postgres(ql)?:\/\//)
  })

  it('never reads a service-role key: the name appears only in the list that refuses to start', () => {
    for (const { path, text } of sources) {
      if (path.endsWith('config.ts')) continue
      expect(text, path).not.toMatch(/SERVICE_ROLE|service_role/)
    }
    const config = sources.find((s) => s.path.endsWith('config.ts'))?.text ?? ''
    expect(config).toContain("const FORBIDDEN_ENV = ['SUPABASE_SERVICE_ROLE_KEY'")
    expect(config).not.toMatch(/env\.SUPABASE_SERVICE_ROLE_KEY|env\[['"]SUPABASE_SERVICE_ROLE_KEY/)
  })

  it('opens no port: outbound requests only', () => {
    expect(code).not.toMatch(/createServer|\.listen\(|node:http['"]|node:net['"]|WebSocketServer/)
  })

  it('talks to one place over the network — the gateway — plus the runtime on loopback', () => {
    const fetchers = sources.filter((s) => /fetchImpl\(|[^a-zA-Z]fetch\(/.test(s.text)).map((s) => s.path.split(/[\\/]/).pop())
    expect(fetchers.sort()).toEqual(['api-server.ts', 'gateway-client.ts'])
  })

  it('schedules nothing and notifies nobody', () => {
    expect(code).not.toMatch(/node-cron|cron\.schedule|schtasks|crontab|setInterval\([^)]*86_?400|sendMessage|telegram/i)
    // the only interval is the lease renewal of a running job
    expect(code.match(/setInterval\(/g)?.length).toBe(1)
  })

  it('names no provider model: the runtime decides and reports', () => {
    expect(code).not.toMatch(/gemini|gpt-|claude|solar-pro|llama|mistral|openrouter/i)
    // the mock labels its own fake usage "mock"; no real adapter writes a model name
    for (const { path, text } of sources) {
      if (path.endsWith('mock.ts')) continue
      expect(text, path).not.toMatch(/model:\s*['"][a-z]/)
    }
  })

  it('starts no shell for the runtime', () => {
    const cli = sources.find((s) => s.path.endsWith('cli.ts'))?.text ?? ''
    expect(cli).toContain('shell: false')
    expect(code).not.toMatch(/exec\(|execSync\(|shell:\s*true/)
  })

  it('never prints the worker token', () => {
    const index = sources.find((s) => s.path.endsWith('index.ts'))?.text ?? ''
    // the token is used twice: written to its file, and hashed. It is never interpolated into output.
    expect(index).not.toContain('${token}')
    expect(index.match(/\btoken\b(?![-'])/g)?.filter((m) => m === 'token').length).toBeGreaterThan(0)
    expect(index).toContain('writeFileSync(file, token, { mode: 0o600 })')
    expect(index).toContain("createHash('sha256').update(token).digest('hex')")
    expect(index).not.toMatch(/(print|log)\((token|[^)]*[,+ ]token)\)/)
  })
})
