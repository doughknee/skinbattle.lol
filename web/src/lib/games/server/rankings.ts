// Ranking slices (server-only): the sliced-rankings layer of the Insights
// track - best skins per price tier, skin line, champion, or release year
// ("best 975 RP skins" is a purchasing guide nobody does well). Every slice
// is a stable URL; thin data renders as "Early Rankings - still calibrating"
// with battle counts visible, per the cold-start strategy.

import type { DatabaseSync } from 'node:sqlite'
import type {
  RankingRow,
  RankingsIndex,
  RankingsState,
  SliceLink,
} from '../types'
import { answerBlock } from '../answer'
import { getDb } from './db'
import { cachedAsync, cachedSync, getCatalogVersion, getRatingVersion } from './snapshotCache'
import {
  allCatalogSkins,
  ensureCatalog,
  getMeta,
  type CatalogSkin,
} from './catalog'
import { factsFor, PRICE_TIERS } from './facts'
import { ratingEventCount, RATED_IN_CATALOG, skinVoters } from './ratings'
import { kebab, skinSlug } from '../slug'

// Page size: the route loads the first page server-side and "Show more"
// pulls deeper pages by offset.
const ROW_CAP = 100
// Roadmap threshold: rankings count as calibrated once the median rated
// skin has ~10 battles.
const CALIBRATED_MEDIAN = 10
// A skin line needs a few members before "best of" means anything.
const LINE_MIN_SKINS = 4

// ─── slice resolution ───────────────────────────────────────────────────────

interface Slice {
  title: string
  subtitle: string
  // Plural noun phrase for answerBlock, read mid-sentence as "highest-rated
  // of the <scope>". It is not the title: "Best 975 RP skins" is a heading,
  // "975 RP skins" is the thing being compared.
  scope: string
  match: (skin: CatalogSkin) => boolean
}

function rankingsVersion(db: DatabaseSync): string {
  return `${getCatalogVersion(db)}:${getRatingVersion(db)}`
}

// Skin lines keyed by their kebab slug ("k-da" → "K/DA").
function lineBySlug(db: DatabaseSync): ReadonlyMap<string, string> {
  return cachedSync(db, 'lineBySlug', getCatalogVersion(db), 5 * 60_000, () => {
    const map = new Map<string, string>()
    for (const skin of allCatalogSkins(db)) {
      for (const set of factsFor(skin.id)?.sets ?? []) {
        if (set !== 'Legacy') map.set(kebab(set), set)
      }
    }
    return map
  })
}

function resolveSlice(db: DatabaseSync, slice: string): Slice | null {
  if (slice === 'all') {
    return {
      // The page that owns "best League of Legends skins" - the H1 says so.
      // The nav, footer and slice bar still call it "Full ranking" (siteMap.ts):
      // /skins owns the phrase "All Skins", and a second entry reading the same
      // sends people to the wrong lens - this one is a verdict, that one is a
      // wardrobe. Title and subtitle are STATIC: they are the <title> and the
      // meta description, and a SERP snippet is cached for weeks.
      title: 'Best League of Legends Skins',
      subtitle:
        'Every League of Legends skin ranked by SkinBattle community battles, with a rating, an uncertainty band and a battle count for each.',
      scope: 'League of Legends skins',
      match: () => true,
    }
  }
  const price = /^price-(\d+)$/.exec(slice)
  if (price) {
    const tier = Number(price[1])
    if (!(PRICE_TIERS as readonly number[]).includes(tier)) return null
    return {
      title: `Best ${tier.toLocaleString()} RP skins`,
      subtitle: `Every ${tier.toLocaleString()} RP skin, ranked. The purchasing guide.`,
      scope: `${tier.toLocaleString()} RP skins`,
      match: (s) => factsFor(s.id)?.cost === tier,
    }
  }
  const year = /^year-(\d{4})$/.exec(slice)
  if (year) {
    const years = cachedSync(db, 'rankingYears', getCatalogVersion(db), 5 * 60_000, () =>
      new Set(allCatalogSkins(db).map((s) => factsFor(s.id)?.release?.slice(0, 4))),
    )
    if (!years.has(year[1])) return null
    return {
      title: `Best skins of ${year[1]}`,
      subtitle: `Everything Riot shipped in ${year[1]}, ranked.`,
      scope: `skins released in ${year[1]}`,
      match: (s) => factsFor(s.id)?.release?.startsWith(year[1]) ?? false,
    }
  }
  const line = /^line-(.+)$/.exec(slice)
  if (line) {
    const name = lineBySlug(db).get(line[1])
    if (!name) return null
    return {
      title: `Best ${name} skins`,
      subtitle: `The ${name} line, ranked by community battles.`,
      scope: `${name} skins`,
      match: (s) => factsFor(s.id)?.sets.includes(name) ?? false,
    }
  }
  const champ = /^champion-(.+)$/.exec(slice)
  if (champ) {
    const id = champ[1].toLowerCase()
    const skin = allCatalogSkins(db).find(
      (s) => s.championId.toLowerCase() === id,
    )
    if (!skin) return null
    return {
      title: `Best ${skin.championName} skins`,
      subtitle: `${skin.championName}'s wardrobe, ranked by community battles.`,
      scope: `${skin.championName} skins`,
      match: (s) => s.championId === skin.championId,
    }
  }
  return null
}

