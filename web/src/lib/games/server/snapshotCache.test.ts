import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allCatalogSkins, championRoster, ensureCatalog, refreshCatalog, setMeta } from './catalog'
import { settleHubState } from './settle'
import { homeArenaState, homeState } from './home'
import { catalogEloIndex, rankingsIndex, rankingsState } from './rankings'
import {
  bumpCatalogVersion,
  cachedAsync,
  cachedSync,
  clearSnapshotCache,
  getCatalogVersion,
  getRatingVersion,
} from './snapshotCache'

const { publicHtmlCache } = await vi.importActual<{
  publicHtmlCache: (request: Request, next: () => Promise<Response>) => Promise<Response>
}>('../../../../server.mjs')

let db: DatabaseSync
vi.mock('./db', () => ({ getDb: () => db }))

describe('database snapshots', () => {
  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    db.exec(`
      CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT, champion_name TEXT,
        num INTEGER, name TEXT, splash_url TEXT, tile_url TEXT, loadscreen_url TEXT,
        uncentered_splash_url TEXT);
      CREATE TABLE skin_ratings (skin_id TEXT PRIMARY KEY, rating REAL, uncertainty REAL,
        battles INTEGER, wins INTEGER, last_battle_at TEXT);
      CREATE TABLE game_users (id TEXT, logto_sub TEXT, last_seen_at TEXT);
      CREATE TABLE game_events (id INTEGER PRIMARY KEY, user_id TEXT, game TEXT, type TEXT,
        payload TEXT, created_at TEXT);
      INSERT INTO catalog_skins VALUES ('1','Akali','Akali',1,'First','/1.jpg','','','');
    `)
    setMeta(db, 'dd_version', '1')
    setMeta(db, 'catalog_rev', 'cdragon-1')
    setMeta(db, 'synced_at', new Date().toISOString())
  })

  afterEach(() => {
    db.close()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('reuses sync results only for the same database, version and TTL', () => {
    vi.useFakeTimers()
    const other = new DatabaseSync(':memory:')
    const compute = vi.fn(() => ({}))
    const read = () => cachedSync(db, 'key', getCatalogVersion(db), 100, compute)
    try {
      const first = read()
      expect(read()).toBe(first)
      expect(cachedSync(other, 'key', getCatalogVersion(db), 100, compute)).not.toBe(first)
      bumpCatalogVersion(db)
      const second = read()
      expect(second).not.toBe(first)
      vi.advanceTimersByTime(100)
      expect(read()).not.toBe(second)
      clearSnapshotCache(db)
      read()
      expect(compute).toHaveBeenCalledTimes(5)
    } finally {
      other.close()
    }
  })

  it('evicts the oldest of more than 128 distinct keys', () => {
    for (let i = 0; i <= 128; i++) cachedSync(db, String(i), 'v', 60_000, () => i)
    expect(cachedSync(db, '128', 'v', 60_000, () => -1)).toBe(128)
    expect(cachedSync(db, '0', 'v', 60_000, () => -1)).toBe(-1)
  })

  it('shares pending work and invalidates on event inserts, undo, and rating changes', async () => {
    db.exec('CREATE TABLE rating_events (id INTEGER PRIMARY KEY)')
    const compute = vi.fn(async () => ({}))
    const read = () => cachedAsync(db, 'async', getRatingVersion(db), 15_000, compute)
    const [first, same] = await Promise.all([read(), read()])
    expect(first).toBe(same)
    expect(await read()).toBe(first)
    expect(compute).toHaveBeenCalledTimes(1)
    for (const sql of [
      'INSERT INTO rating_events VALUES (1), (2)',
      // Undo removes the selected vote and appends a battle_undone marker.
      'DELETE FROM rating_events WHERE id = 1; INSERT INTO rating_events VALUES (3)',
      "INSERT INTO skin_ratings VALUES ('1', 1500, 90, 1, 1, NULL)",
      'UPDATE skin_ratings SET battles = 2',
    ]) {
      const before = await read()
      db.exec(sql)
      expect(await read()).not.toBe(before)
    }
    expect(compute).toHaveBeenCalledTimes(5)
  })

  it('retries rejected work without evicting a newer version', async () => {
    const fail = async () => {
      throw new Error('failed')
    }
    const read = (v: string) => cachedAsync(db, 'retry', v, 15_000, async () => 'ok')
    await expect(cachedAsync(db, 'retry', 'v1', 15_000, fail)).rejects.toThrow('failed')
    expect(await read('v1')).toBe('ok')
    const older = cachedAsync(db, 'retry', 'v2', 15_000, fail)
    const newer = read('v3')
    await expect(older).rejects.toThrow('failed')
    expect(await newer).toBe('ok')
    expect(await cachedAsync(db, 'retry', 'v3', 15_000, fail)).toBe('ok')
  })

  it('ignores guest activity but refreshes after a refit with unchanged counts', async () => {
    db.exec("INSERT INTO game_users VALUES ('g', NULL, 'earlier')")
    const ranking = await rankingsState('all')
    db.exec("UPDATE game_users SET last_seen_at = 'now'")
    expect(await rankingsState('all')).toBe(ranking)
    setMeta(db, 'refit_at', '2026-12-30T10:00:00Z')
    expect((await rankingsState('all'))?.refitAt).toBe('2026-12-30T10:00:00Z')
  })

  it('keeps cached arrays safe and refreshes after an equal-size catalog import', async () => {
    allCatalogSkins(db).pop()
    championRoster(db).pop()
    expect(allCatalogSkins(db)[0].name).toBe('First')
    expect(championRoster(db)).toHaveLength(1)

    // An import must clear the row floor (MIN_CATALOG_ROWS), so pad the
    // catalog to 100 skins on both sides - still an equal-size import.
    const insert = db.prepare(
      "INSERT INTO catalog_skins VALUES (?, 'Akali', 'Akali', ?, ?, ?, '', '', '')",
    )
    const upstream: Record<string, unknown> = {
      '1': { id: 1, name: 'Renamed', splashPath: '/1.jpg' },
    }
    for (let id = 2; id <= 100; id++) {
      insert.run(String(id), id, `Skin ${id}`, `/${id}.jpg`)
      upstream[id] = { id, name: `Skin ${id}`, splashPath: `/${id}.jpg` }
    }
    bumpCatalogVersion(db)

    setMeta(db, 'synced_at', '2000-01-01')
    const responses = [
      ['2'],
      { data: { Akali: { id: 'Akali', key: '0', name: 'Akali' } } },
      upstream,
    ]
    const byUrl = (url: string) =>
      url.endsWith('versions.json') ? responses[0] : url.endsWith('champion.json') ? responses[1] : responses[2]
    vi.stubGlobal('fetch', async (url: string) => Response.json(byUrl(url)))
    // Stale-while-revalidate: the stored version answers at once, the sync
    // runs behind it and the caches pick up the import when it lands.
    expect(await ensureCatalog(db)).toBe('1')
    expect(await refreshCatalog(db)).toBe('2')
    expect(allCatalogSkins(db)[0].name).toBe('Renamed')
  })

  it('normalizes ranking pages and reuses one sorted base across arbitrary offsets', async () => {
    db.exec(`
      INSERT INTO catalog_skins VALUES ('99007','Lux','Lux',7,'Elementalist Lux','/2.jpg','','','');
      INSERT INTO skin_ratings VALUES ('1', 1450, 90, 1, 0, NULL), ('99007', 1550, 90, 1, 1, NULL);
      INSERT INTO game_events VALUES
        (1, 'g', 'quick-battle', 'battle_voted', '{"winnerId":"99007","loserId":"1"}', 'today');
    `)
    const spy = vi.spyOn(db, 'prepare')
    const builds = () => spy.mock.calls.filter(([sql]) => sql.includes('battles, wins FROM skin_ratings'))
    expect(await rankingsState('year-0000')).toBeNull()
    expect(await rankingsState('year-2017')).toBeNull()
    expect(builds()).toHaveLength(0)
    const first = await rankingsState('all', -1, { limit: 0 })
    expect(await rankingsState('all', 0.9, { limit: 1.5 })).toBe(first)
    expect(first?.rows).toHaveLength(1)
    const second = await rankingsState('all', 1)
    expect(second?.rows[0]).toMatchObject({ rank: 2, skinId: '1', h2hBattles: 1 })
    expect(second?.leaderVoters).toBe(first?.leaderVoters)
    expect(await rankingsState('all', 1, { limit: 1000 })).toBe(second)
    const past = await rankingsState('all', 100)
    expect(await rankingsState('all', 200)).toBe(past)
    expect(past?.rows).toEqual([])
    expect(builds()).toHaveLength(1)
    expect((await rankingsState('year-2016'))?.ratedCount).toBe(1)
    spy.mockRestore()
  })

  it('shares the settle voter scan until the event version changes or 15 seconds elapse', async () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(db, 'prepare')
    const scans = () => spy.mock.calls.filter(([sql]) => sql.includes('GROUP BY v.skin_id'))
    const first = await settleHubState()
    expect(await settleHubState()).toBe(first)
    expect(scans()).toHaveLength(1)
    db.exec(`INSERT INTO game_events VALUES
      (1, 'g', 'tier-list', 'tier_submitted', '{"tiers":{"S":["1"]}}', 'today')`)
    const refreshed = await settleHubState()
    expect(refreshed).not.toBe(first)
    vi.advanceTimersByTime(15_000)
    expect(await settleHubState()).not.toBe(refreshed)
    expect(scans()).toHaveLength(3)
    spy.mockRestore()
  })

  it('updates Home and rankings immediately, keeping compact and full pages separate', async () => {
    const arena = await homeArenaState()
    expect(arena.community.rated).toBe(0)
    expect((await homeState()).community.catalog).toBe(1)
    expect((await rankingsState('all'))?.rows).toHaveLength(0)
    expect((await rankingsIndex()).champions[0].rated).toBe(0)
    expect(catalogEloIndex()).toHaveLength(0)
    db.exec(`
      INSERT INTO catalog_skins VALUES ('2','Akali','Akali',2,'Second','/2.jpg','','','');
      INSERT INTO skin_ratings VALUES ('1', 1450, 90, 1, 0, NULL), ('2', 1550, 90, 1, 1, NULL);
    `)
    expect(allCatalogSkins(db)).toHaveLength(2)
    expect((await homeState()).community.catalog).toBe(2)
    expect((await homeArenaState()).spotlight?.skinId).toBe('2')
    expect((await rankingsIndex()).champions[0].rated).toBe(2)
    expect(catalogEloIndex()[0].skinId).toBe('2')
    const compact = await rankingsState('all', 0, { limit: 1, includeH2h: false })
    expect(compact?.rows).toHaveLength(1)
    expect(compact?.rows[0]).not.toHaveProperty('h2hBattles')
    const full = await rankingsState('all')
    expect(full?.rows).toHaveLength(2)
    expect(full?.rows[0].h2hBattles).toBe(0)
    expect((await rankingsState('all', 1))?.rows[0].skinId).toBe('1')

    db.exec(`INSERT INTO game_events VALUES
      (1, 'g', 'quick-battle', 'battle_voted', '{"winnerId":"2","loserId":"1"}', 'today')`)
    expect((await homeArenaState()).recentPicks[0].winnerName).toBe('Second')
    expect((await rankingsState('all'))?.rows[0].h2hBattles).toBe(1)
    db.exec('DELETE FROM game_events')
    expect((await homeArenaState()).recentPicks).toEqual([])
    db.exec(`INSERT INTO game_events VALUES
      (2, 'g', 'tier-list', 'tier_submitted', '{"tiers":{"S":["2"]}}', 'today')`)
    expect((await rankingsState('all'))?.leaderVoters.guests).toBe(1)
    db.exec("UPDATE skin_ratings SET rating = 1600 WHERE skin_id = '1'")
    expect((await rankingsState('all'))?.rows[0].skinId).toBe('1')
    expect((await homeArenaState()).spotlight?.skinId).toBe('1')
  })
})

