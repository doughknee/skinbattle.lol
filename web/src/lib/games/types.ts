// Shared (client-safe) types for the games framework. Server-only logic
// lives under ./server - never import that from components.

import type { AnswerBlock, AnswerVoters } from './answer'
import type { RankingState } from './settle'

export type GameId = 'splashdle' | 'price-check' | 'chroma-vision'

export type DailyStatus = 'not_started' | 'in_progress' | 'won' | 'lost'

export interface StreakInfo {
  current: number
  best: number
}

export interface SplashdleGuess {
  skinId: string
  name: string
  championId: string
  championName: string
  // Wrong skin, right champion - the "warm" hint (🟨 in the share grid).
  championMatch: boolean
  // Wrong champion, but shares a skin line with the answer (same theme, and
  // so a shared palette) - the secondary "warm" hint (🟦 in the share grid).
  // Suppressed when championMatch is true: the right champion is the stronger
  // tell, so a guess is shown as one or the other, never both.
  lineMatch: boolean
  // The shared skin line to name in the hint ("Coven"); set only on lineMatch.
  lineName?: string
  correct: boolean
}

export interface SplashdleAnswer {
  skinId: string
  name: string
  championId: string
  championName: string
  splashUrl: string
}

export interface SplashdleState {
  date: string // YYYY-MM-DD in America/Chicago - the puzzle resets at midnight US Central (dailyTz.ts)
  puzzleNumber: number
  maxGuesses: number
  status: 'in_progress' | 'won' | 'lost'
  guesses: SplashdleGuess[]
  // skinId -> how many players (incl. you) have guessed that skin for today's
  // puzzle. Live as of this read; powers "N others also guessed this".
  guessCounts: Record<string, number>
  // While playing: a base64 data URL of the server-cropped splash (the full
  // image - and its answer-revealing URL - never reaches the client until the
  // game is over). After completion: the real full splash URL.
  image: string
  zoomLevel: number
  totalLevels: number
  streak: StreakInfo
  // Present only when status is 'won' or 'lost':
  answer?: SplashdleAnswer
  shareText?: string
  // Echoed so the client can keep a localStorage backup of the guest cookie.
  guestToken: string
}

// Chroma Vision shares Splashdle's state shape exactly - same six-guess
// board, same champion-match hint; `image` is the color mosaic instead of a
// crop and `zoomLevel` is the mosaic resolution level.
export type ChromaVisionState = SplashdleState

export interface GuessOption {
  skinId: string
  name: string
  championId: string
  championName: string
  // Per-skin tile art (Community Dragon) shown in the autocomplete row.
  tileUrl: string
  // Skin line(s) this skin belongs to, so the guess box finds it by theme
  // ("Bewitching") the same way the command palette does.
  sets: string[]
}

export interface HubGame {
  id: GameId
  status: DailyStatus
  guessesUsed: number
  maxGuesses: number
  // Price Point: exact hits so far (its win condition is score, not guesses).
  score?: number
  streak: StreakInfo
  // True only when the current streak is genuinely still running into today
  // (last result was today or yesterday). Gates the honest "keep your streak
  // alive" nudge so it can never show for a stale/dead streak.
  streakAlive: boolean
}

export type DailySweepGameId = GameId | 'tier-drop'

export interface DailySweepItem {
  id: DailySweepGameId
  label: string
  to: string
  done: boolean
  won: boolean
  summary: string
}

export interface DailySweepState {
  date: string
  completed: number
  total: 4
  allDone: boolean
  items: DailySweepItem[]
}

export interface DailyHubState {
  date: string
  games: HubGame[]
  dailySweep: DailySweepState
  // Quick Battle is endless, not a daily - its hub card shows volume, not a
  // checklist slot.
  quickBattle: {
    userBattles: number
    communityBattles: number
  }
  // The Mirror's hub card shows how much of a reflection exists yet.
  mirror: {
    skinsRated: number
  }
  guestToken: string
}

// ─── Quick Battle ───────────────────────────────────────────────────────────

