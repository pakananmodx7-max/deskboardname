#!/usr/bin/env node
/**
 * Writes public/classplay/config.js (git-ignored) before `dev` and `build`, so the ClassPlay game
 * served at /classplay/ talks to the same Supabase project as the app. Without the two Supabase
 * variables (demo mode, every Vercel Preview) the game still opens: solo play works, rooms do not.
 * Only a publishable/anon key is accepted; a secret or service_role key stops the build.
 */
import { writeFileSync } from 'node:fs'

export function classplayConfig(env) {
  const url = String(env.VITE_SUPABASE_URL ?? '').trim()
  const key = String(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  if (!url || !key) return { home: '/' }
  let role = ''
  try {
    role = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()).role ?? ''
  } catch {
    // not a JWT: a new-style sb_publishable_ key
  }
  if (key.startsWith('sb_secret_') || (role && role !== 'anon')) {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY holds a secret key. Never ship it to the browser.')
  }
  return { url, key, home: '/' }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { loadEnv } = await import('vite')
  const env = { ...loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), 'VITE_'), ...process.env }
  const config = classplayConfig(env)
  writeFileSync(new URL('../public/classplay/config.js', import.meta.url), `window.CLASSPLAY=${JSON.stringify(config)}\n`)
  console.log(`[classplay-config] ${config.url ? 'online rooms' : 'solo only (no Supabase variables)'}`)
}
