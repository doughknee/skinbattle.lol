// The /battle dock's Top 3 rides inline on deal, vote and undo replies. It
// must be the same rows the rankings slice would serve, without its scans.

import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openGamesDb } from './db'
import { setMeta } from './catalog'
import { rankingsState, topThreeRankings } from './rankings'
import { quickBattleState, submitBattleVote, undoLastVote } from './quickbattle'

let db: DatabaseSync
vi.mock('./db', async (load) => ({
  ...(await load<typeof import('./db')>()),
  getDb: () => db,
}))
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
}))

const token = 'b'.repeat(32)
const now = new Date().toISOString()

function seed(
  skins: [id: string, champion: string, num: number][],
  ratings: [id: string, rating: number, battles: number][],
) {
  db = openGamesDb(':memory:')
  db.prepare(
    `INSERT INTO game_users (id, guest_token, created_at, last_seen_at) VALUES ('me', ?, 'today', 'today')`,
  ).run(token)
  const skin = db.prepare(
    'INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url) VALUES (?,?,?,?,?,?)',
  )
  for (const [id, champion, num] of skins) {
    skin.run(id, champion, champion, num, `${champion} skin ${id}`, `${id}.jpg`)
  }
  const rating = db.prepare(
    `INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, wins, updated_at, last_battle_at)
     VALUES (?, ?, 350, ?, 1, ?, ?)`,
  )
  for (const [id, r, battles] of ratings) rating.run(id, r, battles, now, now)
  setMeta(db, 'dd_version', '1')
  setMeta(db, 'catalog_rev', 'cdragon-1')
  setMeta(db, 'synced_at', now)
}

afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

describe('topThreeRankings', () => {
  beforeEach(() =>
    seed(
      [
        ['1', 'Lux', 1], ['2', 'Lux', 2], ['3', 'Lux', 3], ['6', 'Lux', 6],
        ['4', 'Ahri', 4], ['5', 'Ahri', 5], ['99000', 'Lux', 0],
      ],
      [
        // A base look with a rating row never ranks; neither does a 0-battle row.
        ['99000', 1900, 5], ['6', 1800, 0],
        ['4', 1700, 5], ['1', 1600, 5], ['2', 1590, 3], ['3', 1590, 4], ['5', 1400, 2],
      ],
    ),
  )

  it.each(['all', 'champion-lux', 'champion-ahri'])(
    'matches rankingsState(%s, { limit: 3 }) row for row', async (slice) => {
      const state = await rankingsState(slice, 0, { limit: 3, includeH2h: false })
      const champion = slice === 'all' ? null : slice.slice('champion-'.length)
      expect(topThreeRankings(db, champion)).toEqual(state!.rows)
    },
  )

  it('scopes by champion case-insensitively and breaks rating ties in catalog order', () => {
    expect(topThreeRankings(db, null).map((r) => r.skinId)).toEqual(['4', '1', '2'])
    expect(topThreeRankings(db, 'LUX').map((r) => r.skinId)).toEqual(['1', '2', '3'])
    expect(topThreeRankings(db, 'ahri').map((r) => r.rank)).toEqual([1, 2])
  })

  it('rides on a scoped deal and falls back to global for an unknown wardrobe', async () => {
    expect((await quickBattleState(token, { champion: 'lux' })).topThree)
      .toEqual(topThreeRankings(db, 'lux'))
    expect((await quickBattleState(token, { champion: 'nobody' })).topThree)
      .toEqual(topThreeRankings(db, null))
  })

  it('returns the requested pool after an undo, validated like a deal scope', async () => {
    const { pair } = await quickBattleState(token, { champion: 'lux' })
    await submitBattleVote(pair.token, pair.a.skinId, [], token, 'shuffle', { champion: 'lux' })
    const undone = await undoLastVote(token, { champion: 'lux' })
    expect(undone?.topThree).toEqual(topThreeRankings(db, 'lux'))
    expect(undone?.topThree?.every((r) => r.championId === 'Lux')).toBe(true)
  })
})

describe('inline Top 3 through a vote and its undo', () => {
  beforeEach(() =>
    seed([['1', 'Lux', 1], ['2', 'Lux', 2]], [['1', 1505, 1], ['2', 1500, 1]]),
  )

  it('follows a leader change on the vote and restores the old leader on undo', async () => {
    const dealt = await quickBattleState(token)
    expect(dealt.topThree?.map((r) => r.skinId)).toEqual(['1', '2'])

    const voted = await submitBattleVote(dealt.pair.token, '2', [], token)
    expect(voted.topThree?.map((r) => r.skinId)).toEqual(['2', '1'])
    expect(voted.topThree).toEqual(topThreeRankings(db, null))
    expect(voted.topThree?.[0].rating).toBe(voted.feedback.rating)

    const undone = await undoLastVote(token)
    expect(undone?.topThree?.map((r) => r.skinId)).toEqual(['1', '2'])
    expect(undone?.topThree?.map((r) => r.rating)).toEqual([1505, 1500])
  })
})
