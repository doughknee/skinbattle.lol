// Rating engine for Quick Battle - "Elo UX, Bradley-Terry truth"
// (GAMES_ROADMAP.md, "The rating system").
//
// Two layers over one event log:
//  - applyLiveUpdate: a cheap Glicko-lite update per pick, so every vote can
//    answer back instantly ("+14, now #23"). K scales with the skin's
//    uncertainty - fresh skins move fast, settled ones barely twitch.
//  - runRefit: a full Bradley-Terry fit (minorization-maximization) over the
//    ENTIRE raw match history, producing the canonical ratings the live
//    updates then continue from. Because it rereads every event, it also
//    re-weights retroactively: a guest who converts to a member upgrades all
//    their past votes at the next refit, exactly as the design doc requires.
//
// game_events stays the source of truth (principle 8) - every number in
// skin_ratings can be rebuilt from it by a single refit.

import type { DatabaseSync } from 'node:sqlite'
import { getMeta, setMeta } from './catalog'

// ─── model parameters ───────────────────────────────────────────────────────

export const START_RATING = 1500
export const START_UNCERTAINTY = 350
export const MIN_UNCERTAINTY = 60

// Live K-factor by uncertainty: a brand-new skin (±350) moves at K=64 per
// full-weight battle, a settled one (±60) at K=16.
const K_MIN = 16
const K_MAX = 64

// Each weighted battle closes 10% of the uncertainty's remaining distance to
// the floor - roughly ±90 after 25 full-weight battles.
const UNCERTAINTY_DECAY = 0.1

// Time-based re-inflation of uncertainty (Glicko's "RD grows during periods of
// inactivity"): a settled skin's confidence should widen as it sits unbattled,
// so the matchmaker eventually revisits it and the rankings keep breathing as
// the voter pool changes underneath them. c² is set so a fully-settled skin
// (±60) drifts back to the fresh band (±350) after RE_INFLATE_FULL_DAYS of
// total inactivity; partial idleness widens proportionally (sqrt law).
const RE_INFLATE_FULL_DAYS = 180
const RE_INFLATE_C2 =
  (START_UNCERTAINTY ** 2 - MIN_UNCERTAINTY ** 2) / RE_INFLATE_FULL_DAYS
const DAY_MS = 24 * 60 * 60 * 1000

// Personal ratings are sparse by nature (most skins are seen a handful of
// times per user), so a high fixed K converges in a few picks.
const K_PERSONAL = 48

// Trust weighting (design doc, "Scoped: guest-first play"): guest votes move
// global ratings at half strength. Raw events keep full fidelity, and the
// refit weighs by the voter's CURRENT tier, so conversion re-weights history.
export const GUEST_WEIGHT = 0.5
export const MEMBER_WEIGHT = 1.0

// Bradley-Terry regularization: every skin gets one virtual win and one
// virtual loss against a phantom average opponent, which keeps undefeated
// (or winless) skins finite and shrinks tiny samples toward the middle.
const BT_PRIOR = 1.0

export interface SkinRating {
  rating: number
  uncertainty: number
  battles: number
  wins: number
  lastBattleAt: string | null
}

const FRESH: SkinRating = {
  rating: START_RATING,
  uncertainty: START_UNCERTAINTY,
  battles: 0,
  wins: 0,
  lastBattleAt: null,
}

// Uncertainty widened for time elapsed since a skin's last real battle (Glicko:
// RD' = min(START, √(RD² + c²·Δt_days))). Monotonic, capped at the fresh band.
// A skin that has never fought (lastBattleAt null) is already at START.
export function inflateUncertainty(
  uncertainty: number,
  lastBattleAt: string | null,
  now: number = Date.now(),
): number {
  if (!lastBattleAt) return uncertainty
  const days = (now - Date.parse(lastBattleAt)) / DAY_MS
  if (!(days > 0)) return uncertainty
  return Math.min(
    START_UNCERTAINTY,
    Math.sqrt(uncertainty ** 2 + RE_INFLATE_C2 * days),
  )
}

export function getSkinRating(db: DatabaseSync, skinId: string): SkinRating {
  const row = db
    .prepare(
      'SELECT rating, uncertainty, battles, wins, last_battle_at AS lastBattleAt FROM skin_ratings WHERE skin_id = ?',
    )
    .get(skinId) as unknown as SkinRating | undefined
  return row ?? { ...FRESH }
}

function putSkinRating(db: DatabaseSync, skinId: string, r: SkinRating): void {
  db.prepare(
    `INSERT INTO skin_ratings (skin_id, rating, uncertainty, battles, wins, updated_at, last_battle_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (skin_id) DO UPDATE SET
       rating = excluded.rating,
       uncertainty = excluded.uncertainty,
       battles = excluded.battles,
       wins = excluded.wins,
       updated_at = excluded.updated_at,
       last_battle_at = excluded.last_battle_at`,
  ).run(
    skinId,
    r.rating,
    r.uncertainty,
    r.battles,
    r.wins,
    new Date().toISOString(),
    r.lastBattleAt,
  )
}

export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + 10 ** ((rb - ra) / 400))
}

function kFor(uncertainty: number): number {
  const t =
    (Math.min(Math.max(uncertainty, MIN_UNCERTAINTY), START_UNCERTAINTY) -
      MIN_UNCERTAINTY) /
    (START_UNCERTAINTY - MIN_UNCERTAINTY)
  return K_MIN + (K_MAX - K_MIN) * t
}

function decayUncertainty(uncertainty: number, weight: number): number {
  return (
    MIN_UNCERTAINTY +
    (uncertainty - MIN_UNCERTAINTY) * (1 - UNCERTAINTY_DECAY * weight)
  )
}

// ─── live update (per pick) ─────────────────────────────────────────────────

export interface LiveUpdate {
  winnerBefore: SkinRating
  loserBefore: SkinRating
  winner: SkinRating
  loser: SkinRating
  winnerDelta: number
  loserDelta: number
}

