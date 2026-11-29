// One URL for the local stack, as a Supabase project has: /auth/v1, /rest/v1, /functions/v1/<name>.
import { createServer, request } from 'node:http'

const env = process.env
const routes = [
  ['/auth/v1', Number(env.PORT_AUTH), ''],
  ['/rest/v1', Number(env.PORT_REST), ''],
  ['/functions/v1/teacher-agent-tools', Number(env.PORT_TOOLS), '/'],
  ['/functions/v1/hermes-gateway', Number(env.PORT_GATEWAY), '/'],
  ['/functions/v1/hermes-agent', Number(env.PORT_AGENT), '/'],
]
createServer((req, res) => {
  const route = routes.find(([prefix]) => req.url.startsWith(prefix))
  if (!route) return res.writeHead(404).end('no route')
  const [prefix, port, fixed] = route
  const path = fixed || req.url.slice(prefix.length) || '/'
  const upstream = request({ host: '127.0.0.1', port, path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${port}` } }, (up) => {
    res.writeHead(up.statusCode ?? 502, up.headers)
    up.pipe(res)
  })
  upstream.on('error', () => res.writeHead(502).end('upstream down'))
  req.pipe(upstream)
}).listen(Number(env.PORT_API), '127.0.0.1')
