import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openGamesDb } from './db'
import { getMeta, setMeta } from './catalog'
import { communityBattleCount, quickBattleState, submitBattleVote, undoLastVote } from './quickbattle'
import { getSkinRating, reverseLiveUpdate, runRefit, START_UNCERTAINTY } from './ratings'

let db: DatabaseSync
vi.mock('./db', async (load) => ({
  ...(await load<typeof import('./db')>()),
  getDb: () => db,
}))
vi.mock('@tanstack/react-start/server', () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
}))

const token = 'a'.repeat(32)
beforeEach(() => {
  db = openGamesDb(':memory:')
  db.exec(`
    INSERT INTO game_users (id, guest_token, created_at, last_seen_at)
      VALUES ('me', '${token}', 'today', 'today');
    INSERT INTO catalog_skins (id, champion_id, champion_name, num, name, splash_url)
      VALUES ('1','Lux','Lux',1,'First','1.jpg'), ('2','Lux','Lux',2,'Second','2.jpg');
  `)
  setMeta(db, 'dd_version', '1')
  setMeta(db, 'catalog_rev', 'cdragon-1')
  setMeta(db, 'synced_at', new Date().toISOString())
})
afterEach(() => {
  vi.restoreAllMocks()
  db.close()
})

const deal = async () => (await quickBattleState(token)).pair.token
const vote = (pair: string, winner = '1') => submitBattleVote(pair, winner, [], token)
const personal = () => db.prepare(
  'SELECT skin_id, rating, battles FROM user_skin_ratings ORDER BY skin_id',
).all()

describe('Quick Battle write integrity', () => {
  it('locks before reading undo, scopes the delete and only reverses once', async () => {
    await vote(await deal())
    const prepare = db.prepare.bind(db)
    const reads: boolean[] = []
    const spy = vi.spyOn(db, 'prepare').mockImplementation((sql) => {
      if (/SELECT .* FROM battle_undo/.test(sql)) reads.push(db.isTransaction)
      return prepare(sql)
    })
    const results = await Promise.all([undoLastVote(token), undoLastVote(token)])
    expect(reads).toEqual([true, true])
    expect(spy).toHaveBeenCalledWith('DELETE FROM battle_undo WHERE user_id = ? AND event_id = ?')
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(db.isTransaction).toBe(false)
    expect(getSkinRating(db, '1').battles).toBe(0)
    expect(personal()).toEqual([])
    expect(communityBattleCount(db)).toBe(0)
  })

  it('leaves the snapshot, counter and both ratings untouched for a missing event', async () => {
    await vote(await deal())
    const before = personal()
    const rating = getSkinRating(db, '1')
    db.exec('DELETE FROM game_events')
    expect(await undoLastVote(token)).toBeNull()
    expect(db.isTransaction).toBe(false)
    expect(personal()).toEqual(before)
    expect(getSkinRating(db, '1')).toEqual(rating)
    expect(communityBattleCount(db)).toBe(1)
    expect(db.prepare('SELECT * FROM battle_undo').get()).toBeTruthy()
    expect(db.prepare('SELECT * FROM game_events').get()).toBeUndefined()
  })

  it('rolls back the nonce and counter on failure and rejects only a committed replay', async () => {
    const pair = await deal()
    db.exec(`CREATE TRIGGER fail_vote BEFORE INSERT ON battle_undo
      BEGIN SELECT RAISE(ABORT, 'write failed'); END`)
    await expect(vote(pair)).rejects.toThrow('write failed')
    expect(communityBattleCount(db)).toBe(0)
    expect(personal()).toEqual([])
    db.exec('DROP TRIGGER fail_vote')
    expect((await vote(pair)).stats.community).toBe(1)
    await expect(vote(pair)).rejects.toThrow('This battle was already counted.')
    expect(communityBattleCount(db)).toBe(1)
  })

  it('propagates SQLITE_BUSY when inserting a nonce', async () => {
    const pair = await deal()
    const busy = Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' })
    const prepare = db.prepare.bind(db)
    vi.spyOn(db, 'prepare').mockImplementation((sql) => {
      if (sql.includes('INSERT INTO battle_nonces')) throw busy
      return prepare(sql)
    })
    await expect(vote(pair)).rejects.toBe(busy)
    expect(db.isTransaction).toBe(false)
  })

  it('restores personal ratings and refits only the remaining evidence across refit epochs', async () => {
    await vote(await deal())
    const before = personal()
    runRefit(db)
    const rating = getSkinRating(db, '1')
    const epoch = getMeta(db, 'refit_at')
    await vote(await deal(), '2')
    expect(db.prepare('SELECT refit_at FROM battle_undo').get()?.refit_at).toBe(epoch)
    runRefit(db)
    expect((await undoLastVote(token))?.stats.community).toBe(1)
    expect(personal()).toEqual(before)
    expect(getSkinRating(db, '1')).toEqual(rating)
    expect(getMeta(db, 'refit_events')).toBe('1')
    expect(await undoLastVote(token)).toBeNull()
  })

  it('removes both ratings when a refitted vote was their only appearance', async () => {
    await vote(await deal())
    runRefit(db)
    await undoLastVote(token)
    expect(db.prepare('SELECT * FROM skin_ratings').all()).toEqual([])
    expect(getMeta(db, 'refit_events')).toBe('0')
  })

  it('clamps inverse decay to the initial uncertainty', async () => {
    await vote(await deal())
    db.exec('UPDATE skin_ratings SET battles = 2, uncertainty = 350')
    reverseLiveUpdate(db, '1', '2', 0, 0, 1)
    expect(getSkinRating(db, '1').uncertainty).toBe(START_UNCERTAINTY)
  })

  it('bootstraps from existing votes once and maintains the count on deals, votes and undo', async () => {
    await vote(await deal())
    db.exec("DELETE FROM catalog_meta WHERE k = 'battle_voted_count'")
    const spy = vi.spyOn(db, 'prepare')
    expect(communityBattleCount(db)).toBe(1)
    expect((await vote(await deal())).stats.community).toBe(2)
    expect((await undoLastVote(token))?.stats.community).toBe(1)
    expect(communityBattleCount(db)).toBe(1)
    expect(spy.mock.calls.filter(([sql]) =>
      /COUNT\(\*\).*FROM game_events\s+WHERE game = \? AND type = 'battle_voted'/s.test(sql),
    )).toHaveLength(1)
    expect(getMeta(db, 'battle_voted_count')).toBe('1')
  })
})
