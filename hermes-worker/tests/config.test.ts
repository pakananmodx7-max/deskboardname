import { describe, expect, it } from 'vitest'

import { ConfigError, describeConfig, loadConfig, looksLikeServiceRoleKey } from '../src/config.js'

const TOKEN = 'a'.repeat(64)
const base = { HERMES_GATEWAY_URL: 'https://project.example.co/functions/v1/hermes-gateway', HERMES_WORKER_TOKEN: TOKEN, HERMES_ADAPTER: 'api' }
const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.y`

describe('worker configuration', () => {
  it('loads a minimal configuration with the loopback API default', () => {
    const config = loadConfig({ ...base })
    expect(config.gatewayUrl).toBe('https://project.example.co/functions/v1/hermes-gateway')
    expect(config.adapter).toBe('api')
    expect(config.api.baseUrl).toBe('http://127.0.0.1:8642/v1')
    expect(config.api.agentName).toBeNull()
    expect(config.publicKey).toBeNull()
  })

  it('refuses to start when a service-role key or a database credential is in the environment', () => {
    for (const key of ['SUPABASE_SERVICE_ROLE_KEY', 'SERVICE_ROLE_KEY', 'SUPABASE_DB_URL', 'DATABASE_URL', 'POSTGRES_URL', 'PGPASSWORD']) {
      expect(() => loadConfig({ ...base, [key]: 'anything' }), key).toThrow(ConfigError)
    }
  })

  it('refuses a service-role key offered as the public key', () => {
    expect(looksLikeServiceRoleKey(jwt({ role: 'service_role' }))).toBe(true)
    expect(looksLikeServiceRoleKey(jwt({ role: 'anon' }))).toBe(false)
    expect(looksLikeServiceRoleKey('sb_publishable_abc')).toBe(false)
    expect(() => loadConfig({ ...base, HERMES_GATEWAY_PUBLIC_KEY: jwt({ role: 'service_role' }) })).toThrow(/service-role/)
    expect(loadConfig({ ...base, HERMES_GATEWAY_PUBLIC_KEY: jwt({ role: 'anon' }) }).publicKey).not.toBeNull()
  })

  it('requires HTTPS to the gateway; plain HTTP only on loopback', () => {
    expect(() => loadConfig({ ...base, HERMES_GATEWAY_URL: 'http://project.example.co/functions/v1/hermes-gateway' })).toThrow(/https/)
    expect(loadConfig({ ...base, HERMES_GATEWAY_URL: 'http://127.0.0.1:54321/functions/v1/hermes-gateway' }).gatewayUrl).toContain('127.0.0.1')
    expect(() => loadConfig({ ...base, HERMES_GATEWAY_URL: 'not a url' })).toThrow(ConfigError)
    expect(() => loadConfig({ HERMES_WORKER_TOKEN: TOKEN, HERMES_ADAPTER: 'api' })).toThrow(/HERMES_GATEWAY_URL/)
  })

  it('never reaches a runtime over the network', () => {
    expect(() => loadConfig({ ...base, HERMES_API_BASE_URL: 'http://192.168.1.20:8642/v1' })).toThrow(/this machine/)
    expect(() => loadConfig({ ...base, HERMES_API_BASE_URL: 'https://hermes.example.com/v1' })).toThrow(/this machine/)
    expect(loadConfig({ ...base, HERMES_API_BASE_URL: 'http://localhost:9000/v1/' }).api.baseUrl).toBe('http://localhost:9000/v1')
  })

  it('needs a well-formed token, from the environment or the state directory', () => {
    expect(() => loadConfig({ ...base, HERMES_WORKER_TOKEN: 'short' })).toThrow(/64 hex/)
    const fromFile = loadConfig({ HERMES_GATEWAY_URL: base.HERMES_GATEWAY_URL, HERMES_ADAPTER: 'api', HERMES_WORKER_STATE_DIR: '/state' }, (path) => {
      expect(path.replace(/\\/g, '/')).toBe('/state/worker-token')
      return `${TOKEN}\n`
    })
    expect(fromFile.workerToken).toBe(TOKEN)
    expect(() =>
      loadConfig({ HERMES_GATEWAY_URL: base.HERMES_GATEWAY_URL, HERMES_ADAPTER: 'api' }, () => {
        throw new Error('ENOENT')
      }),
    ).toThrow(/init/)
  })

  it('has no default adapter and keeps the mock for tests', () => {
    expect(() => loadConfig({ ...base, HERMES_ADAPTER: undefined })).toThrow(/HERMES_ADAPTER/)
    expect(() => loadConfig({ ...base, HERMES_ADAPTER: 'gemini' })).toThrow(/HERMES_ADAPTER/)
    expect(() => loadConfig({ ...base, HERMES_ADAPTER: 'mock' })).toThrow(/HERMES_ALLOW_MOCK/)
    expect(loadConfig({ ...base, HERMES_ADAPTER: 'mock', HERMES_ALLOW_MOCK: '1' }).adapter).toBe('mock')
  })

  it('takes the command line of the runtime from configuration, never from a guess', () => {
    expect(() => loadConfig({ ...base, HERMES_ADAPTER: 'cli' })).toThrow(/HERMES_CLI_COMMAND/)
    expect(() => loadConfig({ ...base, HERMES_ADAPTER: 'cli', HERMES_CLI_COMMAND: 'runtime', HERMES_CLI_ARGS: 'chat -q' })).toThrow(/JSON array/)
    const config = loadConfig({ ...base, HERMES_ADAPTER: 'cli', HERMES_CLI_COMMAND: 'runtime', HERMES_CLI_ARGS: '["ask","{prompt}"]' })
    expect(config.cli).toEqual({ command: 'runtime', args: ['ask', '{prompt}'], versionArgs: [] })
  })

  it('describes itself without the token or a key', () => {
    const text = JSON.stringify(describeConfig(loadConfig({ ...base, HERMES_GATEWAY_PUBLIC_KEY: 'sb_publishable_abc' })))
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('sb_publishable_abc')
    expect(text).toContain('…aaaa')
  })
})
