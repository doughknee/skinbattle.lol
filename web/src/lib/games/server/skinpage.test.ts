import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { skinShareText } from '../settle'

let db: DatabaseSync
vi.mock('./db', async (load) => ({
  ...(await load<typeof import('./db')>()),
  getDb: () => db,
}))
vi.mock('./catalog', async (load) => ({
  ...(await load<typeof import('./catalog')>()),
  ensureCatalog: async () => 'test',
}))
let cookie: string | undefined
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: () => cookie,
  setCookie: () => {},
}))

// A controlled facts snapshot: Akali 1-4 share the "Star Guardian" line with
// one Ahri skin and one unrated Lux, so the line spans champions.
const FACTS: Record<string, { cost: number | null; rarity: string | null; availability: string | null; sets: string[]; release: string | null }> = {
  '84001': { cost: 975, rarity: null, availability: 'Available', sets: ['Star Guardian'], release: '2016-01-01' },
  '84002': { cost: 1350, rarity: 'Epic', availability: 'Available', sets: ['Star Guardian'], release: '2018-01-01' },
  '84003': { cost: 1350, rarity: 'Epic', availability: 'Legacy', sets: ['Legacy', 'Star Guardian'], release: '2020-01-01' },
  '84004': { cost: 1820, rarity: 'Legendary', availability: 'Available', sets: ['Star Guardian'], release: '2023-01-01' },
  '84005': { cost: 750, rarity: null, availability: 'Available', sets: [], release: '2024-01-01' },
  '103001': { cost: 1350, rarity: 'Epic', availability: 'Available', sets: ['Star Guardian'], release: '2017-01-01' },
  '99001': { cost: 1350, rarity: 'Epic', availability: 'Available', sets: ['Star Guardian'], release: '2025-01-01' },
}
vi.mock('./facts', () => ({
  factsFor: (id: string) => FACTS[id] ?? null,
  skinSets: (id: string) => (FACTS[id]?.sets ?? []).filter((s) => s !== 'Legacy'),
}))

const { isNewRelease, skinPageState, skinPersonalTake } = await import('./skinpage')
const token = 'b'.repeat(32)