// One pick: winner gains, loser pays, both tighten their uncertainty.
// Must run inside the caller's transaction alongside the event append.
// `nowIso` defaults to now; the async refit's replay passes the event's own
// created_at so last_battle_at keeps the original vote time.
export function applyLiveUpdate(
  db: DatabaseSync,
  winnerId: string,
  loserId: string,
  weight: number,
  nowIso: string = new Date().toISOString(),
): LiveUpdate {
  const w = getSkinRating(db, winnerId)
  const l = getSkinRating(db, loserId)
  const winnerBefore = { ...w }
  const loserBefore = { ...l }

  // Re-inflate for idle time before this battle (Glicko opens a new rating
  // period): an idled skin returns less certain, so it moves at a larger K and
  // its decay starts from the widened value - then persists, so the widening
  // sticks instead of being a read-only overlay.
  const nowMs = Date.parse(nowIso)
  const wUnc = inflateUncertainty(w.uncertainty, w.lastBattleAt, nowMs)
  const lUnc = inflateUncertainty(l.uncertainty, l.lastBattleAt, nowMs)

  const eWin = expectedScore(w.rating, l.rating)
  const winnerDelta = kFor(wUnc) * weight * (1 - eWin)
  const loserDelta = kFor(lUnc) * weight * (0 - (1 - eWin))

  const winner: SkinRating = {
    rating: w.rating + winnerDelta,
    uncertainty: decayUncertainty(wUnc, weight),
    battles: w.battles + 1,
    wins: w.wins + 1,
    lastBattleAt: nowIso,
  }
  const loser: SkinRating = {
    rating: l.rating + loserDelta,
    uncertainty: decayUncertainty(lUnc, weight),
    battles: l.battles + 1,
    wins: l.wins,
    lastBattleAt: nowIso,
  }
  putSkinRating(db, winnerId, winner)
  putSkinRating(db, loserId, loser)
  return { winnerBefore, loserBefore, winner, loser, winnerDelta, loserDelta }
}

// Reverse a single live update on the CURRENT community rows (vote undo). We
// apply the inverse of THIS vote's effect - subtract its rating deltas, undo
// one battle/win, re-inflate the uncertainty by this vote's decay factor -
// rather than overwriting with an absolute pre-vote snapshot. That's what lets
// the undo compose with intervening live votes. After a refit the caller
// must rebuild instead. A row whose battle count returns to 0 is dropped
// (the skin had no rating before its placement battle).
export function reverseLiveUpdate(
  db: DatabaseSync,
  winnerId: string,
  loserId: string,
  winnerDelta: number,
  loserDelta: number,
  weight: number,
): void {
  // decayUncertainty multiplied (u - MIN) by (1 - DECAY*weight); divide it back.
  const inflate = (u: number) =>
    Math.min(
      START_UNCERTAINTY,
      MIN_UNCERTAINTY + (u - MIN_UNCERTAINTY) / (1 - UNCERTAINTY_DECAY * weight),
    )
  const w = getSkinRating(db, winnerId)
  const l = getSkinRating(db, loserId)
  const winner: SkinRating = {
    rating: w.rating - winnerDelta,
    uncertainty: inflate(w.uncertainty),
    battles: w.battles - 1,
    wins: Math.max(0, w.wins - 1),
    lastBattleAt: w.lastBattleAt,
  }
  const loser: SkinRating = {
    rating: l.rating - loserDelta,
    uncertainty: inflate(l.uncertainty),
    battles: l.battles - 1,
    wins: l.wins,
    lastBattleAt: l.lastBattleAt,
  }
  if (winner.battles <= 0)
    db.prepare('DELETE FROM skin_ratings WHERE skin_id = ?').run(winnerId)
  else putSkinRating(db, winnerId, winner)
  if (loser.battles <= 0)
    db.prepare('DELETE FROM skin_ratings WHERE skin_id = ?').run(loserId)
  else putSkinRating(db, loserId, loser)
}

// Restore one skin's PERSONAL rating to a pre-vote snapshot. battles <= 0 means
// the user had never judged this skin, so the row is removed.
export function restorePersonalRating(
  db: DatabaseSync,
  userId: string,
  skinId: string,
  before: { rating: number; battles: number },
): void {
  if (before.battles <= 0) {
    db.prepare(
      'DELETE FROM user_skin_ratings WHERE user_id = ? AND skin_id = ?',
    ).run(userId, skinId)
    return
  }
  db.prepare(
    `INSERT INTO user_skin_ratings (user_id, skin_id, rating, battles, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, skin_id) DO UPDATE SET
       rating = excluded.rating,
       battles = excluded.battles,
       updated_at = excluded.updated_at`,
  ).run(userId, skinId, before.rating, before.battles, new Date().toISOString())
}

// The same pick, applied to the user's own taste model (the mirror's data
// source). Unweighted - trust tiers protect the COMMUNITY ranking; a user's
// personal list is theirs.
export interface PersonalBefore {
  rating: number
  battles: number
}

export function applyPersonalUpdate(
  db: DatabaseSync,
  userId: string,
  winnerId: string,
  loserId: string,
): { winnerBefore: PersonalBefore; loserBefore: PersonalBefore } {
  const read = (skinId: string) =>
    (db
      .prepare(
        'SELECT rating, battles FROM user_skin_ratings WHERE user_id = ? AND skin_id = ?',
      )
      .get(userId, skinId) as { rating: number; battles: number } | undefined) ?? {
      rating: START_RATING,
      battles: 0,
    }
  const w = read(winnerId)
  const l = read(loserId)
  const eWin = expectedScore(w.rating, l.rating)
  const delta = K_PERSONAL * (1 - eWin)

  const put = db.prepare(
    `INSERT INTO user_skin_ratings (user_id, skin_id, rating, battles, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, skin_id) DO UPDATE SET
       rating = excluded.rating,
       battles = excluded.battles,
       updated_at = excluded.updated_at`,
  )
  const now = new Date().toISOString()
  put.run(userId, winnerId, w.rating + delta, w.battles + 1, now)
  put.run(userId, loserId, l.rating - delta, l.battles + 1, now)
  return { winnerBefore: w, loserBefore: l }
}

// ─── tier-list update (one submission, many comparisons) ────────────────────

// Tiers, best→worst. The rating engine only needs the order; the S/A/B/C/D
// labels are the game's concern. The refit reads payloads in this order.
export const TIER_ORDER = ['S', 'A', 'B', 'C', 'D'] as const

// A submission's ~P implied comparisons all come from one rater in one sitting,
// so they are correlated - not P independent observations. We cap a single
// submission's contribution at ~TIER_EFFECTIVE_CAP effective comparisons, which
// keeps uncertainty honest (losing to four skins in your list is not four
// independent losses).
export const TIER_EFFECTIVE_CAP = 8

// Within one submission, no single skin may absorb more than this many effective
// comparisons. The board-level downweight caps the TOTAL evidence, but a skin at
// the extreme of a lopsided board (one S pick over a stack of D's) could still
// hog most of it - one rater swinging one skin far. A ranking of n items really
// carries ~n-1 order constraints (~2 per item, its neighbours), so a small
// per-skin budget is the honest reading. On live data real boards top out ~3.5
// effective comparisons on a skin, so 3 barely clips today while bounding the
// future lopsided case (a fresh skin then moves at most ~K_MAX*3*0.5 per list).
export const TIER_SKIN_CAP = 3

// Quick Battle's analogue: in the refit, one voter's WEIGHTED pull on any single
// skin is capped at this many effective comparisons. Champion mode lets a player
// park on a favorite and beat a stream of challengers, so without this a single
// person could farm one skin up the rankings (the project's #1 risk is voter
// concentration). Every vote still counts as a battle for volume — only its
// influence on the community rating is bounded. A member hits the cap at ~6
// votes on the same skin, a guest at ~12 (half weight); normal matchmaking
// rarely serves one player the same skin that often, so legit play is untouched.
export const BATTLE_VOTER_SKIN_CAP = 6