// ─── state ──────────────────────────────────────────────────────────────────

// Constant JSON paths match the winner and loser expression indexes. Count
// each side separately so only the requested skins' appearances are visited.
function headToHeadCounts(db: DatabaseSync, skinIds: string[]) {
  const counts = new Map<string, number>()
  if (!skinIds.length) return counts
  const ids = JSON.stringify(skinIds)
  const results = db.prepare(
    `SELECT json_extract(payload, '$.winnerId') AS skin_id, COUNT(*) AS appearances
       FROM game_events
      WHERE game = 'quick-battle' AND type = 'battle_voted'
        AND json_extract(payload, '$.winnerId') IN (SELECT value FROM json_each(?))
      GROUP BY skin_id
      UNION ALL
     SELECT json_extract(payload, '$.loserId') AS skin_id, COUNT(*) AS appearances
       FROM game_events
      WHERE game = 'quick-battle' AND type = 'battle_voted'
        AND json_extract(payload, '$.loserId') IN (SELECT value FROM json_each(?))
      GROUP BY skin_id`,
  ).all(ids, ids)
  for (const result of results) {
    const id = String(result.skin_id)
    counts.set(id, (counts.get(id) ?? 0) + Number(result.appearances))
  }
  return counts
}

export async function rankingsState(
  slice: string,
  offset = 0,
  { includeH2h = true, limit = ROW_CAP }: { includeH2h?: boolean; limit?: number } = {},
): Promise<RankingsState | null> {
  const db = getDb()
  await ensureCatalog(db)
  const start = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0
  const pageSize = Number.isFinite(limit)
    ? Math.min(ROW_CAP, Math.max(1, Math.trunc(limit)))
    : ROW_CAP
  // Canonicalize equivalent spellings before allocating a slice cache slot.
  if (slice.startsWith('champion-')) slice = slice.toLowerCase()
  slice = slice.replace(/^price-0+(?=\d)/, 'price-')
  const resolved = resolveSlice(db, slice)
  if (!resolved) return null

  const base = cachedSync(db, `rankingsBase:${slice}`, rankingsVersion(db), 15_000,
    () => buildRankingsBase(db, slice, resolved),
  )
  const from = Math.min(start, base.rated.length)
  // Keep only the most recent page per slice. Arbitrary offsets and limits
  // cannot evict the sorted base from the shared snapshot cache.
  const key = `${from}:${pageSize}:${includeH2h}`
  if (base.lastPage?.key === key) return base.lastPage.state
  const page = base.rated.slice(from, from + pageSize)
  const h2h = includeH2h === false
    ? null
    : headToHeadCounts(db, page.map((x) => x.skin.id))
  const rows: RankingRow[] = page.map((x, i) => ({
    rank: from + i + 1,
    skinId: x.skin.id,
    slug: skinSlug(x.skin.name, x.skin.id),
    name: x.skin.name,
    championName: x.skin.championName,
    championId: x.skin.championId,
    wins: x.r.wins,
    ...(h2h && { h2hBattles: h2h.get(x.skin.id) ?? 0 }),
    splashUrl: x.skin.splashUrl,
    rating: Math.round(x.r.rating),
    uncertainty: Math.round(x.r.uncertainty),
    battles: x.r.battles,
    cost: factsFor(x.skin.id)?.cost ?? null,
    release: factsFor(x.skin.id)?.release ?? null,
  }))

  const state = { ...base.metadata, rows }
  base.lastPage = { key, state }
  return state
}

