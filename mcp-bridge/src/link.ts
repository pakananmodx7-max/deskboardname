import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { AgentEdgeFunctionClient } from './agent-client.js'
import { ConfigError } from './config.js'

/**
 * `link` — gives this bridge its own agent credential, once.
 *
 *   1. The teacher makes a one-time link code in Class N for their Telegram
 *      account (valid 10 minutes).
 *   2. This command makes a random 256-bit token ON THIS MACHINE and trades
 *      the code for a connection: the server stores only the token's SHA-256.
 *   3. The token is written to a file only this user can read. Nothing else
 *      is stored and no teacher password is involved.
 *
 * WARNING built into the flow: the server keeps ONE active connection per
 * Telegram account. Linking replaces (revokes) the current one — for
 * example the bridge-0.2.0 connection that exists today. So this command
 * refuses to run without --replace-existing-connection.
 */
export interface LinkInput {
  supabaseUrl: string
  publicKey: string
  code: string
  telegramUserId: string
  tokenFile: string
  replaceExisting: boolean
  fetchImpl?: typeof fetch
}

export async function link(input: LinkInput): Promise<{ tokenFile: string; hint: string }> {
  const code = input.code.trim().toUpperCase()
  if (!/^CN-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(code)) throw new ConfigError('The link code looks like CN-XXXXX-XXXXX.')
  if (!/^[1-9][0-9]{0,12}$/.test(input.telegramUserId)) throw new ConfigError('CLASSN_AGENT_TELEGRAM_ID must be the numeric Telegram user id.')
  if (!input.replaceExisting) {
    throw new ConfigError(
      'Linking replaces the connection that this Telegram account has now (one active connection per account). ' +
        'If another bridge uses it (bridge-0.2.0), it will stop working. Run again with --replace-existing-connection to proceed.',
    )
  }
  if (existsSync(input.tokenFile)) throw new ConfigError(`${input.tokenFile} already exists. Move it away first if you really want a new connection.`)

  const token = randomBytes(32).toString('hex')
  const client = new AgentEdgeFunctionClient({ token, telegramUserId: input.telegramUserId }, input.supabaseUrl, input.publicKey, input.fetchImpl)
  const result = await client.link(code)
  if (!result.ok) {
    // one answer for every failure on the server side: wrong, used, expired code or another Telegram account
    throw new ConfigError(`The link code was not accepted (${result.code ?? 'unknown'}). Make a new code in Class N and try again within 10 minutes.`)
  }
  mkdirSync(dirname(input.tokenFile), { recursive: true, mode: 0o700 })
  writeFileSync(input.tokenFile, token, { mode: 0o600 })
  return { tokenFile: input.tokenFile, hint: token.slice(-4) }
}