// How the loop deals pairs. 'shuffle': a fresh matchmade pair every round
// (the default). 'champion': king-of-the-hill — the winner stays as the
// reigning champion and only the challenger is replaced. The mode only changes
// which pair is dealt NEXT; every pick is still an ordinary, server-minted,
// signed vote, so the ranking is identical across modes.
export type BattleMode = 'shuffle' | 'champion'

export interface BattleSkin {
  skinId: string
  name: string
  championId: string
  championName: string
  splashUrl: string
  // League client rarity tier ('Epic', 'Legendary', ...); null for Standard.
  rarity?: string | null
}

// Ratings are deliberately absent pre-pick (they'd bias the vote); they
// arrive in the feedback. `token` is the server-signed claim that this exact
// matchup was dealt by the matchmaker.
export interface BattlePair {
  token: string
  a: BattleSkin
  b: BattleSkin
}

export interface BattleStats {
  total: number // this user's lifetime battles
  today: number
  community: number // all battles ever fought, by everyone
  tier: 'guest' | 'member'
  // In a scoped session: this user's lifetime head-to-head battles that
  // touched the scoped wardrobe - "you've fought N battles for Ahri's
  // ranking". Absent when the session is not scoped.
  scopeBattles?: number
}

// ─── Scoped battles ("help settle") ─────────────────────────────────────────

// The one wardrobe a battle session is scoped to (/battle?champion=<id>), as
// the server resolved it: what the matchmaker deals from, and the verdict
// state of that champion's ranking so the page can say what it is helping.
// Null on the page means the link did not resolve and the whole catalog is in
// play - the page must not claim to be settling anything.
export interface BattleScope {
  championId: string // DDragon id, e.g. 'MissFortune'
  championName: string
  slug: string // lowercase id: the URL and ranking-slice spelling
  total: number // ownable skins in the wardrobe
  rated: number // with battle data
  state: RankingState
}

// Where the just-won skin sits INSIDE the scoped wardrobe, with its named
// neighbours - the within-champion twin of the global standing.
export interface ScopedStanding {
  rank: number
  of: number
  above: RankNeighbor | null
  below: RankNeighbor | null
}

// One champion on the /settle hub: its ranking's verdict state and, for a
// provisional one, which of the two published bars the leader still misses.
// Nothing here is a countdown - the band and the head count are the model's
// own numbers, and the bars are answer.ts's published constants.
export interface SettleRow {
  championId: string
  championName: string
  slug: string
  total: number
  rated: number
  state: RankingState
  // 'band': the leader's band is still wider than the bar. 'voters': the band
  // is inside the bar but too few separate people stand behind it. Null when
  // the ranking is settled or has no leader.
  missing: 'band' | 'voters' | null
  leader: {
    name: string
    band: number // rounded ± Elo, the number the pages print
    battles: number
    voters: number // heads at face value, members + guests (answer.ts prints the same)
  } | null
}

export interface SettleHubState {
  // Rankings that need participation: provisional first (the ones only a head
  // count away, then by band, tightest first), then the untouched wardrobes.
  // Settled rankings are counted, not listed - they do not need anyone.
  rows: SettleRow[]
  counts: { settled: number; provisional: number; empty: number; champions: number }
}

// What a pick answers back with (principle 1): the winner's rating movement
// and new rank always; "X% agree" once the matchup has a real sample.
export interface BattleFeedback {
  winnerSkinId: string
  winnerName: string
  loserName: string
  delta: number
  rating: number
  uncertainty: number
  battles: number
  rank: number
  rankBefore: number | null // null = this was the skin's placement battle
  agreementPct: number | null // null until the matchup has enough votes
  pairVotes: number // total votes ever cast on this exact matchup (incl. yours)
  pairWinnerVotes: number // of those, how many picked your winner (incl. yours)
  // Located standing - the winner's place in the whole rated field plus its
  // named neighbours. The wordless "needle" the rest of the line narrates:
  // felt weight from a real, named position, not from faked per-pick motion.
  ratedCount: number // the denominator for "#789 of 1,420" (0 if unknown)
  neighborAbove: RankNeighbor | null // the skin one rung higher, or null at #1
  neighborBelow: RankNeighbor | null // the skin one rung lower, or null at last
  // The winner's place among its champion's skins - only in a scoped session.
  scope: ScopedStanding | null
}

