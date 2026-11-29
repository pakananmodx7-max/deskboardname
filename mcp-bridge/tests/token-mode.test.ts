import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { AgentEdgeFunctionClient } from '../src/agent-client.js'
import { ConfigError, loadConfig } from '../src/config.js'
import { link } from '../src/link.js'
import { createServer } from '../src/server.js'
import { describeTool, PROPOSAL_PREFIX, READ_TOOL_NAMES, WRITE_TOOL_NAMES } from '../src/tool-schemas.js'

// Phase 6B.2 — token mode. Synthetic values only; no network.
const TOKEN = 'c'.repeat(64)
const base = { SUPABASE_URL: 'https://project.example.co', SUPABASE_ANON_KEY: 'public-key' }
const json = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }))

describe('token mode — configuration', () => {
  it('reads the token from a file and the Telegram id from the environment', () => {
    const config = loadConfig({ ...base, CLASSN_AGENT_TOKEN_FILE: '/x/agent-token', CLASSN_AGENT_TELEGRAM_ID: '7000001' } as NodeJS.ProcessEnv, () => `${TOKEN}\n`)
    expect(config.auth).toEqual({ mode: 'agent_token', token: TOKEN, telegramUserId: '7000001' })
    expect(config.proposals).toBe(false)
  })

  it('refuses to run next to any teacher login — the point is to get the password off the machine', () => {
    for (const login of [{ SUPABASE_TEACHER_PASSWORD: 'x' }, { SUPABASE_TEACHER_EMAIL: 'a@example.com' }, { SUPABASE_TEACHER_REFRESH_TOKEN: 'r' }]) {
      expect(() => loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '7000001', ...login } as NodeJS.ProcessEnv)).toThrow(ConfigError)
    }
  })

  it('needs a well-formed token and a numeric Telegram id', () => {
    expect(() => loadConfig({ ...base, CLASSN_AGENT_TOKEN: 'short', CLASSN_AGENT_TELEGRAM_ID: '7000001' } as NodeJS.ProcessEnv)).toThrow(/64 hex/)
    expect(() => loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN } as NodeJS.ProcessEnv)).toThrow(/TELEGRAM_ID/)
    expect(() => loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: 'me' } as NodeJS.ProcessEnv)).toThrow(/TELEGRAM_ID/)
    expect(() =>
      loadConfig({ ...base, CLASSN_AGENT_TOKEN_FILE: '/missing', CLASSN_AGENT_TELEGRAM_ID: '7000001' } as NodeJS.ProcessEnv, () => {
        throw new Error('ENOENT')
      }),
    ).toThrow(/link/)
  })

  it('write tools are exposed only with CLASSN_BRIDGE_PROPOSALS=1', () => {
    expect(loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '1', CLASSN_BRIDGE_PROPOSALS: '1' } as NodeJS.ProcessEnv).proposals).toBe(true)
    expect(loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '1', CLASSN_BRIDGE_PROPOSALS: 'yes' } as NodeJS.ProcessEnv).proposals).toBe(false)
  })

  it('CLASSN_BRIDGE_TOOLS=proposals: write tools only, to sit next to a bridge that already reads', () => {
    const config = loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '1', CLASSN_BRIDGE_TOOLS: 'proposals' } as NodeJS.ProcessEnv)
    expect(config).toMatchObject({ proposals: true, proposalsOnly: true })
    expect(() => loadConfig({ ...base, CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '1', CLASSN_BRIDGE_TOOLS: 'everything' } as NodeJS.ProcessEnv)).toThrow(/proposals/)
  })

  it('teacher-login mode is unchanged', () => {
    const config = loadConfig({ ...base, SUPABASE_TEACHER_EMAIL: 'a@example.com', SUPABASE_TEACHER_PASSWORD: 'p' } as NodeJS.ProcessEnv)
    expect(config.auth.mode).toBe('password')
  })
})

