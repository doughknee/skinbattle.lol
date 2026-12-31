// The Mirror (server-only): a read surface over the rating data Quick
// Battle generates - personal tier list, contrarian takes, taste profile,
// wardrobe completion. Design principle 2: this is the killer feature; every
// battle sharpens the user's own reflection, not just the global ranking.
//
// Strictly read-only: viewing the mirror never mints a user, never writes a
// row (peekUserReadOnly, never ensureUser). All numbers derive from
// user_skin_ratings / skin_ratings, which are themselves derived from the
// append-only game_events log.

import type { DatabaseSync } from 'node:sqlite'
import type {
  ChampionCompletion,
  ContrarianTake,
  MirrorGroupPreview,
  MirrorSkin,
  MirrorState,
  MirrorTier,
  TasteEntry,
  TierName,
} from '../types'
import { MIRROR_PAGE_SIZE } from '../types'
import { getDb } from './db'
import { peekUserReadOnly } from './guests'
import { globalRank } from './ratings'
import { userBattleCounts } from './quickbattle'
import { factsFor, skinSets } from './facts'
import { skinSlug } from '../slug'

// ─── tuning ─────────────────────────────────────────────────────────────────

// Tier floors on the personal Elo scale (start 1500, K=48). Chosen so the
// FIRST battle already moves a skin out of B (one win ≈ 1524 → A, one loss
// ≈ 1476 → C - the mirror answers back immediately), while the extremes are
// earned: S takes ~4 straight wins, D ~5 straight losses. B is the narrow
// "the jury's split" band around the start rating.
const TIER_FLOORS: [TierName, number][] = [
  ['S', 1590],
  ['A', 1520],
  ['B', 1480],
  ['C', 1410],
  ['D', -Infinity],
]

// A contrarian take needs a real sample on BOTH sides, or it's noise: the
// user must have fought the skin more than once, and the community rating
// must rest on enough battles to mean something.
const CONTRARIAN_MIN_PERSONAL = 2
const CONTRARIAN_MIN_COMMUNITY = 8
const CONTRARIAN_MIN_GAP = 50
const CONTRARIAN_LIMIT = 8

// Taste profile: a group (skin line or champion) only counts once multiple
// of its skins are rated (one skin says nothing about the group), and only
// deltas clear of Elo jitter make the list.
const TASTE_MIN_SKINS = 2
const TASTE_MIN_DELTA = 20
const TASTE_LIMIT = 3

// Wardrobe completion list cap - the rest collapses into "+N more".
const COMPLETION_LIMIT = 12

// ─── data assembly ──────────────────────────────────────────────────────────

interface RatedRow {
  skinId: string
  name: string
  championId: string
  championName: string
  splashUrl: string
  personal: number
  personalBattles: number
  community: number | null
  communityBattles: number | null
}

const RATED_ROWS = `SELECT u.skin_id AS skinId, c.name AS name,
              c.champion_id AS championId, c.champion_name AS championName,
              c.splash_url AS splashUrl,
              u.rating AS personal, u.battles AS personalBattles,
              r.rating AS community, r.battles AS communityBattles
       FROM user_skin_ratings u
       JOIN catalog_skins c ON c.id = u.skin_id
       LEFT JOIN skin_ratings r ON r.skin_id = u.skin_id
       WHERE u.user_id = ? AND u.battles > 0 AND c.num != 0`

function loadRatedRows(db: DatabaseSync, userId: string): RatedRow[] {
  return db
    .prepare(`${RATED_ROWS} ORDER BY u.rating DESC, u.skin_id`)
    .all(userId) as unknown as RatedRow[]
}

function displayGap(personal: number, community: number): number {
  return Math.round(personal) - Math.round(community)
}

function toMirrorSkin(r: RatedRow): MirrorSkin {
  return {
    skinId: r.skinId,
    slug: skinSlug(r.name, r.skinId),
    name: r.name,
    championId: r.championId,
    championName: r.championName,
    splashUrl: r.splashUrl,
    rating: Math.round(r.personal),
    battles: r.personalBattles,
    communityRating: r.community === null ? null : Math.round(r.community),
    communityBattles: r.communityBattles ?? 0,
    gap: r.community === null ? null : displayGap(r.personal, r.community),
    cost: factsFor(r.skinId)?.cost ?? null,
    lines: skinSets(r.skinId),
  }
}

// Bucket by fixed floors (not quantiles): a skin only changes tier when ITS
// rating moves, so the list is stable under new battles elsewhere - and a
// tier means the same thing for every user.
function tierFor(r: RatedRow): TierName {
  return TIER_FLOORS.find(([, floor]) => r.personal >= floor)![0]
}

function toPick(r: RatedRow) {
  return { ...toMirrorSkin(r), tier: tierFor(r) }
}