export interface RankNeighbor {
  name: string
  rank: number
}

export interface RefitSummary {
  skins: number
  events: number
  iterations: number
  tookMs: number
  // Skins flagged for vote concentration (one voter dominating their wins).
  flagged?: number
}

export interface QuickBattleState {
  pair: BattlePair
  next: BattlePair // preloaded so the first pick has zero wait
  stats: BattleStats
  guestToken: string
  scope: BattleScope | null
  // The dock's Top 3 for this session's pool (the wardrobe when scoped), so
  // /battle renders standings without a second round trip.
  topThree?: RankingRow[]
}

export interface BattleVoteResult {
  feedback: BattleFeedback
  nextPair: BattlePair
  stats: BattleStats
  guestToken: string
  // Re-resolved after the vote: a pick can be the one that settles a ranking.
  scope: BattleScope | null
  // Post-vote Top 3 for the same pool, inline with the feedback.
  topThree?: RankingRow[]
}

export interface BattleUndoResult {
  // The exact matchup of the undone pick, freshly tokenised to decide again.
  pair: BattlePair
  stats: BattleStats
  // Post-undo Top 3 for the requested pool (global when unscoped).
  topThree?: RankingRow[]
}

// ─── Tier List ──────────────────────────────────────────────────────────────

export interface TierListSkin {
  skinId: string
  name: string
  championId: string
  championName: string
  splashUrl: string
}

// A dealt board: which skins to rank plus the signed claim that the server
// dealt exactly these. Ratings are absent (they would bias placement).
export interface TierBoard {
  token: string
  boardId: string // e.g. 'champion:Lux'
  boardType: string // 'champion' (MVP); later 'line' | 'year' | …
  title: string
  subtitle: string
  skins: TierListSkin[] // shuffled
}

export interface TierListStats {
  total: number // this user's lifetime submissions
  community: number // all tier lists ever submitted
  tier: 'guest' | 'member'
}

export interface TierListState {
  board: TierBoard
  daily: boolean // true when this is the global daily board
  stats: TierListStats
  guestToken: string
  // Present when the player already ranked this exact board (and it's still
  // current): their saved tiers + a fresh comparison, so the page shows the
  // result instead of a blank board to re-rank.
  submitted?: SubmittedTierList | null
}

// A restored, already-submitted tier list: the saved placement plus a freshly
// recomputed comparison (community tiers, agreement, hot takes).
export interface SubmittedTierList {
  tiers: Partial<Record<TierName, string[]>>
  result: TierListResult
}

// One row in the community tier-list browser: who ranked what, their S-tier
// picks, and when.
export interface TierFeedRow {
  boardId: string
  boardTitle: string // e.g. "Lillia's skins", "Star Guardian skins"
  boardType: string // champion | line | year | price | rarity
  who: string // account username, or "Guest"
  sTier: string[] // their S-tier skin names
  placed: number
  total: number
  at: string // ISO submission time
}
export interface TierFeedState {
  rows: TierFeedRow[]
  total: number // total community submissions (for the header / paging)
  offset: number
  pageSize: number
}

// Post-submit comparison: your placement vs the community's, per skin.
export interface TierResultRow {
  skinId: string
  name: string
  championName: string
  splashUrl: string
  yourTier: TierName
  communityTier: TierName // rating-quintile within this board (MVP)
  rating: number // updated community rating
  delta: number // this submission's rating move
  agreementPct: number | null // % who placed it in your tier (null until enough data)
  hotTake: boolean // your tier is ≥2 tiers off the community's
}

export interface TierListResult {
  daily?: boolean // matches the global board on this submission's puzzle day
  rows: TierResultRow[] // your S→D order
  boardId: string // the board you just ranked (for the share link)
  nextBoard: TierBoard
  stats: TierListStats
  username: string | null // your account username, prefilled into the share card
  guestToken: string
}

export interface SharedRankingRow {
  skinId: string
  name: string
  championName: string
  splashUrl: string
  tier: TierName
}