beforeEach(() => {
  cookie = undefined
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT);
    CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT, champion_name TEXT,
      num INTEGER, name TEXT, splash_url TEXT, tile_url TEXT, loadscreen_url TEXT,
      uncentered_splash_url TEXT);
    CREATE TABLE skin_ratings (skin_id TEXT PRIMARY KEY, rating REAL, uncertainty REAL,
      battles INTEGER, wins INTEGER, last_battle_at TEXT);
    CREATE TABLE user_skin_ratings (user_id TEXT, skin_id TEXT, rating REAL, battles INTEGER);
    CREATE TABLE game_users (id TEXT PRIMARY KEY, guest_token TEXT, logto_sub TEXT,
      merged_into TEXT, last_seen_at TEXT);
    CREATE TABLE game_events (id INTEGER PRIMARY KEY, user_id TEXT, game TEXT, type TEXT,
      payload TEXT, created_at TEXT);
    INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES
      ('84000', 'Akali', 'Akali', 0, 'Akali', '/a0.jpg'),
      ('84001', 'Akali', 'Akali', 1, 'Stinger Akali', '/a1.jpg'),
      ('84002', 'Akali', 'Akali', 2, 'Infernal Akali', '/a2.jpg'),
      ('84003', 'Akali', 'Akali', 3, 'Star Guardian Akali', '/a3.jpg'),
      ('84004', 'Akali', 'Akali', 4, 'K/DA Akali', '/a4.jpg'),
      ('84005', 'Akali', 'Akali', 5, 'Sashimi Akali', '/a5.jpg'),
      ('103001', 'Ahri', 'Ahri', 1, 'Star Guardian Ahri', '/h1.jpg'),
      ('99001', 'Lux', 'Lux', 1, 'Star Guardian Lux', '/l1.jpg'),
      ('11001', 'Solo', 'Solo', 1, 'Only Solo', '/s1.jpg');
    INSERT INTO skin_ratings VALUES
      ('84001', 1700.2, 80.4, 40, 25, NULL),
      ('84002', 1650, 90, 30, 15, NULL),
      ('84003', 1620.6, 100, 20, 10, NULL),
      ('84004', 1580, 110, 12, 5, NULL),
      ('103001', 1800, 70, 50, 30, NULL),
      ('11001', 1550, 120, 6, 3, NULL);
    INSERT INTO game_users VALUES ('me', '${token}', NULL, NULL, 'yesterday'),
      ('m2', NULL, 'sub', NULL, 'yesterday');
    INSERT INTO game_events (user_id, game, type, payload) VALUES
      ('me', 'quick-battle', 'battle_voted', '{"winnerId":"84003","loserId":"84004"}'),
      ('m2', 'quick-battle', 'battle_voted', '{"winnerId":"84002","loserId":"84003"}'),
      ('me', 'quick-battle', 'battle_voted', '{"winnerId":"84003","loserId":"84001"}');
    INSERT INTO user_skin_ratings VALUES
      ('me', '84003', 1720.4, 3), ('me', '84001', 1600, 2), ('me', '84004', 1500, 0),
      ('me', '103001', 1900, 4);
  `)
})
afterEach(() => db.close())

describe('skinPageState', () => {
  it('ranks the wardrobe leader with no leader or above card', async () => {
    const s = (await skinPageState('stinger-akali-84001'))!
    expect(s.championRank).toBe(1)
    expect(s.championRatedTotal).toBe(4)
    expect(s.championTotal).toBe(5)
    expect(s.rivals.leader).toBeNull()
    expect(s.rivals.above).toBeNull()
    expect(s.rivals.below).toMatchObject({ skinId: '84002', rank: 2, rating: 1650 })
    expect(s.community).toMatchObject({ rating: 1700, uncertainty: 80, rank: 2 })
  })

  it('gives a mid-pack skin rivals without duplicates and its line peers', async () => {
    const s = (await skinPageState('star-guardian-akali-84003'))!
    expect(s.championRank).toBe(3)
    expect(s.rivals.above).toMatchObject({ skinId: '84002', rank: 2, cost: 1350, rarity: 'Epic' })
    expect(s.rivals.below).toMatchObject({ skinId: '84004', rank: 4, rating: 1580 })
    expect(s.rivals.leader).toMatchObject({ skinId: '84001', rank: 1, championName: 'Akali' })
    const ids = [s.rivals.leader, s.rivals.above, s.rivals.below].map((r) => r?.skinId)
    expect(new Set(ids).size).toBe(3)
    // #2 does not repeat the leader as "#1 to beat".
    expect((await skinPageState('84002'))!.rivals.leader).toBeNull()

    expect(s.votersCount).toBe(2)
    expect(s.community?.h2hBattles).toBe(3)
    expect(s.related.map((r) => r.skinId)).toEqual(['84004', '84005', '84001', '84002'])
    expect(s.related[1]).toMatchObject({ skinId: '84005', rank: null, rating: null, cost: 750 })
    expect(s.related[0]).toMatchObject({ rank: 4, rating: 1580, rarity: 'Legendary' })

    expect(s.linePeers?.line).toBe('Star Guardian')
    expect(s.linePeers?.lineSlug).toBe('star-guardian')
    // Rated by rating desc, unrated last; never this skin.
    expect(s.linePeers?.skins.map((p) => p.skinId)).toEqual([
      '103001', '84001', '84002', '84004', '99001',
    ])
    expect(s.linePeers?.skins[0]).toMatchObject({ championName: 'Ahri', globalRank: 1, rating: 1800 })
    expect(s.linePeers?.skins.at(-1)).toMatchObject({ globalRank: null, rating: null })
  })

  it('reads an unrated skin honestly', async () => {
    const s = (await skinPageState('sashimi-akali-84005'))!
    expect(s.community).toBeNull()
    expect(s.championRank).toBeNull()
    expect(s.votersCount).toBe(0)
    expect(s.rivals).toEqual({ above: null, below: null, leader: null })
    expect(s.answer.confidence).toBe('empty')
    expect(s.related.length).toBe(4)
    expect(s.linePeers).toBeNull() // no line in the snapshot
  })

  it('handles a one-skin champion', async () => {
    const s = (await skinPageState('11001'))!
    expect(s.slug).toBe('only-solo-11001')
    expect(s.championTotal).toBe(1)
    expect(s.championRank).toBe(1)
    expect(s.related).toEqual([])
    expect(s.rivals).toEqual({ above: null, below: null, leader: null })
  })

  it('stays anonymous with a guest cookie present', async () => {
    cookie = token
    const s = await skinPageState('84003')
    expect(s).not.toHaveProperty('personal')
    expect(s).not.toHaveProperty('guestToken')
  })

  it('never shows a tied #1 as the #1 to beat, or two #1 cards', async () => {
    db.exec("UPDATE skin_ratings SET rating = 1700.2 WHERE skin_id = '84002'")
    const tied = (await skinPageState('84002'))!
    expect(tied.championRank).toBe(1)
    expect(tied.rivals.above).toMatchObject({ skinId: '84001', rank: 1 })
    expect(tied.rivals.leader).toBeNull()
    const first = (await skinPageState('84001'))!
    expect(first.championRank).toBe(1)
    expect(first.rivals.below).toMatchObject({ skinId: '84002', rank: 1 })
    expect(first.rivals.leader).toBeNull()
    // #3 behind a tied #1 pair: `above` is already a #1, so no leader card.
    const third = (await skinPageState('84003'))!
    expect(third.championRank).toBe(3)
    expect(third.rivals.above).toMatchObject({ skinId: '84002', rank: 1 })
    expect(third.rivals.leader).toBeNull()
    // Further down, the leader card returns exactly once.
    const fourth = (await skinPageState('84004'))!
    expect(fourth.rivals.above).toMatchObject({ skinId: '84003', rank: 3 })
    expect(fourth.rivals.leader).toMatchObject({ skinId: '84001', rank: 1 })
  })

  it('decides isNew on the server from the release age', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2024-01-10T12:00:00Z'))
      expect((await skinPageState('84005'))!.isNew).toBe(true) // 9 days old
      expect((await skinPageState('84004'))!.isNew).toBe(false) // a year old
      expect((await skinPageState('99001'))!.isNew).toBe(false) // not released yet
      expect((await skinPageState('11001'))!.isNew).toBe(false) // no facts
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns null for an unknown slug', async () => {
    expect(await skinPageState('no-such-skin')).toBeNull()
    expect(await skinPageState('nothing-424242')).toBeNull()
  })
})

describe('isNewRelease', () => {
  const day = 86_400_000
  const now = Date.parse('2024-01-22T00:00:00Z')
  it('is true from release day up to, not including, 21 days', () => {
    expect(isNewRelease('2024-01-22', now)).toBe(true) // age 0
    expect(isNewRelease('2024-01-02', now)).toBe(true) // 20 days
    expect(isNewRelease('2024-01-01', now)).toBe(false) // exactly 21 days
    expect(isNewRelease('2024-01-01', now - day)).toBe(true)
  })
  it('is false for future dates, missing and unparseable releases', () => {
    expect(isNewRelease('2024-01-23', now)).toBe(false) // negative age
    expect(isNewRelease(null, now)).toBe(false)
    expect(isNewRelease(undefined, now)).toBe(false)
    expect(isNewRelease('soon', now)).toBe(false)
  })
})

describe('skinPersonalTake', () => {
  it('reports the viewer’s own rating, gap and wardrobe rank without minting', async () => {
    expect(await skinPersonalTake('84003', token)).toEqual({
      rating: 1720,
      battles: 3,
      gap: 99, // 1720.4 vs the room's rounded 1621
      championRank: 1,
      championRated: 2,
      guestToken: token,
    })
    expect((await skinPersonalTake('84001', token))?.championRank).toBe(2)
  })

  it('is null for unknown viewers and skins they never battled', async () => {
    expect(await skinPersonalTake('84003', null)).toBeNull()
    expect(await skinPersonalTake('84003', 'c'.repeat(32))).toBeNull()
    expect(await skinPersonalTake('84004', token)).toBeNull() // 0 battles
    expect(await skinPersonalTake('84002', token)).toBeNull()
    expect(db.prepare('SELECT COUNT(*) AS c FROM game_users').get()).toEqual({ c: 2 })
  })
})

describe('skinShareText', () => {
  const base = {
    name: 'Star Guardian Akali',
    championName: 'Akali',
    championRank: 3,
    championTotal: 14,
    globalRank: 48,
    ratedTotal: 1971,
    battles: 56,
  }

  it('leads with the champion and global rank', () => {
    expect(skinShareText({ ...base, state: 'provisional' })).toBe(
      'Star Guardian Akali: #3 of 14 Akali skins, #48 of 1,971 overall.\n' +
        'Early ranking after 56 battles. Your vote could move it, no account needed:',
    )
    expect(skinShareText({ ...base, state: 'settled' })).toContain(
      'Settled after 56 battles. Think the community got it wrong?',
    )
  })

  it('handles one-skin champions and unrated skins', () => {
    expect(skinShareText({ ...base, championTotal: 1, championRank: 1, battles: 1, state: 'provisional' }))
      .toContain("Akali's only skin, #48 of 1,971 overall.\nEarly ranking after 1 battle.")
    const empty = skinShareText({ ...base, championRank: null, globalRank: null, battles: 0, state: 'empty' })
    expect(empty).toBe(
      "Star Guardian Akali hasn't been through a battle yet. Cast the first vote, no account needed:",
    )
  })

  it('never uses an em dash', () => {
    for (const state of ['settled', 'provisional', 'empty'] as const) {
      expect(skinShareText({ ...base, state })).not.toMatch(/\u2014/)
    }
  })
})
