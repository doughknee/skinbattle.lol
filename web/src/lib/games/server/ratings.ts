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
export function applyLiveUpdate(
  db: DatabaseSync,
  winnerId: string,
  loserId: string,
  weight: number,
): LiveUpdate {
  const w = getSkinRating(db, winnerId)
  const l = getSkinRating(db, loserId)
  const winnerBefore = { ...w }
  const loserBefore = { ...l }

  // Re-inflate for idle time before this battle (Glicko opens a new rating
  // period): an idled skin returns less certain, so it moves at a larger K and
  // its decay starts from the widened value - then persists, so the widening
  // sticks instead of being a read-only overlay.
  const nowMs = Date.now()
  const wUnc = inflateUncertainty(w.uncertainty, w.lastBattleAt, nowMs)
  const lUnc = inflateUncertainty(l.uncertainty, l.lastBattleAt, nowMs)
  const nowIso = new Date(nowMs).toISOString()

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
  const comps = tierComparisons(tiers)
  const placed = [...new Set(tiers.flat())]
  if (comps.length === 0 || placed.length === 0) return []
  const { counts, dw, weight } = tierEvidence(comps, trust)
  const nowMs = Date.now()
  const nowIso = new Date(nowMs).toISOString()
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

  applyPersonalTierUpdate(db, userId, comps, dw, nowIso)
  return results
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
}

// Recompute every rated skin from the raw match log via the standard MM
// algorithm for Bradley-Terry (Hunter 2004): iterate
//   p_i ← (wins_i + prior) / ( Σ_j n_ij/(p_i+p_j) + 2·prior/(p_i+1) )
// then map strengths onto the Elo scale (1500 + 400·log10 p, geometric mean
// anchored at 1500). Synchronous and O(events) per iteration - fine for the
// web tier at current scale; the Go port can move it to a worker.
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
    // Consecutive refits in the same millisecond still need distinct epochs.
    const previous = Date.parse(getMeta(db, 'refit_at') ?? '') || 0
    setMeta(db, 'refit_at', new Date(Math.max(Date.now(), previous + 1)).toISOString())
    setMeta(db, 'refit_events', String(fit.events))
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

type Match = { i: string; j: string; n: number }

// The phantom contributes a prior, not an edge between real opponents.
function matchComponents(ids: string[], matches: Match[]): string[][] {
  const neighbors = new Map(ids.map((id) => [id, [] as string[]]))
  for (const { i, j } of matches) {
    neighbors.get(i)!.push(j)
    neighbors.get(j)!.push(i)
  }
  const components: string[][] = []
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) continue
    const group = [id]
    seen.add(id)
    for (const skin of group) {
      for (const other of neighbors.get(skin)!) {
        if (seen.has(other)) continue
        seen.add(other)
        group.push(other)
      }
    }
    components.push(group)
  }
  return components
}