// ─── who is behind a skin's record ──────────────────────────────────────────

// Distinct people whose votes touched one skin, split by trust tier.
//
// The band answers "how much evidence?"; this answers "how many opinions?",
// and the two come apart badly. BATTLE_VOTER_SKIN_CAP lets a single member
// put 6 weighted battles on one skin, and a Tier Drop board adds up to
// TIER_SKIN_CAP more per submission with no ceiling ACROSS submissions - so a
// ±90 band can rest on one determined afternoon. answer.ts decides what that
// means for the words on the page; this only counts heads.
//
// Aggregate by construction: ids are counted inside SQLite and never leave
// this function. Merges are handled for free - attach.ts re-points a
// converting guest's game_events onto the account row, so one person stays
// one user_id however they signed up.
//
// Both battle modes count, because both move the rating: a Quick Battle vote
// names the skin on one side of the pair, a Tier Drop submission places it
// somewhere on the board. Full scan of the two event types per call, which is
// fine while it runs once per page render for one skin and the log is in the
// thousands; if it ever isn't, this is where a materialised per-skin voter
// tally goes.
export function skinVoters(
  db: DatabaseSync,
  skinId: string,
): { members: number; guests: number } {
  const rows = db
    .prepare(
      `SELECT u.logto_sub IS NOT NULL AS isMember, COUNT(*) AS c
         FROM (
           SELECT DISTINCT e.user_id AS uid
             FROM game_events e
            WHERE e.game = 'quick-battle' AND e.type = 'battle_voted'
              AND ? IN (json_extract(e.payload, '$.winnerId'),
                        json_extract(e.payload, '$.loserId'))
           UNION
           SELECT DISTINCT e.user_id AS uid
             FROM game_events e,
                  json_each(json_extract(e.payload, '$.tiers')) AS tier,
                  json_each(tier.value) AS placed
            WHERE e.game = 'tier-list' AND e.type = 'tier_submitted'
              AND placed.value = ?
         ) v
         LEFT JOIN game_users u ON u.id = v.uid
        GROUP BY isMember`,
    )
    .all(skinId, skinId) as unknown as { isMember: number; c: number }[]

  let members = 0
  let guests = 0
  for (const r of rows) {
    if (r.isMember) members += r.c
    else guests += r.c
  }
  return { members, guests }
}

export interface TierComparison {
  winnerId: string
  loserId: string
}

// Implied comparisons from tiers ordered best→worst (index 0 = top): every skin
// in a higher tier beats every skin in a lower one. Same-tier pairs are ties
// and carry no comparison (MVP - the full ordering is logged for a later
// Plackett-Luce refit that can use ties).
export function tierComparisons(tiers: string[][]): TierComparison[] {
  const out: TierComparison[] = []
  for (let hi = 0; hi < tiers.length; hi++) {
    for (let lo = hi + 1; lo < tiers.length; lo++) {
      for (const winnerId of tiers[hi]) {
        for (const loserId of tiers[lo]) out.push({ winnerId, loserId })
      }
    }
  }
  return out
}

// Per-comparison down-weight: boards with ≤TIER_EFFECTIVE_CAP comparisons count
// fully; larger boards are scaled so one submission injects at most ~CAP
// effective comparisons.
export function tierDownweight(pairCount: number): number {
  return pairCount > 0 ? Math.min(1, TIER_EFFECTIVE_CAP / pairCount) : 0
}

// Count comparisons within this submission only. Trust scales both the
// board budget and the per-skin budget, even when the latter binds.
function tierEvidence(comps: TierComparison[], trust: number) {
  const counts = new Map<string, number>()
  for (const { winnerId, loserId } of comps) {
    counts.set(winnerId, (counts.get(winnerId) ?? 0) + 1)
    counts.set(loserId, (counts.get(loserId) ?? 0) + 1)
  }
  const dw = tierDownweight(comps.length)
  const effW = trust * dw
  const weight = (id: string) => Math.min(effW, (trust * TIER_SKIN_CAP) / counts.get(id)!)
  return { counts, dw, weight }
}

export interface TierSkinResult {
  skinId: string
  before: number
  after: number
  delta: number
}

// One tier-list submission. A batched, order-free Elo update over every implied
// comparison (so placement order carries no bias), down-weighted for
// correlation, plus the same to the user's personal mirror. battles counts ONE
// appearance per placed skin (a coverage proxy, so the matchmaker credits it),
// NOT one per comparison; wins stays head-to-head only. Must run inside the
// caller's transaction alongside the event append.
export function applyTierListUpdate(
  db: DatabaseSync,
  userId: string,
  tiers: string[][],
  trust: number,
): TierSkinResult[] {
  const community = applyCommunityTierUpdate(db, tiers, trust)
  if (!community) return []
  applyPersonalTierUpdate(db, userId, community.comps, community.dw, community.nowIso)
  return community.results
}

// The community half of a submission on its own. The async refit replays a
// submission that landed mid-solve through this: its personal half was
// already applied when the event was written and must not run twice. The
// replay passes the event's created_at as `nowIso`.
function applyCommunityTierUpdate(
  db: DatabaseSync,
  tiers: string[][],
  trust: number,
  nowIso: string = new Date().toISOString(),
): { results: TierSkinResult[]; comps: TierComparison[]; dw: number; nowIso: string } | null {
  const comps = tierComparisons(tiers)
  const placed = [...new Set(tiers.flat())]
  if (comps.length === 0 || placed.length === 0) return null
  const { counts, dw, weight } = tierEvidence(comps, trust)
  const nowMs = Date.parse(nowIso)
  const bump = (m: Map<string, number>, k: string, v: number) =>
    m.set(k, (m.get(k) ?? 0) + v)

  // Community update.
  const cur = new Map(placed.map((id) => [id, getSkinRating(db, id)]))
  const actual = new Map<string, number>()
  const expected = new Map<string, number>()
  for (const { winnerId, loserId } of comps) {
    const e = expectedScore(cur.get(winnerId)!.rating, cur.get(loserId)!.rating)
    bump(actual, winnerId, 1)
    bump(expected, winnerId, e)
    bump(expected, loserId, 1 - e) // loser's expected score; actual is 0
  }

  const results: TierSkinResult[] = []
  for (const id of placed) {
    const r = cur.get(id)!
    const unc = inflateUncertainty(r.uncertainty, r.lastBattleAt, nowMs)
    // Per-skin cap: a skin sitting in many of this board's comparisons absorbs at
    // most TIER_SKIN_CAP effective comparisons, so one lopsided submission can't
    // swing a single skin out of proportion (board-level dw only caps the total).
    const c = counts.get(id)!
    const skinW = weight(id)
    const delta = kFor(unc) * skinW * ((actual.get(id) ?? 0) - (expected.get(id) ?? 0))
    // Tighten uncertainty by the same (capped) evidence, clamped so the decay
    // factor stays positive even on a huge board.
    const decayWeight = Math.min(skinW * c, 9)
    putSkinRating(db, id, {
      rating: r.rating + delta,
      uncertainty: decayUncertainty(unc, decayWeight),
      battles: r.battles + 1,
      wins: r.wins,
      lastBattleAt: nowIso,
    })
    results.push({ skinId: id, before: r.rating, after: r.rating + delta, delta })
  }
  return { results, comps, dw, nowIso }
}

