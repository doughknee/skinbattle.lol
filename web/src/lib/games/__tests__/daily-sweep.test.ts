import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildDailySweepShareText,
  completedDailyIds,
  nextUnplayedDaily,
  rolloverSweepIfStale,
} from '~/components/games/DailySweepBanner'
import { puzzleDay } from '../dailyTz'
import { factsFor, priceCheckIds } from '../server/facts'
import { dailyHub } from '../server/splashdle'
import { tierDropDailyStatus } from '../server/tierlist'
import type { GameId, HubGame } from '../types'

let db: DatabaseSync
const date = '2026-12-30'
const board = JSON.stringify({ boardId: 'champion:Lux' })

// Exercise the hub's real SQL and scoring with no file, cookie or RPC access.
vi.mock('../server/db', () => ({ getDb: () => db }))
vi.mock('../server/guests', () => ({
  peekUser: (_db: DatabaseSync, token?: string) =>
    token ? { user: { id: 'u1', trustTier: 'guest' }, token } : null,
}))
vi.mock('../serverFns', () => ({ fetchDailyHub: vi.fn() }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-31T02:00:00Z')) // still Dec 30 Central
  db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE catalog_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    INSERT INTO catalog_meta VALUES ('battle_voted_count', '0');
    CREATE TABLE daily_puzzles (game TEXT, puzzle_date TEXT, payload TEXT);
    CREATE TABLE game_events (user_id TEXT, game TEXT, puzzle_date TEXT, type TEXT, payload TEXT);
    CREATE TABLE daily_results (user_id TEXT, game TEXT, puzzle_date TEXT, status TEXT, guesses TEXT);
    CREATE TABLE streaks (user_id TEXT, game TEXT, current_streak INTEGER, best_streak INTEGER,
      freeze_tokens INTEGER, last_result_date TEXT);
    CREATE TABLE user_skin_ratings (user_id TEXT, battles INTEGER);
    CREATE TABLE catalog_skins (champion_id TEXT, champion_name TEXT);
    INSERT INTO catalog_skins VALUES ('Lux', 'Lux');
  `)
  db.prepare("INSERT INTO daily_puzzles VALUES ('tier-list', ?, ?)").run(date, board)
})

afterEach(() => {
  db.close()
  vi.useRealTimers()
})

function puzzle(game: GameId, status: HubGame['status'], guesses: unknown[]) {
  db.prepare("INSERT INTO daily_results VALUES ('u1', ?, ?, ?, ?)").run(
    game, date, status, JSON.stringify(guesses),
  )
}

function rank(payload = board, user = 'u1', day = date) {
  db.prepare("INSERT INTO game_events VALUES (?, 'tier-list', ?, 'tier_submitted', ?)").run(
    user, day, payload,
  )
}

describe('Daily Sweep', () => {
  it('keeps the current sweep until Central midnight and clears all four results on wake', async () => {
    puzzle('splashdle', 'won', [{}])
    puzzle('chroma-vision', 'lost', Array(6).fill({}))
    puzzle('price-check', 'lost', [])
    rank()
    const { dailySweep } = await dailyHub('player')
    expect(dailySweep.allDone).toBe(true)
    const before = puzzleDay(new Date('2026-12-31T05:59:59.999Z'))
    const after = puzzleDay(new Date('2026-12-31T06:00:00Z'))
    expect(rolloverSweepIfStale(dailySweep, before)).toBe(dailySweep)
    const rolled = rolloverSweepIfStale(dailySweep, after)
    expect(rolled).toEqual({
      date: '2026-12-31',
      completed: 0,
      total: 4,
      allDone: false,
      items: dailySweep.items.map(({ id, label, to }) => ({
        id, label, to, done: false, won: false, summary: 'Open',
      })),
    })
    expect(dailySweep.completed).toBe(4)
    expect(rolloverSweepIfStale(rolled, before)).toBe(rolled)
    expect(rolloverSweepIfStale(null, after)).toBeNull()
  })

  it('starts at 0/4 without picking a board or changing the three-game hub', async () => {
    db.exec('DELETE FROM daily_puzzles; PRAGMA query_only = ON')
    const { dailySweep, games } = await dailyHub()
    expect(games.map((g) => g.id)).toEqual(['splashdle', 'price-check', 'chroma-vision'])
    expect(dailySweep).toMatchObject({ date, completed: 0, total: 4, allDone: false })
    expect(dailySweep.items.map((g) => g.id)).toEqual([
      'splashdle', 'tier-drop', 'chroma-vision', 'price-check',
    ])
    expect(dailySweep.items.every((g) => !g.done && g.summary === 'Open')).toBe(true)
    expect(nextUnplayedDaily(dailySweep)?.id).toBe('splashdle')
    expect(nextUnplayedDaily(null)).toBeNull()
  })

  it('counts a loss and win as 2/4, skips completed games and wraps around', async () => {
    puzzle('splashdle', 'lost', Array(6).fill({}))
    puzzle('chroma-vision', 'won', Array(4).fill({}))
    puzzle('price-check', 'in_progress', [{ skinId: '1', guess: 975 }])
    const { dailySweep } = await dailyHub('player')
    expect(dailySweep).toMatchObject({ completed: 2, allDone: false })
    expect(completedDailyIds(dailySweep)).toEqual(['splashdle', 'chroma-vision'])
    expect(dailySweep.items[0]).toMatchObject({ done: true, won: false, summary: 'Played' })
    expect(nextUnplayedDaily(dailySweep, 'chroma-vision')?.to).toBe('/battle/price-point')
    expect(nextUnplayedDaily(dailySweep, 'price-check')?.id).toBe('tier-drop')
  })

  it('counts only this player’s submitted daily board today, once and read-only', async () => {
    rank('invalid json')
    rank(JSON.stringify({ boardId: 'champion:Ashe' }))
    rank(board, 'u2')
    rank(board, 'u1', '2026-12-29')
    expect((await dailyHub('player')).dailySweep.completed).toBe(0)
    rank()
    rank()
    db.exec('PRAGMA query_only = ON')
    expect(tierDropDailyStatus(db, 'u1', date)).toEqual({
      done: true, boardTitle: "Rank Lux's skins",
    })
    expect(tierDropDailyStatus(db, null, date).done).toBe(false)
    const { dailySweep } = await dailyHub('player')
    expect(dailySweep.completed).toBe(1)
    expect(dailySweep.items[1]).toMatchObject({ id: 'tier-drop', done: true, summary: 'Ranked' })
    expect(nextUnplayedDaily(dailySweep, 'tier-drop')?.id).toBe('chroma-vision')
  })

  it('clears 4/4, ends the loop and shares the exact spoiler-free scores', async () => {
    puzzle('splashdle', 'won', Array(3).fill({}))
    rank()
    puzzle('chroma-vision', 'won', Array(4).fill({}))
    const prices = priceCheckIds().slice(0, 5).map((skinId, i) => ({
      skinId, guess: i === 4 ? -1 : factsFor(skinId)!.cost,
    }))
    puzzle('price-check', 'won', prices)
    const { dailySweep } = await dailyHub('player')
    expect(dailySweep).toMatchObject({ completed: 4, total: 4, allDone: true })
    expect(nextUnplayedDaily(dailySweep, 'price-check')).toBeNull()
    const text = buildDailySweepShareText(dailySweep)
    expect(text).toBe([
      'SkinBattle Daily Sweep 4/4 (2026-12-30)',
      'Splashdle: 3/6 · Tier Drop: Ranked · Chroma Vision: 4/6 · Price Point: 4/5',
      'https://skinbattle.lol/battle/splashdle',
    ].join('\n'))
    expect(text).not.toContain('\u2014')
  })
})
