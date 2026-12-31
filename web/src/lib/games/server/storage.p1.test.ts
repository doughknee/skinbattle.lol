// P1 storage fixes:
//   #4       getDb(): busy_timeout, safe migrations, never caches a half-open handle
//   #2 / #20 catalog sync: fetch timeout, in-flight dedupe, failure cooldown,
//            stale-while-revalidate, row-count floor before DELETE
//   #5 / #28 streaks: monotonic dates, atomic write, best_streak only grows

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openGamesDb } from './db'
import { catalogFingerprint, ensureCatalog, getMeta, refreshCatalog, setMeta } from './catalog'
import { getStreak, recordCompletion } from './streaks'

describe('#4 games database open', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sb-db-'))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
    rmSync(dir, { recursive: true, force: true })
  })

  it('sets busy_timeout and WAL, and migrates old tables idempotently', () => {
    const path = join(dir, 'games.db')
    const old = new DatabaseSync(path)
    old.exec('CREATE TABLE game_users (id TEXT PRIMARY KEY, created_at TEXT, last_seen_at TEXT)')
    old.exec(`CREATE TABLE battle_undo (user_id TEXT PRIMARY KEY, event_id INTEGER, snapshot TEXT, created_at TEXT);
      INSERT INTO battle_undo VALUES ('u', 3, '{}', 'today')`)
    old.close()

    const d = openGamesDb(path)
    expect((d.prepare('PRAGMA busy_timeout').get() as { timeout: number }).timeout).toBe(5000)
    expect((d.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode).toBe('wal')
    const cols = (d.prepare('PRAGMA table_info(game_users)').all() as Array<{ name: string }>).map((c) => c.name)
    expect(cols).toContain('username')
    expect(d.prepare('SELECT event_id, refit_at FROM battle_undo').get())
      .toEqual({ event_id: 3, refit_at: null })
    d.close()
    // Re-opening an up-to-date database must not trip on existing columns.
    openGamesDb(path).close()
  })

  it('treats a duplicate-column ALTER (concurrent boot race) as done', () => {
    const path = join(dir, 'games.db')
    openGamesDb(path).close() // every column already present
    // The other process won the race: table_info (read before its ALTER
    // landed) says username is missing, so ours hits "duplicate column name".
    const realPrepare = DatabaseSync.prototype.prepare
    vi.spyOn(DatabaseSync.prototype, 'prepare').mockImplementation(function (this: DatabaseSync, sql: string) {
      if (sql === 'PRAGMA table_info(game_users)') {
        return { all: () => [{ name: 'id' }] } as unknown as ReturnType<DatabaseSync['prepare']>
      }
      return realPrepare.call(this, sql)
    })
    const d = openGamesDb(path)
    vi.restoreAllMocks()
    const cols = (d.prepare('PRAGMA table_info(game_users)').all() as Array<{ name: string }>).map((c) => c.name)
    expect(cols.filter((c) => c === 'username')).toHaveLength(1)
    d.close()
  })

  it('rethrows a real migration error and closes the half-initialised handle', () => {
    const path = join(dir, 'games.db')
    const broken = new DatabaseSync(path)
    // A view named like a migrated table: CREATE TABLE IF NOT EXISTS skips
    // it, and ALTER TABLE then fails with an error that is NOT "duplicate".
    broken.exec('CREATE VIEW skin_ratings AS SELECT 1 AS skin_id')
    broken.close()
    const close = vi.spyOn(DatabaseSync.prototype, 'close')
    expect(() => openGamesDb(path)).toThrow()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('getDb() does not cache a failed open and recovers on the next call', async () => {
    vi.stubEnv('GAMES_DATA_DIR', dir)
    const path = join(dir, 'games.db')
    const broken = new DatabaseSync(path)
    broken.exec('CREATE VIEW skin_ratings AS SELECT 1 AS skin_id')
    broken.close()

    vi.resetModules()
    const { getDb } = await import('./db')
    expect(() => getDb()).toThrow()

    const fix = new DatabaseSync(path)
    fix.exec('DROP VIEW skin_ratings')
    fix.close()
    const d = getDb()
    expect(d.prepare("SELECT name FROM sqlite_master WHERE name = 'skin_ratings'").get()).toBeTruthy()
    expect(getDb()).toBe(d)
    d.close()
  })
})

// ─── catalog ─────────────────────────────────────────────────────────────────

const champions = { Ahri: { id: 'Ahri', key: '103', name: 'Ahri' } }
function upstreamSkins(n: number): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (let i = 1; i <= n; i++) {
    const id = 103000 + i
    out[id] = {
      id,
      isBase: false,
      name: `Ahri ${i}`,
      splashPath: `/lol-game-data/assets/ASSETS/x/${i}.jpg`,
      uncenteredSplashPath: null,
      tilePath: null,
      loadScreenPath: null,
    }
  }
  return out
}

