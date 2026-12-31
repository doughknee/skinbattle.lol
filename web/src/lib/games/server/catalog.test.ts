// The counts every public page prints, tested against one fixture that has
// every way the numbers went wrong in production on 2026-09-11:
//
//   - the home page said 2,116 "skins to rank" (the Go API's copy, base looks
//     included) against 1,941 "in the catalog" two sections down;
//   - /champions gave Ahri 21 skins, /champions/ahri gave her 20;
//   - /methodology said 1,944 skins had battle data in a catalog of 1,941
//     (seven rating rows for skins a sync had dropped);
//   - /skins listed 1,943 while the rankings counted 1,941 (the two catalogs
//     had synced Community Dragon at different moments).
//
// Every one of those is a relationship between two helpers in catalog.ts and
// ratings.ts. This pins the relationships, not the production numbers.

import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import snapshot from '../../search/__fixtures__/catalog.json'
import {
  allCatalogSkins,
  catalogFingerprint,
  catalogSkinTotal,
  catalogState,
  championCount,
  championRoster,
  championSkins,
  championsCatalogState,
  championWardrobe,
  setMeta,
  skinsCatalogState,
} from './catalog'
import { droughtIndex } from './insights'
import { ratedCount } from './ratings'
import { bumpCatalogVersion } from './snapshotCache'

let wardrobeDb: DatabaseSync
vi.mock('./db', () => ({ getDb: () => wardrobeDb }))

function db(): DatabaseSync {
  const d = new DatabaseSync(':memory:')
  d.exec(`CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT NOT NULL,
    champion_name TEXT NOT NULL, num INTEGER NOT NULL, name TEXT NOT NULL,
    splash_url TEXT NOT NULL, tile_url TEXT, loadscreen_url TEXT,
    uncentered_splash_url TEXT);
   CREATE TABLE skin_ratings (skin_id TEXT PRIMARY KEY, rating REAL NOT NULL,
    uncertainty REAL NOT NULL, battles INTEGER NOT NULL DEFAULT 0,
    wins INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
    last_battle_at TEXT);`)
  return d
}

const skin = (d: DatabaseSync, champion: string, num: number) =>
  d
    .prepare(
      'INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES (?,?,?,?,?,?)',
    )
    .run(
      `${champion}-${num}`,
      champion,
      champion,
      num,
      num === 0 ? 'default' : `${champion} ${num}`,
      `http://x/${champion}-${num}.jpg`,
    )

const rating = (d: DatabaseSync, id: string, battles = 5) =>
  d
    .prepare(
      'INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, wins, updated_at) VALUES (?,?,?,?,?,?)',
    )
    .run(id, 1500, 80, battles, 2, '2026-09-11T00:00:00.000Z')

// Three champions: Ahri with a base look and three skins, Lux with a base
// look and one skin, and a Zaahen-style newcomer with only a base look.
function fixture(): DatabaseSync {
  const d = db()
  skin(d, 'Ahri', 0)
  skin(d, 'Ahri', 1)
  skin(d, 'Ahri', 2)
  skin(d, 'Ahri', 3)
  skin(d, 'Lux', 0)
  skin(d, 'Lux', 1)
  skin(d, 'Newcomer', 0)
  // Battle data: two Ahri skins and Lux's one, plus the two kinds of row
  // that must never count - a base look someone placed on a Tier Drop
  // board, and an orphan for a skin the catalog no longer has.
  rating(d, 'Ahri-1')
  rating(d, 'Ahri-2')
  rating(d, 'Lux-1')
  rating(d, 'Ahri-0')
  rating(d, 'gone-7')
  return d
}

describe('one definition of "skin"', () => {
  it('is a catalog row with num != 0, everywhere', () => {
    const d = fixture()
    expect(catalogSkinTotal(d)).toBe(4)
    expect(allCatalogSkins(d)).toHaveLength(4)
    expect(allCatalogSkins(d).every((s) => s.num !== 0)).toBe(true)
  })

  it('counts a champion only when it has a skin to rank', () => {
    const d = fixture()
    expect(championCount(d)).toBe(2)
    expect(championRoster(d).map((r) => r.championId)).toEqual(['Ahri', 'Lux'])
  })
})

