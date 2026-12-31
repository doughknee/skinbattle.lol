// A scoped session (/battle?champion=<id>) deals from one wardrobe with the
// same pickers the catalog-wide deal uses. Pins apply within either pool.

import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setMeta } from './catalog'
import { quickBattleState, scopePool, scopeState, scopedStanding, type RatedSkin } from './quickbattle'

let battleDb: DatabaseSync
vi.mock('./db', () => ({ getDb: () => battleDb }))
vi.mock('./guests', () => ({ peekUser: () => null }))

const skin = (
  id: string,
  championId: string,
  rating: number,
  battles = 5,
): RatedSkin => ({
  id,
  championId,
  championName: championId,
  name: `${championId} ${id}`,
  splashUrl: 'http://x/s.jpg',
  rating,
  uncertainty: 90,
  battles,
})

const catalog = [
  skin('1', 'Ahri', 1600),
  skin('2', 'Ahri', 1500),
  skin('3', 'Ahri', 1550, 0), // never fought
  skin('4', 'MissFortune', 1700),
  skin('5', 'Lux', 1400),
]

describe('scopePool', () => {
  it('keeps only the wardrobe, matched case-insensitively (the URL is lowercase, the catalog is not)', () => {
    expect(scopePool(catalog, 'missfortune').map((s) => s.id)).toEqual(['4'])
    expect(scopePool(catalog, 'AHRI').map((s) => s.id)).toEqual(['1', '2', '3'])
    expect(scopePool(catalog, 'miss-fortune')).toEqual([])
  })
})

describe('first matchup from a skin link', () => {
  beforeEach(() => {
    battleDb = new DatabaseSync(':memory:')
    battleDb.exec(`
      CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT, champion_name TEXT,
        num INTEGER, name TEXT, splash_url TEXT, tile_url TEXT, loadscreen_url TEXT,
        uncentered_splash_url TEXT);
      CREATE TABLE skin_ratings (skin_id TEXT PRIMARY KEY, rating REAL, uncertainty REAL,
        battles INTEGER, last_battle_at TEXT);
      CREATE TABLE game_events (game TEXT, type TEXT);
    `)
    const insert = battleDb.prepare(
      'INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES (?,?,?,?,?,?)',
    )
    for (const s of catalog) {
      insert.run(s.id, s.championId, s.championName, Number(s.id), s.name, s.splashUrl)
    }
    setMeta(battleDb, 'dd_version', 'test')
    setMeta(battleDb, 'catalog_rev', 'cdragon-1')
    setMeta(battleDb, 'synced_at', new Date().toISOString())
    // The ordinary deal picks the first two Ahri skins, never the target by chance.
    vi.spyOn(Math, 'random').mockReturnValue(0)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    battleDb.close()
  })

  it.each([{ skin: '4' }, { champion: 'missfortune', skin: '4' }])(
    'pins a single-skin champion in the global pool for %j', async (request) => {
      const { pair, next, scope } = await quickBattleState(null, undefined, request)
      expect(scope).toBeNull()
      expect(pair.a.skinId).toBe('4')
      expect(pair.b.championId).not.toBe('MissFortune')
      expect([next.a.skinId, next.b.skinId]).not.toContain('4')
    },
  )

  it('deals two distinct catalog skins for an unknown pin', async () => {
    const { pair, scope } = await quickBattleState(null, undefined, { skin: '999' })
    expect(scope).toBeNull()
    expect(pair.a.skinId).not.toBe(pair.b.skinId)
    const ids = catalog.map((s) => s.id)
    expect(ids).toContain(pair.a.skinId)
    expect(ids).toContain(pair.b.skinId)
  })

  it('honors an in-pool pin and keeps an outside skin out of a champion matchup', async () => {
    const request = { champion: 'ahri', skin: '3' }
    const { pair, scope } = await quickBattleState(null, undefined, request)
    expect(scope?.slug).toBe('ahri')
    expect(pair.a.skinId).toBe('3')
    expect(pair.b.championId).toBe('Ahri')
    expect(pair.b.skinId).not.toBe('3')

    const fallback = await quickBattleState(null, undefined, { ...request, skin: '4' })
    expect(fallback.scope?.slug).toBe('ahri')
    expect(fallback.pair.a.championId).toBe('Ahri')
    expect(fallback.pair.b.championId).toBe('Ahri')
  })
})

describe('scopedStanding', () => {
  it('ranks the winner among rated wardrobe members only, with named neighbours', () => {
    expect(scopedStanding(scopePool(catalog, 'ahri'), '2')).toEqual({
      rank: 2,
      of: 2,
      above: { name: 'Ahri 1', rank: 1 },
      below: null,
    })
  })

  it('has no neighbour above the leader, and nothing to say about an unrated skin', () => {
    const pool = scopePool(catalog, 'ahri')
    expect(scopedStanding(pool, '1')).toMatchObject({ rank: 1, above: null, below: { name: 'Ahri 2', rank: 2 } })
    expect(scopedStanding(pool, '3')).toBeNull()
    expect(scopedStanding(pool, 'nope')).toBeNull()
  })
})

describe('scopeState', () => {
  it('requires all three checks on the leader, regardless of other skins', () => {
    const db = new DatabaseSync(':memory:')
    try {
      db.exec(`
        CREATE TABLE skin_ratings (skin_id TEXT, rating REAL, uncertainty REAL, battles INTEGER, wins INTEGER, last_battle_at TEXT);
        CREATE TABLE game_users (id TEXT, logto_sub TEXT);
        CREATE TABLE game_events (user_id TEXT, game TEXT, type TEXT, payload TEXT);
        INSERT INTO skin_ratings VALUES ('1', 1600, 100, 200, 120, NULL);
      `)
      const add = db.prepare(`INSERT INTO game_events VALUES (?, 'quick-battle', 'battle_voted', '{"winnerId":"1","loserId":"2"}')`)
      for (let i = 0; i < 99; i++) add.run(String(i))
      const leader = skin('1', 'Ahri', 1600, 200)
      const runnerUp = skin('2', 'Ahri', 1500, 300)
      expect(scopeState(db, [])).toBe('empty')
      expect(scopeState(db, [leader, runnerUp])).toBe('provisional')
      add.run('99') // 100 distinct guests count as 50 voters.
      expect(scopeState(db, [leader, runnerUp])).toBe('settled')
      expect(scopeState(db, [{ ...leader, battles: 199 }, runnerUp])).toBe('provisional')
      db.exec('UPDATE skin_ratings SET uncertainty = 101')
      expect(scopeState(db, [leader, runnerUp])).toBe('provisional')
    } finally {
      db.close()
    }
  })
})
