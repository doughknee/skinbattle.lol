import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { recentCommunityPicks } from '../server/home'

// Pass votes newest first. A unique loser per vote identifies the exact
// matchup kept when a skin wins repeatedly.
function feed(winners: number[]) {
  const db = new DatabaseSync(':memory:')
  try {
    db.exec(`
      CREATE TABLE game_events (id INTEGER PRIMARY KEY, game TEXT, type TEXT,
        payload TEXT, created_at TEXT);
      CREATE TABLE catalog_skins (id TEXT PRIMARY KEY, name TEXT,
        champion_id TEXT, champion_name TEXT, splash_url TEXT);
    `)
    const skin = db.prepare(
      "INSERT OR IGNORE INTO catalog_skins VALUES (?, ?, 'MissFortune', 'Miss Fortune', ?)",
    )
    const vote = db.prepare(
      "INSERT INTO game_events VALUES (NULL, 'quick-battle', 'battle_voted', ?, ?)",
    )
    for (let i = winners.length - 1; i >= 0; i--) {
      const winnerId = String(winners[i])
      const loserId = String(100 + i)
      skin.run(winnerId, `Skin ${winnerId}`, `/${winnerId}.jpg`)
      skin.run(loserId, `Opponent ${i}`, '/opponent.jpg')
      vote.run(JSON.stringify({ winnerId, loserId }), new Date(100000 - i).toISOString())
    }
    return recentCommunityPicks(db)
  } finally {
    db.close()
  }
}

describe('recentCommunityPicks', () => {
  it('takes the newest win per skin in time order, up to 12 winners', () => {
    const picks = feed([1, 1, 1, 1, 2, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(picks.map((p) => p.winnerName)).toEqual(
      Array.from({ length: 12 }, (_, i) => `Skin ${i + 1}`),
    )
    expect(picks[0]).toEqual({
      winnerName: 'Skin 1',
      winnerSplashUrl: '/1.jpg',
      loserName: 'Opponent 0',
      championId: 'MissFortune',
      championName: 'Miss Fortune',
      championSlug: 'missfortune',
      createdAt: new Date(100000).toISOString(),
    })
  })

  it('appends the newest repeats only after all distinct winners', () => {
    const picks = feed([1, 1, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(picks.map((p) => p.loserName)).toEqual(
      [0, 2, 4, 6, 7, 8, 9, 10, 11, 12, 1, 3].map((i) => `Opponent ${i}`),
    )
  })

  it('finds the 300th vote after a burst but excludes the 301st', () => {
    const picks = feed([...Array(299).fill(1), 2, 3])
    expect(picks).toHaveLength(12)
    expect(picks[1].winnerName).toBe('Skin 2')
    expect(picks.map((p) => p.winnerName)).not.toContain('Skin 3')
  })

  it('never invents rows for a short history', () => {
    expect(feed([1, 1])).toHaveLength(2)
    expect(feed([])).toEqual([])
  })
})