describe('image cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(['declared', 'streamed'])('cancels oversized %s JPEGs before encoding', async (mode) => {
    const { bakeImages } = await vi.importActual<{
      bakeImages: (dir: string, rel: string, tiers: number[]) => Promise<Buffer[] | null>
    }>('../../../../scripts/warm-images.mjs')
    const max = 10 * 1024 * 1024
    const cancel = vi.fn()
    const body = new ReadableStream({
      start(controller) {
        if (mode === 'streamed') {
          controller.enqueue(new Uint8Array(max))
          controller.enqueue(new Uint8Array(1))
        }
      },
      cancel,
    })
    const headers = new Headers()
    if (mode === 'declared') headers.set('Content-Length', String(max + 1))
    vi.stubGlobal('fetch', async () => new Response(body, { headers }))
    await expect(bakeImages('img-cache', 'akali', [480])).rejects.toThrow('10 MiB')
    expect(cancel).toHaveBeenCalledTimes(1)
  })
})

describe('public HTML cache', () => {
  const policy = 'public, max-age=0, s-maxage=30, stale-while-revalidate=300'
  const cookie = 'cf_clearance=ok; ph_test=analytics; sb_guest=test'
  async function header(path: string, init: RequestInit = {}, response: ResponseInit = {}) {
    const request = new Request('https://skinbattle.lol' + path, init)
    const headers = new Headers(response.headers)
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'text/html; charset=utf-8')
    const result = await publicHtmlCache(request, async () => new Response(null, { ...response, headers }))
    return result.headers.get('Cache-Control')
  }

  it.each([
    '/champions', '/champions/akali', '/rankings/all', '/rankings/drought',
    '/rankings/price-975', '/rankings/line-k-da', '/rankings/year-2026',
    '/rankings/champion-akali', '/skins', '/skins/star-guardian-akali-84007', '/skins/84007',
    '/methodology', '/roadmap', '/releases', '/privacy', '/terms',
  ])('sets the shared policy on GET and HEAD for %s', async (path) => {
    expect(await header(path)).toBe(policy)
    expect(await header(path, { method: 'HEAD' })).toBe(policy)
    expect(await header(path, { headers: { cookie } })).toBe(policy)
    expect(await header(path, { method: 'HEAD', headers: { cookie } })).toBe(policy)
  })

  it.each([
    '/', '/battle', '/battle/splashdle', '/profile', '/api/skins', '/_serverFn/foo',
    '/callback', '/og/test', '/img/480/a.webp', '/champions/akali?tab=1',
    '/champions/a/b', '/rankings/', '/skins/', '/skins/star-guardian-akali-84007?ref=1',
    '/skins/a%2Fb', '/skins/a/b',
  ])('leaves %s uncached', async (path) => {
    expect(await header(path)).toBeNull()
    expect(await header(path, { headers: { cookie } })).toBeNull()
  })

  it.each([
    ['', 'Authorization'],
    ['Accept-Encoding', 'Accept-Encoding, Authorization'],
    ['Accept-Encoding, authorization', 'Accept-Encoding, authorization'],
    ['Accept-Encoding, cookie', 'Accept-Encoding, cookie, Authorization'],
  ])('adds only missing Authorization to Vary "%s"', async (vary, expected) => {
    const request = new Request('https://skinbattle.lol/skins', { headers: { cookie } })
    const headers = new Headers({ 'Content-Type': 'text/html' })
    if (vary) headers.set('Vary', vary)
    const result = await publicHtmlCache(request, async () => new Response(null, { headers }))
    expect(result.headers.get('Cache-Control')).toBe(policy)
    expect(result.headers.get('Vary')).toBe(expected)
  })

  it('skips POST, Authorization, non-HTML, cookie-setting and failed responses and respects Cache-Control', async () => {
    const path = '/skins'
    expect(await header(path, { method: 'POST' })).toBeNull()
    expect(await header(path, { headers: { authorization: 'Bearer test' } })).toBeNull()
    expect(await header(path, {}, { status: 404 })).toBeNull()
    expect(await header(path, {}, { headers: { 'Set-Cookie': 'id=test' } })).toBeNull()
    expect(await header(path, {}, { headers: { 'Content-Type': 'application/json' } })).toBeNull()
    expect(await header(path, {}, { headers: { 'Cache-Control': 'private' } })).toBe('private')
  })
})
