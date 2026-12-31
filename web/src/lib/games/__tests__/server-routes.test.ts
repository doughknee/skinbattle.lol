// P1 guards on the hand-written server routes and the PostHog proxy:
//   #16 /ingest/* never forwards cookies/authorization, never returns Set-Cookie
//   #17 POST /games-refit fails closed and takes the secret from headers only
//   #18 /games-attach + /games-logout refuse cross-site (login CSRF) and bad bodies

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adminAuthFailure,
  adminSecretFromRequest,
  allowedOrigins,
  isJsonContentType,
  sameOriginViolation,
  secretsMatch,
} from '~/lib/games/server/requestGuards'

const attach = vi.hoisted(() => ({
  verifyLogtoToken: vi.fn(async () => 'sub-1'),
  verifyLogtoIdToken: vi.fn(async () => 'name'),
  attachSub: vi.fn(() => ({ outcome: 'attached', guestToken: 'g' })),
}))
const guests = vi.hoisted(() => ({ clearGuestCookie: vi.fn() }))
const ratings = vi.hoisted(() => ({
  runRefit: vi.fn(() => ({ skins: 3, events: 9, iterations: 4, tookMs: 1 })),
}))
vi.mock('~/lib/games/server/attach', () => attach)
vi.mock('~/lib/games/server/guests', () => guests)
vi.mock('~/lib/games/server/ratings', () => ratings)
vi.mock('~/lib/games/server/db', () => ({ getDb: () => ({}) }))

const proxy = await vi.importActual<{
  ingestRequestHeaders: (h: Headers) => Headers
  ingestResponseHeaders: (h: Headers) => Headers
  posthogProxy: (request: Request, next: () => unknown) => Promise<Response>
}>('../../../../server.mjs')

type Handler = (ctx: { request: Request }) => Promise<Response>
async function handler(path: string): Promise<Handler> {
  const mod = (await import(/* @vite-ignore */ path)) as {
    Route: { options: { server: { handlers: { POST: Handler } } } }
  }
  return mod.Route.options.server.handlers.POST
}

const ORIGIN = 'https://skinbattle.lol'
function post(path: string, headers: Record<string, string>, body?: string): Request {
  return new Request(ORIGIN + path, { method: 'POST', headers, body })
}
const sameSite = { origin: ORIGIN, 'sec-fetch-site': 'same-origin' }
const json = { 'content-type': 'application/json' }

beforeEach(() => {
  vi.clearAllMocks()
})

describe('#16 PostHog /ingest proxy', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('forwards only allowlisted request headers', () => {
    const out = proxy.ingestRequestHeaders(
      new Headers({
        cookie: 'logto=secret; sb_guest=abc',
        authorization: 'Bearer token',
        host: 'skinbattle.lol',
        'x-custom': '1',
        'content-type': 'application/json',
        'user-agent': 'UA',
        'x-forwarded-for': '1.2.3.4',
      }),
    )
    expect(out.get('cookie')).toBeNull()
    expect(out.get('authorization')).toBeNull()
    expect(out.get('host')).toBeNull()
    expect(out.get('x-custom')).toBeNull()
    expect(out.get('content-type')).toBe('application/json')
    expect(out.get('user-agent')).toBe('UA')
    expect(out.get('x-forwarded-for')).toBe('1.2.3.4')
  })

  it('strips Set-Cookie and stale encoding headers from the upstream response', () => {
    const upstream = new Headers({
      'content-type': 'application/json',
      'content-encoding': 'gzip',
      'content-length': '10',
    })
    upstream.append('set-cookie', 'ph=1; Path=/')
    const out = proxy.ingestResponseHeaders(upstream)
    expect(out.get('set-cookie')).toBeNull()
    expect(out.get('content-encoding')).toBeNull()
    expect(out.get('content-length')).toBeNull()
    expect(out.get('content-type')).toBe('application/json')
  })

  it('applies both end to end', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => {
      const headers = new Headers({ 'content-type': 'text/plain' })
      headers.append('set-cookie', 'ph=1')
      return new Response('ok', { headers })
    })
    vi.stubGlobal('fetch', fetchMock)
    const res = await proxy.posthogProxy(
      new Request(`${ORIGIN}/ingest/e/?v=1`, {
        headers: { cookie: 'logto=secret', authorization: 'Bearer t', accept: '*/*' },
      }),
      () => null,
    )
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe('https://us.i.posthog.com/e/?v=1')
    const sent = init.headers as Headers
    expect(sent.get('cookie')).toBeNull()
    expect(sent.get('authorization')).toBeNull()
    expect(sent.get('accept')).toBe('*/*')
    expect(res.headers.get('set-cookie')).toBeNull()
  })
})

