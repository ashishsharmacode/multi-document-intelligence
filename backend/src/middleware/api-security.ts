import type { RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'

export const localOrigins = [5173, 4173].flatMap(port =>
  ['localhost', '127.0.0.1', '[::1]'].map(host => `http://${host}:${port}`),
)

export function restrictOrigins(origins: string[]): RequestHandler {
  const allowedOrigins = new Set(origins)
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', ...origins.map(origin => new URL(origin).hostname)])

  return (req, res, next) => {
    res.vary('Origin')
    res.setHeader('Cache-Control', 'no-store')
    const origin = req.get('Origin')
    if (!allowedHosts.has(req.hostname?.toLowerCase() ?? '') || (origin
      ? !allowedOrigins.has(origin)
      : req.get('Sec-Fetch-Site') === 'cross-site')) {
      res.status(403).json({ error: 'This origin is not allowed to access the API.' })
      return
    }

    if (origin) res.setHeader('Access-Control-Allow-Origin', origin)
    const method = req.get('Access-Control-Request-Method')
    if (req.method === 'OPTIONS' && origin && method) {
      const headers = req.get('Access-Control-Request-Headers')?.toLowerCase().split(',').map(header => header.trim()) ?? []
      if (!['GET', 'POST', 'DELETE'].includes(method) || headers.some(header => header !== 'content-type')) {
        res.status(403).json({ error: 'This CORS request is not allowed.' })
        return
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.sendStatus(204)
      return
    }

    next()
  }
}

export function apiRateLimit(limit: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests. Wait a minute and try again.' },
  })
}

export function logInternalError(error: unknown) {
  // Avoid logging user-authored content or secrets from third-party exceptions.
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    && /^(?:ERR_[A-Z0-9_]+|SQLITE_[A-Z0-9_]+|E[A-Z]+)$/.test(error.code) ? error.code : undefined
  console.error('Workbench operation failed.', code ?? '')
}