function buildRankingsBase(db: DatabaseSync, slice: string, resolved: Slice) {
  const ratings = new Map(
    (
      db
        .prepare(
          'SELECT skin_id, rating, uncertainty, battles, wins FROM skin_ratings WHERE battles > 0',
        )
        .all() as unknown as {
        skin_id: string
        rating: number
        uncertainty: number
        battles: number
        wins: number
      }[]
    ).map((r) => [r.skin_id, r]),
  )

  const members = allCatalogSkins(db).filter(resolved.match)
  const rated = members
    .map((s) => ({ skin: s, r: ratings.get(s.id) }))
    .filter((x): x is { skin: CatalogSkin; r: NonNullable<typeof x.r> } => !!x.r)
    .sort((a, b) => b.r.rating - a.r.rating)

  const battles = rated.map((x) => x.r.battles).sort((a, b) => a - b)
  const medianBattles =
    battles.length > 0 ? battles[Math.floor(battles.length / 2)] : 0

  // Built from rated[0], not rows[0]: a "Show more" page starts at an offset
  // and its first row is not the leader, but the verdict must still be the
  // slice's. answerBlock is a deterministic template - no model runs, and the
  // same data always renders the same words, which is what makes it quotable.
  //
  // Rounded to the same integers the rows carry, not handed the raw floats:
  // answerBlock floors what it is given while the rows round, so a raw ±204.6
  // would print "±205" in the table and "±204" in the sentence directly above
  // it. Same numbers on one screen or the page argues with itself - and the
  // rounded band is the one the reader can see, so it is the one that decides
  // whether the claim is settled.
  //
  // The head count is the second half of the verdict and is queried only for
  // the leader - the one skin the sentence is about. Everyone else's voters
  // are nobody's business and would cost 100 scans a page.
  const leader = rated[0]
  const leaderVoters = leader
    ? skinVoters(db, leader.skin.id)
    : { members: 0, guests: 0 }
  const answer = answerBlock({
    scope: resolved.scope,
    leader: leader
      ? {
          name: leader.skin.name,
          rating: Math.round(leader.r.rating),
          uncertainty: Math.round(leader.r.uncertainty),
          battles: leader.r.battles,
          voters: leaderVoters,
        }
      : null,
    rated: rated.length,
    total: members.length,
  })

  const metadata = {
    slice,
    title: resolved.title,
    subtitle: resolved.subtitle,
    ratedCount: rated.length,
    totalCount: members.length,
    medianBattles,
    calibrating: medianBattles < CALIBRATED_MEDIAN,
    answer,
    leaderVoters,
    refitAt: getMeta(db, 'refit_at'),
    totalVotes: slice === 'all' ? ratingEventCount(db) : null,
  }
  return {
    metadata,
    rated,
    lastPage: null as { key: string; state: RankingsState } | null,
  }
}

// ─── battle dock Top 3 ──────────────────────────────────────────────────────

// The /battle dock's standings, returned inline with every deal, vote and
// undo. Same rows rankingsState(slice, 0, { limit: 3, includeH2h: false })
// produces - same catalog scope (num != 0), same order (rating desc, ties in
// catalog order: champion_id, num) - but one indexed query instead of the
// slice base build, which also scans the event log for the leader's voters
// and counts every rating event. None of that is shown in the dock.
export function topThreeRankings(
  db: DatabaseSync,
  championSlug?: string | null,
): RankingRow[] {
  const champion = championSlug ?? null
  const rows = db
    .prepare(
      `SELECT r.skin_id AS skinId, r.rating AS rating, r.uncertainty AS uncertainty,
              r.battles AS battles, r.wins AS wins, c.name AS name,
              c.champion_name AS championName, c.champion_id AS championId,
              c.splash_url AS splashUrl
         FROM skin_ratings r
         JOIN catalog_skins c ON c.id = r.skin_id
        WHERE c.num != 0 AND r.battles > 0
          AND (? IS NULL OR LOWER(c.champion_id) = LOWER(?))
        ORDER BY r.rating DESC, c.champion_id, c.num
        LIMIT 3`,
    )
    .all(champion, champion) as unknown as {
    skinId: string
    rating: number
    uncertainty: number
    battles: number
    wins: number
    name: string
    championName: string
    championId: string
    splashUrl: string
  }[]
  return rows.map((r, i) => ({
    rank: i + 1,
    skinId: r.skinId,
    slug: skinSlug(r.name, r.skinId),
    name: r.name,
    championName: r.championName,
    championId: r.championId,
    wins: r.wins,
    splashUrl: r.splashUrl,
    rating: Math.round(r.rating),
    uncertainty: Math.round(r.uncertainty),
    battles: r.battles,
    cost: factsFor(r.skinId)?.cost ?? null,
    release: factsFor(r.skinId)?.release ?? null,
  }))
}

