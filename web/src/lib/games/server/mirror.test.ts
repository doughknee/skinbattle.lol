import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let db: DatabaseSync
vi.mock('./db', async (load) => ({
  ...(await load<typeof import('./db')>()),
  getDb: () => db,
}))
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: () => undefined,
  setCookie: () => {
    throw new Error('Mirror must not issue cookies')
  },
}))

const { mirrorState, mirrorTierPage } = await import('./mirror')
const token = 'a'.repeat(32)

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE game_users (id TEXT PRIMARY KEY, guest_token TEXT, logto_sub TEXT, merged_into TEXT, last_seen_at TEXT);
    CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT, champion_name TEXT, num INTEGER, name TEXT, splash_url TEXT);
    CREATE TABLE user_skin_ratings (user_id TEXT, skin_id TEXT, rating REAL, battles INTEGER);
    CREATE TABLE skin_ratings (skin_id TEXT, rating REAL, battles INTEGER);
    CREATE TABLE game_events (user_id TEXT, puzzle_date TEXT, game TEXT, type TEXT);
    INSERT INTO game_users VALUES ('me', '${token}', NULL, NULL, 'yesterday');
    INSERT INTO catalog_skins VALUES
      ('99000', 'Lux', 'Lux', 0, 'Lux', ''),
      ('99007', 'Lux', 'Lux', 7, 'Elementalist Lux', ''),
      ('other', 'Lux', 'Lux', 8, 'Other Lux', ''),
      ('unrated', 'Lux', 'Lux', 9, 'Unrated Lux', ''),
      ('untouched', 'Ahri', 'Ahri', 1, 'Other Ahri', '');
    INSERT INTO user_skin_ratings VALUES
      ('me', '99007', 1650.6, 5), ('me', 'other', 1400, 1),
      ('me', '99000', 1700, 3), ('me', 'unrated', 1500, 0);
    INSERT INTO skin_ratings VALUES ('99007', 1530.4, 12);
    INSERT INTO game_events VALUES ('me', '2026-12-01', 'quick-battle', 'battle_voted');
  `)
})
afterEach(() => db.close())

describe('mirrorState', () => {
  it('enriches personal tiers without writing and subtracts the displayed ratings', async () => {
    db.exec('PRAGMA query_only = ON')
    const state = await mirrorState(token)
    expect(state).toMatchObject({
      guestToken: token,
      totalBattles: 1,
      skinsRated: 2,
      catalogTotal: 4,
      championsTouched: 1,
      championsTotal: 2,
      championTotals: { Lux: 3 },
      completion: [{ championId: 'Lux', rated: 2, total: 3 }],
      completionMore: 0,
      contrarian: [{ skinId: '99007', gap: 121, communityRank: 1 }],
    })
    expect(state.tiers.map((t) => t.tier)).toEqual(['S', 'A', 'B', 'C', 'D'])
    expect(state.tiers[0].skins).toMatchObject([
      {
        skinId: '99007',
        rating: 1651,
        communityRating: 1530,
        communityBattles: 12,
        gap: 121,
        cost: 3250,
        lines: ['Elementalist'],
      },
    ])
    expect(state.tiers[4].skins).toMatchObject([
      {
        skinId: 'other',
        communityRating: null,
        communityBattles: 0,
        gap: null,
        cost: null,
        lines: [],
      },
    ])
    expect(state.championTotals).toEqual({ Lux: 3 })
  })

  it('bounds a heavy profile and pages tied scores in stable order without losing skins', async () => {
    const insert = db.prepare("INSERT INTO catalog_skins VALUES (?, 'Lux', 'Lux', 1, ?, '')")
    const rate = db.prepare("INSERT INTO user_skin_ratings VALUES ('me', ?, 1520, 1)")
    const ids = Array.from({ length: 503 }, (_, i) => `extra-${i}`)
    for (const id of ids) {
      insert.run(id, id)
      rate.run(id)
    }
    db.exec('PRAGMA query_only = ON')
    const state = await mirrorState(token)
    expect(state.tiers.map((t) => t.total)).toEqual([1, 503, 0, 0, 1])
    expect(state.skinsRated).toBe(505)
    expect(state.mostRated.champion[0].rated).toBe(505)
    expect(state.tiers[1].hasMore).toBe(true)
    expect(state.tiers[1].skins).toHaveLength(24)
    const seen = state.tiers[1].skins.map((s) => s.skinId)
    for (let offset = 24; offset < ids.length; offset += 24) {
      const page = mirrorTierPage('A', offset, token)
      expect(page.total).toBe(ids.length)
      expect(page.skins).toHaveLength(Math.min(24, ids.length - offset))
      seen.push(...page.skins.map((s) => s.skinId))
      expect(page.hasMore).toBe(seen.length < ids.length)
    }
    expect(seen).toEqual(ids.sort())
    expect(mirrorTierPage('A', 999, token)).toMatchObject({ total: 503, skins: [], hasMore: false })
    expect(mirrorTierPage('A', 0, 'b'.repeat(32))).toMatchObject({ total: 0, skins: [] })
    for (const tier of ['S', 'D'] as const) {
      expect(mirrorTierPage(tier, 0, token)).toEqual(state.tiers.find((t) => t.tier === tier))
    }
  })

  it('clamps direct tier page inputs before slicing and computing hasMore', () => {
    for (let i = 0; i < 25; i++) {
      const id = `skin-${i}`
      db.prepare("INSERT INTO catalog_skins VALUES (?, 'Lux', 'Lux', 1, ?, '')").run(id, id)
      db.prepare("INSERT INTO user_skin_ratings VALUES ('me', ?, 1500, 1)").run(id)
    }
    const first = mirrorTierPage('B', 0, token)
    expect(first.skins).toHaveLength(24)
    expect(first.hasMore).toBe(true)
    for (const limit of [-1, 0]) {
      const page = mirrorTierPage('B', 0, token, limit)
      expect(page.skins).toEqual(first.skins.slice(0, 1))
      expect(page.hasMore).toBe(true)
    }
    for (const limit of [100000, NaN, Infinity]) {
      expect(mirrorTierPage('B', -100, token, limit)).toEqual(first)
      expect(mirrorTierPage('B', 1, token, limit).hasMore).toBe(false)
    }
    expect(mirrorTierPage('B', NaN, token)).toEqual(first)
    expect(mirrorTierPage('B', 23.9, token, 1.9).hasMore).toBe(true)
    expect(() => mirrorTierPage('X' as never, 0, token)).toThrow(RangeError)
  })

  it('keeps negative gaps consistent between the inspector and contrarian takes', async () => {
    db.exec(`
      UPDATE user_skin_ratings SET rating = 1924.2 WHERE skin_id = '99007';
      UPDATE skin_ratings SET rating = 2081.4 WHERE skin_id = '99007';
      PRAGMA query_only = ON;
    `)
    const state = await mirrorState(token)
    const skin = state.tiers[0].skins[0]
    expect(skin.gap).toBe(-157)
    expect(skin.gap).toBe(skin.rating - skin.communityRating!)
    expect(state.contrarian[0].gap).toBe(skin.gap)
  })

  it('keeps all touched totals beyond the legacy completion cap', async () => {
    for (let i = 0; i < 12; i++) {
      const id = `champ${i}`
      db.prepare("INSERT INTO catalog_skins VALUES (?, ?, ?, 1, ?, '')").run(id, id, id, id)
      db.prepare("INSERT INTO user_skin_ratings VALUES ('me', ?, 1500, 1)").run(id)
    }
    db.exec('PRAGMA query_only = ON')
    const state = await mirrorState(token)
    expect(state.completion).toHaveLength(12)
    expect(state.completionMore).toBe(1)
    expect(state.completion.some((c) => c.championId === 'Lux')).toBe(false)
    expect(Object.keys(state.championTotals)).toHaveLength(13)
    expect(state.championTotals.Lux).toBe(3)
    expect(state.championTotals.champ0).toBe(1)
  })

  it.each([undefined, 'b'.repeat(32)])('never mints a guest for token %s', async (restore) => {
    db.exec('PRAGMA query_only = ON')
    expect(await mirrorState(restore)).toMatchObject({
      guestToken: '',
      tier: 'guest',
      tiers: [],
      skinsRated: 0,
      championTotals: {},
      catalogTotal: 4,
      championsTotal: 2,
    })
    expect(db.prepare('SELECT COUNT(*) AS n FROM game_users').get()?.n).toBe(1)
  })
})