// The same decomposition against the user's personal taste model. Unweighted by
// trust (a user's list is theirs) but still correlation-down-weighted by dw.
function applyPersonalTierUpdate(
  db: DatabaseSync,
  userId: string,
  comps: TierComparison[],
  dw: number,
  nowIso: string,
): void {
  const ids = [...new Set(comps.flatMap((c) => [c.winnerId, c.loserId]))]
  const read = (skinId: string) =>
    (db
      .prepare(
        'SELECT rating, battles FROM user_skin_ratings WHERE user_id = ? AND skin_id = ?',
      )
      .get(userId, skinId) as { rating: number; battles: number } | undefined) ?? {
      rating: START_RATING,
      battles: 0,
    }
  const cur = new Map(ids.map((id) => [id, read(id)]))
  const actual = new Map<string, number>()
  const expected = new Map<string, number>()
  const bump = (m: Map<string, number>, k: string, v: number) =>
    m.set(k, (m.get(k) ?? 0) + v)
  for (const { winnerId, loserId } of comps) {
    const e = expectedScore(cur.get(winnerId)!.rating, cur.get(loserId)!.rating)
    bump(actual, winnerId, 1)
    bump(expected, winnerId, e)
    bump(expected, loserId, 1 - e)
  }
  const put = db.prepare(
    `INSERT INTO user_skin_ratings (user_id, skin_id, rating, battles, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (user_id, skin_id) DO UPDATE SET
       rating = excluded.rating,
       battles = excluded.battles,
       updated_at = excluded.updated_at`,
  )
  for (const id of ids) {
    const r = cur.get(id)!
    const delta = K_PERSONAL * dw * ((actual.get(id) ?? 0) - (expected.get(id) ?? 0))
    put.run(userId, id, r.rating + delta, r.battles + 1, nowIso)
  }
}

// Rank among skins that have actually fought (battles > 0). ~2k rows - a
// plain count is cheap, and the join is a primary-key lookup per row.
//
// Scoped to the CATALOG, not to skin_ratings alone. A rating row outlives the
// skin it describes: a Community Dragon sync can renumber or drop an entry,
// and the rating stays behind as an orphan nobody can open a page for. Counting
// those inflated every "#N of M" on the site - production showed "1,944 of
// 1,941 rated", more ranked skins than skins - and it put three unreachable
// rows ahead of real ones in the rank. num != 0 for the same reason /skins, the
// battle pool, the ranking slices and the champion pages all use it: the base
// look is not a skin anyone owns, so a page that counted it would contradict
// every page linking to it.
export const RATED_IN_CATALOG = `FROM skin_ratings r
     JOIN catalog_skins c ON c.id = r.skin_id
    WHERE r.battles > 0 AND c.num != 0`

