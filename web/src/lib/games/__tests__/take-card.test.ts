import { DatabaseSync } from 'node:sqlite'
import { getCookie, setCookie } from '@tanstack/react-start/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildTakeShareText, personalTakeState } from '../server/takeCard'

let db: DatabaseSync
const token = 'a'.repeat(32)
vi.mock('../server/db', () => ({ getDb: () => db }))
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: vi.fn(),
  setCookie: vi.fn(),
}))

beforeEach(() => {
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE game_users (id TEXT, guest_token TEXT, logto_sub TEXT, merged_into TEXT, last_seen_at TEXT);
    CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, champion_id TEXT, champion_name TEXT, num INTEGER, name TEXT, splash_url TEXT);
    CREATE TABLE game_events (user_id TEXT, game TEXT, type TEXT, payload TEXT);
    CREATE TABLE user_skin_ratings (user_id TEXT, skin_id TEXT, rating REAL, battles INTEGER);
    CREATE TABLE skin_ratings (skin_id TEXT, rating REAL, battles INTEGER);
    INSERT INTO game_users VALUES ('me', '${token}', NULL, NULL, 'before');
    INSERT INTO catalog_skins VALUES
      ('0', 'Akali', 'Akali', 0, 'Base', '/0.jpg'),
      ('1', 'Akali', 'Akali', 1, 'Prestige Coven Akali', '/1.jpg'),
      ('2', 'Akali', 'Akali', 2, 'True Damage Akali', '/2.jpg'),
      ('3', 'Akali', 'Akali', 3, 'Coven Akali', '/3.jpg'),
      ('4', 'Akali', 'Akali', 4, 'Infernal Akali', '/4.jpg'),
      ('5', 'Akali', 'Akali', 5, 'Blood Moon Akali', '/5.jpg'),
      ('6', 'Akali', 'Akali', 6, 'K/DA ALL OUT Akali', '/6.jpg'),
      ('7', 'Lux', 'Lux', 1, 'Star Guardian Lux', '/7.jpg'),
      ('8', 'Lux', 'Lux', 2, 'Cosmic Lux', '/8.jpg');
    INSERT INTO skin_ratings VALUES
      ('0', 2000, 1), ('1', 1700, 1), ('2', 1600, 1), ('3', 1600, 1),
      ('4', 1500, 1), ('5', 1400, 1), ('6', 1300, 1), ('7', 1800, 1), ('8', 1900, 0);
    INSERT INTO user_skin_ratings VALUES
      ('me', '0', 2000, 1), ('me', '1', 1400, 1), ('me', '2', 1500, 3),
      ('me', '5', 1500, 2), ('me', '6', 1600, 4), ('me', '7', 1700, 2),
      ('me', '8', 1800, 0), ('other', '3', 1900, 1);
    INSERT INTO game_events VALUES
      ('me', 'quick-battle', 'battle_voted', 'malformed'),
      ('me', 'quick-battle', 'battle_undone', '{"winnerId":"1"}'),
      ('me', 'other', 'battle_voted', '{"winnerId":"1"}'),
      ('other', 'quick-battle', 'battle_voted', '{"winnerId":"1"}');
  `)
  const vote = db.prepare(
    "INSERT INTO game_events VALUES ('me', 'quick-battle', 'battle_voted', ?)",
  )
  for (const [winnerId, loserId] of ['61', '62', '65', '25', '21', '67', '72', '78', '07']) {
    vote.run(JSON.stringify({ winnerId, loserId }))
  }
})
afterEach(() => db.close())

describe('personalTakeState', () => {
  it('recognizes guests by cookie first or backup token with only SELECTs and no cookie refresh', async () => {
    const backup = 'b'.repeat(32)
    db.exec(`
      INSERT INTO game_users VALUES ('other', '${backup}', NULL, NULL, 'before');
      PRAGMA query_only = ON;
    `)
    vi.mocked(getCookie).mockReturnValueOnce(token)
    expect((await personalTakeState(backup, 'akali')).picksInScope).toBe(7)
    expect((await personalTakeState(token, 'akali')).picksInScope).toBe(7)
    expect(setCookie).not.toHaveBeenCalled()
  })

  it('ranks within the wardrobe, counts either fighter once and breaks ties consistently', async () => {
    const take = await personalTakeState(token, ' AkALi ')
    expect(take).toMatchObject({
      championSlug: 'akali',
      championName: 'Akali',
      picksInScope: 7,
      poolSize: 6,
      exactMatches: 1,
      top3Overlap: 1,
      yourTop3: [
        { skinId: '6', splashUrl: '/6.jpg', yourRank: 1, communityRank: 6, rankDiff: 5 },
        { skinId: '2', yourRank: 2, communityRank: 2, rankDiff: 0 },
        { skinId: '5', yourRank: 3, communityRank: 5, rankDiff: 2 },
      ],
      communityTop3: [
        { skinId: '1', communityRank: 1, communityTied: false },
        { skinId: '2', communityRank: 2, communityTied: true },
        { skinId: '3', communityRank: 2, communityTied: true },
      ],
      hotTake: { skinName: 'K/DA ALL OUT Akali', yourRank: 1, communityRank: 6 },
    })
    expect(db.prepare('SELECT last_seen_at FROM game_users').get()?.last_seen_at).toBe('before')
    const text = buildTakeShareText(take)
    expect(text).toBe(`My Akali Top 3 on SkinBattle (after 7 duels):
1. K/DA ALL OUT Akali (Community #6)
2. True Damage Akali (Community T#2)
3. Blood Moon Akali (Community #5)
Community #1: Prestige Coven Akali · Overlap: 1/3
Vote yours: https://skinbattle.lol/battle?champion=akali`)
    expect(text).not.toContain('—')
  })

  it('uses all vote events globally and falls back for unusable scopes', async () => {
    const take = await personalTakeState(token)
    expect(take).toMatchObject({
      championSlug: null,
      championName: null,
      picksInScope: 10,
      poolSize: 8,
      top3Overlap: 2,
      hotTake: { skinName: 'K/DA ALL OUT Akali', yourRank: 2, communityRank: 7 },
    })
    for (const slug of ['unknown', 'bad-slug', '']) {
      expect(await personalTakeState(token, slug)).toEqual(take)
    }
    const text = buildTakeShareText(take)
    expect(text).toBe(`My League Skin Top 3 on SkinBattle (after 10 duels):
1. Star Guardian Lux (Community #1)
2. K/DA ALL OUT Akali (Community #7)
3. True Damage Akali (Community T#3)
Community #1: Star Guardian Lux · Overlap: 2/3
Vote yours: https://skinbattle.lol/battle`)
    expect(text).not.toContain('—')
  })

  it('reports a flipped winner as a disagreement in a two-skin wardrobe', async () => {
    db.exec(`
      UPDATE skin_ratings SET battles = 1 WHERE skin_id = '8';
      UPDATE user_skin_ratings SET battles = 1, rating = 1600 WHERE skin_id = '8';
    `)
    const take = await personalTakeState(token, 'lux')
    expect(take).toMatchObject({
      poolSize: 2,
      exactMatches: 0,
      top3Overlap: 0,
      hotTake: { skinName: 'Star Guardian Lux', yourRank: 1, communityRank: 2 },
    })
    const text = buildTakeShareText(take)
    expect(text).toContain('My Lux Top 2 on SkinBattle')
    expect(text).toContain('Community #1: Cosmic Lux · Flipped #1')
    expect(text).not.toContain('Overlap')
  })

  it('reports a split when both skins share the community lead', async () => {
    db.exec(`
      UPDATE skin_ratings SET battles = 1, rating = 1800 WHERE skin_id = '8';
      UPDATE user_skin_ratings SET battles = 1 WHERE skin_id = '8';
    `)
    const take = await personalTakeState(token, 'lux')
    expect(take.communityTop3).toMatchObject([
      { communityRank: 1, communityTied: true },
      { communityRank: 1, communityTied: true },
    ])
    expect(take.hotTake).toBeNull()
    expect(buildTakeShareText(take)).toContain('Community T#1: Star Guardian Lux · Community split')
  })

  it('reports a split when the personal winner has no community rank', async () => {
    db.exec("UPDATE user_skin_ratings SET battles = 1 WHERE skin_id = '8'")
    const take = await personalTakeState(token, 'lux')
    expect(take.yourTop3[0].communityRank).toBeNull()
    expect(buildTakeShareText(take)).toContain('Community #1: Star Guardian Lux · Community split')
  })

  it('recognizes an exact match in a two-skin wardrobe', async () => {
    db.exec(`
      UPDATE skin_ratings SET battles = 1 WHERE skin_id = '8';
      UPDATE user_skin_ratings SET battles = 1 WHERE skin_id = '8';
    `)
    const take = await personalTakeState(token, 'lux')
    expect(take).toMatchObject({ poolSize: 2, exactMatches: 2, top3Overlap: 2, hotTake: null })
    expect(buildTakeShareText(take)).toContain('Community #1: Cosmic Lux · Exact match')
  })

  it('compares positions when a three-skin wardrobe fills the podium', async () => {
    db.exec(`
      DELETE FROM catalog_skins WHERE id IN ('3', '4', '5');
      UPDATE user_skin_ratings SET rating = 1700 WHERE skin_id = '6';
    `)
    const reversed = await personalTakeState(token, 'akali')
    expect(reversed).toMatchObject({
      poolSize: 3, exactMatches: 1, top3Overlap: 1,
      yourTop3: [{ communityRank: 3 }, { communityRank: 2 }, { communityRank: 1 }],
    })
    expect(buildTakeShareText(reversed)).toContain('Order match: 1/3')
    expect(buildTakeShareText(reversed)).not.toContain('Overlap:')

    db.exec(`
      UPDATE user_skin_ratings SET rating = 1800 WHERE skin_id = '1';
      UPDATE user_skin_ratings SET rating = 1400 WHERE skin_id = '6';
    `)
    const exact = await personalTakeState(token, 'akali')
    expect(exact).toMatchObject({ poolSize: 3, exactMatches: 3, top3Overlap: 3 })
    expect(buildTakeShareText(exact)).toContain('Community #1: Prestige Coven Akali · Exact order')
  })

  it('labels a tie for third but only counts the visible podium toward overlap and exact order', async () => {
    db.exec(`
      UPDATE skin_ratings SET rating = 1500 WHERE skin_id = '3';
      UPDATE user_skin_ratings SET rating = 1800 WHERE skin_id = '1';
      UPDATE user_skin_ratings SET rating = 1750 WHERE skin_id = '2';
      INSERT INTO user_skin_ratings VALUES ('me', '4', 1700, 1);
    `)
    const take = await personalTakeState(token, 'akali')
    expect(take.communityTop3).toHaveLength(3)
    expect(take.communityTop3.map((s) => s.skinId)).toEqual(['1', '2', '3'])
    expect(take.communityTop3[2]).toMatchObject({ communityRank: 3, communityTied: true })
    expect(take.yourTop3[2]).toMatchObject({
      skinId: '4', yourRank: 3, communityRank: 3, communityTied: true, rankDiff: 0,
    })
    expect(take).toMatchObject({ top3Overlap: 2, exactMatches: 2, hotTake: null })
    const text = buildTakeShareText(take)
    expect(text).toContain('3. Infernal Akali (Community T#3)')
    expect(text).toContain('Overlap: 2/3\n')
  })

  it('distinguishes consensus from the same three skins in reverse order', async () => {
    db.exec(`
      UPDATE skin_ratings SET rating = 1550 WHERE skin_id = '3';
      UPDATE user_skin_ratings SET rating = 1800 WHERE skin_id = '1';
      INSERT INTO user_skin_ratings VALUES ('me','3',1700,1);
      UPDATE user_skin_ratings SET rating = 1750 WHERE skin_id = '2';
    `)
    const exact = await personalTakeState(token, 'akali')
    expect(exact).toMatchObject({
      top3Overlap: 3,
      exactMatches: 3,
      hotTake: null,
    })
    expect(buildTakeShareText(exact)).toContain('Overlap: 3/3 (exact order)')
    db.exec(`
      UPDATE user_skin_ratings SET rating = 1900 WHERE skin_id = '3';
      UPDATE user_skin_ratings SET rating = 1650 WHERE skin_id = '1';
    `)
    const take = await personalTakeState(token, 'akali')
    expect(take).toMatchObject({ top3Overlap: 3, exactMatches: 1 })
    expect(take.yourTop3[2].rankDiff).toBe(-2)
    expect(take.hotTake).toMatchObject({ yourRank: 1, communityRank: 3 })
    expect(buildTakeShareText(take)).toContain('Overlap: 3/3\n')
  })

  it('keeps unrated picks without inventing ranks or a disagreement', async () => {
    db.exec("DELETE FROM skin_ratings WHERE skin_id = '7'")
    const take = await personalTakeState(token, 'lux')
    expect(take.yourTop3).toMatchObject([{ skinId: '7', communityRank: null, rankDiff: null }])
    expect(take.communityTop3).toEqual([])
    expect(take.hotTake).toBeNull()
    expect(buildTakeShareText(take)).toContain('Star Guardian Lux (Community unranked)')
    expect(buildTakeShareText(take)).toContain('Community split')
  })

  it('reads anonymous and unknown guests without minting or borrowing a profile', async () => {
    for (const credential of [undefined, null, '', 'b'.repeat(32)]) {
      const take = await personalTakeState(credential, 'akali')
      expect(take).toMatchObject({
        picksInScope: 0,
        yourTop3: [],
        top3Overlap: 0,
        hotTake: null,
      })
      expect(take.communityTop3).toHaveLength(3)
      expect(buildTakeShareText(take)).toBe(
        'Vote yours: https://skinbattle.lol/battle?champion=akali',
      )
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM game_users').get()?.n).toBe(1)
  })
})