describe('the champion directory and the champion page agree', () => {
  // /champions prints roster.skinCount on the card; /champions/$id counts
  // championSkins(). Ahri 21 vs 20 was the two being computed differently.
  it('gives every champion the same count on the card and on the page', () => {
    const d = fixture()
    for (const entry of championRoster(d)) {
      expect(entry.skinCount).toBe(championSkins(d, entry.championId).length)
    }
  })

  it('sums the roster to the catalog total', () => {
    const d = fixture()
    const sum = championRoster(d).reduce((n, r) => n + r.skinCount, 0)
    expect(sum).toBe(catalogSkinTotal(d))
  })

  it('leads each card with the base look', () => {
    const d = fixture()
    const ahri = championRoster(d).find((r) => r.championId === 'Ahri')!
    expect(ahri.splashUrl).toBe('http://x/Ahri-0.jpg')
  })
})

describe('catalog views and championWardrobe', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Still August 1 in Chicago. UTC instants alone would give an extra day.
    vi.setSystemTime(new Date('2025-08-02T03:00:00Z'))
    wardrobeDb = fixture()
    wardrobeDb.exec(`
      CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE game_events (id INTEGER PRIMARY KEY);
    `)
    setMeta(wardrobeDb, 'dd_version', 'test')
    setMeta(wardrobeDb, 'catalog_rev', 'cdragon-1')
    setMeta(wardrobeDb, 'synced_at', new Date().toISOString())
  })

  afterEach(() => {
    wardrobeDb.close()
    vi.useRealTimers()
  })

  it('shares one enriched snapshot but sends only the requested lens', async () => {
    wardrobeDb.exec(`
      UPDATE catalog_skins SET id = '103088', name = 'First' WHERE id = 'Ahri-1';
      UPDATE catalog_skins SET id = '103089', name = 'Second' WHERE id = 'Ahri-2';
      UPDATE catalog_skins SET id = '103007' WHERE id = 'Ahri-3';
      UPDATE skin_ratings SET skin_id = '103088', rating = 1500.51 WHERE skin_id = 'Ahri-1';
      UPDATE skin_ratings SET skin_id = '103089', rating = 1500.99 WHERE skin_id = 'Ahri-2';
      UPDATE skin_ratings SET battles = 0 WHERE skin_id = 'Lux-1';
      UPDATE skin_ratings SET rating = 2000 WHERE skin_id IN ('gone-7', 'Ahri-0');
    `)
    const { champions, skins } = await catalogState()
    expect(champions).toHaveLength(2)
    expect(champions[0]).toMatchObject({
      championId: 'Ahri', skinCount: 3, ratedCount: 2, droughtDays: 2, lastSkinDate: '2025-07-30',
      topSkin: { id: '103089', name: 'Second', slug: 'second-103089', rating: 1501, rank: 1 },
    })
    expect(champions[1]).toMatchObject({
      championId: 'Lux', skinCount: 1, ratedCount: 0, droughtDays: null, lastSkinDate: null, topSkin: null,
    })
    expect(skins[0]).toMatchObject({
      id: '103088', rating: 1501, rank: 2, release: '2025-07-30', cost: 1820,
      rarity: 'Legendary', availability: 'Available', sets: ['Spirit Blossom Springs'],
    })
    expect(skins[2]).toMatchObject({ rating: null, rank: null })
    expect((await championWardrobe('ahri'))?.skins).toEqual(skins.slice(0, 3))
    const roster = await championsCatalogState()
    const directory = await skinsCatalogState()
    expect(roster).toEqual({ champions, totalSkins: 4 })
    expect(directory).toEqual({
      skins, championCount: 2, years: ['2025', '2016'],
      skinLines: [
        { slug: 'arcade-heroes', name: 'Arcade: Heroes', count: 1 },
        { slug: 'spirit-blossom-springs', name: 'Spirit Blossom Springs', count: 2 },
      ],
    })
    expect(roster.champions[0]).toBe(champions[0])
    expect(directory.skins[0]).toBe(skins[0])
    directory.skins.pop()
    expect((await skinsCatalogState()).skins).toHaveLength(4)
  })

  it('refreshes both lenses after a rating event even when totals stay the same', async () => {
    wardrobeDb.exec("UPDATE skin_ratings SET rating = 1600 WHERE skin_id = 'Ahri-1'")
    expect((await championsCatalogState()).champions[0].topSkin?.id).toBe('Ahri-1')
    wardrobeDb.exec(`
      UPDATE skin_ratings SET rating = 1500 WHERE skin_id = 'Ahri-1';
      UPDATE skin_ratings SET rating = 1600 WHERE skin_id = 'Ahri-2';
      INSERT INTO game_events VALUES (1);
    `)
    expect((await skinsCatalogState()).skins[1]).toMatchObject({ rating: 1600, rank: 1 })
    expect((await championsCatalogState()).champions[0].topSkin?.id).toBe('Ahri-2')
    expect((await championWardrobe('Ahri'))?.skins[0].rating).toBe(1500)
  })

  it('invalidates on an equal-size import and at the puzzle day boundary inside the TTL', async () => {
    vi.setSystemTime(new Date('2025-08-02T04:59:59Z'))
    expect((await skinsCatalogState()).years).toEqual([])
    wardrobeDb.exec("UPDATE catalog_skins SET id = '103088' WHERE id = 'Ahri-1'")
    bumpCatalogVersion(wardrobeDb)
    expect((await championsCatalogState()).champions[0].droughtDays).toBe(2)
    vi.advanceTimersByTime(1_000)
    expect((await championsCatalogState()).champions[0].droughtDays).toBe(3)
    const before = await catalogState()
    vi.advanceTimersByTime(30_000)
    expect((await catalogState()).skins[0]).not.toBe(before.skins[0])
  })

  it('adds verified facts, keeping Legacy out of skin lines', async () => {
    wardrobeDb.exec(`
      UPDATE catalog_skins SET id = '103007', name = 'Arcade Ahri' WHERE id = 'Ahri-1';
      UPDATE catalog_skins SET id = '103002' WHERE id = 'Ahri-2';
    `)
    const wardrobe = await championWardrobe('ahri')
    expect(wardrobe?.skins).toHaveLength(3)
    expect(wardrobe?.skins[0]).toMatchObject({
      name: 'Arcade Ahri', cost: 1350, rarity: 'Epic', release: '2016-08-24',
      availability: 'Available', sets: ['Arcade: Heroes'],
    })
    expect(wardrobe?.skins[1].sets).toEqual([])
    expect((await skinsCatalogState()).skinLines.map((line) => line.name)).toEqual(['Arcade: Heroes'])
    expect(wardrobe?.skins[2]).toMatchObject({
      cost: null, rarity: null, release: null, availability: null, sets: [],
    })
  })

  it('matches the Drought Index across tied dates, undated skins and the day boundary', async () => {
    wardrobeDb.exec(`
      UPDATE catalog_skins SET id = '103088', name = 'First' WHERE id = 'Ahri-1';
      UPDATE catalog_skins SET id = '103089' WHERE id = 'Ahri-2';
      UPDATE catalog_skins SET id = '103007' WHERE id = 'Ahri-3';
    `)
    const wardrobe = await championWardrobe('Ahri')
    expect(wardrobe?.drought).toEqual({
      days: 2, lastSkinName: 'First', lastSkinSlug: 'first-103088', lastSkinDate: '2025-07-30',
    })
    expect((await droughtIndex()).rows[0]).toMatchObject(wardrobe!.drought!)
    vi.setSystemTime(new Date('2025-07-29T12:00:00Z'))
    expect((await championWardrobe('Ahri'))?.drought?.days).toBe(0)
    expect((await championsCatalogState()).champions[0].droughtDays).toBe(0)
  })

  it('has no drought for undated skins or a base look alone', async () => {
    expect((await championWardrobe('Lux'))?.drought).toBeNull()
    expect((await championWardrobe('Newcomer'))?.drought).toBeNull()
    expect(await championWardrobe('Missing')).toBeNull()
  })
})

