// Structural guard for the crawl layer.
//
// The bug this exists to prevent: canonicalLink() and ogMeta() are two
// separate calls a route has to remember to pair, and nothing enforced it. So
// 17 of 20 head()-bearing routes shipped with no canonical at all, and every
// route that skipped ogMeta silently inherited the ROOT's hardcoded
// `og:url = https://skinbattle.lol` - meaning ~170 champion pages each told
// crawlers they *were* the homepage. Unit-testing the helpers can't catch
// that: the helpers were always correct, the call sites were missing.
//
// So this reads the route files themselves. Crude, but it fails on exactly the
// regression that happened, which is the only thing a test owes anyone.

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { isRedirect } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { canonicalLink, ogMeta } from './ogMeta'

const ROUTES = join(import.meta.dirname, '../../routes')

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return routeFiles(p)
    return /\.tsx$/.test(e.name) ? [p] : []
  })
}

const rel = (p: string) => p.slice(p.indexOf('routes')).replace(/\\/g, '/')

// A route is a real, crawlable page if it renders a head() and isn't a
// redirect stub, the root document, or a page that always says noindex
// (/profile renders the visitor's own board - there is nothing to canonicalise
// because there is nothing to index).
function indexableRoutes(): { name: string; src: string }[] {
  return routeFiles(ROUTES)
    .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
    .filter(({ name, src }) => {
      if (name.endsWith('__root.tsx')) return false
      if (!src.includes('head:')) return false
      if (src.includes('...robotsMeta(false)')) return false
      return true
    })
}

describe('every indexable route declares its own canonical URL', () => {
  const routes = indexableRoutes()

  it('finds the route files at all (guards against a silent empty sweep)', () => {
    expect(routes.length).toBeGreaterThan(15)
  })

  it('emits canonicalLink()', () => {
    // Without one, duplicates of the same page (case variants, tracking
    // params, share params) compete with each other in the index.
    const missing = routes
      .filter((r) => !r.src.includes('canonicalLink('))
      .map((r) => r.name)
    expect(missing).toEqual([])
  })

  it('sets its own og:url via ogMeta()', () => {
    // A route that skips ogMeta keeps the ROOT's hardcoded
    // `og:url = https://skinbattle.lol` and tells crawlers it IS the homepage
    // - the exact mismatch that shipped on all ~170 /champions/$id pages.
    const missing = routes
      .filter((r) => !r.src.includes('ogMeta('))
      .map((r) => r.name)
    expect(missing).toEqual([])
  })
})

it.each(['champions', 'skins'] as const)('pairs /%s with its dedicated social image', (card) => {
  const path = `/${card}`
  const meta = ogMeta({ card, path, title: card, description: 'Catalog' })
  const url = canonicalLink(path).href
  const image = new URL(`/og/${card}`, url).href
  expect(meta).toContainEqual({ property: 'og:url', content: url })
  expect(meta).toContainEqual({ property: 'og:image', content: image })
  expect(meta).toContainEqual({ name: 'twitter:image', content: image })
})

describe('champion URLs are lowercase everywhere', () => {
  // /champions/$id 301s any other casing to lowercase, so a link that builds
  // the capitalised form still resolves - but it costs a redirect hop and, in
  // JSON-LD (where nothing follows redirects), advertises a URL that is not
  // the canonical one. Every builder lowercases.
  it('builds no mixed-case champion URL', () => {
    const offenders = routeFiles(ROUTES)
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .flatMap(({ name, src }) =>
        // `params={{ id: X }}` and `/champions/${X}` where X isn't lowercased.
        [
          ...src.matchAll(/params=\{\{ id: ([^}]+?) \}\}/g),
          ...src.matchAll(/\/champions\/\$\{([^}]+?)\}/g),
        ]
          .map((m) => m[1].trim())
          .filter((expr) => !expr.includes('toLowerCase()'))
          // String literals and ids already normalised upstream are fine.
          .filter((expr) => !/^'[a-z0-9-]*'$/.test(expr))
          .filter((expr) => expr !== 'canonicalId')
          .map((expr) => `${name}: ${expr}`),
      )
    expect(offenders).toEqual([])
  })
})

describe('migration redirects are permanent', () => {
  // Every redirect in ROUTES.md's migration map is a permanent move, but
  // TanStack's redirect() defaults to 307 (temporary) - which tells Google to
  // KEEP the old URL indexed and withhold consolidation to the new one. All
  // 18 stubs shipped that way. This is the guard; one of them was still 307
  // after a hand-written sweep missed it.
  it('every redirect stub sets statusCode: 301', () => {
    const temporary = routeFiles(ROUTES)
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .filter(({ src }) => src.includes('throw redirect('))
      .filter(({ src }) => !src.includes('statusCode: 301'))
      .map((r) => r.name)
    expect(temporary).toEqual([])
  })
})

