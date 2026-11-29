// deno-lint-ignore-file no-explicit-any
/**
 * An agent session: the identity a tool call runs under when the caller is
 * an AGENT (Phase 6B.1, ADR-0030 §3).
 *
 * The agent has no session of the teacher — it holds a connection token or
 * a job token, and neither is accepted by the database API. To read class
 * data the way the teacher could, and no more, the gateway opens a real,
 * short-lived session OF THAT TEACHER and marks it as an agent's:
 *
 *   • Row Level Security evaluates it as the teacher — the service role is
 *     never used to read or write class data;
 *   • the database knows it is an agent session and refuses it every write
 *     on the score, assignment, attendance and student tables, and refuses
 *     it as an approver (migration 0038);
 *   • it is created and used inside the Edge Function and is never sent to
 *     the agent, the worker, the runtime or the model.
 *
 * TWO WAYS TO OPEN ONE, because a project may sign its tokens either way and
 * nothing here may assume which:
 *
 *   auth_admin  (default) — the Auth server issues the session itself: an
 *       admin-generated one-time link is verified at once. Works whatever
 *       key the project signs with. The session id is recorded in
 *       hermes_agent_sessions BEFORE the session is used.
 *   hs256  — only where the owner has confirmed the project still accepts a
 *       shared-secret signature and set HERMES_JWT_SECRET: the gateway signs
 *       a one-minute token carrying hermes_actor = 'agent'.
 *
 * Either way the session is PROVED before use: the database must answer
 * 'agent' to hermes_actor() through it. If it does not — wrong signing mode,
 * registry missing, anything — no tool runs (agent_session_unavailable).
 */
import { mintAgentJwt } from './agent-jwt.ts'
import { readJwtClaims } from './policy.ts'

export type AgentSessionMode = 'auth_admin' | 'hs256'

export class AgentSessionError extends Error {}

export interface AgentSessionDeps {
  mode: AgentSessionMode
  /** service-role client: Auth admin API and the registry function only */
  admin: any
  /** a fresh client with the project's public key and no session */
  anonClient: () => any
  /** a client that sends this access token as its Authorization */
  clientFor: (accessToken: string) => any
  register: (input: { sessionId: string; userId: string; expiresAt: string; jobId: string | null; connectionId: string | null }) => Promise<unknown>
  hs256Secret?: string
  now: () => number
}

export interface AgentSession {
  client: any
  close: () => Promise<void>
}

export async function openAgentSession(deps: AgentSessionDeps, who: { userId: string; jobId: string | null; connectionId: string | null }): Promise<AgentSession> {
  let accessToken: string
  let close: () => Promise<void> = () => Promise.resolve()

  if (deps.mode === 'hs256') {
    if (!deps.hs256Secret || deps.hs256Secret.length < 32) throw new AgentSessionError('shared-secret mode without a secret')
    if (!who.jobId && !who.connectionId) throw new AgentSessionError('an agent session needs a job or a connection')
    accessToken = await mintAgentJwt({ secret: deps.hs256Secret, userId: who.userId, jobId: who.jobId ?? who.connectionId ?? '', now: Math.floor(deps.now() / 1000), ttlSeconds: 60 })
  } else {
    const found = await deps.admin.auth.admin.getUserById(who.userId)
    const email = found?.data?.user?.email
    if (found?.error || typeof email !== 'string' || email === '') throw new AgentSessionError('the user of this credential has no sign-in')
    const link = await deps.admin.auth.admin.generateLink({ type: 'magiclink', email })
    const hashed = link?.data?.properties?.hashed_token
    if (link?.error || typeof hashed !== 'string') throw new AgentSessionError('the Auth server did not issue a session link')
    const verified = await deps.anonClient().auth.verifyOtp({ token_hash: hashed, type: 'magiclink' })
    const token = verified?.data?.session?.access_token
    if (verified?.error || typeof token !== 'string') throw new AgentSessionError('the Auth server did not open the session')
    const claims = readJwtClaims(token)
    if (claims.sub !== who.userId || typeof claims.session_id !== 'string' || typeof claims.exp !== 'number') throw new AgentSessionError('the session is not the expected one')
    // recorded as an agent's BEFORE its first use
    await deps.register({ sessionId: claims.session_id, userId: who.userId, expiresAt: new Date(claims.exp * 1000).toISOString(), jobId: who.jobId, connectionId: who.connectionId })
    accessToken = token
    // ends the session at the Auth server; the registry keeps calling it an agent's until the token itself expires
    close = async () => {
      await deps.admin.auth.admin.signOut(token, 'local').catch(() => undefined)
    }
  }

  const client = deps.clientFor(accessToken)
  // proof, through the database API itself, that this session is seen as an agent's
  const proof = await client.rpc('hermes_actor')
  if (proof?.error || proof?.data !== 'agent') {
    await close()
    throw new AgentSessionError('the database does not see this session as an agent session')
  }
  return { client, close }
}