export function globalRank(db: DatabaseSync, rating: number): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c ${RATED_IN_CATALOG} AND r.rating > ?`)
    .get(rating) as { c: number }
  return row.c + 1
}

// The denominator for "#789 of 1,420": how many skins have a real ranking
// (have fought at least one battle). Cheap COUNT over ~2k rows. Same catalog
// scope as globalRank above - the rank and its denominator have to be counting
// the same set or the pair is nonsense.
export function ratedCount(db: DatabaseSync): number {
  const row = db
    .prepare(`SELECT COUNT(*) AS c ${RATED_IN_CATALOG}`)
    .get() as { c: number }
  return row.c
}

export interface RankNeighbor {
  name: string
  rank: number
}

// The named skins one rung above and below a given rating - what turns a bare
// "#789" into "just behind X, just ahead of Y". The winner's own row is
// excluded by the strict inequality (its rating equals `rating`); ranks are
// the winner's rank ±1 rather than two more COUNT scans.
export function rankNeighbors(
  db: DatabaseSync,
  rating: number,
  rank: number,
): { above: RankNeighbor | null; below: RankNeighbor | null } {
  // Same set globalRank counts (RATED_IN_CATALOG): a base look placed on a
  // champion Tier Drop board has a rating row, and without the num != 0
  // guard it could be named as the neighbour of a rank that excludes it.
  const above = db
    .prepare(
      `SELECT c.name AS name ${RATED_IN_CATALOG} AND r.rating > ?
       ORDER BY r.rating ASC LIMIT 1`,
    )
    .get(rating) as { name: string } | undefined
  const below = db
    .prepare(
      `SELECT c.name AS name ${RATED_IN_CATALOG} AND r.rating < ?
       ORDER BY r.rating DESC LIMIT 1`,
    )
    .get(rating) as { name: string } | undefined
  return {
    above: above ? { name: above.name, rank: rank - 1 } : null,
    below: below ? { name: below.name, rank: rank + 1 } : null,
  }
}

// ─── Bradley-Terry refit ────────────────────────────────────────────────────

export interface RefitSummary {
  skins: number
  events: number
  iterations: number
  tookMs: number
  // Skins flagged for vote concentration (one voter dominating their wins).
  flagged?: number
  // Async refit only: events that landed mid-solve and were replayed live.
  replayed?: number
}

// MM stopping rule: the largest per-skin log-strength move in one iteration.
const REFIT_MAX_ITERATIONS = 500
const REFIT_CONVERGED = 1e-7
// The async refit's slice budget. Each slice stops at the first iteration
// boundary past it, so a request queued behind the refit waits about this long.
const REFIT_SLICE_MS = 8

// Recompute every rated skin from the raw match log via the standard MM
// algorithm for Bradley-Terry (Hunter 2004): iterate
//   p_i ← (wins_i + prior) / ( Σ_j n_ij/(p_i+p_j) + 2·prior/(p_i+1) )
// then map strengths onto the Elo scale (1500 + 400·log10 p, geometric mean
// anchored at 1500). Synchronous: the manual /games-refit trigger and the
// undo path (which already holds the write lock) need the result before they
// return. The auto-refit after a vote runs runRefitAsync instead.
export function runRefit(db: DatabaseSync): RefitSummary {
  const t0 = Date.now()
  // Undo already owns the write lock. Otherwise solve optimistically, then
  // retry under the lock if any event arrived (undo appends a marker too).
  const ownsTransaction = !db.isTransaction
  const latest = db.prepare('SELECT MAX(id) AS id FROM game_events')
  const before = latest.get()!.id
  let fit = solveRefit(db)
  if (ownsTransaction) db.exec('BEGIN IMMEDIATE')
  try {
    if (latest.get()!.id !== before) fit = solveRefit(db)
    for (const [id, rating] of fit.ratings) putSkinRating(db, id, rating)
    stampRefit(db, fit.events)
    if (ownsTransaction) db.exec('COMMIT')
  } catch (err) {
    if (ownsTransaction) db.exec('ROLLBACK')
    throw err
  }
  return {
    skins: fit.ratings.size,
    events: fit.events,
    iterations: fit.iterations,
    tookMs: Date.now() - t0,
    flagged: fit.flagged,
  }
}

// Consecutive refits in the same millisecond still need distinct epochs: an
// undo compares the epoch its vote was cast under with the current one.
function stampRefit(db: DatabaseSync, events: number): void {
  const previous = Date.parse(getMeta(db, 'refit_at') ?? '') || 0
  setMeta(db, 'refit_at', new Date(Math.max(Date.now(), previous + 1)).toISOString())
  setMeta(db, 'refit_events', String(events))
}

// One auto-refit per database at a time. A vote that comes due while one is
// solving does not queue another: the next vote after it commits re-checks.
const refitInFlight = new WeakSet<DatabaseSync>()

// A test (or a shutdown) can close the database while a refit is suspended.
function dbOpen(db: DatabaseSync): boolean {
  return (db as { isOpen?: boolean }).isOpen !== false
}

const yieldToEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve))

// The same fit as runRefit, solved in short slices so live requests interleave
// with it. The solve reads a snapshot (every refit event up to MAX(id) at
// start); the commit is one short write transaction that
//  - abandons the fit if the snapshot went stale underneath it: an undo since
//    the snapshot (its marker, or a missing row), or another refit's epoch;
//  - otherwise writes the fitted ratings and replays, community-side only,
//    the few events that landed during the solve. Their personal ratings were
//    updated when they were written; replaying those would count them twice.
// Resolves null when another auto-refit is already running, when the fit was
// abandoned, or when the database closed mid-solve.
export async function runRefitAsync(
  db: DatabaseSync,
  { sliceMs = REFIT_SLICE_MS }: { sliceMs?: number } = {},
): Promise<RefitSummary | null> {
  if (refitInFlight.has(db) || !dbOpen(db)) return null
  refitInFlight.add(db)
  try {
    const t0 = Date.now()
    const beforeEventId = Number(
      (db.prepare('SELECT MAX(id) AS id FROM game_events').get() as { id: number | null }).id ?? 0,
    )
    const refitAtBefore = getMeta(db, 'refit_at')
    // The snapshot's size, counted atomically up front: the chunked prepare
    // reads it across many yields, so a row deleted before its batch was read
    // would otherwise shrink data.events and slip past the commit check.
    const snapshotEvents = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM game_events WHERE id <= ? AND ${refitEvents()}`)
        .get(beforeEventId) as { c: number }
    ).c
    const data = await prepareRefitDataAsync(db, beforeEventId, sliceMs)
    if (!data || !dbOpen(db)) return null
    const state = startRefitState(data)

    await yieldToEventLoop()
    if (!dbOpen(db)) return null
    let sliceStart = performance.now()
    while (!state.done) {
      stepRefitIteration(data, state)
      if (!state.done && performance.now() - sliceStart >= sliceMs) {
        await yieldToEventLoop()
        if (!dbOpen(db)) return null
        sliceStart = performance.now()
      }
    }
    const ratings = finalizeRefitRatings(data, state)

    // Every write path runs its transaction synchronously, so none is open
    // here unless something is badly wrong. Never touch someone else's.
    if (db.isTransaction) return null
    db.exec('BEGIN IMMEDIATE')
    let replayed = 0
    try {
      const undone = db
        .prepare(
          `SELECT 1 AS hit FROM game_events
            WHERE id > ? AND game = 'quick-battle' AND type = 'battle_undone' LIMIT 1`,
        )
        .get(beforeEventId)
      const kept = (
        db
          .prepare(
            `SELECT COUNT(*) AS c FROM game_events
              WHERE id <= ? AND ${refitEvents()}`,
          )
          .get(beforeEventId) as { c: number }
      ).c
      if (
        undone ||
        kept < snapshotEvents ||
        data.events < snapshotEvents ||
        getMeta(db, 'refit_at') !== refitAtBefore
      ) {
        db.exec('ROLLBACK')
        return null
      }

      for (const [id, rating] of ratings) putSkinRating(db, id, rating)

      const arrivals = (
        db
          .prepare(
            `SELECT e.type AS type, e.payload AS payload, u.logto_sub AS logtoSub,
                    e.created_at AS createdAt
               FROM game_events e
               LEFT JOIN game_users u ON u.id = e.user_id
              WHERE e.id > ? AND ${refitEvents('e')}
              ORDER BY e.id ASC`,
          )
          .all(beforeEventId) as unknown as {
          type: string
          payload: string
          logtoSub: string | null
          createdAt: string
        }[]
      ).map((row) => {
        if (row.type === 'battle_voted') {
          const pl = JSON.parse(row.payload) as { winnerId: string; loserId: string }
          return { ...row, winnerId: pl.winnerId, loserId: pl.loserId, tiers: null }
        }
        const pl = JSON.parse(row.payload) as { tiers?: Record<string, string[]> }
        const tierMap = pl.tiers ?? {}
        const tiers = TIER_ORDER.map((t) => tierMap[t] ?? [])
        return { ...row, winnerId: '', loserId: '', tiers }
      })

      // A skin the snapshot never saw has no fitted row, so the one in
      // skin_ratings now is its live update from an arrival - which the replay
      // below would count a second time. Reset those to the snapshot's view
      // (unrated: START_RATING, 0 battles) before replaying.
      const participants = new Set<string>()
      for (const ev of arrivals) {
        if (ev.tiers) {
          // A board with no cross-tier comparison never touched the ratings.
          if (tierComparisons(ev.tiers).length > 0) for (const id of ev.tiers.flat()) participants.add(id)
        } else {
          participants.add(ev.winnerId)
          participants.add(ev.loserId)
        }
      }
      const dropRating = db.prepare('DELETE FROM skin_ratings WHERE skin_id = ?')
      for (const id of participants) if (!ratings.has(id)) dropRating.run(id)

      for (const ev of arrivals) {
        // Current trust tier, the same weighting the fit just used; the
        // event's own time, so last_battle_at keeps the original vote time.
        const trust = ev.logtoSub ? MEMBER_WEIGHT : GUEST_WEIGHT
        if (ev.tiers) applyCommunityTierUpdate(db, ev.tiers, trust, ev.createdAt)
        else applyLiveUpdate(db, ev.winnerId, ev.loserId, trust, ev.createdAt)
        replayed++
      }

      stampRefit(db, data.events + replayed)
      db.exec('COMMIT')
    } catch (err) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw err
    }
    return {
      skins: ratings.size,
      events: data.events + replayed,
      iterations: state.iterations,
      tookMs: Date.now() - t0,
      flagged: data.flagged,
      replayed,
    }
  } catch (err) {
    if (!dbOpen(db)) return null
    throw err
  } finally {
    refitInFlight.delete(db)
  }
}

