// Request guards for the games framework's raw server routes (/games-attach,
// /games-logout, /games-refit). Server functions get TanStack Start's own
// handling; these hand-written POST handlers do not, so the checks live here.

import { createHash, timingSafeEqual } from 'node:crypto'

const DEFAULT_CANONICAL_HOST = 'skinbattle.lol'

function firstValue(header: string | null): string {
  return (header ?? '').split(',')[0]!.trim()
}

function originOf(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.origin
  } catch {
    return null
  }
}

// Every origin this server answers as: the URL the request reached, the host
// a reverse proxy forwarded, the canonical public host, and any extra origins
// listed in PUBLIC_ORIGIN (comma-separated, e.g. a preview host).
export function allowedOrigins(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Set<string> {
  const origins = new Set<string>()
  const self = originOf(request.url)
  if (self) origins.add(self)

  const forwardedHost = firstValue(request.headers.get('x-forwarded-host'))
  const host = forwardedHost || firstValue(request.headers.get('host'))
  if (host) {
    const proto =
      firstValue(request.headers.get('x-forwarded-proto')) ||
      (self ? new URL(self).protocol.replace(':', '') : 'https')
    const forwarded = originOf(`${proto}://${host}`)
    if (forwarded) origins.add(forwarded)
  }

  const canonical = env.CANONICAL_HOST || DEFAULT_CANONICAL_HOST
  origins.add(`https://${canonical}`)
  for (const raw of (env.PUBLIC_ORIGIN ?? '').split(',')) {
    const o = raw.trim() && originOf(raw.trim())
    if (o) origins.add(o)
  }
  return origins
}

// CSRF guard for state-changing POSTs. A browser marks every fetch with
// Sec-Fetch-Site and every cross-origin (and same-origin) POST with Origin;
// neither can be set by page script. Rules:
//   - Sec-Fetch-Site present and not `same-origin` → reject.
//   - Origin present → it must be one of allowedOrigins().
//   - Neither header → reject (no browser we support omits both on a POST).
export function sameOriginViolation(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Response | null {
  const site = request.headers.get('sec-fetch-site')
  const origin = request.headers.get('origin')
  const forbidden = () =>
    Response.json({ error: 'Cross-site request refused.' }, { status: 403 })

  if (site !== null && site !== 'same-origin') return forbidden()
  if (origin !== null) {
    const normalised = originOf(origin)
    if (!normalised || !allowedOrigins(request, env).has(normalised)) return forbidden()
    return null
  }
  if (site === 'same-origin') return null
  return forbidden()
}

// `application/json`, optionally with parameters (`; charset=utf-8`).
// Compares the media type alone, case-insensitively.
export function isJsonContentType(request: Request): boolean {
  const raw = request.headers.get('content-type')
  if (!raw) return false
  return raw.split(';', 1)[0]!.trim().toLowerCase() === 'application/json'
}

// Constant-time secret comparison. timingSafeEqual throws on unequal lengths,
// so both sides are hashed to a fixed 32 bytes first - the comparison never
// leaks the secret's length and never throws.
export function secretsMatch(provided: string, expected: string): boolean {
  const a = createHash('sha256').update(provided, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  const lengthsEqual =
    Buffer.byteLength(provided, 'utf8') === Buffer.byteLength(expected, 'utf8')
  return timingSafeEqual(a, b) && lengthsEqual
}

// The admin secret, from headers only - never a query param, which would land
// in proxy logs, browser history and Referer headers.
export function adminSecretFromRequest(request: Request): string | null {
  const auth = request.headers.get('authorization')
  if (auth) {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim())
    if (match) return match[1]!.trim()
  }
  const header = request.headers.get('x-admin-secret')
  return header ? header.trim() : null
}

// 503 when no secret is configured (fail closed), 401 when it doesn't match.
export function adminAuthFailure(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): Response | null {
  const secret = env.GAMES_ADMIN_SECRET
  if (!secret) {
    return Response.json({ error: 'Admin endpoint disabled.' }, { status: 503 })
  }
  const provided = adminSecretFromRequest(request)
  if (!provided || !secretsMatch(provided, secret)) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 })
  }
  return null
}
