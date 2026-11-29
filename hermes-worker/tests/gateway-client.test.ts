import { describe, expect, it, vi } from 'vitest'

import { GatewayClient, GatewayError } from '../src/gateway-client.js'

const TOKEN = 'b'.repeat(64)
const config = { gatewayUrl: 'https://project.example.co/functions/v1/hermes-gateway', publicKey: null, workerToken: TOKEN }
const answer = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

describe('gateway client', () => {
  it('POSTs only to the gateway, with the worker token in its own header', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) => answer({ ok: true, enabled: true }))
    const client = new GatewayClient(config, fetchImpl as unknown as typeof fetch)
    await client.heartbeat({ platform: 'win32-x64', version: '0.1.0', adapter: 'api' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(config.gatewayUrl)
    expect(init?.method).toBe('POST')
    const headers = init?.headers as Record<string, string>
    expect(headers['x-hermes-worker-token']).toBe(TOKEN)
    expect(headers.Authorization).toBeUndefined()
    expect(JSON.parse(init?.body as string)).toEqual({ action: 'worker_heartbeat', platform: 'win32-x64', version: '0.1.0', adapter: 'api' })
    // the token is never in the body or the URL
    expect(init?.body as string).not.toContain(TOKEN)
  })

  it('sends the public key when the platform asks for one — as apikey, never as the worker token', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) => answer({ ok: true, job: null }))
    await new GatewayClient({ ...config, publicKey: 'sb_publishable_example' }, fetchImpl as unknown as typeof fetch).claim()
    const headers = fetchImpl.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers.apikey).toBe('sb_publishable_example')
    expect(headers.Authorization).toBeUndefined()
    await new GatewayClient({ ...config, publicKey: 'aaa.bbb.ccc' }, fetchImpl as unknown as typeof fetch).claim()
    expect((fetchImpl.mock.calls[1][1]?.headers as Record<string, string>).Authorization).toBe('Bearer aaa.bbb.ccc')
    expect(headers['x-hermes-worker-token']).toBe(TOKEN)
  })

  it('a tool call carries the job token and not the worker token', async () => {
    const fetchImpl = vi.fn((_url: string | URL | Request, _init?: RequestInit) => answer({ ok: true, tool: 'list_classrooms', data: [] }))
    await new GatewayClient(config, fetchImpl as unknown as typeof fetch).tool('c'.repeat(64), 'list_classrooms', {})
    const init = fetchImpl.mock.calls[0][1]
    const headers = init?.headers as Record<string, string>
    expect(headers['x-hermes-job-token']).toBe('c'.repeat(64))
    expect(headers['x-hermes-worker-token']).toBeUndefined()
    expect(JSON.parse(init?.body as string)).toEqual({ action: 'tool', tool: 'list_classrooms', args: {} })
  })

  it('turns a refusal into a code and a broken connection into a retryable error', async () => {
    const refused = new GatewayClient(config, (() => answer({ ok: false, error: { code: 'unauthorized', message: 'x' } }, 401)) as unknown as typeof fetch)
    expect(await refused.claim()).toMatchObject({ ok: false, code: 'unauthorized' })

    const down = new GatewayClient(config, (() => Promise.reject(new Error('ECONNRESET'))) as unknown as typeof fetch)
    await expect(down.claim()).rejects.toMatchObject({ code: 'network_error', retryable: true })
    await expect(down.claim()).rejects.toBeInstanceOf(GatewayError)

    const html = new GatewayClient(config, (() => Promise.resolve(new Response('<html>', { status: 502 }))) as unknown as typeof fetch)
    await expect(html.renew('job')).rejects.toMatchObject({ code: 'invalid_response', retryable: true })
  })
})
