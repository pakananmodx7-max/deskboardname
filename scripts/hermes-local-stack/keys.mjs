// Makes the keys of ONE run of the local stack (random every time; nothing here is a real key).
//   node keys.mjs <hs256|es256> <stateDir> <apiUrl>
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'

const [mode, stateDir, apiUrl] = process.argv.slice(2)
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')
const secret = randomBytes(48).toString('base64url')
const hs256 = (claims) => {
  const head = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}`
  return `${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`
}
const exp = Math.floor(Date.now() / 1000) + 86_400
// the two API keys are HS256 JWTs in both modes, as the legacy anon / service keys of a project are
const lines = {
  STACK_MODE: mode,
  STACK_API_URL: apiUrl,
  STACK_DB_PASSWORD: randomBytes(18).toString('hex'),
  STACK_JWT_SECRET: secret,
  STACK_ANON_KEY: hs256({ role: 'anon', iss: 'local', exp }),
  STACK_SERVICE_KEY: hs256({ role: 'service_role', iss: 'local', exp }),
}
const oct = { kty: 'oct', k: Buffer.from(secret).toString('base64url'), alg: 'HS256', kid: 'local-hs', key_ops: ['verify'] }
if (mode === 'es256') {
  // user sessions are signed with an EC key; the shared secret only VERIFIES the two API keys
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const priv = { ...privateKey.export({ format: 'jwk' }), alg: 'ES256', kid: 'local-ec', use: 'sig', key_ops: ['sign', 'verify'] }
  const pub = { ...publicKey.export({ format: 'jwk' }), alg: 'ES256', kid: 'local-ec', use: 'sig', key_ops: ['verify'] }
  lines.STACK_GOTRUE_JWT_KEYS = JSON.stringify([priv, oct])
  lines.STACK_PGRST_JWT = JSON.stringify({ keys: [pub, oct] })
} else {
  lines.STACK_GOTRUE_JWT_KEYS = ''
  lines.STACK_PGRST_JWT = secret
}
writeFileSync(
  `${stateDir}/stack.env`,
  Object.entries(lines)
    .map(([k, v]) => `${k}='${v}'`)
    .join('\n') + '\n',
  { mode: 0o600 },
)
console.log(`== keys for this run written to ${stateDir}/stack.env (${mode})`)