// Scaling an entire connected component preserves every real matchup.
// Maximize the fixed phantom likelihood along that direction. Its derivative
// in log(scale), apart from BT_PRIOR, is sum((1 - x)/(1 + x)), x = scale * p.
// It decreases strictly, and for two skins its root gives reciprocal strengths.
function optimizeScale(group: string[], p: Map<string, number>): void {
  let scale = 1
  if (group.length === 2) {
    scale = 1 / Math.sqrt(p.get(group[0])! * p.get(group[1])!)
  } else {
    for (let step = 0; step < 20; step++) {
      let gradient = 0
      let curvature = 0
      for (const id of group) {
        const x = scale * p.get(id)!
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
    for (const id of group) p.set(id, p.get(id)! * scale)
  }
}

function solveRefit(db: DatabaseSync) {
  // Weigh by the voter's CURRENT trust tier, not the tier recorded at vote
  // time - this is what makes guest→member conversion retroactive.
  const rows = db
    .prepare(
      `SELECT e.user_id AS userId, e.payload AS payload, u.logto_sub AS logtoSub, e.created_at AS createdAt
       FROM game_events e
       LEFT JOIN game_users u ON u.id = e.user_id
       WHERE e.game = 'quick-battle' AND e.type = 'battle_voted'`,
    )
    .all() as unknown as {
    userId: string
    payload: string
    logtoSub: string | null
    createdAt: string
  }[]

  const wins = new Map<string, number>() // weighted win totals
  const games = new Map<string, number>() // weighted match totals
  const rawBattles = new Map<string, number>()
  const rawWins = new Map<string, number>()
  const lastAt = new Map<string, string>() // skin → most-recent battle ISO time
  const pairs = new Map<string, number>() // "lo|hi" → weighted match count
  const bump = (m: Map<string, number>, k: string, v: number) =>
    m.set(k, (m.get(k) ?? 0) + v)
  const seen = (k: string, ts: string) => {
    const cur = lastAt.get(k)
    if (!cur || ts > cur) lastAt.set(k, ts) // ISO strings sort chronologically
  }

  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)

  // Parse the votes once. Raw counts (battles/wins, below) stay UNCAPPED — every
  // vote is real volume — but a single voter's WEIGHTED pull on any one skin is
  // capped (BATTLE_VOTER_SKIN_CAP), so one person can't farm a skin up the
  // rankings. See the cap's rationale above; mirrors Tier Drop's TIER_SKIN_CAP.
  const battles = rows.map((row) => {
    const pl = JSON.parse(row.payload) as { winnerId: string; loserId: string }
    return {
      winnerId: pl.winnerId,
      loserId: pl.loserId,
      weight: row.logtoSub ? MEMBER_WEIGHT : GUEST_WEIGHT,
      voter: row.userId,
      createdAt: row.createdAt,
    }
  })

  // Pass 1: each voter's weighted appearances + raw wins per skin.
  const voterSkinW = new Map<string, number>() // "voter|skin" → weighted games
  const voterSkinWins = new Map<string, number>() // "voter|skin" → raw wins
  for (const b of battles) {
    bump(voterSkinW, `${b.voter}|${b.winnerId}`, b.weight)
    bump(voterSkinW, `${b.voter}|${b.loserId}`, b.weight)
    bump(voterSkinWins, `${b.voter}|${b.winnerId}`, 1)
  }
  const skinScale = (voter: string, skin: string) => {
    const g = voterSkinW.get(`${voter}|${skin}`) ?? 0
    return g > BATTLE_VOTER_SKIN_CAP ? BATTLE_VOTER_SKIN_CAP / g : 1
  }

  // Pass 2: raw counts uncapped; the weighted pull on the BT fit is scaled down
  // by the more-constrained of the two skins, bounding any one voter's influence.
  for (const b of battles) {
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
  }

  // Concentration monitor: flag any skin whose wins are dominated by one voter
  // (the cap blunts the rating impact, but surfacing it lets us spot a farm).
  const skinTopVoterWins = new Map<string, number>()
  for (const [vk, w] of voterSkinWins) {
    const skin = vk.slice(vk.indexOf('|') + 1)
    if (w > (skinTopVoterWins.get(skin) ?? 0)) skinTopVoterWins.set(skin, w)
  }
  let flagged = 0
  for (const [skin, top] of skinTopVoterWins) {
    const total = rawWins.get(skin) ?? 0
    if (total >= 8 && top / total >= 0.6) {
      flagged++
      console.warn(
        `[quick-battle concentration] skin ${skin}: ${top}/${total} wins (${Math.round(
          (100 * top) / total,
        )}%) from a single voter`,
      )
    }
  }

  // Tier-list submissions feed the same tallies: explode each into
  // down-weighted cross-tier comparisons. battles counts one appearance per
  // placed skin (coverage proxy), not one per comparison; wins stays H2H only.
  const tierRows = db
    .prepare(
      `SELECT e.payload AS payload, u.logto_sub AS logtoSub, e.created_at AS createdAt
       FROM game_events e
       LEFT JOIN game_users u ON u.id = e.user_id
       WHERE e.game = 'tier-list' AND e.type = 'tier_submitted'`,
    )
    .all() as unknown as {
    payload: string
    logtoSub: string | null
    createdAt: string
  }[]

  for (const row of tierRows) {
    const parsed = JSON.parse(row.payload) as { tiers?: Record<string, string[]> }
    const tierMap = parsed.tiers ?? {}
    const tiers = TIER_ORDER.map((t) => tierMap[t] ?? [])
    const comps = tierComparisons(tiers)
    if (comps.length === 0) continue
    const evidence = tierEvidence(comps, row.logtoSub ? MEMBER_WEIGHT : GUEST_WEIGHT)
    for (const { winnerId, loserId } of comps) {
      // BT requires a single weight for the pair. Respect both endpoints.
      const weight = Math.min(evidence.weight(winnerId), evidence.weight(loserId))
      bump(wins, winnerId, weight)
      bump(games, winnerId, weight)
      bump(games, loserId, weight)
      const key =
        winnerId < loserId ? `${winnerId}|${loserId}` : `${loserId}|${winnerId}`
      bump(pairs, key, weight)
    }
    for (const id of new Set(tiers.flat())) {
      bump(rawBattles, id, 1) // one appearance, not one per comparison
      seen(id, row.createdAt)
    }
  }

  const ids = [...games.keys()]
  const matches = Array.from(pairs, ([key, n]) => {
    const sep = key.indexOf('|')
    return { i: key.slice(0, sep), j: key.slice(sep + 1), n }
  })
  const components = matchComponents(ids, matches)
  const p = new Map(ids.map((id) => [id, 1]))
  let iterations = 0
  for (let iter = 0; ids.length && iter < 500; iter++) {
    iterations = iter + 1
    // Phantom-opponent prior term keeps every denominator positive.
    const denom = new Map(
      ids.map((id) => [id, (2 * BT_PRIOR) / (p.get(id)! + 1)]),
    )
    for (const { i, j, n } of matches) {
      const s = n / (p.get(i)! + p.get(j)!)
      denom.set(i, denom.get(i)! + s)
      denom.set(j, denom.get(j)! + s)
    }
    let maxShift = 0
    for (const id of ids) {
      const next = ((wins.get(id) ?? 0) + BT_PRIOR) / denom.get(id)!
      maxShift = Math.max(maxShift, Math.abs(Math.log(next / p.get(id)!)))
      p.set(id, next)
    }
    // Check the unaccelerated MM residual so scaling cannot mask a bad fit.
    for (const group of components) optimizeScale(group, p)
    if (maxShift < 1e-7) break
  }

  // The phantom opponent fixes the scale during MM. Center only the final Elo.
  const meanLog = ids.reduce((sum, id) => sum + Math.log10(p.get(id)!), 0) / (ids.length || 1)
  const ratings = new Map<string, SkinRating>()
  for (const id of ids) {
    const weighted = games.get(id)!
    ratings.set(id, {
      rating: START_RATING + 400 * (Math.log10(p.get(id)!) - meanLog),
      uncertainty: Math.min(
        START_UNCERTAINTY,
        Math.max(MIN_UNCERTAINTY, START_UNCERTAINTY / Math.sqrt(weighted)),
      ),
      battles: rawBattles.get(id) ?? 0,
      wins: rawWins.get(id) ?? 0,
      lastBattleAt: lastAt.get(id) ?? null,
    })
  }
  return { ratings, events: rows.length + tierRows.length, iterations, flagged }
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

export function maybeAutoRefit(db: DatabaseSync, totalEvents: number): void {
  const lastN = Number(getMeta(db, 'refit_events') ?? '0')
  const lastAt = Date.parse(getMeta(db, 'refit_at') ?? '') || 0
  const fresh = totalEvents - lastN
  const due =
    fresh >= REFIT_EVENT_INTERVAL ||
    (Date.now() - lastAt > REFIT_TIME_INTERVAL_MS &&
      fresh >= REFIT_TIME_MIN_EVENTS)
  if (!due) return
  setImmediate(() => {
    try {
      const summary = runRefit(db)
      console.log('quick-battle rating refit:', summary)
    } catch (err) {
      console.error('quick-battle rating refit failed:', err)
    }
  })
}