// A pickable scope in "make your own", and the full catalog grouped by axis.
export interface TierScopeOption {
  boardId: string // e.g. 'champion:Lux', 'line:star-guardian', 'year:2021'
  label: string // human label ("Lux", "Star Guardian", "2021", "1350 RP")
  count: number // skins in the scope, before the served-board cap
}
export interface TierScopeCatalog {
  champions: TierScopeOption[]
  lines: TierScopeOption[]
  years: TierScopeOption[]
  prices: TierScopeOption[]
  rarities: TierScopeOption[]
}

// What a shared link (/battle/tier-drop?s=<id>) resolves to for the recipient.
export interface SharedTierListState {
  found: boolean // false = unknown/expired id (board is then a fresh fallback)
  shareId: string
  mode: 'reveal' | 'hide' | 'board'
  sharerName: string | null
  reveal: boolean // show the sharer's ranking immediately (reveal mode)
  board: TierBoard // the set the recipient (re)ranks
  ranking: SharedRankingRow[] | null // the sharer's tiers (reveal & hide); null for board
  stats: TierListStats
  guestToken: string
}

// ─── Price Point (internal id: price-check) ─────────────────────────────────

// An answered round. Facts only ship AFTER the guess - the unanswered
// round's price never reaches the client.
export interface PriceRoundResult {
  skinId: string
  name: string
  championId: string // DDragon id, for the post-game scoped battle link
  championName: string
  splashUrl: string
  guess: number
  actual: number
  correct: boolean
  oneOff: boolean // adjacent tier - the 🟨 in the share grid
  legacy: boolean // fun fact: vaulted, not even buyable anymore
  // How many players (incl. you) guessed this same tier for this skin today.
  guessedBy: number
}

export interface PriceCheckState {
  date: string
  puzzleNumber: number
  status: 'in_progress' | 'won' | 'lost'
  tiers: number[]
  totalRounds: number
  winScore: number
  score: number // exact hits so far
  results: PriceRoundResult[] // answered rounds, in order
  // The round being played (price withheld); null once finished.
  current: {
    round: number // 1-based
    skinId: string
    name: string
    championName: string
    splashUrl: string
  } | null
  streak: StreakInfo
  shareText?: string
  guestToken: string
}

// ─── Leaderboards ───────────────────────────────────────────────────────────

export interface StreakBoardEntry {
  rank: number
  name: string
  current: number
  best: number
}

export interface SolveBoardEntry {
  rank: number
  name: string
  guesses: number
}

export interface VolumeBoardEntry {
  rank: number
  name: string
  battles: number
}

export interface LeaderboardsState {
  date: string
  memberCount: number
  streakBoards: { game: GameId; entries: StreakBoardEntry[] }[]
  todayBoards: { game: 'splashdle' | 'chroma-vision'; entries: SolveBoardEntry[] }[]
  battleBoards: { period: 'week' | 'all'; entries: VolumeBoardEntry[] }[]
}

// ─── Ranking slices ─────────────────────────────────────────────────────────

export interface RankingRow {
  rank: number
  skinId: string
  slug: string
  name: string
  championName: string
  championId?: string
  wins?: number
  h2hBattles?: number
  splashUrl: string
  rating: number
  uncertainty: number
  battles: number
  cost: number | null
  release: string | null // ISO date, or null where the facts snapshot has none
}

export interface RankingsState {
  slice: string
  title: string
  subtitle: string
  rows: RankingRow[] // rated skins, rating desc, capped
  ratedCount: number
  totalCount: number
  medianBattles: number
  // True until the slice has real sample depth - rendered as the
  // "Early Rankings - still calibrating" banner (thin data is a call to
  // action, not an embarrassment).
  calibrating: boolean
  // The verdict, built server-side from the slice leader so head() and the
  // body quote the same sentence. Computed from the full rated set, not the
  // page of rows, so a deep "Show more" page still carries the real leader.
  answer: AnswerBlock
  // Heads behind the leader's battles, members and guest cookies counted
  // apart (answer.ts discounts the cookies). Two aggregate numbers, never an
  // identity - the champion page reuses them so both surfaces judge the same
  // leader by the same rule.
  leaderVoters: AnswerVoters
  // When the ratings were last rebuilt (ISO, meta key refit_at). The page's
  // freshness label reads this, never the render clock.
  refitAt: string | null
  // Recorded votes behind the ratings. Sitewide, so it is only meaningful -
  // and only populated - on the catalog-wide slice: per-skin battle counts
  // cannot be summed into a slice total without counting each head-to-head
  // once per side. Same figure /methodology publishes.
  totalVotes: number | null
}