// Only enrich the visible skins and the six group covers. The highlights
// still summarize the entire wardrobe, including skins on subsequent pages.
function buildTiers(rows: RatedRow[], championTotals: Record<string, number>) {
  const tiers = new Map<TierName, MirrorTier>(
    TIER_FLOORS.map(([tier]) => [tier, { tier, skins: [], total: 0, hasMore: false }]),
  )
  type Group = Omit<MirrorGroupPreview, 'cover'> & { cover: RatedRow }
  const groups = { champion: new Map<string, Group>(), line: new Map<string, Group>() }
  function add(kind: Group['kind'], id: string, name: string, row: RatedRow, tier: TierName) {
    let g = groups[kind].get(id)
    if (!g) {
      g = {
        kind, id, name, cover: row, rated: 0, average: 0,
        total: kind === 'champion' ? championTotals[id] : 0,
        counts: { S: 0, A: 0, B: 0, C: 0, D: 0 },
      }
      groups[kind].set(id, g)
    }
    g.rated++
    g.counts[tier]++
    g.average += Math.round(row.personal)
  }
  for (const row of rows) {
    const tier = tierFor(row)
    const bucket = tiers.get(tier)!
    bucket.total++
    if (bucket.total <= MIRROR_PAGE_SIZE) bucket.skins.push(toMirrorSkin(row))
    else bucket.hasMore = true
    add('champion', row.championId, row.championName, row, tier)
    for (const line of skinSets(row.skinId)) add('line', line, line, row, tier)
  }
  const previews = (kind: Group['kind']) => [...groups[kind].values()]
    .filter((g) => kind === 'champion' || g.rated >= 2)
    .sort((a, b) => b.rated - a.rated || a.name.localeCompare(b.name, 'en'))
    .slice(0, 3)
    .map((g) => ({ ...g, average: g.average / g.rated, cover: toPick(g.cover) }))
  const bottom = tiers.get('D')!.total
  return {
    tiers: [...tiers.values()],
    lineNames: [...groups.line.values()].filter((g) => g.rated >= 2).map((g) => g.name),
    mostRated: { champion: previews('champion'), line: previews('line') },
    lowest: rows.slice(-Math.min(bottom || 6, 8)).reverse().map(toPick),
  }
}

export function mirrorTierPage(
  tier: TierName,
  offset: number,
  restoreToken?: string | null,
  limit = MIRROR_PAGE_SIZE,
): MirrorTier {
  const start = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0
  const size = Number.isFinite(limit)
    ? Math.min(MIRROR_PAGE_SIZE, Math.max(1, Math.trunc(limit)))
    : MIRROR_PAGE_SIZE
  const i = TIER_FLOORS.findIndex(([name]) => name === tier)
  if (i < 0) throw new RangeError('Invalid Mirror tier')
  const db = getDb()
  const user = peekUserReadOnly(db, restoreToken)
  if (!user) return { tier, total: 0, skins: [], hasMore: false }
  const floor = TIER_FLOORS[i][1]
  const ceiling = i === 0 ? Infinity : TIER_FLOORS[i - 1][1]
  const rows = db.prepare(
    `SELECT *, COUNT(*) OVER () AS total FROM (${RATED_ROWS})
     WHERE personal >= ? AND personal < ?
     ORDER BY personal DESC, skinId LIMIT ? OFFSET ?`,
  ).all(user.id, floor, ceiling, size, start) as unknown as (RatedRow & { total: number })[]
  const total = rows[0]?.total ?? Number(db.prepare(
    `SELECT COUNT(*) AS n FROM (${RATED_ROWS}) WHERE personal >= ? AND personal < ?`,
  ).get(user.id, floor, ceiling)?.n)
  return { tier, total, skins: rows.map(toMirrorSkin), hasMore: start + rows.length < total }
}

function buildContrarian(db: DatabaseSync, rows: RatedRow[]): ContrarianTake[] {
  return rows
    .filter(
      (r) =>
        r.community !== null &&
        r.personalBattles >= CONTRARIAN_MIN_PERSONAL &&
        (r.communityBattles ?? 0) >= CONTRARIAN_MIN_COMMUNITY &&
        Math.abs(r.personal - r.community) >= CONTRARIAN_MIN_GAP,
    )
    .sort(
      (a, b) =>
        Math.abs(b.personal - b.community!) - Math.abs(a.personal - a.community!),
    )
    .slice(0, CONTRARIAN_LIMIT)
    .map((r) => ({
      skin: toPick(r),
      skinId: r.skinId,
      slug: skinSlug(r.name, r.skinId),
      name: r.name,
      championName: r.championName,
      splashUrl: r.splashUrl,
      personal: Math.round(r.personal),
      community: Math.round(r.community!),
      communityRank: globalRank(db, r.community!),
      gap: displayGap(r.personal, r.community!),
      personalBattles: r.personalBattles,
      communityBattles: r.communityBattles ?? 0,
    }))
}

