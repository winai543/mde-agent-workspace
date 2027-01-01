import { timingSafeEqual } from 'node:crypto'

const loopback = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function serviceAccess({ host, tokensVar, originsVar, headers }) {
  const configured = process.env[tokensVar]
  const values = configured ? JSON.parse(configured) : {}
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    throw new Error(`${tokensVar} must be a JSON object mapping account names to tokens.`)
  }
  const tokens = Object.entries(values)
  if (tokens.some(([owner, token]) => !/^[a-zA-Z0-9_-]{1,64}$/.test(owner) || owner === 'local' ||
      typeof token !== 'string' || !/^[a-zA-Z0-9._~-]{32,256}$/.test(token)) ||
      new Set(tokens.map(([, token]) => token)).size !== tokens.length || (configured && !tokens.length)) {
    throw new Error(`${tokensVar} must contain distinct tokens of at least 32 characters for named accounts.`)
  }
  if (!tokens.length && !loopback.has(host)) throw new Error(`Configure ${tokensVar} before binding outside loopback.`)
  const credentials = tokens.map(([owner, token]) => [owner, Buffer.from(token)])
  const origins = new Set((process.env[originsVar] || '').split(',').map(origin => origin.trim()).filter(Boolean))

  return function authorize(req, res) {
    const respond = (status, error) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error }))
    }
    const origin = req.headers.origin
    res.setHeader('Vary', 'Origin')
    if (origin) {
      let allowed = origins.has(origin)
      try {
        const url = new URL(origin)
        allowed ||= ['https:', 'http:'].includes(url.protocol) && loopback.has(url.hostname)
      } catch {}
      if (!allowed) {
        respond(403, 'Origin is not allowed.')
        return
      }
      res.setHeader('Access-Control-Allow-Origin', origin)
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers)
      res.end()
      return
    }
    if (!credentials.length) {
      // Protect local-only use from requests with a non-loopback Host.
      let hostname
      try { hostname = new URL('http://' + req.headers.host).hostname } catch {}
      if (!loopback.has(hostname)) {
        respond(403, 'Loopback host required.')
        return
      }
      return 'local'
    }
    const supplied = Buffer.from(/^Bearer ([a-zA-Z0-9._~-]{32,256})$/i.exec(req.headers.authorization || '')?.[1] ?? '')
    const principal = credentials.find(([, token]) => token.length === supplied.length && timingSafeEqual(token, supplied))
    if (principal) return principal[0]
    res.setHeader('WWW-Authenticate', 'Bearer')
    respond(401, 'A valid service token is required.')
  }
}
