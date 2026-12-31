// Per-user per-game streak tracking. A streak counts consecutive UTC days
// with a WIN; a loss resets it to 0 but still marks the day as played.
// best_streak and freeze_tokens are in the schema from day one (design
// principle 7) - freeze redemption (bridging a missed day) ships later.

import type { DatabaseSync } from 'node:sqlite'

export interface StreakRow {
  current: number
  best: number
  freezeTokens: number
  lastResultDate: string | null
}

export function getStreak(
  db: DatabaseSync,
  userId: string,
  game: string,
): StreakRow {
  const row = db
    .prepare(
      `SELECT current_streak AS current, best_streak AS best,
              freeze_tokens AS freezeTokens, last_result_date AS lastResultDate
       FROM streaks WHERE user_id = ? AND game = ?`,
    )
    .get(userId, game) as unknown as StreakRow | undefined
  return row ?? { current: 0, best: 0, freezeTokens: 0, lastResultDate: null }
}

function isNextDay(prev: string, cur: string): boolean {
  return (
    Date.parse(`${cur}T00:00:00Z`) - Date.parse(`${prev}T00:00:00Z`) ===
    86_400_000
  )
}

// Run fn atomically: its own IMMEDIATE transaction (takes the write lock up
// front, so the read-then-write can't interleave with another connection), or
// a savepoint when the caller already holds a transaction.
function atomically<T>(db: DatabaseSync, fn: () => T): T {
  if (db.isTransaction) {
    db.exec('SAVEPOINT record_completion')
    try {
      const out = fn()
      db.exec('RELEASE record_completion')
      return out
    } catch (err) {
      db.exec('ROLLBACK TO record_completion')
      db.exec('RELEASE record_completion')
      throw err
    }
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn()
    db.exec('COMMIT')
    return out
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

// Record a completed daily and return the updated streak. Idempotent per
// (user, game, date) - replays of the same completion are no-ops - and
// monotonic in date: a completion for a day at or before the last counted one
// (an old puzzle finished late, a replayed request) changes nothing, so it can
// never wipe a live streak or rewind last_result_date. Dates are YYYY-MM-DD,
// so string order is date order.
export function recordCompletion(
  db: DatabaseSync,
  userId: string,
  game: string,
  date: string,
  won: boolean,
): StreakRow {
  return atomically(db, () => {
    const s = getStreak(db, userId, game)
    if (s.lastResultDate !== null && date <= s.lastResultDate) return s

    let current = 0
    if (won) {
      const continues =
        s.current > 0 && s.lastResultDate !== null && isNextDay(s.lastResultDate, date)
      current = continues ? s.current + 1 : 1
    }
    const best = Math.max(s.best, current)

    // The guards repeat in SQL so the row can never move backwards, whatever
    // the read above saw: best_streak only grows, and an older date never
    // overwrites a newer one.
    db.prepare(
      `INSERT INTO streaks (user_id, game, current_streak, best_streak, last_result_date, freeze_tokens)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, game) DO UPDATE SET
         current_streak = excluded.current_streak,
         best_streak = MAX(streaks.best_streak, excluded.best_streak),
         last_result_date = excluded.last_result_date
       WHERE streaks.last_result_date IS NULL
          OR excluded.last_result_date > streaks.last_result_date`,
    ).run(userId, game, current, best, date, s.freezeTokens)

    return getStreak(db, userId, game)
  })
}