// ─── index ──────────────────────────────────────────────────────────────────

export async function rankingsIndex(): Promise<RankingsIndex> {
  const db = getDb()
  await ensureCatalog(db)
  return cachedAsync(db, 'rankingsIndex', rankingsVersion(db), 30_000, async () =>
    buildRankingsIndex(db),
  )
}

function buildRankingsIndex(db: DatabaseSync): RankingsIndex {
  const skins = allCatalogSkins(db)

  // Rated membership per slice, so /sitemap.xml can gate on the same count
  // sliceIsIndexable() uses. One query, then set lookups inside the counting
  // passes that already run.
  const rated = new Set(
    (
      db
        .prepare(
          'SELECT skin_id FROM skin_ratings WHERE battles > 0',
        )
        .all() as unknown as { skin_id: string }[]
    ).map((r) => r.skin_id),
  )

  const prices: SliceLink[] = PRICE_TIERS.map((tier) => {
    const members = skins.filter((s) => factsFor(s.id)?.cost === tier)
    return {
      slice: `price-${tier}`,
      label: `${tier.toLocaleString()} RP`,
      count: members.length,
      rated: members.filter((s) => rated.has(s.id)).length,
    }
  }).filter((p) => p.count > 0)

  type Tally = { count: number; rated: number }
  const bump = (m: Map<string, Tally>, k: string, isRated: boolean) => {
    const t = m.get(k) ?? { count: 0, rated: 0 }
    t.count += 1
    if (isRated) t.rated += 1
    m.set(k, t)
  }

  const yearCounts = new Map<string, Tally>()
  const lineCounts = new Map<string, Tally>()
  const champCounts = new Map<string, Tally & { name: string }>()
  for (const s of skins) {
    const f = factsFor(s.id)
    const isRated = rated.has(s.id)
    const y = f?.release?.slice(0, 4)
    if (y) bump(yearCounts, y, isRated)
    for (const set of f?.sets ?? []) {
      if (set !== 'Legacy') bump(lineCounts, set, isRated)
    }
    const c = champCounts.get(s.championId) ?? {
      name: s.championName,
      count: 0,
      rated: 0,
    }
    c.count += 1
    if (isRated) c.rated += 1
    champCounts.set(s.championId, c)
  }

  return {
    prices,
    years: [...yearCounts.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([y, t]) => ({ slice: `year-${y}`, label: y, ...t })),
    lines: [...lineCounts.entries()]
      .filter(([, t]) => t.count >= LINE_MIN_SKINS)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, t]) => ({ slice: `line-${kebab(name)}`, label: name, ...t })),
    champions: [...champCounts.entries()]
      .sort((a, b) => a[1].name.localeCompare(b[1].name))
      .map(([id, c]) => ({
        slice: `champion-${id.toLowerCase()}`,
        label: c.name,
        count: c.count,
        rated: c.rated,
      })),
  }
}

// ─── catalog Elo index ──────────────────────────────────────────────────────

// The whole catalog's Elo standing in one list, for catalog-wide sorts (the
// skins page's "Battle Rating" sort). Rank is sitewide among rated skins.
export function catalogEloIndex(): {
  skinId: string
  rating: number
  rank: number
}[] {
  const db = getDb()
  return cachedSync(db, 'catalogEloIndex', rankingsVersion(db), 15_000, () => {
    // Catalog-joined so an orphaned rating row cannot hold a rank a real skin
    // should have - the same set globalRank() counts.
    const rows = db
      .prepare(
        `SELECT r.skin_id, r.rating ${RATED_IN_CATALOG} ORDER BY r.rating DESC`,
      )
      .all() as unknown as { skin_id: string; rating: number }[]
    return rows.map((r, i) => ({ skinId: r.skin_id, rating: r.rating, rank: i + 1 }))
  }).slice()
}