function stubUpstream(skinCount: number | Record<string, unknown>, version = '16.1.1') {
  const skins = typeof skinCount === 'number' ? upstreamSkins(skinCount) : skinCount
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.endsWith('versions.json')) return Response.json([version])
    if (url.endsWith('champion.json')) return Response.json({ data: champions })
    return Response.json(skins)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const count = (d: DatabaseSync) =>
  (d.prepare('SELECT COUNT(*) AS c FROM catalog_skins').get() as { c: number }).c

describe('#2 / #20 catalog sync', () => {
  let d: DatabaseSync
  beforeEach(() => {
    d = openGamesDb(':memory:')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    d.close()
  })

  it('gives every upstream fetch an abort signal (5 s timeout)', async () => {
    const fetchMock = stubUpstream(120)
    expect(await ensureCatalog(d)).toBe('16.1.1')
    expect(fetchMock).toHaveBeenCalledTimes(3)
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
    }
    expect(count(d)).toBe(120)
  })

  it('coalesces concurrent cold-start syncs into one', async () => {
    const fetchMock = stubUpstream(120)
    const results = await Promise.all([ensureCatalog(d), ensureCatalog(d), ensureCatalog(d)])
    expect(results).toEqual(['16.1.1', '16.1.1', '16.1.1'])
    expect(fetchMock).toHaveBeenCalledTimes(3) // one sync = three URLs
  })

  it('stamps a failure cooldown so an outage is not retried on every request', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('ECONNRESET')
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(ensureCatalog(d)).rejects.toThrow(/Could not load the skin catalog/)
    expect(getMeta(d, 'catalog_sync_failed_at')).toBeTruthy()
    await expect(ensureCatalog(d)).rejects.toThrow(/retrying shortly/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('serves a stale catalog immediately and refreshes it in the background', async () => {
    stubUpstream(120, '16.1.1')
    await ensureCatalog(d)
    setMeta(d, 'synced_at', '2000-01-01T00:00:00Z')

    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const fetchMock = vi.fn(async (url: string) => {
      await gate // upstream stalls
      if (url.endsWith('versions.json')) return Response.json(['16.2.1'])
      if (url.endsWith('champion.json')) return Response.json({ data: champions })
      return Response.json(upstreamSkins(121))
    })
    vi.stubGlobal('fetch', fetchMock)

    expect(await ensureCatalog(d)).toBe('16.1.1') // not blocked by the stall
    expect(await ensureCatalog(d)).toBe('16.1.1') // joins, doesn't start another
    expect(fetchMock).toHaveBeenCalledTimes(1)
    release()
    expect(await refreshCatalog(d)).toBe('16.2.1')
    expect(getMeta(d, 'dd_version')).toBe('16.2.1')
    expect(count(d)).toBe(121)
  })

  it('skips the background refresh during the failure cooldown', async () => {
    stubUpstream(120)
    await ensureCatalog(d)
    setMeta(d, 'synced_at', '2000-01-01T00:00:00Z')
    setMeta(d, 'catalog_sync_failed_at', new Date().toISOString())
    const fetchMock = stubUpstream(120)
    expect(await ensureCatalog(d)).toBe('16.1.1')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('refuses an import below 100 skins and keeps nothing half-written', async () => {
    stubUpstream(40)
    await expect(ensureCatalog(d)).rejects.toThrow(/import refused/)
    expect(count(d)).toBe(0)
  })

  it('counts distinct skin ids: repeated entries cannot pad past the floor', async () => {
    stubUpstream(200, '16.1.1')
    await ensureCatalog(d)
    // 400 upstream entries, but only 20 distinct ids (each repeated 20x).
    const one = upstreamSkins(20)
    const padded: Record<string, unknown> = {}
    let k = 0
    for (let rep = 0; rep < 20; rep++) {
      for (const skin of Object.values(one)) padded[`dup-${k++}`] = skin
    }
    stubUpstream(padded, '16.2.1')
    await expect(refreshCatalog(d)).rejects.toThrow(/import refused: 20 skins/)
    expect(count(d)).toBe(200)
  })

  it('counts only skins with artwork toward the floor', async () => {
    stubUpstream(200, '16.1.1')
    await ensureCatalog(d)
    const blank = upstreamSkins(200)
    for (const skin of Object.values(blank)) (skin as { splashPath: null }).splashPath = null
    stubUpstream(blank, '16.2.1')
    await expect(refreshCatalog(d)).rejects.toThrow(/import refused: 0 skins with artwork/)
    expect(count(d)).toBe(200)
    expect(getMeta(d, 'dd_version')).toBe('16.1.1')
  })

  it('re-imports when only the artwork changes', () => {
    const before = upstreamSkins(3) as Parameters<typeof catalogFingerprint>[1]
    const repaired = structuredClone(before)
    repaired['103001']!.splashPath = '/lol-game-data/assets/ASSETS/x/fixed.jpg'
    expect(catalogFingerprint(champions, repaired)).not.toBe(catalogFingerprint(champions, before))
  })

  it('leaves no open transaction after a successful import', async () => {
    stubUpstream(120)
    await ensureCatalog(d)
    expect(d.isTransaction).toBe(false)
    expect(count(d)).toBe(120)
  })

  it('refuses an import that shrinks the catalog below 85% and keeps the old rows', async () => {
    stubUpstream(200, '16.1.1')
    await ensureCatalog(d)
    expect(count(d)).toBe(200)

    stubUpstream(150, '16.2.1') // 75% of the stored catalog
    await expect(refreshCatalog(d)).rejects.toThrow(/import refused/)
    expect(count(d)).toBe(200)
    expect(getMeta(d, 'dd_version')).toBe('16.1.1')

    stubUpstream(180, '16.2.1') // 90%: a normal mid-patch drop
    expect(await refreshCatalog(d)).toBe('16.2.1')
    expect(count(d)).toBe(180)
    expect(getMeta(d, 'catalog_sync_failed_at')).toBeNull()
  })
})

// ─── streaks ─────────────────────────────────────────────────────────────────

describe('#5 / #28 streaks', () => {
  let d: DatabaseSync
  beforeEach(() => {
    d = openGamesDb(':memory:')
  })
  afterEach(() => d.close())

  it('builds a streak over consecutive wins', () => {
    recordCompletion(d, 'u', 'g', '2026-12-01', true)
    recordCompletion(d, 'u', 'g', '2026-12-02', true)
    const s = recordCompletion(d, 'u', 'g', '2026-12-03', true)
    expect(s).toMatchObject({ current: 3, best: 3, lastResultDate: '2026-12-03' })
  })

  it('ignores an older puzzle date instead of wiping the live streak', () => {
    recordCompletion(d, 'u', 'g', '2026-12-10', true)
    recordCompletion(d, 'u', 'g', '2026-12-11', true)
    const late = recordCompletion(d, 'u', 'g', '2026-12-05', false)
    expect(late).toMatchObject({ current: 2, best: 2, lastResultDate: '2026-12-11' })
    expect(getStreak(d, 'u', 'g')).toMatchObject({ current: 2, lastResultDate: '2026-12-11' })
    // A same-day replay is a no-op too.
    expect(recordCompletion(d, 'u', 'g', '2026-12-11', false).current).toBe(2)
  })

  it('never lowers best_streak, even if the stored best moved under it', () => {
    recordCompletion(d, 'u', 'g', '2026-12-01', true)
    d.exec("UPDATE streaks SET best_streak = 9 WHERE user_id = 'u'")
    const s = recordCompletion(d, 'u', 'g', '2026-12-03', false)
    expect(s).toMatchObject({ current: 0, best: 9 })
  })

  it('the upsert itself refuses to rewind last_result_date or best_streak', () => {
    recordCompletion(d, 'u', 'g', '2026-12-10', true)
    d.exec("UPDATE streaks SET best_streak = 7 WHERE user_id = 'u'")
    // Simulate a writer that computed from an old read: the SQL guard wins.
    d.prepare(
      `INSERT INTO streaks (user_id, game, current_streak, best_streak, last_result_date, freeze_tokens)
       VALUES ('u', 'g', 0, 0, '2026-12-01', 0)
       ON CONFLICT (user_id, game) DO UPDATE SET
         current_streak = excluded.current_streak,
         best_streak = MAX(streaks.best_streak, excluded.best_streak),
         last_result_date = excluded.last_result_date
       WHERE streaks.last_result_date IS NULL
          OR excluded.last_result_date > streaks.last_result_date`,
    ).run()
    expect(getStreak(d, 'u', 'g')).toMatchObject({ current: 1, best: 7, lastResultDate: '2026-12-10' })
  })

  it('runs atomically on its own and nests inside a caller transaction', () => {
    recordCompletion(d, 'u', 'g', '2026-12-01', true)
    expect(d.isTransaction).toBe(false)

    d.exec('BEGIN')
    recordCompletion(d, 'u', 'g', '2026-12-02', true)
    expect(d.isTransaction).toBe(true) // still the caller's transaction
    d.exec('ROLLBACK')
    expect(getStreak(d, 'u', 'g')).toMatchObject({ current: 1, lastResultDate: '2026-12-01' })
  })
})