// The two event streams the fit reads, as one WHERE clause on game_events
// (optionally aliased).
function refitEvents(alias = ''): string {
  const col = alias ? `${alias}.` : ''
  return `((${col}game = 'quick-battle' AND ${col}type = 'battle_voted')
    OR (${col}game = 'tier-list' AND ${col}type = 'tier_submitted'))`
}

// Everything the MM loop touches, dense and integer-indexed: skin k is
// ids[k]; match m is the weighted count matchN[m] between skins matchI[m]
// and matchJ[m]. The tallies are built in the same order the Map-based solver
// built them, so sums (and therefore ratings) come out bit-identical.
interface RefitData {
  ids: string[]
  wins: Float64Array // weighted win totals
  games: Float64Array // weighted match totals
  matchI: Int32Array
  matchJ: Int32Array
  matchN: Float64Array
  // Connected components over real matches, skin indices in BFS order.
  components: Int32Array[]
  rawBattles: Map<string, number>
  rawWins: Map<string, number>
  lastAt: Map<string, string> // skin → most-recent battle ISO time
  events: number
  flagged: number
}

interface RefitState {
  p: Float64Array
  denom: Float64Array
  iterations: number
  done: boolean
}

function solveRefit(db: DatabaseSync) {
  const data = prepareRefitData(db, null)
  const state = startRefitState(data)
  while (!state.done) stepRefitIteration(data, state)
  return {
    ratings: finalizeRefitRatings(data, state),
    events: data.events,
    iterations: state.iterations,
    flagged: data.flagged,
  }
}

interface BattleRow {
  userId: string
  payload: string
  logtoSub: string | null
  createdAt: string
}

interface TierRow {
  payload: string
  logtoSub: string | null
  createdAt: string
}

interface ParsedBattle {
  winnerId: string
  loserId: string
  weight: number
  voter: string
  createdAt: string
}

// The refit's tallies, built step by step so the sync and the chunked async
// prepare run the exact same arithmetic in the exact same order (and so land
// bit-identical fits). Call order: addBattle* → pass2* → flagConcentration →
// addTier* → densify.
function refitAccumulator() {
  const wins = new Map<string, number>() // weighted win totals
  const games = new Map<string, number>() // weighted match totals
  const rawBattles = new Map<string, number>()
  const rawWins = new Map<string, number>()
  const lastAt = new Map<string, string>()
  const pairs = new Map<string, number>() // "lo|hi" → weighted match count
  const voterSkinW = new Map<string, number>() // "voter|skin" → weighted games
  const voterSkinWins = new Map<string, number>() // "voter|skin" → raw wins
  const battles: ParsedBattle[] = []
  let tierEventCount = 0
  let flagged = 0
  const bump = (m: Map<string, number>, k: string, v: number) =>
    m.set(k, (m.get(k) ?? 0) + v)
  const seen = (k: string, ts: string) => {
    const cur = lastAt.get(k)
    if (!cur || ts > cur) lastAt.set(k, ts) // ISO strings sort chronologically
  }
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const skinScale = (voter: string, skin: string) => {
    const g = voterSkinW.get(`${voter}|${skin}`) ?? 0
    return g > BATTLE_VOTER_SKIN_CAP ? BATTLE_VOTER_SKIN_CAP / g : 1
  }

  return {
    battles,
    // Parse one vote and run Pass 1 on it: each voter's weighted appearances
    // + raw wins per skin. Raw counts (battles/wins, below) stay UNCAPPED —
    // every vote is real volume — but a single voter's WEIGHTED pull on any
    // one skin is capped (BATTLE_VOTER_SKIN_CAP), so one person can't farm a
    // skin up the rankings. Mirrors Tier Drop's TIER_SKIN_CAP.
    addBattle(row: BattleRow): void {
      const pl = JSON.parse(row.payload) as { winnerId: string; loserId: string }
      const b: ParsedBattle = {
        winnerId: pl.winnerId,
        loserId: pl.loserId,
        weight: row.logtoSub ? MEMBER_WEIGHT : GUEST_WEIGHT,
        voter: row.userId,
        createdAt: row.createdAt,
      }
      battles.push(b)
      bump(voterSkinW, `${b.voter}|${b.winnerId}`, b.weight)
      bump(voterSkinW, `${b.voter}|${b.loserId}`, b.weight)
      bump(voterSkinWins, `${b.voter}|${b.winnerId}`, 1)
    },
    // Pass 2 (after every vote went through Pass 1): raw counts uncapped; the
    // weighted pull on the BT fit is scaled down by the more-constrained of
    // the two skins, bounding any one voter's influence.
    pass2(b: ParsedBattle): void {
      const eff =
        b.weight *
        Math.min(skinScale(b.voter, b.winnerId), skinScale(b.voter, b.loserId))
      bump(wins, b.winnerId, eff)
      bump(games, b.winnerId, eff)
      bump(games, b.loserId, eff)
      bump(pairs, pairKey(b.winnerId, b.loserId), eff)
      bump(rawBattles, b.winnerId, 1)
      bump(rawBattles, b.loserId, 1)
      bump(rawWins, b.winnerId, 1)
      seen(b.winnerId, b.createdAt)
      seen(b.loserId, b.createdAt)
    },
    // Concentration monitor: flag any skin whose wins are dominated by one
    // voter (the cap blunts the rating impact, but surfacing it lets us spot a
    // farm). One summary line per refit, not one stdout write per skin.
    flagConcentration(): void {
      const skinTopVoterWins = new Map<string, number>()
      for (const [vk, w] of voterSkinWins) {
        const skin = vk.slice(vk.indexOf('|') + 1)
        if (w > (skinTopVoterWins.get(skin) ?? 0)) skinTopVoterWins.set(skin, w)
      }
      const concentrated: { skin: string; top: number; total: number }[] = []
      for (const [skin, top] of skinTopVoterWins) {
        const total = rawWins.get(skin) ?? 0
        if (total >= 8 && top / total >= 0.6) concentrated.push({ skin, top, total })
      }
      flagged = concentrated.length
      if (flagged > 0) {
        const worst = concentrated
          .sort((a, b) => b.top / b.total - a.top / a.total || b.total - a.total)
          .slice(0, 3)
          .map((c) => `${c.skin} ${c.top}/${c.total}`)
          .join(', ')
        console.warn(
          `[quick-battle concentration] ${flagged} skin${flagged === 1 ? '' : 's'} >=60% single-voter wins (top: ${worst})`,
        )
      }
    },
    // Tier-list submissions feed the same tallies: explode each into
    // down-weighted cross-tier comparisons. battles counts one appearance per
    // placed skin (coverage proxy), not one per comparison; wins stays H2H only.
    addTier(row: TierRow): void {
      tierEventCount++
      const parsed = JSON.parse(row.payload) as { tiers?: Record<string, string[]> }
      const tierMap = parsed.tiers ?? {}
      const tiers = TIER_ORDER.map((t) => tierMap[t] ?? [])
      const comps = tierComparisons(tiers)
      if (comps.length === 0) return
      const evidence = tierEvidence(comps, row.logtoSub ? MEMBER_WEIGHT : GUEST_WEIGHT)
      for (const { winnerId, loserId } of comps) {
        // BT requires a single weight for the pair. Respect both endpoints.
        const weight = Math.min(evidence.weight(winnerId), evidence.weight(loserId))
        bump(wins, winnerId, weight)
        bump(games, winnerId, weight)
        bump(games, loserId, weight)
        bump(pairs, pairKey(winnerId, loserId), weight)
      }
      for (const id of new Set(tiers.flat())) {
        bump(rawBattles, id, 1) // one appearance, not one per comparison
        seen(id, row.createdAt)
      }
    },
    // Densify. Skin order is first appearance (the games Map's insertion
    // order) and match order is the pairs Map's, exactly as the Map solver
    // iterated. Components are computed separately (see matchComponents).
    densify(): Omit<RefitData, 'components'> {
      const ids = [...games.keys()]
      const index = new Map(ids.map((id, k) => [id, k]))
      const n = ids.length
      const winsArr = new Float64Array(n)
      const gamesArr = new Float64Array(n)
      for (let k = 0; k < n; k++) {
        winsArr[k] = wins.get(ids[k]) ?? 0
        gamesArr[k] = games.get(ids[k])!
      }
      const matchI = new Int32Array(pairs.size)
      const matchJ = new Int32Array(pairs.size)
      const matchN = new Float64Array(pairs.size)
      let m = 0
      for (const [key, count] of pairs) {
        const sep = key.indexOf('|')
        matchI[m] = index.get(key.slice(0, sep))!
        matchJ[m] = index.get(key.slice(sep + 1))!
        matchN[m] = count
        m++
      }
      return {
        ids,
        wins: winsArr,
        games: gamesArr,
        matchI,
        matchJ,
        matchN,
        rawBattles,
        rawWins,
        lastAt,
        events: battles.length + tierEventCount,
        flagged,
      }
    },
  }
}

