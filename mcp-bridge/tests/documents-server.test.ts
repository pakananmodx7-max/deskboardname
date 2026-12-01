import { describe, expect, it } from 'vitest'

import { ConfigProblem, HermesAgentClient, loadDocumentsConfig, parseEnvFile, type DocumentsConfig } from '../src/documents-server.js'

const TOKEN = `cna_${'a'.repeat(43)}`
const env = { SUPABASE_URL: 'https://example.supabase.co/', SUPABASE_ANON_KEY: 'sb_publishable_test', CLASSN_AGENT_TOKEN: TOKEN, CLASSN_AGENT_TELEGRAM_ID: '123456' }
const config: DocumentsConfig = loadDocumentsConfig(env)

const catalog = [
  { name: 'list_classrooms', group: 'teacher', kind: 'read', description: 'x', inputSchema: { type: 'object', properties: {} } },
  { name: 'search_staff', group: 'document', kind: 'read', description: 'staff', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'get_school_profile', group: 'document', kind: 'read', description: 'school', inputSchema: { type: 'object', properties: {} } },
]
function fakeFetch(seen: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[], status = 200): typeof fetch {
  return (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>
    seen.push({ url, headers: init.headers, body })
    const json = status === 401 ? { ok: false, error: { code: 'unauthorized', message: 'no' } }
      : body.action === 'tools' ? { ok: true, tools: catalog }
      : body.tool === 'search_staff' ? { ok: true, data: { staff: [{ id: 's1', name: 'นายสมมติ ทดสอบ' }] } }
      : { ok: false, error: { code: 'tool_disabled', message: 'ปิดอยู่' } }
    return { status, json: async () => json }
  }) as unknown as typeof fetch
}

describe('classn-documents: the document tools, listed by the server each time', () => {
  it('configuration: the runtime connection token and its Telegram id, the public key only', () => {
    expect(config.url).toBe('https://example.supabase.co')
    expect(config.groups).toEqual(['document'])
    expect(() => loadDocumentsConfig({ ...env, CLASSN_AGENT_TOKEN: 'abc' })).toThrow(ConfigProblem)
    expect(() => loadDocumentsConfig({ ...env, SUPABASE_ANON_KEY: 'sb_secret_x' })).toThrow(/PUBLIC/)
    expect(() => loadDocumentsConfig({ ...env, CLASSN_AGENT_TELEGRAM_ID: 'me' })).toThrow(ConfigProblem)
    expect(() => loadDocumentsConfig({ ...env, SUPABASE_URL: 'http://example.supabase.co' })).toThrow(/https/)
    expect(loadDocumentsConfig({ ...env, SUPABASE_URL: 'http://127.0.0.1:54990' }).url).toBe('http://127.0.0.1:54990')
    expect(loadDocumentsConfig({ ...env, CLASSN_AGENT_TOKEN: '', CLASSN_AGENT_TOKEN_FILE: '/t' }, () => `${TOKEN}\n`).token).toBe(TOKEN)
  })
  it('offers exactly what hermes-agent lists for this connection, in the document group — nothing is built in', async () => {
    const seen: Parameters<typeof fakeFetch>[0] = []
    const client = new HermesAgentClient(config, fakeFetch(seen))
    expect((await client.tools()).map((t) => t.name)).toEqual(['search_staff', 'get_school_profile'])
    expect(seen[0].url).toBe('https://example.supabase.co/functions/v1/hermes-agent')
    expect(seen[0].headers.Authorization).toBe(`Bearer ${TOKEN}`)
    expect(seen[0].headers['X-Telegram-User-Id']).toBe('123456')
    expect(seen[0].headers.apikey).toBe('sb_publishable_test')
  })
  it('a call is relayed as it is and answered as ONE compact text (no indentation, no second copy)', async () => {
    const seen: Parameters<typeof fakeFetch>[0] = []
    const client = new HermesAgentClient(config, fakeFetch(seen))
    const answer = await client.call('search_staff', { query: 'ครู' })
    expect(seen[0].body).toEqual({ action: 'call', tool: 'search_staff', args: { query: 'ครู' } })
    expect(answer).toEqual({ ok: true, text: '{"data":{"staff":[{"id":"s1","name":"นายสมมติ ทดสอบ"}]}}' })
  })
  it('a refusal from the server is passed on with its code; a revoked token is said plainly', async () => {
    const client = new HermesAgentClient(config, fakeFetch([]))
    expect(await client.call('reuse_document', {})).toEqual({ ok: false, text: 'tool_disabled: ปิดอยู่' })
    await expect(new HermesAgentClient(config, fakeFetch([], 401)).tools()).rejects.toThrow(/does not accept/)
  })
})

describe('classn-documents: the connection of the existing server, read from CLASSN_ENV_FILE (Production)', () => {
  const file = [
    '# the runtime connection — written by the owner when the bridge was linked',
    'export SUPABASE_URL="https://example.supabase.co"',
    "SUPABASE_ANON_KEY='sb_publishable_test'",
    `CLASSN_AGENT_TOKEN=${TOKEN}   # linked for the owner`,
    'CLASSN_TELEGRAM_USER_ID=123456',
    'UNRELATED=value with = sign',
  ].join('\n')
  const read = (p: string) => {
    if (p !== '/opt/data/classn.env') throw new Error('ENOENT')
    return file
  }
  it('only CLASSN_ENV_FILE is set: every value comes from that file, under the names a hand-installed bridge uses', () => {
    const config = loadDocumentsConfig({ CLASSN_ENV_FILE: '/opt/data/classn.env' }, read)
    expect(config).toEqual({ url: 'https://example.supabase.co', publicKey: 'sb_publishable_test', token: TOKEN, telegramUserId: '123456', groups: ['document'] })
  })
  it('the process environment wins over the file; the group stays "document" unless set for THIS server', () => {
    const config = loadDocumentsConfig({ CLASSN_ENV_FILE: '/opt/data/classn.env', CLASSN_AGENT_TELEGRAM_ID: '777', CLASSN_TOOL_GROUPS: 'document' }, read)
    expect(config.telegramUserId).toBe('777')
    expect(config.groups).toEqual(['document'])
  })
  it('a missing value is reported with the NAMES found in the file — never a value', () => {
    const partial = (p: string) => (p === '/x.env' ? `SUPABASE_URL=https://example.supabase.co\nSUPABASE_ANON_KEY=sb_publishable_test\nCLASSN_AGENT_TOKEN=${TOKEN}\nSOME_OTHER_NAME=424242` : '')
    let message = ''
    try {
      loadDocumentsConfig({ CLASSN_ENV_FILE: '/x.env' }, partial)
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).toContain('missing the Telegram id')
    expect(message).toContain('names in CLASSN_ENV_FILE: CLASSN_AGENT_TOKEN, SOME_OTHER_NAME, SUPABASE_ANON_KEY, SUPABASE_URL')
    expect(message).not.toContain(TOKEN)
    expect(message).not.toContain('424242')
    expect(message).not.toContain('sb_publishable_test')
  })
  it('an unreadable file is said plainly; nothing is guessed', () => {
    expect(() => loadDocumentsConfig({ CLASSN_ENV_FILE: '/nope.env' }, read)).toThrow(/cannot be read/)
  })
  it('parses export, quotes and trailing comments', () => {
    expect(parseEnvFile(file)).toMatchObject({ SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'sb_publishable_test', CLASSN_AGENT_TOKEN: TOKEN, UNRELATED: 'value with = sign' })
  })
})