describe('an unresolvable dynamic id is a 404, not a 500', () => {
  // /champions/miss-fortune used to 500. The API answers an unknown champion
  // with a clean 404, but api.champion THROWS on any non-2xx, and a throw that
  // escapes a loader renders errorComponent with a 500 - which tells a crawler
  // the server is broken and can suppress crawling of the whole /champions
  // directory, while a 404 is forgotten cleanly.
  //
  // Every other dynamic route reaches its data through a server fn that returns
  // null on a miss, so `if (!x) throw notFound()` covers them. Only a loader
  // calling the raw api client has to catch, so only that shape can regress -
  // including a future route that copies /champions/$id without the catch.
  it('every loader resolving a param through api.* can reach notFound()', () => {
    const missing = routeFiles(ROUTES)
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .filter(({ src }) => /\bapi\.\w+\(params\./.test(src))
      .filter(({ src }) => !/\bnotFound\(\)/.test(src))
      .map((r) => r.name)
    expect(missing).toEqual([])
  })
})

describe('the sitemap and the robots tag agree', () => {
  // Two sources decided this independently: server/sitemap.ts added every
  // catalog skin and every ranking slice, while seo.ts decided noindex from
  // battle counts. They agreed only because nothing fell below the bar - the
  // moment a threshold moves, the gap becomes "Submitted URL marked noindex"
  // in Search Console. The fix is that the sitemap calls the same predicates,
  // so this guards against a future `paths.add` that skips them.
  const src = readFileSync(
    join(import.meta.dirname, 'server/sitemap.ts'),
    'utf8',
  )

  it('gates generated skin and slice URLs on seo.ts predicates', () => {
    expect(src).toContain("from '../seo'")
    expect(src).toMatch(/if \(skinIsIndexable\([^)]*\)\)/)
    expect(src).toMatch(/if \(sliceIsIndexable\([^)]*\)\)/)
  })

  it('adds no generated URL outside a gate', () => {
    // Every paths.add() of an interpolated URL must sit on, or directly
    // under, a line carrying its …IsIndexable(…) gate.
    const lines = src.split('\n')
    const ungated = lines
      .map((line, i) => ({ line, prev: lines[i - 1] ?? '' }))
      .filter(({ line }) => /^\s*paths\.add\(`[^`]*\$\{/.test(line))
      .filter(
        ({ line, prev }) =>
          !/(skin|slice)IsIndexable\(/.test(line) &&
          !/(skin|slice)IsIndexable\(/.test(prev),
      )
      .map(({ line }) => /`([^`]+)`/.exec(line)?.[1] ?? line.trim())
    // Champion pages are the one deliberate exception: they carry a full
    // wardrobe regardless of battle volume and seo.ts has no predicate for
    // them. If that changes, gate them too rather than deleting this line.
    expect(ungated).toEqual(['/champions/${championId.toLowerCase()}'])
  })
})

describe('robots.txt', () => {
  const robots = readFileSync(
    join(import.meta.dirname, '../../../public/robots.txt'),
    'utf8',
  )

  it('declares the sitemap', () => {
    expect(robots).toContain('Sitemap: https://skinbattle.lol/sitemap.xml')
  })

  it('blocks auth and API endpoints', () => {
    for (const p of ['/callback', '/social-callback', '/ingest/']) {
      expect(robots).toContain(`Disallow: ${p}`)
    }
  })

  it('does NOT disallow /profile, which relies on a noindex tag instead', () => {
    // A disallowed URL is never fetched, so its noindex is never read - and it
    // can still be indexed title-only from the sitewide "Mirror" link.
    expect(robots).not.toMatch(/^Disallow: \/profile\s*$/m)
  })

  it('keeps answer engines in the "*" group, with no per-bot group', () => {
    // A crawler matching its own group ignores "*" completely, so a GPTBot
    // group would hand it every path the "*" Disallows protect.
    const groups = robots
      .split('\n')
      .filter((l) => /^User-agent:/i.test(l.trim()))
      .map((l) => l.split(':')[1].trim())
    expect(groups).toEqual(['*'])
  })
})

// ─── the final audit's guards (2026-09-11) ──────────────────────────────────

const read = (rel: string) => readFileSync(join(ROUTES, rel), 'utf8')

describe('search intent lands on stable titles', () => {
  it('champion pages target "Best <Champion> Skins" and keep the winner out of the title', () => {
    const src = read('champions/$id.tsx')
    expect(src).toContain('const title = `Best ${name} Skins Ranked by Players | SkinBattle`')
    expect(src).toContain('Best {name} Skins')
    // The description is stable per champion: it must not interpolate the
    // verdict, whose leader, rating and band move with every vote.
    const description = /const description = `([^`]*)`/.exec(src)?.[1] ?? ''
    expect(description).not.toContain('answer.')
    expect(description).not.toContain('rows[0]')
  })

  it('the catalog-wide ranking owns the broad query', () => {
    const src = read('rankings/$slice.tsx')
    expect(src).toContain("'Best League of Legends Skins Ranked by Players | SkinBattle'")
    expect(src).not.toMatch(/title[^\n]*rows\[0\]/)
  })

  it('every title carries the one-word brand', () => {
    // "Skin Battle", "SkinBattle" and "SKINBATTLE.LOL" all shipped as title
    // suffixes at once. The wordmark stays on the home <title>; everything
    // else ends in " | SkinBattle".
    const offenders = routeFiles(ROUTES)
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .filter(({ src }) => /Skin Battle/.test(src))
      .map((r) => r.name)
    expect(offenders).toEqual([])
  })
})

describe('the flagship slug is a permanent redirect, never a soft 404', () => {
  // The URL was published as the flagship slug and then answered by
  // /rankings/$slice as a 200 saying "No such slice". A stub route owns it
  // now, and three things keep that true: the stub is in the generated tree
  // (or $slice catches the URL again), its beforeLoad throws a 301 to the
  // page that holds the ranking, and the query string rides along - a
  // ?utm_source=chatgpt.com that dies on the hop is a referral PostHog never
  // sees. The stub is exercised, not grepped: the redirect it throws is the
  // Response the server answers with.
  const FLAGSHIP = '/rankings/best-league-of-legends-skins'

  it('is registered in the route tree', () => {
    expect(read('../routeTree.gen.ts')).toContain(`'${FLAGSHIP}'`)
  })

  it('throws a 301 to /rankings/all with the query string intact', async () => {
    const { Route } = await import('~/routes/rankings/best-league-of-legends-skins')
    let thrown: unknown
    try {
      Route.options.beforeLoad!({} as never)
    } catch (e) {
      thrown = e
    }
    expect(isRedirect(thrown)).toBe(true)
    const r = thrown as Response & { options: Record<string, unknown> }
    expect(r.status).toBe(301)
    expect(r.options).toMatchObject({
      to: '/rankings/$slice',
      params: { slice: 'all' },
      search: true,
      statusCode: 301,
    })
  })
})

describe('internal links never pass through a redirect stub', () => {
  // Every redirect stub's own path, read from its createFileRoute() call.
  const stubs = routeFiles(ROUTES)
    .map((path) => readFileSync(path, 'utf8'))
    .filter((src) => src.includes('throw redirect('))
    .map((src) => /createFileRoute\('([^']+)'\)/.exec(src)?.[1])
    .filter((p): p is string => !!p && !p.includes('$'))
    // An index stub registers as "/rankings/" but is linked as "/rankings":
    // the home hero shipped one such link past the first version of this
    // guard, so both spellings count.
    .flatMap((p) => (p.length > 1 && p.endsWith('/') ? [p, p.slice(0, -1)] : [p]))

  it('finds the stubs at all', () => {
    expect(stubs).toContain('/rankings/elo')
    expect(stubs).toContain('/rankings/best-league-of-legends-skins')
  })

  it('no <Link to> or href targets one', () => {
    const SRC = join(import.meta.dirname, '../..')
    const files = [
      ...routeFiles(ROUTES),
      ...routeFiles(join(SRC, 'components')),
      join(SRC, 'lib', 'siteMap.ts'),
    ]
    const offenders = files.flatMap((path) => {
      const src = readFileSync(path, 'utf8')
      return stubs
        .filter((stub) => src.includes(`to="${stub}"`) || src.includes(`href="${stub}"`))
        .map((stub) => `${rel(path)} → ${stub}`)
    })
    expect(offenders).toEqual([])
  })
})

describe('tracking parameters never reach a canonical URL', () => {
  it('canonicalLink() is only ever given a path literal or a path template', () => {
    const offenders = routeFiles(ROUTES)
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .flatMap(({ name, src }) =>
        [...src.matchAll(/canonicalLink\(([^)]*)\)/g)]
          .map((m) => m[1])
          .filter((arg) => /search|\?|utm/i.test(arg))
          .map((arg) => `${name}: ${arg}`),
      )
    expect(offenders).toEqual([])
  })
})

describe('current product copy', () => {
  it('names the real reset clock (US Central, not UTC)', () => {
    const SRC = join(import.meta.dirname, '../..')
    const offenders = [...routeFiles(ROUTES), ...routeFiles(join(SRC, 'components'))]
      .map((path) => ({ name: rel(path), src: readFileSync(path, 'utf8') }))
      .filter(({ src }) => /midnight\s+UTC/.test(src))
      .map((r) => r.name)
    expect(offenders).toEqual([])
  })

  it('renders no worked example that could pass for live data', () => {
    // /methodology used to render its answer-template examples for
    // "Elderwood Ahri" over "24 Ahri skins"; a crawler quoted the empty case
    // as a statement about the site.
    const src = read('methodology.tsx')
    expect(src).not.toContain('Elderwood')
    expect(src).not.toContain('scope="Ahri')
    expect(src).not.toContain('leader={null}')
  })
})