export interface SliceLink {
  slice: string
  label: string
  count: number // catalog members
  rated: number // members with battle data - drives sitemap inclusion
}

export interface RankingsIndex {
  prices: SliceLink[]
  years: SliceLink[]
  lines: SliceLink[]
  champions: SliceLink[]
}

// ─── Skin pages (stable URLs) ───────────────────────────────────────────────

// A wardrobe-mate as the dossier's rival cards show it: art, its place in
// the champion's own ranking, and the verified facts a card line prints.
export interface SkinPeerCard {
  skinId: string
  name: string
  slug: string
  splashUrl: string
  championName: string
  rank: number // champion rank among rated non-base skins
  rating: number
  battles: number
  cost: number | null
  release: string | null
  rarity: string | null
  availability: string | null
}

// A skin from the same line, possibly another champion's. Global rank,
// because a line spans wardrobes.
export interface SkinLinePeer {
  skinId: string
  name: string
  slug: string
  championName: string
  splashUrl: string
  globalRank: number | null // null = never battled
  rating: number | null
  cost: number | null
  release: string | null
}

// Anonymous by construction: the same slug renders the same HTML for every
// visitor, so the edge may cache it. The viewer's own take is fetched on the
// client (SkinPersonalTake) after hydration.
export interface SkinPageState {
  skinId: string
  slug: string // canonical - loaders redirect non-canonical spellings here
  name: string
  championId: string
  championName: string
  splashUrl: string
  facts: {
    cost: number | null
    rarity: string | null
    availability: string | null
    sets: string[]
    release: string | null
  } | null
  // Released within the last three weeks (not in the future). Computed on
  // the server so cached HTML and hydration agree on the badge.
  isNew: boolean
  community: {
    rating: number
    uncertainty: number
    battles: number // head-to-head appearances + Tier Drop placements
    wins: number // head-to-head wins only
    h2hBattles: number // the denominator a win rate is allowed to use
    rank: number
    calibrated: boolean // false = "Early ranking: needs more votes"
  } | null // null = never battled
  ratedTotal: number
  // Skins catalogued, base looks (num 0) excluded - the same denominator
  // /skins and the champion pages count.
  catalogTotal: number
  // Place in its own wardrobe: 1-indexed among the champion's rated non-base
  // skins, same rule as the OG card. null = unrated.
  championRank: number | null
  championRatedTotal: number // the champion's rated non-base skins
  championTotal: number // the champion's ownable (non-base) skins
  // Heads behind this skin's battles (members + guests). An aggregate count
  // only: no id leaves the server. 0 when unrated.
  votersCount: number
  // The dossier's verdict, built server-side from this skin's own band and
  // its own voters so head() and the body quote one sentence.
  answer: AnswerBlock
  // Neighbours in the champion's rated wardrobe. `leader` is #1 only when
  // neither this skin nor `above` already is, so no card repeats.
  rivals: {
    above: SkinPeerCard | null
    below: SkinPeerCard | null
    leader: SkinPeerCard | null
  }
  // Wardrobe neighbours in release order (wrapping), for readers and for
  // crawl depth. Empty for a one-skin champion.
  related: {
    skinId: string
    name: string
    slug: string
    splashUrl: string
    rank: number | null // champion rank, null = unrated
    rating: number | null
    cost: number | null
    release: string | null
    rarity: string | null
    availability: string | null
  }[]
  // Other skins in this skin's primary (non-Legacy) line. null = no line or
  // no other members.
  linePeers: {
    line: string
    lineSlug: string
    skins: SkinLinePeer[]
  } | null
}

// The viewer's own read of one skin, fetched client-side so the dossier HTML
// stays anonymous. null from the server = no known viewer, or one who has
// never battled this skin.
export interface SkinPersonalTake {
  rating: number
  battles: number
  gap: number | null // vs community; null when the skin is unranked
  championRank: number | null // in the viewer's own ratings of this wardrobe
  championRated: number // wardrobe skins the viewer has rated
  guestToken: string
}

