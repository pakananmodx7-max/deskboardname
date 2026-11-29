/**
 * Agent-scoped session for ONE tool call of a queued job (Phase 6B).
 *
 * A job has no user session: the teacher's browser is not involved when
 * the worker's runtime calls a tool. The gateway therefore mints a JWT for
 * the job's own user, valid for a minute, carrying hermes_actor = 'agent':
 *
 *   • Row Level Security evaluates it as that user — the service role is
 *     never used to read class data, so a tool can only ever see what the
 *     teacher could see themselves;
 *   • the database refuses every write by such a session on the score,
 *     assignment, attendance and student tables (0038), and refuses it as
 *     an approver;
 *   • it is created and used inside the Edge Function. It is never sent to
 *     the worker, the runtime or the model.
 *
 * HS256 with the project's JWT secret, which the owner sets as the function
 * secret HERMES_JWT_SECRET. Without it the job channel answers
 * agent_session_unavailable — it does not fall back to the service role.
 */

const encoder = new TextEncoder()

function base64url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sign(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data))))
}

export interface AgentJwtInput {
  secret: string
  userId: string
  jobId: string
  /** seconds since the epoch */
  now: number
  ttlSeconds: number
}

export async function mintAgentJwt(input: AgentJwtInput): Promise<string> {
  if (!input.secret || input.secret.length < 32) throw new Error('agent session secret is missing or too short')
  if (!/^[0-9a-f-]{36}$/i.test(input.userId) || !/^[0-9a-f-]{36}$/i.test(input.jobId)) throw new Error('agent session needs a user id and a job id')
  const ttl = Math.max(10, Math.min(300, Math.floor(input.ttlSeconds)))
  const header = base64url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })))
  const payload = base64url(
    encoder.encode(
      JSON.stringify({
        aud: 'authenticated',
        role: 'authenticated',
        sub: input.userId,
        iat: input.now,
        exp: input.now + ttl,
        hermes_actor: 'agent',
        smart_doc_actor: 'agent',
        hermes_job: input.jobId,
      }),
    ),
  )
  return `${header}.${payload}.${await sign(input.secret, `${header}.${payload}`)}`
}

/** For tests: is the signature ours? (PostgREST does the real verification.) */
export async function verifyAgentJwt(token: string, secret: string): Promise<boolean> {
  const [header, payload, signature] = token.split('.')
  if (!header || !payload || !signature) return false
  return (await sign(secret, `${header}.${payload}`)) === signature
}