describe('token mode — the client sends an agent credential, never a session', () => {
  it('calls teacher-agent-tools with the public key as bearer and the token in its own headers', async () => {
    const fetchImpl = vi.fn((_u: string | URL | Request, _i?: RequestInit) => json(200, { ok: true, tool: 'list_classrooms', data: { classrooms: [] } }))
    const client = new AgentEdgeFunctionClient({ token: TOKEN, telegramUserId: '7000001' }, 'https://project.example.co/', 'public-key', fetchImpl as unknown as typeof fetch)
    expect(await client.callTool('list_classrooms', {})).toEqual({ ok: true, tool: 'list_classrooms', data: { classrooms: [] } })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://project.example.co/functions/v1/teacher-agent-tools')
    expect(init?.headers).toMatchObject({ apikey: 'public-key', 'x-agent-token': TOKEN, 'x-agent-telegram-id': '7000001' })
    // a new-style publishable key is not a JWT, so it is not sent as a bearer token
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined()
    const legacy = vi.fn((_u: string | URL | Request, _i?: RequestInit) => json(200, { ok: true, tool: 'x', data: {} }))
    await new AgentEdgeFunctionClient({ token: TOKEN, telegramUserId: '1' }, 'https://p.example.co', 'aaa.bbb.ccc', legacy as unknown as typeof fetch).callTool('list_classrooms', {})
    expect((legacy.mock.calls[0][1]?.headers as Record<string, string>).Authorization).toBe('Bearer aaa.bbb.ccc')
    expect(init?.body).not.toContain(TOKEN)
  })

  it('a revoked or expired token is reported once and never retried with anything else', async () => {
    const fetchImpl = vi.fn(() => json(401, { ok: false, error: { code: 'unauthorized', message: 'x' } }))
    const client = new AgentEdgeFunctionClient({ token: TOKEN, telegramUserId: '7000001' }, 'https://p.example.co', 'k', fetchImpl as unknown as typeof fetch)
    const result = await client.callTool('list_classrooms', {})
    expect(result).toMatchObject({ ok: false, error: { code: 'unauthorized' } })
    expect(!result.ok && result.error.message).toContain('revoked')
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('passes the server\'s refusals through (kill switch, tool off)', async () => {
    const client = new AgentEdgeFunctionClient({ token: TOKEN, telegramUserId: '1' }, 'https://p.example.co', 'k', (() => json(503, { ok: false, error: { code: 'hermes_disabled', message: 'ปิดอยู่' } })) as unknown as typeof fetch)
    expect(await client.callTool('set_assignment_scores_bulk', { updates: [] })).toEqual({ ok: false, tool: 'set_assignment_scores_bulk', error: { code: 'hermes_disabled', message: 'ปิดอยู่' } })
  })

  it('a proposal comes back as data that says it was NOT saved', async () => {
    const data = { status: 'pending_approval', written: false, requestId: 'r1', message: 'ยังไม่ได้บันทึกข้อมูล' }
    const client = new AgentEdgeFunctionClient({ token: TOKEN, telegramUserId: '1' }, 'https://p.example.co', 'k', (() => json(200, { ok: true, tool: 'x', data })) as unknown as typeof fetch)
    expect(await client.callTool('set_assignment_scores_bulk', { updates: [] })).toMatchObject({ ok: true, data })
  })
})

describe('token mode — what the agent is shown', () => {
  it('describes a write tool as a proposal, and a read tool as before', () => {
    for (const name of WRITE_TOOL_NAMES) {
      expect(describeTool(name, 'agent').startsWith(PROPOSAL_PREFIX)).toBe(true)
      expect(describeTool(name, 'agent')).not.toContain('mutates production data')
      expect(describeTool(name, 'teacher')).toContain('mutates production data')
    }
    for (const name of READ_TOOL_NAMES) expect(describeTool(name, 'agent')).toBe(describeTool(name, 'teacher'))
  })

  it('registers only the tools it is given', () => {
    const caller = { callTool: vi.fn() }
    expect(Object.keys(createServer(caller, { tools: READ_TOOL_NAMES, mode: 'agent' }).registeredTools).sort()).toEqual([...READ_TOOL_NAMES].sort())
    expect(Object.keys(createServer(caller).registeredTools)).toHaveLength(12)
  })
})

describe('link — one-time code for this bridge\'s own token', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  const dir = () => {
    const d = mkdtempSync(join(tmpdir(), 'bridge-link-'))
    dirs.push(d)
    return d
  }
  const input = (overrides = {}) => ({ supabaseUrl: 'https://p.example.co', publicKey: 'k', code: 'CN-ABCDE-23456', telegramUserId: '7000001', tokenFile: join(dir(), 'agent-token'), replaceExisting: true, ...overrides })

  it('refuses without --replace-existing-connection, because linking revokes the account\'s current connection', async () => {
    const fetchImpl = vi.fn()
    await expect(link({ ...input({ replaceExisting: false }), fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toThrow(/replace/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('makes the token locally, sends it only in a header, and stores it readable by this user only', async () => {
    const fetchImpl = vi.fn((_u: string | URL | Request, _i?: RequestInit) => json(200, { ok: true, connectionId: 'c1' }))
    const target = input()
    const result = await link({ ...target, fetchImpl: fetchImpl as unknown as typeof fetch })
    const token = readFileSync(target.tokenFile, 'utf8')
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    expect(result.hint).toBe(token.slice(-4))
    const init = fetchImpl.mock.calls[0][1]
    expect(JSON.parse(init?.body as string)).toEqual({ action: 'agent_link', code: 'CN-ABCDE-23456' })
    expect((init?.headers as Record<string, string>)['x-agent-token']).toBe(token)
    if (process.platform !== 'win32') expect(statSync(target.tokenFile).mode & 0o777).toBe(0o600)
  })

  it('writes nothing when the code is refused, and never overwrites an existing token', async () => {
    const target = input()
    await expect(link({ ...target, fetchImpl: (() => json(401, { ok: false, error: { code: 'unauthorized' } })) as unknown as typeof fetch })).rejects.toThrow(/not accepted/)
    expect(() => readFileSync(target.tokenFile)).toThrow()
    await link({ ...target, fetchImpl: (() => json(200, { ok: true })) as unknown as typeof fetch })
    await expect(link({ ...target, fetchImpl: (() => json(200, { ok: true })) as unknown as typeof fetch })).rejects.toThrow(/already exists/)
  })

  it('checks the code format before any request', async () => {
    const fetchImpl = vi.fn()
    await expect(link({ ...input({ code: 'hello' }), fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toThrow(/CN-/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