// Weigh by the voter's CURRENT trust tier, not the tier recorded at vote
// time - this is what makes guest→member conversion retroactive.
const BATTLE_ROWS_SQL = `SELECT e.id AS id, e.user_id AS userId, e.payload AS payload,
         u.logto_sub AS logtoSub, e.created_at AS createdAt
       FROM game_events e
       LEFT JOIN game_users u ON u.id = e.user_id
       WHERE e.game = 'quick-battle' AND e.type = 'battle_voted'`
const TIER_ROWS_SQL = `SELECT e.id AS id, e.payload AS payload, u.logto_sub AS logtoSub,
         e.created_at AS createdAt
       FROM game_events e
       LEFT JOIN game_users u ON u.id = e.user_id
       WHERE e.game = 'tier-list' AND e.type = 'tier_submitted'`

// `maxEventId` bounds the snapshot; null reads everything. Synchronous: the
// manual refit and the undo path. The auto-refit uses prepareRefitDataAsync.
function prepareRefitData(db: DatabaseSync, maxEventId: number | null): RefitData {
  const bounded = maxEventId !== null
  const bound = bounded ? ' AND e.id <= ?' : ''
  const args = bounded ? [maxEventId] : []
  const acc = refitAccumulator()
  const rows = db
    .prepare(`${BATTLE_ROWS_SQL}${bound} ORDER BY e.id ASC`)
    .all(...args) as unknown as BattleRow[]
  for (const row of rows) acc.addBattle(row)
  for (const b of acc.battles) acc.pass2(b)
  acc.flagConcentration()
  const tierRows = db
    .prepare(`${TIER_ROWS_SQL}${bound} ORDER BY e.id ASC`)
    .all(...args) as unknown as TierRow[]
  for (const row of tierRows) acc.addTier(row)
  const dense = acc.densify()
  return { ...dense, components: matchComponents(dense.ids.length, dense.matchI, dense.matchJ) }
}

const REFIT_BATTLE_BATCH = 500
const REFIT_TIER_BATCH = 50

// The same snapshot as prepareRefitData(db, maxEventId), loaded in bounded
// keyset batches and accumulated in slices of about `sliceMs`, yielding to the
// event loop between them so a 10k-event prepare never stalls live requests.
// Resolves null when the database closes mid-prepare. Rows deleted between
// batches are caught by the caller's commit-time count check.
async function prepareRefitDataAsync(
  db: DatabaseSync,
  maxEventId: number,
  sliceMs: number,
): Promise<RefitData | null> {
  const acc = refitAccumulator()
  let sliceStart = performance.now()
  // The hot loops check `due()` synchronously and only await once the slice
  // is spent; forceYield reports whether the db is still usable afterwards.
  const due = () => performance.now() - sliceStart >= sliceMs
  const forceYield = async (): Promise<boolean> => {
    await yieldToEventLoop()
    sliceStart = performance.now()
    return dbOpen(db)
  }

  // Load + Pass 1, keyset batches.
  const battleBatch = db.prepare(
    `${BATTLE_ROWS_SQL} AND e.id > ? AND e.id <= ? ORDER BY e.id ASC LIMIT ${REFIT_BATTLE_BATCH}`,
  )
  let after = 0
  for (;;) {
    const rows = battleBatch.all(after, maxEventId) as unknown as (BattleRow & { id: number })[]
    for (const row of rows) {
      acc.addBattle(row)
      if (due() && !(await forceYield())) return null
    }
    if (rows.length < REFIT_BATTLE_BATCH) break
    after = rows[rows.length - 1].id
  }

  // Pass 2.
  for (const b of acc.battles) {
    acc.pass2(b)
    if (due() && !(await forceYield())) return null
  }
  if (due() && !(await forceYield())) return null
  acc.flagConcentration()

  // Tier boards, smaller batches: one board explodes into many comparisons.
  const tierBatch = db.prepare(
    `${TIER_ROWS_SQL} AND e.id > ? AND e.id <= ? ORDER BY e.id ASC LIMIT ${REFIT_TIER_BATCH}`,
  )
  after = 0
  for (;;) {
    if (due() && !(await forceYield())) return null
    const rows = tierBatch.all(after, maxEventId) as unknown as (TierRow & { id: number })[]
    for (const row of rows) {
      acc.addTier(row)
      if (due() && !(await forceYield())) return null
    }
    if (rows.length < REFIT_TIER_BATCH) break
    after = rows[rows.length - 1].id
  }

  if (!(await forceYield())) return null
  const dense = acc.densify()
  if (!(await forceYield())) return null
  const components = matchComponents(dense.ids.length, dense.matchI, dense.matchJ)
  if (!(await forceYield())) return null
  return { ...dense, components }
}