describe('#17 POST /games-refit', () => {
  it('compares secrets in constant time without throwing on length mismatch', () => {
    expect(secretsMatch('s3cret', 's3cret')).toBe(true)
    expect(secretsMatch('s3cret', 's3cre')).toBe(false)
    expect(secretsMatch('', 's3cret')).toBe(false)
    expect(secretsMatch('ä', 'aa')).toBe(false)
  })

  it('reads the secret from Authorization or X-Admin-Secret only', () => {
    const r = (h: Record<string, string>, q = '') => new Request(`${ORIGIN}/games-refit${q}`, { headers: h })
    expect(adminSecretFromRequest(r({ authorization: 'Bearer abc' }))).toBe('abc')
    expect(adminSecretFromRequest(r({ 'x-admin-secret': 'xyz' }))).toBe('xyz')
    expect(adminSecretFromRequest(r({}, '?refit=abc&secret=abc'))).toBeNull()
  })

  it('fails closed with 503 when GAMES_ADMIN_SECRET is unset or empty', () => {
    const req = post('/games-refit', { authorization: 'Bearer anything' })
    expect(adminAuthFailure(req, {})?.status).toBe(503)
    expect(adminAuthFailure(req, { GAMES_ADMIN_SECRET: '' })?.status).toBe(503)
  })

  it('returns 401 on a missing or wrong secret and runs the refit on a match', async () => {
    vi.stubEnv('GAMES_ADMIN_SECRET', 'top-secret')
    try {
      const POST = await handler('~/routes/games-refit')
      expect((await POST({ request: post('/games-refit', {}) })).status).toBe(401)
      expect(
        (await POST({ request: post('/games-refit?secret=top-secret', {}) })).status,
      ).toBe(401)
      expect(
        (await POST({ request: post('/games-refit', { authorization: 'Bearer nope' }) })).status,
      ).toBe(401)
      expect(ratings.runRefit).not.toHaveBeenCalled()

      const ok = await POST({
        request: post('/games-refit', { 'x-admin-secret': 'top-secret' }),
      })
      expect(ok.status).toBe(200)
      expect(await ok.json()).toEqual({
        ok: true,
        refit: { skins: 3, events: 9, iterations: 4, tookMs: 1 },
      })
      expect(ratings.runRefit).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('503s through the route when no secret is configured', async () => {
    vi.stubEnv('GAMES_ADMIN_SECRET', '')
    try {
      const POST = await handler('~/routes/games-refit')
      const res = await POST({ request: post('/games-refit', { authorization: 'Bearer x' }) })
      expect(res.status).toBe(503)
      expect(ratings.runRefit).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('#18 same-origin + JSON guards', () => {
  it('accepts same-origin browser requests', () => {
    expect(sameOriginViolation(post('/x', sameSite), {})).toBeNull()
    expect(sameOriginViolation(post('/x', { origin: ORIGIN }), {})).toBeNull()
    expect(sameOriginViolation(post('/x', { 'sec-fetch-site': 'same-origin' }), {})).toBeNull()
  })

  it('refuses cross-site, same-site, null-origin and header-less requests', () => {
    const status = (h: Record<string, string>) => sameOriginViolation(post('/x', h), {})?.status
    expect(status({ origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).toBe(403)
    expect(status({ origin: 'https://evil.example' })).toBe(403)
    expect(status({ origin: ORIGIN, 'sec-fetch-site': 'same-site' })).toBe(403)
    expect(status({ 'sec-fetch-site': 'none' })).toBe(403)
    expect(status({ origin: 'null' })).toBe(403)
    expect(status({})).toBe(403)
  })

  it('honours the proxy-forwarded host and PUBLIC_ORIGIN', () => {
    const internal = new Request('http://web:3000/games-attach', {
      method: 'POST',
      headers: { 'x-forwarded-host': 'preview.example', 'x-forwarded-proto': 'https' },
    })
    const origins = allowedOrigins(internal, { PUBLIC_ORIGIN: 'https://extra.example' })
    expect(origins.has('http://web:3000')).toBe(true)
    expect(origins.has('https://preview.example')).toBe(true)
    expect(origins.has(ORIGIN)).toBe(true)
    expect(origins.has('https://extra.example')).toBe(true)
  })

  it('checks the media type only', () => {
    const r = (ct?: string) => post('/x', ct ? { 'content-type': ct } : {})
    expect(isJsonContentType(r('application/json'))).toBe(true)
    expect(isJsonContentType(r('Application/JSON; charset=utf-8'))).toBe(true)
    expect(isJsonContentType(r('text/plain'))).toBe(false)
    expect(isJsonContentType(r('application/x-www-form-urlencoded'))).toBe(false)
    expect(isJsonContentType(r())).toBe(false)
  })
})

describe('#18 /games-attach', () => {
  const body = JSON.stringify({ accessToken: 'at', restoreToken: null })

  it('refuses a cross-site POST before touching the token', async () => {
    const POST = await handler('~/routes/games-attach')
    const res = await POST({
      request: post('/games-attach', { ...json, origin: 'https://evil.example' }, body),
    })
    expect(res.status).toBe(403)
    expect(attach.verifyLogtoToken).not.toHaveBeenCalled()
  })

  it('refuses a non-JSON content type (form CSRF)', async () => {
    const POST = await handler('~/routes/games-attach')
    const res = await POST({
      request: post('/games-attach', { ...sameSite, 'content-type': 'text/plain' }, body),
    })
    expect(res.status).toBe(415)
    expect(attach.attachSub).not.toHaveBeenCalled()
  })

  it.each(['null', '[]', '"x"', '42'])('answers 400 (not 500) for a JSON %s body', async (raw) => {
    const POST = await handler('~/routes/games-attach')
    const res = await POST({ request: post('/games-attach', { ...sameSite, ...json }, raw) })
    expect(res.status).toBe(400)
  })

  it('attaches on a valid same-origin JSON request', async () => {
    const POST = await handler('~/routes/games-attach')
    const res = await POST({ request: post('/games-attach', { ...sameSite, ...json }, body) })
    expect(res.status).toBe(200)
    expect(attach.attachSub).toHaveBeenCalledWith('sub-1', null, null)
  })
})

describe('#18 /games-logout', () => {
  it('refuses cross-site and clears the cookie same-origin', async () => {
    const POST = await handler('~/routes/games-logout')
    const evil = await POST({
      request: post('/games-logout', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }),
    })
    expect(evil.status).toBe(403)
    expect(guests.clearGuestCookie).not.toHaveBeenCalled()

    const ok = await POST({ request: post('/games-logout', sameSite) })
    expect(ok.status).toBe(200)
    expect(guests.clearGuestCookie).toHaveBeenCalledTimes(1)
  })
})

describe('#17 legacy /games/quick-battle redirect', () => {
  it('forwards only champion/skin, never refit or arbitrary params', async () => {
    const { Route } = await import('~/routes/games/quick-battle')
    const validate = Route.options.validateSearch as (s: Record<string, unknown>) => unknown
    expect(validate({ refit: 'secret', champion: 'Ahri', skin: '103001', x: '<script>' })).toEqual({
      champion: 'ahri',
      skin: 103001,
    })
    expect(validate({ refit: 'secret' })).toEqual({})
  })

  it('redirects with a hand-built href so inherited raw keys never reach Location', async () => {
    const { Route } = await import('~/routes/games/quick-battle')
    const beforeLoad = Route.options.beforeLoad as unknown as (ctx: { search: Record<string, unknown> }) => void
    const thrown = (search: Record<string, unknown>) => {
      try {
        beforeLoad({ search })
      } catch (error) {
        return error as Response & { options: { href?: string; statusCode?: number } }
      }
      throw new Error('beforeLoad did not redirect')
    }

    const leaked = thrown({ champion: 'akali', refit: 'leaked', extra: '1' })
    expect(leaked.options.href).toBe('/battle?champion=akali')
    expect(leaked.options.statusCode).toBe(301)
    expect(leaked.options.href).not.toMatch(/refit|extra/)
    expect(leaked.options).not.toHaveProperty('search')

    expect(thrown({ champion: 'Ahri', skin: 103001, refit: 'x' }).options.href).toBe(
      '/battle?champion=ahri&skin=103001',
    )
    expect(thrown({ refit: 'leaked' }).options.href).toBe('/battle')
  })
})
