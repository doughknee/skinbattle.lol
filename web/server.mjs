// Production Node server for the TanStack Start SSR build.
//
// This version of @tanstack/react-start (1.168.x, Vite 7) emits a Web-Fetch
// style SSR handler at dist/server/server.js (default export with `.fetch`)
// plus static client assets under dist/client. We use `srvx` (already part of
// the TanStack Start dependency tree) to serve the static assets first and
// fall through to the SSR handler for everything else.
import { serve } from 'srvx'
import { serveStatic } from 'srvx/static'
import { readFile, stat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { bakeImages, imagePath, splashPath, splashUrl } from './scripts/warm-images.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))

const clientDir = join(__dirname, 'dist', 'client')

const port = Number(process.env.PORT) || 3000

const immutable = 'public, max-age=31536000, immutable'
const rootAssets = new Set([
  '/favicon.ico', '/favicon.svg', '/apple-touch-icon.png', '/site.webmanifest', '/og-image.png',
])
const serveClient = serveStatic({ dir: clientDir })

async function staticAssets(request, next) {
  // A static miss must fall through without applying asset headers to SSR.
  const response = await serveClient(request, () => null)
  if (!response) return next()
  if (response.headers.has('Cache-Control')) return response
  const { pathname } = new URL(request.url)
  if (pathname.startsWith('/assets/') || pathname.startsWith('/fonts/')) {
    response.headers.set('Cache-Control', immutable)
  } else if (rootAssets.has(pathname)) {
    response.headers.set('Cache-Control', 'public, max-age=86400')
  }
  return response
}

const DATA_DIR = process.env.GAMES_DATA_DIR || join(__dirname, '.data')
const imgCacheDir = join(DATA_DIR, 'img-cache')
let catalogPaths = null
let refreshCatalogAt = 0

function knownSplashPaths() {
  if (Date.now() < refreshCatalogAt) return catalogPaths
  let db
  try {
    db = new DatabaseSync(join(DATA_DIR, 'games.db'), { readOnly: true })
    const paths = new Set()
    for (const row of db.prepare('SELECT DISTINCT splash_url FROM catalog_skins').all()) {
      const rel = splashPath(row.splash_url)
      if (rel) paths.add(rel)
    }
    catalogPaths = paths
    refreshCatalogAt = Date.now() + 5 * 60_000
  } catch {
    // The first request can precede database creation. Keep the last good
    // allowlist, or redirect until we can validate misses against the catalog.
    refreshCatalogAt = Date.now() + 30_000
  } finally {
    db?.close()
  }
  return catalogPaths
}

/** @type {Map<string, Promise<Buffer | null>>} */
const inFlight = new Map()
let loggedImageFailure = false

// Limit simultaneous downloads and encoder processes on a cold cache.
const waiting = []
let activeEncoders = 0

async function bakeOne(tier, rel) {
  if (activeEncoders >= 8) await new Promise((resume) => waiting.push(resume))
  else activeEncoders++
  try {
    const images = await bakeImages(imgCacheDir, rel, [tier])
    return images?.[0] ?? null
  } finally {
    const resume = waiting.shift()
    if (resume) resume()
    else activeEncoders--
  }
}

function rawSplash(rel) {
  return new Response(null, {
    status: 302,
    headers: { Location: splashUrl(rel), 'Cache-Control': 'no-store' },
  })
}

function webpResponse(body, size, cache) {
  return new Response(body, {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(size),
      'Cache-Control': immutable,
      'X-Img-Cache': cache,
    },
  })
}

