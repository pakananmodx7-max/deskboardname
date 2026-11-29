// deno-lint-ignore-file no-explicit-any
// Deno-side wiring shared by teacher-agent-tools and hermes-gateway: builds
// the clients the Deno-free core (_shared/hermes/) asks for.
import { createClient } from 'npm:@supabase/supabase-js@2'

import type { AgentSessionDeps, AgentSessionMode } from './hermes/agent-session.ts'
import { registerAgentSession } from './hermes/store.ts'

/**
 * How agent sessions are opened in this project. Default: the Auth server
 * issues them (works with any signing key). 'hs256' only when the owner set
 * it explicitly AND gave the shared secret — never assumed.
 */
export function agentSessionDeps(admin: any): AgentSessionDeps {
  const url = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!url || !anonKey) throw new Error('Missing SUPABASE_URL or SUPABASE_ANON_KEY in the function runtime')
  const secret = Deno.env.get('HERMES_JWT_SECRET') ?? ''
  const mode: AgentSessionMode = Deno.env.get('HERMES_AGENT_SESSION_MODE') === 'hs256' && secret.length >= 32 ? 'hs256' : 'auth_admin'
  return {
    mode,
    admin,
    anonClient: () => createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } }),
    clientFor: (accessToken: string) =>
      createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${accessToken}` } } }),
    register: (input) => registerAgentSession(admin, input),
    hs256Secret: secret,
    now: () => Date.now(),
  }
}