// Over/under-indexing relative to the user's own average, grouped by skin
// line (the facts dataset's `set` tags - "you over-index on Coven")
// and by champion. Both pools compete on |delta|; entries carry their kind.
function buildTaste(rows: RatedRow[]): {
  over: TasteEntry[]
  under: TasteEntry[]
} {
  if (rows.length === 0) return { over: [], under: [] }
  const overallAvg = rows.reduce((s, r) => s + r.personal, 0) / rows.length

  const groups = new Map<
    string,
    { kind: TasteEntry['kind']; name: string; ratings: number[] }
  >()
  const add = (kind: TasteEntry['kind'], name: string, rating: number) => {
    const key = `${kind}:${name}`
    const g = groups.get(key) ?? { kind, name, ratings: [] }
    g.ratings.push(rating)
    groups.set(key, g)
  }
  for (const r of rows) {
    add('champion', r.championName, r.personal)
    for (const set of skinSets(r.skinId)) add('line', set, r.personal)
  }

  const entries: TasteEntry[] = [...groups.entries()]
    .filter(([, g]) => g.ratings.length >= TASTE_MIN_SKINS)
    .map(([key, g]) => ({
      kind: g.kind,
      id: key,
      name: g.name,
      delta: Math.round(
        g.ratings.reduce((s, v) => s + v, 0) / g.ratings.length - overallAvg,
      ),
      skinsRated: g.ratings.length,
    }))

  return {
    over: entries
      .filter((e) => e.delta >= TASTE_MIN_DELTA)
      .sort((a, b) => b.delta - a.delta)
      .slice(0, TASTE_LIMIT),
    under: entries
      .filter((e) => e.delta <= -TASTE_MIN_DELTA)
      .sort((a, b) => a.delta - b.delta)
      .slice(0, TASTE_LIMIT),
  }
}

// Per-champion wardrobe completion for champions the user has touched -
// principle 4: the collector itch wearing a progress bar.
function buildCompletion(
  db: DatabaseSync,
  rows: RatedRow[],
): { list: ChampionCompletion[]; more: number; championTotals: Record<string, number> } {
  const totals = new Map(
    (
      db
        .prepare(
          `SELECT champion_id AS id, champion_name AS name, COUNT(*) AS total
           FROM catalog_skins WHERE num != 0 GROUP BY champion_id`,
        )
        .all() as unknown as { id: string; name: string; total: number }[]
    ).map((r) => [r.id, r]),
  )

  const rated = new Map<string, number>()
  for (const r of rows) rated.set(r.championId, (rated.get(r.championId) ?? 0) + 1)

  const list = [...rated.entries()]
    .map(([championId, count]) => {
      const t = totals.get(championId)
      return {
        championId,
        championName: t?.name ?? championId,
        rated: count,
        total: t?.total ?? count,
      }
    })
    .sort(
      (a, b) =>
        b.rated / b.total - a.rated / a.total ||
        b.rated - a.rated ||
        a.championName.localeCompare(b.championName),
    )

  return {
    championTotals: Object.fromEntries(list.map((c) => [c.championId, c.total])),
    list: list.slice(0, COMPLETION_LIMIT),
    more: Math.max(0, list.length - COMPLETION_LIMIT),
  }
}

// ─── public surface (called from server functions) ──────────────────────────

export async function mirrorState(
  restoreToken?: string | null,
): Promise<MirrorState> {
  const db = getDb()
  // Use the same catalog snapshot as the ratings join, without starting a sync.
  const catalog = db
    .prepare(
      `SELECT COUNT(*) AS skins, COUNT(DISTINCT champion_id) AS champions
       FROM catalog_skins WHERE num != 0`,
    )
    .get() as { skins: number; champions: number }

  // peekUser refreshes the cookie and last_seen_at. Preserve the verified
  // token for the client's backup without either side effect.
  const user = peekUserReadOnly(db, restoreToken)
  const token = user
    ? db.prepare('SELECT guest_token FROM game_users WHERE id = ?').get(user.id)?.guest_token
    : null
  const base: MirrorState = {
    guestToken: typeof token === 'string' ? token : '',
    tier: user?.trustTier ?? 'guest',
    totalBattles: 0,
    skinsRated: 0,
    catalogTotal: catalog.skins,
    championsTouched: 0,
    championsTotal: catalog.champions,
    championTotals: {},
    tiers: [],
    lowest: [],
    mostRated: { champion: [], line: [] },
    lineNames: [],
    contrarian: [],
    tasteOver: [],
    tasteUnder: [],
    completion: [],
    completionMore: 0,
  }
  if (!user) return base

  const rows = loadRatedRows(db, user.id)
  if (rows.length === 0) return base

  const taste = buildTaste(rows)
  const completion = buildCompletion(db, rows)
  return {
    ...base,
    totalBattles: userBattleCounts(db, user.id).total,
    skinsRated: rows.length,
    championsTouched: Object.keys(completion.championTotals).length,
    championTotals: completion.championTotals,
    ...buildTiers(rows, completion.championTotals),
    contrarian: buildContrarian(db, rows),
    tasteOver: taste.over,
    tasteUnder: taste.under,
    completion: completion.list,
    completionMore: completion.more,
  }
}
