import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openGamesDb } from './db'
import { setMeta } from './catalog'
import { factsFor } from './facts'
import { quickBattleState, submitBattleVote, undoLastVote } from './quickbattle'
import type { BattleSkin } from '../types'

let db: DatabaseSync
vi.mock('./db', async (load) => ({
  ...(await load<typeof import('./db')>()),
  getDb: () => db,
}))
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
}))

// Real catalog ids from the committed facts snapshot, one per tier.
const SKINS = {
  '1001': null, // Standard tier: no rarity, no gem
  '1011': 'Epic',
  '1003': 'Legendary',
  '1010': 'Mythic',
  '21016': 'Ultimate',
} as const

const token = 'b'.repeat(32)
beforeEach(() => {
  db = openGamesDb(':memory:')
  const rows = Object.keys(SKINS)
    .map((id, i) => `('${id}','Champ${i}','Champ ${i}',${i + 1},'Skin ${id}','${id}.jpg')`)
    .join(', ')
  db.exec(`
    INSERT INTO game_users (id, guest_token, created_at, last_seen_at)
      VALUES ('me', '${token}', 'today', 'today');
    INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url)
      VALUES ${rows};
  `)
  setMeta(db, 'dd_version', '1')
  setMeta(db, 'catalog_rev', 'cdragon-1')
  setMeta(db, 'synced_at', new Date().toISOString())
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

function expectRarity(skin: BattleSkin) {
  expect(skin.rarity).toBe(SKINS[skin.skinId as keyof typeof SKINS])
}

describe('BattleSkin rarity', () => {
  it('matches the committed facts snapshot for the fixture ids', () => {
    for (const [id, rarity] of Object.entries(SKINS)) {
      expect(factsFor(id)?.rarity ?? null).toBe(rarity)
    }
  })

  it('rides along on dealt, challenger and undone pairs', async () => {
    const state = await quickBattleState(token)
    for (const skin of [state.pair.a, state.pair.b, state.next.a, state.next.b]) {
      expectRarity(skin)
    }

    const winner = state.pair.a.skinId
    const result = await submitBattleVote(state.pair.token, winner, [], token, 'champion')
    expect(result.nextPair.a.skinId).toBe(winner)
    expectRarity(result.nextPair.a)
    expectRarity(result.nextPair.b)

    const undone = await undoLastVote(token)
    expect(undone).not.toBeNull()
    expectRarity(undone!.pair.a)
    expectRarity(undone!.pair.b)
  })

  it('pins a skin with rarity through the challenger deal', async () => {
    const state = await quickBattleState(token, { skin: '21016' })
    const pinned = [state.pair.a, state.pair.b].find((s) => s.skinId === '21016')
    expect(pinned?.rarity).toBe('Ultimate')
    const standard = await quickBattleState(token, { skin: '1001' })
    expect([standard.pair.a, standard.pair.b].find((s) => s.skinId === '1001')?.rarity).toBeNull()
  })
})
