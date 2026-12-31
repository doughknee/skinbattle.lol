// The auto-refit solves in short slices off the request path. It must land
// the same fit as the synchronous refit, fold in what arrived mid-solve
// (community side only), and never write a fit an undo has made stale.

import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getMeta } from './catalog'
import {
  applyLiveUpdate,
  applyPersonalUpdate,
  applyTierListUpdate,
  getSkinRating,
  runRefit,
  runRefitAsync,
} from './ratings'

function makeDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE skin_ratings (skin_id TEXT PRIMARY KEY, rating REAL NOT NULL,
      uncertainty REAL NOT NULL, battles INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, last_battle_at TEXT);
    CREATE TABLE user_skin_ratings (user_id TEXT NOT NULL, skin_id TEXT NOT NULL,
      rating REAL NOT NULL, battles INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, skin_id));
    CREATE TABLE game_users (id TEXT PRIMARY KEY, logto_sub TEXT);
    CREATE TABLE game_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
      game TEXT NOT NULL, puzzle_date TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL,
      question_asked TEXT NOT NULL, asset_version TEXT NOT NULL, trust_tier TEXT NOT NULL,
      created_at TEXT NOT NULL);
    CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  `)
  for (let u = 0; u < 12; u++) {
    db.prepare('INSERT INTO game_users (id, logto_sub) VALUES (?, ?)').run(`u${u}`, u % 3 ? `s${u}` : null)
  }
  return db
}

const event = (db: DatabaseSync, userId: string, game: string, type: string, payload: unknown) =>
  db
    .prepare(
      `INSERT INTO game_events (user_id, game, puzzle_date, type, payload, question_asked, asset_version, trust_tier, created_at)
       VALUES (?, ?, '2026-12-31', ?, ?, 'q', 'x', 'member', ?)`,
    )
    .run(userId, game, type, JSON.stringify(payload), new Date().toISOString())

const vote = (db: DatabaseSync, userId: string, winnerId: string, loserId: string) =>
  event(db, userId, 'quick-battle', 'battle_voted', { winnerId, loserId })

// A deterministic multi-skin history: 40 skins, 1200 votes, a few tier boards.
function history(db: DatabaseSync) {
  let x = 7
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let i = 0; i < 1200; i++) {
    const a = Math.floor(rnd() * 40)
    const b = (a + 1 + Math.floor(rnd() * 39)) % 40
    vote(db, `u${Math.floor(rnd() * 12)}`, `s${a}`, `s${b}`)
  }
  for (let i = 0; i < 6; i++) {
    event(db, `u${i}`, 'tier-list', 'tier_submitted', {
      tiers: { S: [`s${i}`], B: [`s${i + 10}`, `s${i + 20}`], D: [`s${i + 30}`] },
    })
  }
  runRefit(db) // a settled starting point
}

// The same history with identical timestamps, so a reference db built later
// re-inflates idle uncertainty exactly as the db under test does.
function frozenHistory(...dbs: DatabaseSync[]) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T12:00:00.000Z'))
  try {
    for (const db of dbs) history(db)
  } finally {
    vi.useRealTimers()
  }
}

const ratings = (db: DatabaseSync) =>
  db.prepare('SELECT skin_id, rating, uncertainty, battles, wins FROM skin_ratings ORDER BY skin_id').all() as {
    skin_id: string
    rating: number
    uncertainty: number
    battles: number
    wins: number
  }[]
const personal = (db: DatabaseSync) =>
  db.prepare('SELECT user_id, skin_id, rating, battles FROM user_skin_ratings ORDER BY user_id, skin_id').all()

afterEach(() => vi.restoreAllMocks())

describe('runRefitAsync', () => {
  it('lands the same fit as runRefit', async () => {
    const sync = makeDb()
    const chunked = makeDb()
    history(sync)
    history(chunked)
    vote(sync, 'u1', 's3', 's4')
    vote(chunked, 'u1', 's3', 's4')
    const a = runRefit(sync)
    const b = await runRefitAsync(chunked, { sliceMs: 0 })
    expect(b?.iterations).toBe(a.iterations)
    expect(b?.events).toBe(a.events)
    const want = ratings(sync)
    const got = ratings(chunked)
    expect(got.map((r) => [r.skin_id, r.battles, r.wins])).toEqual(
      want.map((r) => [r.skin_id, r.battles, r.wins]),
    )
    got.forEach((r, i) => {
      expect(Math.abs(r.rating - want[i].rating)).toBeLessThan(1e-9)
      expect(Math.abs(r.uncertainty - want[i].uncertainty)).toBeLessThan(1e-9)
    })
  })

  it('yields to the event loop between slices', async () => {
    const db = makeDb()
    history(db)
    vote(db, 'u2', 's1', 's2')
    let ticks = 0
    let running = true
    const tick = () => {
      ticks++
      if (running) setImmediate(tick)
    }
    setImmediate(tick)
    const summary = await runRefitAsync(db, { sliceMs: 0 })
    running = false
    expect(summary?.iterations).toBeGreaterThan(2)
    // One slice per iteration at a zero budget, plus the yield after loading.
    expect(ticks).toBeGreaterThanOrEqual(summary!.iterations)
  })

  it('replays a vote and a board that landed mid-solve on community ratings only', async () => {
    const db = makeDb()
    history(db)
    const pending = runRefitAsync(db, { sliceMs: 0 })
    const fitOnly = makeDb()
    history(fitOnly) // the snapshot the async solve is reading

    // A vote lands while the solve is suspended: live + personal, as the
    // write path does it.
    applyLiveUpdate(db, 's5', 's6', 1)
    applyPersonalUpdate(db, 'u4', 's5', 's6')
    vote(db, 'u4', 's5', 's6')
    const tiers = [['s7'], [], [], [], ['s8', 's9']]
    applyTierListUpdate(db, 'u5', tiers, 1)
    event(db, 'u5', 'tier-list', 'tier_submitted', { tiers: { S: ['s7'], D: ['s8', 's9'] } })
    const personalBefore = personal(db)

    const summary = await pending
    expect(summary?.replayed).toBe(2)
    expect(personal(db)).toEqual(personalBefore)

    const base = new Map(ratings(fitOnly).map((r) => [r.skin_id, r]))
    expect(getSkinRating(db, 's5').battles).toBe(base.get('s5')!.battles + 1)
    expect(getSkinRating(db, 's5').wins).toBe(base.get('s5')!.wins + 1)
    expect(getSkinRating(db, 's5').rating).toBeGreaterThan(base.get('s5')!.rating)
    expect(getSkinRating(db, 's6').rating).toBeLessThan(base.get('s6')!.rating)
    for (const id of ['s7', 's8', 's9']) {
      expect(getSkinRating(db, id).battles).toBe(base.get(id)!.battles + 1)
    }
    expect(getSkinRating(db, 's7').rating).toBeGreaterThan(base.get('s7')!.rating)
    const times = db
      .prepare("SELECT created_at AS createdAt FROM game_events WHERE id > ? ORDER BY id")
      .all(1206) as { createdAt: string }[]
    expect(getSkinRating(db, 's5').lastBattleAt).toBe(times[0].createdAt)
    expect(getSkinRating(db, 's7').lastBattleAt).toBe(times[1].createdAt)
    expect(Number(getMeta(db, 'refit_events'))).toBe(summary!.events)
    expect(summary!.events).toBe(1200 + 6 + 2)
  })

  it('yields while preparing the snapshot, not only between MM iterations', async () => {
    const db = makeDb()
    const sync = makeDb()
    history(db)
    history(sync)
    vote(db, 'u2', 's1', 's2')
    vote(sync, 'u2', 's1', 's2')
    let ticks = 0
    let ticksAtTierLoad: number | null = null
    let running = true
    const tick = () => {
      ticks++
      if (running) setImmediate(tick)
    }
    const prepare = db.prepare.bind(db)
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      // The tier batch is prepared after every vote is loaded and tallied,
      // still well before the first MM iteration.
      if (ticksAtTierLoad === null && /type = 'tier_submitted' AND e\.id > \?/.test(sql)) {
        ticksAtTierLoad = ticks
      }
      return prepare(sql)
    })
    setImmediate(tick)
    const summary = await runRefitAsync(db, { sliceMs: 0 })
    running = false
    expect(summary).not.toBeNull()
    expect(ticksAtTierLoad).toBeGreaterThan(0)
    const want = runRefit(sync)
    expect(summary!.events).toBe(want.events)
    expect(summary!.iterations).toBe(want.iterations)
    const a = ratings(sync)
    const b = ratings(db)
    expect(b.map((r) => [r.skin_id, r.battles, r.wins])).toEqual(a.map((r) => [r.skin_id, r.battles, r.wins]))
    b.forEach((r, i) => expect(Math.abs(r.rating - a[i].rating)).toBeLessThan(1e-9))
  })

  const lastCreatedAt = (db: DatabaseSync) =>
    (db.prepare('SELECT created_at AS createdAt FROM game_events ORDER BY id DESC LIMIT 1').get() as {
      createdAt: string
    }).createdAt

  it("replays an unrated skin's first vote once, at the vote's own time", async () => {
    const db = makeDb()
    const ref = makeDb()
    frozenHistory(db, ref)
    const pending = runRefitAsync(db, { sliceMs: 0 })
    // 'n1' has never fought: absent from the snapshot's fit.
    applyLiveUpdate(db, 'n1', 's6', 1)
    applyPersonalUpdate(db, 'u4', 'n1', 's6')
    vote(db, 'u4', 'n1', 's6')
    const createdAt = lastCreatedAt(db)
    const summary = await pending
    expect(summary?.replayed).toBe(1)

    // Reference: the snapshot fit plus exactly one live update at that time.
    applyLiveUpdate(ref, 'n1', 's6', 1, createdAt)
    for (const id of ['n1', 's6']) {
      const got = getSkinRating(db, id)
      const want = getSkinRating(ref, id)
      expect(got.battles).toBe(want.battles)
      expect(got.wins).toBe(want.wins)
      expect(Math.abs(got.rating - want.rating)).toBeLessThan(1e-9)
      expect(Math.abs(got.uncertainty - want.uncertainty)).toBeLessThan(1e-9)
      expect(got.lastBattleAt).toBe(createdAt)
    }
    expect(getSkinRating(db, 'n1').battles).toBe(1)
    expect(getSkinRating(db, 'n1').wins).toBe(1)
  })

  it("replays an unrated skin's first Tier Drop board once, at the board's own time", async () => {
    const db = makeDb()
    const ref = makeDb()
    frozenHistory(db, ref)
    const pending = runRefitAsync(db, { sliceMs: 0 })
    const tiers = [['n2'], [], [], [], ['n3', 'n4']]
    applyTierListUpdate(db, 'u5', tiers, 1)
    event(db, 'u5', 'tier-list', 'tier_submitted', { tiers: { S: ['n2'], D: ['n3', 'n4'] } })
    const createdAt = lastCreatedAt(db)
    const summary = await pending
    expect(summary?.replayed).toBe(1)

    applyTierListUpdate(ref, 'u5', tiers, 1)
    for (const id of ['n2', 'n3', 'n4']) {
      const got = getSkinRating(db, id)
      const want = getSkinRating(ref, id)
      expect(got.battles).toBe(1)
      expect(got.wins).toBe(0)
      expect(Math.abs(got.rating - want.rating)).toBeLessThan(1e-9)
      expect(Math.abs(got.uncertainty - want.uncertainty)).toBeLessThan(1e-9)
      expect(got.lastBattleAt).toBe(createdAt)
    }
    expect(getSkinRating(db, 'n2').rating).toBeGreaterThan(getSkinRating(db, 'n3').rating)
  })

  it.each([
    ['an undo marker', (db: DatabaseSync) =>
      event(db, 'u1', 'quick-battle', 'battle_undone', { undoneEventId: 1 })],
    ['a deleted vote', (db: DatabaseSync) => db.exec('DELETE FROM game_events WHERE id = 1')],
    ['another refit', (db: DatabaseSync) => runRefit(db)],
  ])('abandons the fit after %s mid-solve', async (_, change) => {
    const db = makeDb()
    history(db)
    vote(db, 'u3', 's11', 's12')
    const pending = runRefitAsync(db, { sliceMs: 0 })
    change(db)
    const before = ratings(db)
    const epoch = getMeta(db, 'refit_at')
    expect(await pending).toBeNull()
    expect(ratings(db)).toEqual(before)
    expect(getMeta(db, 'refit_at')).toBe(epoch)
    expect(db.isTransaction).toBe(false)
  })

  it('runs one refit per database at a time', async () => {
    const db = makeDb()
    history(db)
    const first = runRefitAsync(db, { sliceMs: 0 })
    expect(await runRefitAsync(db, { sliceMs: 0 })).toBeNull()
    expect(await first).not.toBeNull()
    // Released once it settles.
    expect(await runRefitAsync(db, { sliceMs: 0 })).not.toBeNull()
  })

  it('resolves null when the database closes mid-solve', async () => {
    const db = makeDb()
    history(db)
    const pending = runRefitAsync(db, { sliceMs: 0 })
    db.close()
    await expect(pending).resolves.toBeNull()
  })

  it('reports vote concentration in one summary line', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const db = makeDb()
    for (const target of ['a', 'b']) {
      for (let i = 0; i < 10; i++) vote(db, 'u1', target, `c${i}`)
    }
    expect(runRefit(db).flagged).toBe(2)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0][0])).toMatch(/^\[quick-battle concentration\] 2 skins/)
  })
})
