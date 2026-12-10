// One URL for the local stack, as a Supabase project has: /auth/v1, /rest/v1, /functions/v1/<name>.
import { createServer, request } from 'node:http'

const env = process.env
const routes = [
  ['/auth/v1', Number(env.PORT_AUTH), ''],
  ['/rest/v1', Number(env.PORT_REST), ''],
  ['/functions/v1/teacher-agent-tools', Number(env.PORT_TOOLS), '/'],
  ['/functions/v1/hermes-gateway', Number(env.PORT_GATEWAY), '/'],
  ['/functions/v1/hermes-agent', Number(env.PORT_AGENT), '/'],
  // optional (STACK_STORAGE=1): the real Supabase Storage API, for upload tests
  ...(env.PORT_STORAGE ? [['/storage/v1', Number(env.PORT_STORAGE), '']] : []),
]
createServer((req, res) => {
  const route = routes.find(([prefix]) => req.url.startsWith(prefix))
  if (!route) return res.writeHead(404).end('no route')
  const [prefix, port, fixed] = route
  // Supabase's own gateway answers CORS for Auth; GoTrue alone does not, so the browser could not
  // call /auth/v1/user from the app here (it can on Supabase). Same answer as Supabase: any origin.
  // Storage likewise: Supabase's gateway answers its CORS (the app uploads covers from the browser).
  const cors = (prefix === '/auth/v1' || prefix === '/storage/v1') && req.headers.origin
    ? { 'access-control-allow-origin': req.headers.origin, 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*', 'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS', vary: 'Origin' }
    : null
  if (cors && req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  const path = fixed || req.url.slice(prefix.length) || '/'
  const upstream = request({ host: '127.0.0.1', port, path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${port}` } }, (up) => {
    res.writeHead(up.statusCode ?? 502, cors ? { ...up.headers, ...cors } : up.headers)
    up.pipe(res)
  })
  upstream.on('error', () => res.writeHead(502).end('upstream down'))
  req.pipe(upstream)
}).listen(Number(env.PORT_API), '127.0.0.1')
