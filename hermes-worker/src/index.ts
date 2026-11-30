#!/usr/bin/env node
/**
 * class-n-hermes-worker — command line.
 *
 *   init    make this machine's worker token, print its SHA-256 and the one
 *           SQL statement the owner runs to register it. The token itself
 *           is written to the state directory and never printed.
 *   probe   report what is reachable: the gateway, and the runtime through
 *           the configured adapter. Calls no model.
 *   run     the worker loop.
 *
 * Runs on Windows and Linux (x64/arm64) alike: plain Node, no native
 * module, no install step beyond copying dist/.
 */
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { arch, platform } from 'node:os'
import { join } from 'node:path'

import { ApiServerAdapter } from './adapters/api-server.js'
import { CliAdapter } from './adapters/cli.js'
import { MockAdapter, toolProbeScript } from './adapters/mock.js'
import type { RuntimeAdapter } from './adapters/types.js'
import { ConfigError, defaultStateDir, describeConfig, loadConfig, type WorkerConfig } from './config.js'
import { GatewayClient } from './gateway-client.js'
import { fileHandoff } from './handoff.js'
import { Worker } from './worker.js'

export const WORKER_VERSION = '0.1.0'

const print = (line: string) => process.stdout.write(`${line}\n`)
const log = (line: string) => process.stderr.write(`[hermes-worker] ${new Date().toISOString()} ${line}\n`)

function makeAdapter(config: WorkerConfig, handoffPath: string): RuntimeAdapter {
  if (config.adapter === 'api') return new ApiServerAdapter(config.api)
  if (config.adapter === 'cli') return new CliAdapter(config.cli, process.env, handoffPath)
  // tests only (HERMES_ALLOW_MOCK=1): optionally exercise one tool call through the gateway
  const tool = process.env.HERMES_MOCK_TOOL?.trim()
  return new MockAdapter(tool ? toolProbeScript(tool) : undefined)
}

function init(): void {
  const stateDir = defaultStateDir(process.env)
  const file = join(stateDir, 'worker-token')
  if (existsSync(file)) {
    print(`A worker token already exists at ${file}. Delete it first if you really want a new one (the old registration must then be revoked).`)
    process.exitCode = 1
    return
  }
  mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  const token = randomBytes(32).toString('hex')
  writeFileSync(file, token, { mode: 0o600 })
  const hash = createHash('sha256').update(token).digest('hex')
  print(`Worker token written to ${file} (keep this file on this machine only).`)
  print('')
  print('Register this worker — the owner runs this ONE statement in the Supabase SQL Editor:')
  print('')
  print(`  select public.hermes_register_worker('${platform()}-${arch()}', '${hash}');`)
  print('')
  print('Only the hash above leaves this machine. It cannot be turned back into the token.')
}

async function probe(): Promise<void> {
  const config = loadConfig(process.env)
  const handoff = fileHandoff(config.stateDir)
  const adapter = makeAdapter(config, handoff.path)
  const gateway = new GatewayClient(config)
  const report: Record<string, unknown> = { worker: WORKER_VERSION, node: process.version, platform: `${platform()}-${arch()}`, config: describeConfig(config) }
  try {
    const beat = await gateway.heartbeat({ platform: `${platform()}-${arch()}`, version: WORKER_VERSION, adapter: adapter.name })
    report.gateway = beat.ok ? { reachable: true, registered: true, jobsEnabled: beat.enabled === true } : { reachable: true, registered: false, code: beat.code }
  } catch (err) {
    report.gateway = { reachable: false, detail: err instanceof Error ? err.message : String(err) }
  }
  report.runtime = await adapter.probe()
  print(JSON.stringify(report, null, 2))
}

async function run(): Promise<void> {
  const config = loadConfig(process.env)
  const handoff = fileHandoff(config.stateDir)
  handoff.clear() // nothing of an earlier run stays on disk
  const adapter = makeAdapter(config, handoff.path)
  const worker = new Worker({
    gateway: new GatewayClient(config),
    adapter,
    handoff,
    gatewayInfo: { url: config.gatewayUrl, publicKey: config.publicKey },
    historyMode: config.historyMode,
    info: { platform: `${platform()}-${arch()}`, version: WORKER_VERSION },
    log,
  })
  const stop = new AbortController()
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stop.abort())
  log(`started — ${JSON.stringify(describeConfig(config))}`)
  const result = await worker.runForever(stop.signal, (ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  handoff.clear()
  if (result === 'unauthorized') {
    log('the gateway does not know this worker (not registered, or revoked). Stopping.')
    process.exitCode = 2
  }
}

const command = process.argv[2] ?? ''
const main = command === 'init' ? Promise.resolve(init()) : command === 'probe' ? probe() : command === 'run' ? run() : Promise.resolve(print('usage: class-n-hermes-worker <init|probe|run>'))
main.catch((err) => {
  log(err instanceof ConfigError ? `configuration: ${err.message}` : `fatal: ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
})