// ─── Home page ──────────────────────────────────────────────────────────────

// One hero slide: a catalog skin plus whatever live standing it has. The Elo
// rank is null until the skin has fought at least one battle.
export interface HomeSlide {
  skinId: string
  slug: string // stable URL: /skins/<slug>
  name: string
  championId: string
  championName: string
  splashUrl: string
  cost: number | null // RP price from the facts snapshot
  rank: number | null // Elo rank among rated skins
  battles: number
}

export interface RecentCommunityPick {
  winnerName: string
  winnerSplashUrl: string
  loserName: string
  championId: string
  championSlug: string
  championName: string
  createdAt: string
}

export interface HomeState {
  date: string // puzzle day (America/Chicago) the slide set is seeded from
  slides: HomeSlide[]
  // All four from catalog.ts / ratings.ts - the one definition each of these
  // has (see "the counts every public page prints" in server/catalog.ts).
  community: {
    battles: number // head-to-head battles ever fought, by everyone
    rated: number // catalog skins with at least one battle
    catalog: number // ownable skins in the catalog (num != 0)
    champions: number // champions with at least one ownable skin
  }
  drought: {
    top: DroughtRow[]
    stats: DroughtState['stats']
  } | null // null = no dated skins yet; the section hides itself
}

// ─── The catalog door (/skins, /champions, the champion wardrobe) ───────────

// One skin as the catalog lists it. The same rows the ranking slices, the
// dossiers and the sitemap are built from, so a card here always links to a
// page that exists.
export interface CatalogSkinEntry {
  id: string
  num: number
  name: string
  slug: string
  championId: string
  championName: string
  splashUrl: string
  cost: number | null
  release: string | null
  rarity: string | null
  availability: string | null
  sets: string[]
  rating: number | null
  rank: number | null // sitewide, among rated ownable skins
}

export interface CatalogChampionEntry {
  championId: string
  championName: string
  splashUrl: string // the base look, the roster card art
  skinCount: number // ownable skins - what the champion page counts
  ratedCount: number
  topSkin: {
    id: string
    name: string
    slug: string
    rating: number
    rank: number
  } | null
  droughtDays: number | null
  lastSkinDate: string | null
}

export interface CatalogSkinLineOption {
  slug: string
  name: string
  count: number
}

export interface ChampionsCatalogState {
  champions: CatalogChampionEntry[]
  totalSkins: number
}

export interface SkinsCatalogState {
  skins: CatalogSkinEntry[]
  championCount: number
  skinLines: CatalogSkinLineOption[]
  years: string[]
}

export interface CatalogState {
  champions: CatalogChampionEntry[]
  skins: CatalogSkinEntry[] // num != 0, release order within a champion
}

// Wardrobe helpers also accept older rows without standings. The server
// response below always includes both fields, even for unrated skins.
type Standing = 'rating' | 'rank'
export interface ChampionWardrobeSkin
  extends Omit<CatalogSkinEntry, Standing>, Partial<Pick<CatalogSkinEntry, Standing>> {}

// One champion's wardrobe for /champions/$id, from the same catalog the
// champion's ranking slice is built over - so the page's "All N of them" and
// its verdict's "M of N" are counting one set.
export interface ChampionWardrobeState {
  championId: string
  championName: string
  splashUrl: string | null // base look for the hero, if the catalog has it
  skins: CatalogSkinEntry[]
  drought: Pick<DroughtRow, 'days' | 'lastSkinName' | 'lastSkinSlug' | 'lastSkinDate'> | null
}

// ─── Insights: the Skin Drought Index ───────────────────────────────────────

export interface DroughtRow {
  rank: number
  championId: string
  championName: string
  days: number
  lastSkinId: string
  lastSkinSlug: string
  lastSkinName: string
  lastSkinSplashUrl: string
  lastSkinDate: string // YYYY-MM-DD
  skinCount: number
}