describe('every champion in a real catalog', () => {
  // The fixture above pins the relationship on three champions; this runs it
  // over a full catalog snapshot - every champion and every skin of one
  // patch, base looks included (the search fixture) - so a champion-shaped
  // edge the toy lacks (a one-skin wardrobe, an id the display name differs
  // from, a champion whose base row sorts last) cannot slip past. The
  // expected count per champion is taken from the snapshot directly, not
  // from any helper under test.
  const d = db()
  const insert = d.prepare(
    'INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES (?,?,?,?,?,?)',
  )
  const expected = new Map<string, number>()
  for (const s of snapshot.skins) {
    insert.run(s.id, s.championId, s.championName, s.num, s.name, `http://x/${s.id}.jpg`)
    if (s.num !== 0) expected.set(s.championId, (expected.get(s.championId) ?? 0) + 1)
  }

  it('is a full roster, not a sample', () => {
    expect(expected.size).toBeGreaterThan(160)
    expect(championRoster(d).map((r) => r.championId)).toEqual([...expected.keys()].sort())
    expect(championCount(d)).toBe(expected.size)
  })

  it('prints the same count on every card and its champion page', () => {
    const wrong = championRoster(d)
      .filter((r) => r.skinCount !== championSkins(d, r.championId).length)
      .map((r) => r.championId)
    expect(wrong).toEqual([])
  })

  it('counts exactly the non-base rows of every champion, summing to the catalog', () => {
    const wrong = championRoster(d)
      .filter((r) => r.skinCount !== expected.get(r.championId))
      .map((r) => `${r.championId}: ${r.skinCount} vs ${expected.get(r.championId)}`)
    expect(wrong).toEqual([])
    const total = [...expected.values()].reduce((a, b) => a + b, 0)
    expect(catalogSkinTotal(d)).toBe(total)
    expect(championRoster(d).reduce((n, r) => n + r.skinCount, 0)).toBe(total)
    expect(allCatalogSkins(d)).toHaveLength(total)
  })
})