// The phantom contributes a prior, not an edge between real opponents.
function matchComponents(n: number, matchI: Int32Array, matchJ: Int32Array): Int32Array[] {
  const neighbors: number[][] = Array.from({ length: n }, () => [])
  for (let m = 0; m < matchI.length; m++) {
    neighbors[matchI[m]].push(matchJ[m])
    neighbors[matchJ[m]].push(matchI[m])
  }
  const components: Int32Array[] = []
  const seen = new Uint8Array(n)
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue
    const group = [start]
    seen[start] = 1
    for (let g = 0; g < group.length; g++) {
      for (const other of neighbors[group[g]]) {
        if (seen[other]) continue
        seen[other] = 1
        group.push(other)
      }
    }
    components.push(Int32Array.from(group))
  }
  return components
}

// Scaling an entire connected component preserves every real matchup.
// Maximize the fixed phantom likelihood along that direction. Its derivative
// in log(scale), apart from BT_PRIOR, is sum((1 - x)/(1 + x)), x = scale * p.
// It decreases strictly, and for two skins its root gives reciprocal strengths.
function optimizeScale(group: Int32Array, p: Float64Array): void {
  let scale = 1
  if (group.length === 2) {
    scale = 1 / Math.sqrt(p[group[0]] * p[group[1]])
  } else {
    for (let step = 0; step < 20; step++) {
      let gradient = 0
      let curvature = 0
      for (let g = 0; g < group.length; g++) {
        const x = scale * p[group[g]]
        gradient += (1 - x) / (1 + x)
        curvature += 2 * x / (1 + x) ** 2
      }
      const shift = gradient / curvature
      if (Math.abs(shift) < 1e-12) break
      // Bound the Newton step when strengths start far out in the tails.
      scale *= Math.exp(Math.max(-1, Math.min(1, shift)))
    }
  }
  if (scale !== 1) {
    for (let g = 0; g < group.length; g++) p[group[g]] = p[group[g]] * scale
  }
}

function startRefitState(data: RefitData): RefitState {
  const n = data.ids.length
  return {
    p: new Float64Array(n).fill(1),
    denom: new Float64Array(n),
    iterations: 0,
    done: n === 0,
  }
}

// One MM sweep plus the per-component scale step.
function stepRefitIteration(data: RefitData, state: RefitState): void {
  const { wins, matchI, matchJ, matchN, components } = data
  const { p, denom } = state
  const n = p.length
  // Phantom-opponent prior term keeps every denominator positive.
  for (let k = 0; k < n; k++) denom[k] = (2 * BT_PRIOR) / (p[k] + 1)
  for (let m = 0; m < matchN.length; m++) {
    const i = matchI[m]
    const j = matchJ[m]
    const s = matchN[m] / (p[i] + p[j])
    denom[i] += s
    denom[j] += s
  }
  let maxShift = 0
  for (let k = 0; k < n; k++) {
    const next = (wins[k] + BT_PRIOR) / denom[k]
    maxShift = Math.max(maxShift, Math.abs(Math.log(next / p[k])))
    p[k] = next
  }
  // Check the unaccelerated MM residual so scaling cannot mask a bad fit.
  for (const group of components) optimizeScale(group, p)
  state.iterations++
  if (maxShift < REFIT_CONVERGED || state.iterations >= REFIT_MAX_ITERATIONS) {
    state.done = true
  }
}

function finalizeRefitRatings(data: RefitData, state: RefitState): Map<string, SkinRating> {
  const { ids, games, rawBattles, rawWins, lastAt } = data
  const { p } = state
  // The phantom opponent fixes the scale during MM. Center only the final Elo.
  let sumLog = 0
  for (let k = 0; k < ids.length; k++) sumLog += Math.log10(p[k])
  const meanLog = sumLog / (ids.length || 1)
  const ratings = new Map<string, SkinRating>()
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k]
    ratings.set(id, {
      rating: START_RATING + 400 * (Math.log10(p[k]) - meanLog),
      uncertainty: Math.min(
        START_UNCERTAINTY,
        Math.max(MIN_UNCERTAINTY, START_UNCERTAINTY / Math.sqrt(games[k])),
      ),
      battles: rawBattles.get(id) ?? 0,
      wins: rawWins.get(id) ?? 0,
      lastBattleAt: lastAt.get(id) ?? null,
    })
  }
  return ratings
}

// Opportunistic periodicity without a scheduler: after a vote settles, refit
// when enough new evidence has accumulated. Deferred off the request path.
const REFIT_EVENT_INTERVAL = 500
const REFIT_TIME_INTERVAL_MS = 6 * 60 * 60 * 1000
const REFIT_TIME_MIN_EVENTS = 50

// Every event that feeds the refit, across both battle modes. The auto-refit
// cadence keys off this so Tier Drop submissions advance it too — it used to
// count only quick-battle votes, so a tier-only stretch would never refit and
// the rough live-only tier math would stand uncorrected on the rankings.
export function ratingEventCount(db: DatabaseSync): number {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM game_events
       WHERE type IN ('battle_voted', 'tier_submitted')`,
    )
    .get() as { c: number }
  return row.c
}

function refitDue(db: DatabaseSync, totalEvents: number): boolean {
  const lastN = Number(getMeta(db, 'refit_events') ?? '0')
  const lastAt = Date.parse(getMeta(db, 'refit_at') ?? '') || 0
  const fresh = totalEvents - lastN
  return (
    fresh >= REFIT_EVENT_INTERVAL ||
    (Date.now() - lastAt > REFIT_TIME_INTERVAL_MS && fresh >= REFIT_TIME_MIN_EVENTS)
  )
}

export function maybeAutoRefit(db: DatabaseSync, totalEvents: number): void {
  if (refitInFlight.has(db) || !refitDue(db, totalEvents)) return
  setImmediate(() => {
    // Re-check: an earlier scheduled refit may have finished in between.
    if (!dbOpen(db) || refitInFlight.has(db)) return
    try {
      if (!refitDue(db, totalEvents)) return
    } catch {
      return
    }
    runRefitAsync(db).then(
      (summary) => {
        if (summary) console.log('quick-battle rating refit:', summary)
      },
      (err) => {
        if (dbOpen(db)) console.error('quick-battle rating refit failed:', err)
      },
    )
  })
}