export interface DroughtState {
  date: string // UTC day the numbers are relative to
  // Where the release dates came from, so the page can say it and a reader
  // can date the claim: when the wiki snapshot was taken, and at which patch.
  snapshotAt: string
  patch: string
  rows: DroughtRow[] // drought days desc
  // Champions with no dated skins (typically brand-new - the facts snapshot
  // hasn't caught up). Listed honestly rather than silently dropped.
  undated: { championId: string; championName: string; skinCount: number }[]
  stats: {
    champions: number
    longestDays: number
    overTwoYears: number // champions with 730+ day droughts
    averageDays: number
  }
}

// ─── The Mirror ─────────────────────────────────────────────────────────────

export type TierName = 'S' | 'A' | 'B' | 'C' | 'D'

export interface MirrorSkin {
  skinId: string
  slug: string // stable URL: /skins/<slug>
  name: string
  championId: string
  championName: string
  splashUrl: string
  rating: number // personal rating, rounded
  battles: number // this user's battles involving the skin
  communityRating: number | null
  communityBattles: number
  gap: number | null // rounded difference of the unrounded ratings
  cost: number | null
  lines: string[]
}

export const MIRROR_PAGE_SIZE = 24

export interface MirrorTier {
  total: number
  hasMore: boolean
  tier: TierName
  skins: MirrorSkin[] // rating desc
}

export type MirrorPick = MirrorSkin & { tier: TierName }

export interface MirrorGroupPreview {
  kind: 'champion' | 'line'
  name: string
  id: string
  cover: MirrorPick
  rated: number
  total: number
  average: number
  counts: Record<TierName, number>
}

// A take only qualifies once both sides have a real sample (the thresholds
// live in server/mirror.ts) - otherwise "contrarian" is just noise.
export interface ContrarianTake {
  skin: MirrorPick
  skinId: string
  slug: string
  name: string
  championName: string
  splashUrl: string
  personal: number
  community: number
  communityRank: number
  gap: number // personal − community; positive = you're hotter than the room
  personalBattles: number
  communityBattles: number
}

// Taste profile entry: a skin line ("you over-index on Coven") or, where
// line data is thin, a champion. Both can appear - entries are labeled.
export interface TasteEntry {
  kind: 'line' | 'champion'
  id: string
  name: string
  delta: number // group's avg personal rating − your overall avg, rounded
  skinsRated: number
}

export interface ChampionCompletion {
  championId: string
  championName: string
  rated: number
  total: number
}

export interface MirrorState {
  guestToken: string
  tier: 'guest' | 'member'
  totalBattles: number
  skinsRated: number
  catalogTotal: number
  championsTouched: number
  championsTotal: number
  championTotals: Record<string, number> // ownable skins per touched champion
  lineNames: string[]
  lowest: MirrorPick[]
  mostRated: { champion: MirrorGroupPreview[]; line: MirrorGroupPreview[] }
  tiers: MirrorTier[] // empty until the first battle (the page shows a preview)
  contrarian: ContrarianTake[] // |gap| desc
  tasteOver: TasteEntry[]
  tasteUnder: TasteEntry[]
  completion: ChampionCompletion[] // champions touched, most-rated first
  completionMore: number // touched champions beyond the list cap
}

// Live community totals for the public roadmap's milestone meters. The star
// and ban totals come from the Go API and are null when it is unreachable
// (the page renders without them rather than failing).
export interface RoadmapState {
  battles: number
  ratedSkins: number // skins with at least one battle
  totalSkins: number // full catalog size
  medianBattles: number // median battles among rated skins
}

// Live provenance figures for /methodology. Aggregate counts only - the page
// states how thin the data currently is, so those numbers have to be real.
export interface MethodologyState {
  catalogSkins: number
  ratedSkins: number // skins with at least one battle
  battleEvents: number // head-to-head votes + tier-list submissions
  indexableSkins: number // clear MIN_INDEXABLE_BATTLES
  confidentSkins: number // band at or inside MAX_CONFIDENT_UNCERTAINTY
  medianBattles: number
  widestBand: number | null // null when nothing is rated yet
  tightestBand: number | null
  refitAt: string | null // ISO; null before the first refit
  catalogSyncedAt: string | null
  factsSnapshotAt: string
}
