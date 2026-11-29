#!/usr/bin/env node
/**
 * Builds ONE self-contained archive of this bridge for a Linux host
 * (the Hermes container on the VPS): dist/ + package.json + production
 * dependencies (all pure JavaScript — no native module, nothing to compile).
 * The archive holds no token, key or configuration: those are set in
 * Hermes' config.yaml on the VPS.
 *
 *   npm run package            → ./classn-bridge-<version>.tgz
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = new URL('..', import.meta.url).pathname
const version = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')).version
const stage = join(mkdtempSync(join(tmpdir(), 'classn-bridge-pkg-')), 'classn-bridge')
execFileSync('npm', ['run', 'build'], { cwd: here, stdio: 'inherit' })
cpSync(join(here, 'dist'), join(stage, 'dist'), { recursive: true })
for (const f of ['package.json', 'package-lock.json', 'README.md']) cpSync(join(here, f), join(stage, f))
execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: stage, stdio: 'inherit' })
const out = join(here, `classn-bridge-${version}.tgz`)
execFileSync('tar', ['-czf', out, '-C', join(stage, '..'), 'classn-bridge'])
console.error(`wrote ${out}`)
