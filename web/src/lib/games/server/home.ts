// Home page state (server-only): the daily hero slide set plus the live
// numbers the landing sections run on.
//
// The hero set is deterministic from the UTC date - everyone sees the same
// six skins, same as the dailies (see ./daily). A couple of slots go to
// current Elo headliners so the slideshow opens strong; the rest are seeded
// picks from the whole catalog, deduped by champion so one wardrobe never
// dominates the day.

import type { DatabaseSync } from 'node:sqlite'
import type { HomeSlide, HomeState, RecentCommunityPick } from '../types'
import type { HomeArenaState, HomeShowdown } from '../homeArenaFn'
import { getDb } from './db'
import { cachedAsync, getCatalogVersion, getRatingVersion } from './snapshotCache'
import {
  allCatalogSkins,
  catalogSkinTotal,
  championCount,
  ensureCatalog,
  type CatalogSkin,
} from './catalog'
import { factsFor } from './facts'
import { seedFloats, puzzleDay } from './daily'
import {
  getSkinRating,
  globalRank,
  ratedCount,
  RATED_IN_CATALOG,
} from './ratings'
import { communityBattleCount } from './quickbattle'
import { droughtIndex } from './insights'
import { skinSlug } from '../slug'

const SLIDE_COUNT = 6
// Slides drawn from the current top of the Elo board (when one exists).
const HEADLINER_SLOTS = 2
const HEADLINER_POOL = 20
// Drought rows surfaced on the home page.
const DROUGHT_ROWS = 3

function topRatedSkins(db: DatabaseSync, catalog: CatalogSkin[]): CatalogSkin[] {
  const ids = (
    db
      .prepare(
        `SELECT r.skin_id ${RATED_IN_CATALOG} ORDER BY r.rating DESC LIMIT ?`,
      )
      .all(HEADLINER_POOL) as unknown as { skin_id: string }[]
  ).map((r) => r.skin_id)
  const byId = new Map(catalog.map((s) => [s.id, s]))
  return ids.map((id) => byId.get(id)).filter((s): s is CatalogSkin => !!s)
}

function pickSlides(db: DatabaseSync, date: string): CatalogSkin[] {
  const catalog = allCatalogSkins(db)
  // Only skins with a known RP price - the overlay's price line should
  // never read "unknown" on the front page.
  const field = catalog.filter((s) => factsFor(s.id)?.cost != null)
  if (field.length === 0) return []

  const floats = seedFloats(`home-hero:${date}`, 96)
  let cursor = 0
  const next = () => floats[cursor++ % floats.length]

  const picked: CatalogSkin[] = []
  const champions = new Set<string>()
  const take = (pool: CatalogSkin[]): void => {
    // Bounded retries keep the draw deterministic even when the pool is
    // mostly duplicates of champions already on stage.
    for (let i = 0; i < 24; i++) {
      const skin = pool[Math.floor(next() * pool.length)]
      if (!skin || champions.has(skin.championId)) continue
      picked.push(skin)
      champions.add(skin.championId)
      return
    }
  }

  const headliners = topRatedSkins(db, catalog)
  for (let i = 0; i < HEADLINER_SLOTS && headliners.length > 0; i++) {
    take(headliners)
  }
  while (picked.length < SLIDE_COUNT) {
    const before = picked.length
    take(field)
    if (picked.length === before) break // pool exhausted of new champions
  }
  return picked
}

export async function homeState(): Promise<HomeState> {
  const db = getDb()
  await ensureCatalog(db)
  const date = puzzleDay()
  const version = `${date}:${getCatalogVersion(db)}:${getRatingVersion(db)}`
  return cachedAsync(db, 'homeState', version, 15_000, () => buildHomeState(db, date))
}

async function buildHomeState(db: DatabaseSync, date: string): Promise<HomeState> {
  const slides: HomeSlide[] = pickSlides(db, date).map((s) => {
    const r = getSkinRating(db, s.id)
    return {
      skinId: s.id,
      slug: skinSlug(s.name, s.id),
      name: s.name,
      championId: s.championId,
      championName: s.championName,
      splashUrl: s.splashUrl,
      cost: factsFor(s.id)?.cost ?? null,
      rank: r.battles > 0 ? globalRank(db, r.rating) : null,
      battles: r.battles,
    }
  })

  const drought = await droughtIndex()

  return {
    date,
    slides,
    // The same helpers every other page prints from (catalog.ts, ratings.ts)
    // - the home counters are the most-quoted numbers on the site and used to
    // be computed here on their own, orphans and all.
    community: {
      battles: communityBattleCount(db),
      rated: ratedCount(db),
      catalog: catalogSkinTotal(db),
      champions: championCount(db),
    },
    drought:
      drought.rows.length > 0
        ? { top: drought.rows.slice(0, DROUGHT_ROWS), stats: drought.stats }
        : null,
  }
}

// Additional public data returned with the arena loader.
declare module '../homeArenaFn' {
  interface HomeArenaState {
    recentPicks: RecentCommunityPick[]
  }

  interface HomeShowdown {
    cost: number | null
    isUpset: boolean
  }
}