describe('rated + awaiting = total', () => {
  // The relationship /rankings/all prints ("N ranked, M still waiting for a
  // first vote", together the catalog) and the one /methodology can never
  // invert (more skins with battle data than skins).
  it('never counts more rated skins than the catalog has', () => {
    const d = fixture()
    const total = catalogSkinTotal(d)
    const rated = ratedCount(d)
    const awaiting = allCatalogSkins(d).filter(
      (s) =>
        !d
          .prepare('SELECT 1 FROM skin_ratings WHERE skin_id = ? AND battles > 0')
          .get(s.id),
    ).length
    expect(rated).toBe(3)
    expect(rated).toBeLessThanOrEqual(total)
    expect(rated + awaiting).toBe(total)
  })

  it('ignores the orphan and the rated base look', () => {
    const d = fixture()
    // Five rating rows exist; only three describe a skin anyone can open.
    expect(
      (d.prepare('SELECT COUNT(*) AS c FROM skin_ratings').get() as { c: number }).c,
    ).toBe(5)
    expect(ratedCount(d)).toBe(3)
  })
})

describe('the catalog re-imports when Community Dragon changes', () => {
  // The bug: both catalogs keyed their re-import on the Data Dragon version,
  // while the skin list comes from Community Dragon, which updates on its own
  // clock. Production ran a patch behind on two skins. The fingerprint is
  // what ensureCatalog now compares.
  const champions = { Ahri: { id: 'Ahri', key: '103', name: 'Ahri' } }
  const skins = {
    '103000': { id: 103000, isBase: true, name: 'Ahri', splashPath: null, uncenteredSplashPath: null, tilePath: null, loadScreenPath: null },
    '103001': { id: 103001, isBase: false, name: 'Dynasty Ahri', splashPath: null, uncenteredSplashPath: null, tilePath: null, loadScreenPath: null },
  }

  it('is stable for the same upstream content', () => {
    expect(catalogFingerprint(champions, skins)).toBe(
      catalogFingerprint(champions, { ...skins }),
    )
  })

  it('changes when a skin is added', () => {
    const more = {
      ...skins,
      '103090': { ...skins['103001'], id: 103090, name: 'Risen Legend Ahri' },
    }
    expect(catalogFingerprint(champions, more)).not.toBe(
      catalogFingerprint(champions, skins),
    )
  })

  it('changes when a skin is renamed', () => {
    const renamed = {
      ...skins,
      '103001': { ...skins['103001'], name: 'Dynasty Ahri (2026)' },
    }
    expect(catalogFingerprint(champions, renamed)).not.toBe(
      catalogFingerprint(champions, skins),
    )
  })

  it('ignores skins whose champion Data Dragon does not list, like the import does', () => {
    const stray = {
      ...skins,
      '999001': { ...skins['103001'], id: 999001, name: 'Unreleased' },
    }
    expect(catalogFingerprint(champions, stray)).toBe(
      catalogFingerprint(champions, skins),
    )
  })
})