async function cachedImage(file, head) {
  try {
    if (head) {
      const info = await stat(file)
      return info.isFile() && info.size ? webpResponse(null, info.size, 'HIT') : null
    }
    const bytes = await readFile(file)
    return bytes.length ? webpResponse(bytes, bytes.length, 'HIT') : null
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function skinImageCache(request, next) {
  // Inspect the original request target before URL parsing can normalize
  // dot segments. The shared imagePath guard also rejects empty segments.
  const target = request.runtime?.node?.req?.url ?? request.url.replace(/^https?:\/\/[^/]+/i, '')
  const path = target.split('?', 1)[0]
  if (!/^\/img(?:\/|$)/i.test(path)) return next()
  const head = request.method === 'HEAD'
  const match = /^\/img\/(160|480|960)\/([a-z0-9/._-]+)\.webp$/i.exec(path)
  if (!match || (!head && request.method !== 'GET')) return new Response(null, { status: 404 })
  const tier = Number(match[1])
  const rel = match[2].toLowerCase()
  const file = imagePath(imgCacheDir, tier, rel)
  if (!file) return new Response(null, { status: 404 })

  try {
    const hit = await cachedImage(file, head)
    if (hit) return hit
    if (head) return new Response(null, { status: 404 })
    const known = knownSplashPaths()
    if (!known) return rawSplash(rel)
    if (!known.has(rel)) return new Response(null, { status: 404 })
    if (inFlight.size >= 24 || waiting.length >= 16) return rawSplash(rel)

    const key = `${tier}/${rel}`
    let pending = inFlight.get(key)
    if (!pending) {
      pending = bakeOne(tier, rel).finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    const bytes = await pending
    if (!bytes) return new Response(null, { status: 404 })
    return webpResponse(bytes, bytes.length, 'MISS')
  } catch (error) {
    if (!loggedImageFailure) {
      console.warn('Image cache unavailable, falling back to CommunityDragon:', error.message)
      loggedImageFailure = true
    }
    return rawSplash(rel)
  }
}

// Same-origin PostHog reverse proxy. The browser sends events to /ingest (see
// ClientProviders api_host) so ad-blockers can't drop a third-party host. In dev
// vite.config.ts proxies these paths; in prod that proxy doesn't run, so we
// mirror it here. /ingest/static + /ingest/array serve the JS bundle from the
// assets host; everything else (capture, flags, surveys) hits the ingest host.
const POSTHOG_INGEST = process.env.POSTHOG_HOST || 'https://us.i.posthog.com'
const POSTHOG_ASSETS = 'https://us-assets.i.posthog.com'

// Only these request headers travel upstream. An allowlist, not a denylist:
// the browser sends this origin's cookies (Logto session, sb_guest) and could
// send an Authorization header on any same-origin request, and none of that
// is PostHog's business.
const INGEST_REQUEST_HEADERS = [
  'content-type',
  'content-encoding',
  'accept',
  'accept-encoding',
  'user-agent',
  'origin',
  'referer',
  'x-forwarded-for',
  'x-real-ip',
]

/** @param {Headers} incoming */
export function ingestRequestHeaders(incoming) {
  const headers = new Headers()
  for (const name of INGEST_REQUEST_HEADERS) {
    const value = incoming.get(name)
    if (value !== null) headers.set(name, value)
  }
  return headers
}

/** @param {Headers} upstream */
export function ingestResponseHeaders(upstream) {
  const headers = new Headers(upstream)
  // undici auto-decompresses the body but leaves content-encoding/length set,
  // which would make the browser try to gunzip already-plain bytes. Strip them.
  headers.delete('content-encoding')
  headers.delete('content-length')
  // A cookie PostHog sets would land on THIS origin, next to the session.
  headers.delete('set-cookie')
  return headers
}

export async function posthogProxy(request, next) {
  const url = new URL(request.url)
  if (url.pathname !== '/ingest' && !url.pathname.startsWith('/ingest/')) {
    return next()
  }
  const useAssets =
    url.pathname.startsWith('/ingest/static') ||
    url.pathname.startsWith('/ingest/array')
  const target = useAssets ? POSTHOG_ASSETS : POSTHOG_INGEST
  const upstream = target + url.pathname.replace(/^\/ingest/, '') + url.search

  // No host: fetch sets Host from the upstream URL (changeOrigin).
  const init = {
    method: request.method,
    headers: ingestRequestHeaders(request.headers),
    redirect: 'manual',
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body
    init.duplex = 'half'
  }

  const res = await fetch(upstream, init)
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers: ingestResponseHeaders(res.headers),
  })
}

// IndexNow key file. IndexNow verifies ownership by fetching
// https://<host>/<key>.txt and checking it contains the key. Serving it from
// the env var rather than committing web/public/<key>.txt means the key is
// never in git and rotating it is a restart - the same runtime-env contract
// Logto and PostHog already use here. Unset → the path 404s like any other.
const INDEXNOW_KEY = process.env.INDEXNOW_KEY || ''

function indexNowKeyFile(request, next) {
  if (!INDEXNOW_KEY) return next()
  if (new URL(request.url).pathname !== `/${INDEXNOW_KEY}.txt`) return next()
  return new Response(INDEXNOW_KEY, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

// One canonical host. Every page already declares https://skinbattle.lol/...
// as its canonical URL, so a www request is answered with a permanent
// redirect to the same path on the apex, query string intact. This only runs
// once the proxy routes the www host here at all - Coolify has to list
// https://www.skinbattle.lol on the web service (which also issues its
// certificate); see DEPLOY.md, "Canonical host".
const CANONICAL_HOST = process.env.CANONICAL_HOST || 'skinbattle.lol'

function canonicalHost(request, next) {
  const url = new URL(request.url)
  const host = (request.headers.get('x-forwarded-host') || url.host)
    .split(',')[0]
    .trim()
  if (host !== `www.${CANONICAL_HOST}`) return next()
  return Response.redirect(
    `https://${CANONICAL_HOST}${url.pathname}${url.search}`,
    301,
  )
}

const publicPages = new Set([
  '/champions', '/skins', '/methodology', '/roadmap', '/releases', '/privacy', '/terms',
])

export function publicSsrCacheControl(pathname, search) {
  if (search !== '') return null
  if (!publicPages.has(pathname) && !/^\/(champions|rankings|skins)\/[a-zA-Z0-9_-]+$/.test(pathname)) {
    return null
  }
  return 'public, max-age=0, s-maxage=30, stale-while-revalidate=300'
}

export async function publicHtmlCache(request, next) {
  // Allowlisted pages render the same HTML regardless of incoming cookies.
  if (
    (request.method !== 'GET' && request.method !== 'HEAD') ||
    request.headers.has('authorization')
  ) return next()
  const { pathname, search } = new URL(request.url)
  const policy = publicSsrCacheControl(pathname, search)
  if (!policy) return next()

  const response = await next()
  if (
    response.status !== 200 ||
    !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') ||
    response.headers.has('set-cookie') ||
    response.headers.has('cache-control')
  ) return response
  const headers = new Headers(response.headers)
  const vary = headers.get('Vary')?.toLowerCase().split(',').map((field) => field.trim()) ?? []
  if (vary.includes('*')) return response
  for (const field of ['Authorization']) {
    if (!vary.includes(field.toLowerCase())) headers.append('Vary', field)
  }
  headers.set('Cache-Control', policy)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

// Importing the policy for tests must not load a build or bind a port.
if (process.argv[1] === import.meta.filename) {
  const ssr = (await import('./dist/server/server.js')).default
  serve({
    port,
    hostname: '0.0.0.0',
    middleware: [
      canonicalHost,
      posthogProxy,
      indexNowKeyFile,
      skinImageCache,
      staticAssets,
      publicHtmlCache,
    ],
    fetch: (request) => ssr.fetch(request),
  })

  console.log(`▲ skinbattle web listening on http://0.0.0.0:${port}`)
}