// Bound the scan before joining the catalog. Event IDs break timestamp ties
// and still reflect insertion order after an undo deletes a vote.
export function recentCommunityPicks(db = getDb()): RecentCommunityPick[] {
  const limit = 12
  type VoteRow = Omit<RecentCommunityPick, 'championSlug'> & { winnerId: string }
  let rows: VoteRow[]
  try {
    rows = db
      .prepare(
        `WITH recent AS (
           SELECT id, payload, created_at FROM game_events NOT INDEXED
           WHERE game = 'quick-battle' AND type = 'battle_voted' AND json_valid(payload)
           ORDER BY id DESC LIMIT 300
         )
         SELECT w.id AS winnerId, w.name AS winnerName,
                w.splash_url AS winnerSplashUrl, l.name AS loserName,
                w.champion_id AS championId, w.champion_name AS championName,
                e.created_at AS createdAt
         FROM recent AS e
         JOIN catalog_skins AS w ON w.id = json_extract(e.payload, '$.winnerId')
         JOIN catalog_skins AS l ON l.id = json_extract(e.payload, '$.loserId')
         ORDER BY e.id DESC`,
      )
      .all() as unknown as VoteRow[]
  } catch {
    return []
  }

  // Keep newest-first order within each group. Repeats only fill the tail
  // when the window contains fewer than 12 different winning skins.
  const seen = new Set<string>()
  const unique: RecentCommunityPick[] = []
  const repeats: RecentCommunityPick[] = []
  for (const { winnerId, ...pick } of rows) {
    const repeated = seen.has(winnerId)
    if (repeated && repeats.length >= limit - unique.length) continue
    const group = repeated ? repeats : unique
    group.push({ ...pick, championSlug: pick.championId.toLowerCase() })
    seen.add(winnerId)
    if (unique.length === limit) return unique
  }
  return unique.concat(repeats.slice(0, limit - unique.length))
}

// Match the ranking slices' order, including catalog order on exact ties.
// Keep the unrounded rating until after selecting the leader and the ranks.
export async function homeArenaState(): Promise<HomeArenaState> {
  const db = getDb()
  await ensureCatalog(db)
  const date = puzzleDay()
  const version = `${date}:${getCatalogVersion(db)}:${getRatingVersion(db)}`
  return cachedAsync(db, 'homeArenaState', version, 15_000, () => buildHomeArenaState(db, date))
}

async function buildHomeArenaState(db: DatabaseSync, date: string): Promise<HomeArenaState> {
  const catalog = allCatalogSkins(db)
  const byId = new Map(catalog.map((skin) => [skin.id, skin]))
  const ratings = db
    .prepare(
      `SELECT r.skin_id, r.rating, r.battles ${RATED_IN_CATALOG}
       ORDER BY r.rating DESC, c.champion_id, c.num`,
    )
    .all() as unknown as { skin_id: string; rating: number; battles: number }[]

  const rated = ratings.map((row) => ({
    skin: byId.get(row.skin_id)!,
    rating: Math.round(row.rating),
    battles: row.battles,
  }))

  function feature(skin: CatalogSkin, rating: number | null) {
    return {
      skinId: skin.id,
      slug: skinSlug(skin.name, skin.id),
      championId: skin.championId,
      championSlug: skin.championId.toLowerCase(),
      championName: skin.championName,
      splashUrl: skin.splashUrl,
      rating,
    }
  }

  const showdowns: HomeShowdown[] = []
  for (const championId of ['Akali', 'Ezreal', 'Irelia']) {
    const wardrobe = catalog.filter((s) => s.championId === championId)
    const standings = rated
      .filter((r) => r.skin.championId === championId)
      .map((r) => ({ ...r, cost: factsFor(r.skin.id)?.cost ?? null }))

    // Count actual price reversals within this wardrobe. A budget skin
    // beats dearer rivals, or a premium skin trails cheaper ones. A tied
    // Elo display or an unknown price is never evidence of an upset.
    let pick = standings[0]
    let mostReversals = 0
    for (const entry of standings) {
      const { cost, rating } = entry
      if (cost === null || (cost > 750 && cost < 1820)) continue
      const reversals = standings.filter((other) =>
        other.cost !== null && (cost <= 750
          ? other.cost > cost && other.rating < rating
          : other.cost < cost && other.rating > rating),
      ).length
      if (reversals > mostReversals) {
        pick = entry
        mostReversals = reversals
      }
    }
    const skin = pick?.skin ?? wardrobe[0]
    if (!skin) continue
    showdowns.push({
      ...feature(skin, pick?.rating ?? null),
      skinName: skin.name,
      cost: factsFor(skin.id)?.cost ?? null,
      isUpset: mostReversals > 0,
      rank: pick ? standings.indexOf(pick) + 1 : null,
      totalSkins: wardrobe.length,
    })
  }

  const leader = rated[0]
  const spotlight = leader?.skin ?? pickSlides(db, date)[0] ?? catalog[0]
  function art(name: string, index: number) {
    return (
      catalog.find((s) => s.name === name)?.splashUrl ||
      rated[index]?.skin.splashUrl ||
      leader?.skin.splashUrl ||
      catalog[index]?.splashUrl ||
      catalog[0]?.splashUrl ||
      ''
    )
  }

  return {
    showdowns,
    recentPicks: recentCommunityPicks(db),
    spotlight: spotlight
      ? {
          ...feature(spotlight, leader?.rating ?? null),
          name: spotlight.name,
          battles: leader?.battles ?? 0,
        }
      : null,
    arcadeArt: {
      splashdle: art('Spirit Blossom Ahri', 0),
      tierDrop: art('K/DA ALL OUT Akali', 1),
      chromaVision: art('Stargazer Vex', 2),
      pricePoint: art('Battle Academia Ezreal', 3),
    },
    community: {
      battles: communityBattleCount(db),
      rated: ratedCount(db),
      catalog: catalogSkinTotal(db),
      champions: championCount(db),
    },
  }
}
