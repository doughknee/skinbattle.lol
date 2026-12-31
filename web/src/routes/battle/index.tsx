import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChessKing,
  faCrown,
  faFire,
  faRotateLeft,
  faShuffle,
  faVolumeHigh,
  faVolumeXmark,
} from '@fortawesome/free-solid-svg-icons'
import { btnChip } from '~/lib/ui'
import { usePostHog } from '~/lib/posthog'
import ErrorState from '~/components/ErrorState'
import { toast } from '~/components/Toaster'
import DiagonalDuelArena, {
  DuelAura,
  duelPreloads,
  type DiagonalDuelArenaProps,
  type DiagonalDuelHandle,
} from '~/components/games/DiagonalDuelArena'
import TodayStrip from '~/components/games/TodayStrip'
import PersonalTakeCard from '~/components/games/PersonalTakeCard'
import { initAudio, setMuted } from '~/lib/games/battleSound'
import { guestRestoreToken } from '~/lib/games/client'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { robotsMeta } from '~/lib/games/seo'
import { fetchDailyHub, fetchQuickBattle } from '~/lib/games/serverFns'
import { fetchPersonalTake, type PersonalTakeState } from '~/lib/games/takeCardFn'
import { podiumChanged, shouldFetchTake } from '~/lib/games/takeRefresh'
import type { BattleMode, RankingRow } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { countBattleAndMaybeOffer, SUPPORT_URL } from '~/lib/support'
import { useAuth } from '~/lib/useAuth'

interface BattleSearch {
  champion?: string
  // A number, not a string: the router JSON-encodes search values, and a
  // numeric string would travel as ?skin=%22103001%22. Skin ids are small
  // integers, so the number form is exact and reads as ?skin=103001.
  skin?: number
}

export const Route = createFileRoute('/battle/')({
  staleTime: 0,
  // ?champion=<id> scopes the session to one wardrobe - the "help settle"
  // loop every ranking surface links into - and ?skin=<id> pins that skin
  // into the first pair (the dossier's "Help rank <skin>"). Both are shaped
  // here and resolved on the server; anything unresolvable deals from the
  // whole catalog and the page says nothing about settling. A hand-typed
  // ?skin=103001 arrives JSON-parsed as a number; a quoted one as a string,
  // so both spellings are accepted and normalised.
  validateSearch: (s: Record<string, unknown>): BattleSearch => ({
    ...(typeof s.champion === 'string' && /^[a-z0-9]{1,32}$/i.test(s.champion)
      ? { champion: s.champion.toLowerCase() }
      : {}),
    ...((typeof s.skin === 'string' || typeof s.skin === 'number') &&
    /^\d{1,12}$/.test(String(s.skin))
      ? { skin: Number(s.skin) }
      : {}),
  }),
  loaderDeps: ({ search }) => ({
    champion: search.champion,
    skin: search.skin === undefined ? undefined : String(search.skin),
  }),
  // The first frame includes both fighters and the standings in the dock:
  // the deal carries its pool's Top 3 (global when the wardrobe didn't resolve).
  loader: async ({ deps }) => {
    const restoreToken = guestRestoreToken()
    const [qb, hub] = await Promise.all([
      fetchQuickBattle({
        data: {
          restoreToken,
          champion: deps.champion,
          skin: deps.skin,
        },
      }),
      fetchDailyHub({ data: { restoreToken } }),
    ])
    return { qb, hub }
  },
  head: ({ loaderData }) => {
    // A scoped session is the same page working on one wardrobe: it keeps
    // /battle's canonical (there is one battle page), carries noindex so
    // 170 ?champion= spellings never compete with it, and tells the tab
    // what it is settling.
    const scope = loaderData?.qb.scope ?? null
    const title = scope
      ? `Vote on ${scope.championName} skins | SkinBattle`
      : 'Battle | SkinBattle'
    const description = scope
      ? `Two ${scope.championName} skins at a time. Every pick adds evidence to the community ranking of ${scope.championName}'s wardrobe.`
      : 'Two League skins. Pick the one you like more. Every vote builds the community ranking.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        ...(scope ? robotsMeta(false) : []),
        ...ogMeta({
          title,
          description: scope
            ? description
            : 'Two League skins. Pick the one you like more. Every vote builds the community ranking, and your personal tier list.',
          ...(scope
            ? {
                imagePath: `/og/rankings/champion-${scope.championId.toLowerCase()}`,
                path: `/battle?champion=${scope.slug}`,
              }
            : { card: 'quick-battle' as const, path: '/battle' }),
        }),
      ],
      links: [canonicalLink('/battle'), ...duelPreloads(loaderData?.qb)],
    }
  },
  errorComponent: ({ error }) => (
    <ErrorState
      title="Couldn't start the battle"
      message={error.message}
      back={{ to: '/', label: 'Back home' }}
    />
  ),
  // Keyed by scope: /battle?champion=ahri → /battle is a same-route
  // navigation, and the page seeds its arena from loader data once on mount,
  // so a scope change must remount rather than play a stale wardrobe under a
  // fresh banner.
  component: () => {
    const { qb } = Route.useLoaderData()
    return <BattlePage key={qb.scope?.slug ?? 'all'} />
  },
})

// shrink-0: pills never crush below their content; the Top 3 rail yields instead.
const control = `${btnChip} min-w-11 shrink-0 justify-center whitespace-nowrap hover:border-(--ab-gold)/45! max-[1161px]:gap-1 max-[1161px]:px-2 max-[1161px]:text-xs min-[1161px]:px-3`
const rankControl = `${control} col-start-2 row-start-1 justify-self-end text-right leading-tight min-[761px]:shrink-0`
const BEST_REIGN_KEY = 'sb_battle_best_reign'

function shortName(row: RankingRow) {
  const suffix = ` ${row.championName}`
  return row.name.toLowerCase().endsWith(suffix.toLowerCase())
    ? row.name.slice(0, -suffix.length).trim() || row.name
    : row.name
}

function Challenger({
  row,
  onPin,
}: {
  row: RankingRow
  onPin?: (skinId: string) => void
}) {
  const label = `Challenge #${row.rank} ${row.name}`
  const classes =
    'inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1 text-[#f0f2f8] transition-colors hover:text-(--ab-gold) min-[761px]:gap-1.5'
  const content = (
    <>
      <img
        key={row.skinId}
        src={skinThumb(row.splashUrl, 192)}
        data-raw={row.splashUrl}
        onError={fallbackToRaw}
        alt=""
        className="h-8 w-[clamp(34px,10vw,54px)] shrink-0 rounded-md object-cover object-[center_38%] min-[761px]:w-9 min-[981px]:h-9 min-[981px]:w-11 min-[1161px]:h-10 min-[1161px]:w-[54px]"
      />
      <b className="text-(--ab-gold)">#{row.rank}</b>
      <span className="hidden min-w-0 text-left leading-tight whitespace-normal @min-[440px]:line-clamp-2">
        {shortName(row)}
      </span>
    </>
  )
  if (onPin) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        className={classes}
        onClick={() => onPin(row.skinId)}
      >
        {content}
      </button>
    )
  }
  const champion =
    row.championId?.toLowerCase() ??
    row.splashUrl.match(/\/characters\/([a-z0-9]+)\//i)?.[1].toLowerCase() ??
    row.championName.toLowerCase().replace(/[^a-z0-9]/g, '')
  return (
    <Link
      to="/battle"
      search={{ champion, skin: Number(row.skinId) }}
      aria-label={label}
      title={label}
      className={classes}
    >
      {content}
    </Link>
  )
}

function BattlePage() {
  const { qb, hub } = Route.useLoaderData()
  const { skin } = Route.useSearch()
  const { scope } = qb
  const { login } = useAuth()
  const posthog = usePostHog()
  const arenaRef = useRef<DiagonalDuelHandle>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const sessionPicks = useRef(0)
  const [standings, setStandings] = useState<RankingRow[]>(qb.topThree ?? [])
  // Mirrors standings for vote/undo callbacks that fire between renders.
  const standingsRef = useRef(standings)
  const [stats, setStats] = useState(qb.stats)
  const [activePair, setActivePair] = useState(qb.pair)
  const [streak, setStreak] = useState(0)
  // Random (shuffle) is the default; King of the Hill is opt-in per visit.
  const [mode, setMode] = useState<BattleMode>('shuffle')
  const [reignCount, setReignCount] = useState(0)
  const [bestReign, setBestReign] = useState(0)
  const [modeAnnouncement, setModeAnnouncement] = useState('')
  const [arenaBusy, setArenaBusy] = useState(false)
  // The best reign before the latest vote, so an immediate Undo can roll a
  // freshly set record back too.
  const bestBeforeVote = useRef<number | null>(null)
  // Mirrors bestReign for callbacks that fire between renders.
  const bestRef = useRef(0)
  const kingMode = mode === 'champion'
  const [canUndo, setCanUndo] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState<boolean>()
  const [pin, setPin] = useState(skin?.toString())
  const [poolRequestKey, setPoolRequestKey] = useState(0)
  // The arena restores scopeBattles from its pre-vote snapshot on undo.
  const scopePicks = stats.scopeBattles ?? stats.total
  const takeSize = scope ? Math.min(3, scope.total) : 3
  const unlocked = scopePicks >= 5
  const [takeOpen, setTakeOpen] = useState(false)
  const [take, setTake] = useState<PersonalTakeState | null>(null)
  const takePanel = useRef<HTMLDivElement>(null)
  const takeSection = useRef<HTMLDivElement>(null)
  const takeToggle = useRef<HTMLButtonElement>(null)
  const scrollRequested = useRef(false)
  // Whether #personal-take is in the viewport. Assumed visible until the
  // observer reports, and for good where IntersectionObserver is missing.
  const [takeVisible, setTakeVisible] = useState(true)
  // Bumped on every vote and every undo: undo + opposite revote returns to the
  // same pick count with a different take, so the count alone can't mark it.
  const [takeRevision, setTakeRevision] = useState(0)
  // Revision at the open panel's last load (null = not loaded since it
  // opened), and a sequence number so only the latest load lands.
  const fetchedRevision = useRef<number | null>(null)
  const takeRequest = useRef(0)
  const revealed = useRef(false)
  const previousPicks = useRef(scopePicks)
  const reduceMotion = useReducedMotion()
  const behavior = reduceMotion ? 'instant' : 'smooth'

  useEffect(() => {
    const previous = previousPicks.current
    previousPicks.current = scopePicks
    if (scopePicks < 5) {
      setTakeOpen(false)
      return
    }
    // The fifth pick announces the take but leaves the panel shut: it sits
    // below the fold, and an open panel there would reload on every pick.
    if (scopePicks !== 5 || previous >= 5 || revealed.current) return
    revealed.current = true
    const key = `sb:take-revealed:${scope?.slug ?? 'all'}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {
      // The ref still prevents a repeat reveal after an undo.
    }
    toast(`Your Top ${takeSize} is ready! Tap My Top ${takeSize} to compare.`, 'success')
  }, [scopePicks, scope?.slug, takeSize])

  useEffect(() => {
    const section = takeSection.current
    if (!section || typeof IntersectionObserver === 'undefined') return
    // The section sits flush under the 100dvh arena, where a threshold-0
    // observer can report an edge touch with zero visible pixels. Require a
    // real sliver of it 24px inside the bottom edge.
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1]
        if (entry) setTakeVisible(entry.isIntersecting && entry.intersectionRatio > 0)
      },
      { rootMargin: '0px 0px -24px 0px', threshold: 0.01 },
    )
    observer.observe(section)
    return () => observer.disconnect()
  }, [])

  // Loads on open, then only reloads a stale take once the panel is back in
  // view: votes cast with the panel scrolled away cost no extra round trips.
  useEffect(() => {
    if (!takeOpen || !unlocked) {
      takeRequest.current++
      fetchedRevision.current = null
      scrollRequested.current = false
      setTake(null)
      return
    }
    const due = shouldFetchTake({
      open: takeOpen,
      unlocked,
      revision: takeRevision,
      fetchedRevision: fetchedRevision.current,
      visible: takeVisible,
      requested: scrollRequested.current,
    })
    if (!due) return
    const request = ++takeRequest.current
    fetchedRevision.current = takeRevision
    fetchPersonalTake({ data: { restoreToken: guestRestoreToken(), champion: scope?.slug } })
      .then((next) => {
        if (request !== takeRequest.current) return
        if (!next.yourTop3.length) throw new Error('Missing personal rankings')
        setTake(next)
      })
      .catch(() => {
        if (request !== takeRequest.current) return
        setTakeOpen(false)
        toast(`Could not load your picks. Tap My Top ${takeSize} to retry.`, 'error')
      })
    // No cleanup: a visibility flip mid-load must not drop the load it
    // already marked fetched. takeRequest supersedes stale responses instead.
  }, [takeOpen, unlocked, takeRevision, takeVisible, scope?.slug, takeSize])

  useEffect(() => {
    if (!take || !takeOpen || !scrollRequested.current) return
    scrollRequested.current = false
    takePanel.current?.focus({ preventScroll: true })
    takePanel.current?.scrollIntoView({ behavior, block: 'start' })
  }, [take, takeOpen, behavior])

  function keepVoting() {
    setTakeOpen(false)
    takeToggle.current?.focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior })
  }

  function toggleTake() {
    const panel = takePanel.current
    if (takeOpen && panel) {
      // An open panel the player scrolled away from: bring it back (its
      // observer then reloads it if picks moved on) rather than closing it.
      if (panel.getBoundingClientRect().top >= window.innerHeight - 96) {
        panel.focus({ preventScroll: true })
        panel.scrollIntoView({ behavior, block: 'start' })
      } else keepVoting()
      return
    }
    scrollRequested.current = true
    setTakeOpen(true)
  }

  useEffect(() => {
    setPin(skin?.toString())
  }, [skin])

  useEffect(() => {
    try {
      setSoundEnabled(localStorage.getItem('sb_battle_muted') !== '1')
    } catch {
      setSoundEnabled(true)
    }
  }, [])

  // Read after mount so the server and first client render agree.
  useEffect(() => {
    try {
      const stored = Number(localStorage.getItem(BEST_REIGN_KEY))
      if (Number.isFinite(stored) && stored > 0) {
        bestRef.current = Math.floor(stored)
        setBestReign(bestRef.current)
      }
    } catch {
      // A best reign is a nicety; restricted storage just starts at zero.
    }
  }, [])

  function storeBestReign(value: number) {
    bestRef.current = value
    setBestReign(value)
    try {
      if (value > 0) localStorage.setItem(BEST_REIGN_KEY, String(value))
      else localStorage.removeItem(BEST_REIGN_KEY)
    } catch {
      // Still shown for this visit.
    }
  }

  // Raised here rather than in an effect: after an Undo the arena reports
  // the restored count in the same flush, and an effect would still see the
  // pre-undo count and re-raise the record it just rolled back.
  function handleReignChange({ count }: { count: number }) {
    setReignCount(count)
    if (count > bestRef.current) storeBestReign(count)
  }

  function rollBackBestReign() {
    const previous = bestBeforeVote.current
    bestBeforeVote.current = null
    if (previous !== null && bestRef.current > previous) storeBestReign(previous)
  }

  function toggleMode() {
    const next: BattleMode = kingMode ? 'shuffle' : 'champion'
    setMode(next)
    setModeAnnouncement(
      next === 'champion'
        ? 'King of the Hill on. Your pick stays on and defends.'
        : 'King of the Hill off. Random matchups.',
    )
    posthog?.capture('battle_mode_changed', {
      battle_mode: next,
      scope_champion: scope?.slug ?? null,
    })
  }

  function toggleSound() {
    const enabled = !soundEnabled
    setSoundEnabled(enabled)
    setMuted(!enabled)
    if (enabled) initAudio()
    try {
      localStorage.setItem('sb_battle_muted', enabled ? '0' : '1')
    } catch {
      // The toggle still works for the current visit.
    }
  }

  useEffect(() => {
    posthog?.capture('battle_started', {
      champion: scope?.slug ?? null,
      ranking_state: scope?.state ?? null,
      pinned_skin: skin?.toString() ?? null,
      battle_mode: 'shuffle',
    })
  }, [posthog])

  useEffect(() => {
    return () => {
      takeRequest.current++
    }
  }, [])

  function challenge(skinId: string) {
    setPin(skinId)
    setPoolRequestKey((k) => k + 1)
  }

  // The vote and undo replies carry the pool's Top 3; no second request.
  function applyStandings(next: RankingRow[] | undefined) {
    if (!next) return
    const moved = podiumChanged(standingsRef.current, next)
    standingsRef.current = next
    setStandings(next)
    if (moved && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      stripRef.current?.animate(
        [
          { filter: 'brightness(1)' },
          { filter: 'brightness(1.6)' },
          { filter: 'brightness(1)' },
        ],
        { duration: 500, easing: 'ease-out' },
      )
    }
  }

  const handleVote: NonNullable<DiagonalDuelArenaProps['onVoteComplete']> = ({
    result,
    winner,
    loser,
    streak,
    reign,
    mode: votedMode,
  }) => {
    bestBeforeVote.current = bestRef.current
    setTakeRevision((r) => r + 1)
    setStreak(streak)
    if ((result.stats.scopeBattles ?? result.stats.total) === 10) {
      toast(`10 duels in! Your Top ${takeSize} updated`, 'info')
    }
    applyStandings(result.topThree)
    sessionPicks.current++
    posthog?.capture('battle_vote_submitted', {
      winner_skin_id: winner.skinId,
      loser_skin_id: loser.skinId,
      winner_skin_name: winner.name,
      loser_skin_name: loser.name,
      elo_delta: result.feedback.delta,
      winner_rank: result.feedback.rank,
      agreement_pct: result.feedback.agreementPct,
      session_picks: sessionPicks.current,
      player_tier: result.stats.tier,
      battle_mode: votedMode,
      reign: votedMode === 'champion' ? reign : null,
      scope_champion: scope?.slug ?? null,
      ranking_state: result.scope?.state ?? null,
      scope_rank: result.feedback.scope?.rank ?? null,
    })
    if (countBattleAndMaybeOffer()) {
      toast('50 battles in! Enjoying it? Toss the dev a honeyfruit', 'info', {
        href: SUPPORT_URL,
        durationMs: 9000,
      })
    }
  }

  return (
    <div className={`relative isolate overflow-clip bg-(--ab-base) pt-[var(--ab-nav-height)] font-sans text-white ${unlocked ? '' : '[--take-dock:calc(var(--ab-hud-height)+1.75rem)] [&_.ab-cinema]:[--ab-hud-height:var(--take-dock)]'}`}>
      <div className="pointer-events-none absolute inset-x-0 top-[var(--ab-nav-height)] -z-10 h-[calc(100dvh-var(--ab-nav-height)-var(--ab-bottom-height)-var(--ab-hud-height)/2)]">
        <DuelAura pair={activePair} />
      </div>
      <h1 className="sr-only">
        {scope ? `${scope.championName} Skin Duel` : 'Head-to-Head Skin Duel'}
      </h1>
      <DiagonalDuelArena
        ref={arenaRef}
        variant="cinema"
        onPairChange={setActivePair}
        initialPair={qb.pair}
        initialNext={qb.next}
        initialStats={qb.stats}
        initialScope={scope}
        initialGuestToken={qb.guestToken}
        poolChampion={scope?.slug}
        pinnedSkinId={pin}
        poolRequestKey={poolRequestKey}
        soundEnabled={soundEnabled}
        mode={mode}
        onReignChange={handleReignChange}
        onBusyChange={setArenaBusy}
        onStatsChange={(updated) => setStats(updated)}
        onCanUndoChange={setCanUndo}
        onVoteComplete={handleVote}
        onUndoComplete={(result) => {
          setTakeRevision((r) => r + 1)
          setStreak((n) => Math.max(0, n - 1))
          rollBackBestReign()
          applyStandings(result.topThree)
        }}
      />
      <div className="mx-auto grid h-[var(--ab-hud-height)] w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1480px] grid-cols-[auto_1fr] grid-rows-[46px_44px] items-center gap-x-2 py-1 text-xs font-semibold tabular-nums min-[761px]:flex min-[761px]:justify-center min-[761px]:gap-2 min-[761px]:whitespace-nowrap min-[861px]:gap-3 min-[981px]:gap-[clamp(12px,1vw,20px)] min-[1161px]:text-sm min-[1600px]:text-base">
        <div
          ref={stripRef}
          role="group"
          aria-label={`${scope?.championName ?? 'Global'} top ${takeSize}`}
          className="@container col-start-1 row-start-1 grid w-[clamp(166px,52vw,238px)] min-w-0 grid-cols-3 items-center gap-2 min-[761px]:w-[198px] min-[981px]:w-[252px] min-[981px]:gap-4 min-[1161px]:w-auto min-[1161px]:min-w-[240px] min-[1161px]:max-w-[540px] min-[1161px]:flex-1"
        >
          {standings.map((row) => (
            <Challenger
              key={row.rank}
              row={row}
              onPin={scope ? challenge : undefined}
            />
          ))}
        </div>
        {scope ? (
          <Link
            to="/champions/$id"
            params={{ id: scope.slug.toLowerCase() }}
            className={rankControl}
          >
            <FontAwesomeIcon icon={faCrown} className="shrink-0 text-(--ab-gold)" />
            <span>
              <span className="max-[1440px]:sr-only">{scope.championName} </span>
              Rankings
            </span>
          </Link>
        ) : (
          <Link to="/rankings/$slice" params={{ slice: 'all' }} className={rankControl}>
            <FontAwesomeIcon icon={faCrown} className="text-(--ab-gold)" /> Rankings
          </Link>
        )}
        <div className="col-span-2 row-start-2 flex items-center justify-between border-t border-(--ab-line) min-[761px]:contents">
          {kingMode ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-(--ab-gold) min-[761px]:order-first min-[981px]:gap-2">
              <FontAwesomeIcon
                icon={faCrown}
                className="ab-flame"
                data-heat={reignCount >= 10 ? 10 : reignCount >= 5 ? 5 : reignCount >= 3 ? 3 : 0}
              />
              <b className="min-w-[3ch] text-center tabular-nums">{reignCount}</b>
              <span className={unlocked ? 'max-[981px]:sr-only' : ''}>reign</span>
              {bestReign > 0 && (
                <span className="text-(--ab-dim) max-[1161px]:sr-only">· best {bestReign}</span>
              )}
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 text-(--ab-gold) min-[761px]:order-first min-[981px]:gap-2">
              <FontAwesomeIcon
                icon={faFire}
                className="ab-flame"
                data-heat={streak >= 10 ? 10 : streak >= 5 ? 5 : streak >= 3 ? 3 : 0}
              />
              <b className="min-w-[3ch] text-center tabular-nums">{streak}</b>
              <span className={unlocked ? 'max-[981px]:sr-only' : ''}>streak</span>
            </span>
          )}
          <button
            type="button"
            className={`${control} aria-pressed:border-(--ab-gold)/60 aria-pressed:bg-(--ab-gold)/18 aria-pressed:text-[#f0d27a] disabled:cursor-wait`}
            aria-pressed={kingMode}
            // A flip mid-vote would race the reign; wait for the arena to settle.
            disabled={arenaBusy}
            aria-label="King of the Hill"
            title="King of the Hill: your pick stays on and defends"
            onClick={toggleMode}
          >
            {/* Chess king, not a crown: Rankings, My Top 3 and the reign
                counter already use crowns. Full name only on a roomy locked
                HUD; KOTH everywhere else (title + aria-label carry the name). */}
            <FontAwesomeIcon icon={faChessKing} className="h-3.5! shrink-0 text-(--ab-gold)" />
            <span aria-hidden className={unlocked ? 'hidden' : 'hidden min-[1440px]:inline'}>
              King of the Hill
            </span>
            <span aria-hidden className={unlocked ? '' : 'min-[1440px]:hidden'}>
              KOTH
            </span>
          </button>
          <span className="sr-only" role="status">
            {modeAnnouncement}
          </span>
          {unlocked && (
            <button
              ref={takeToggle}
              type="button"
              aria-expanded={takeOpen}
              aria-controls="personal-take"
              onClick={toggleTake}
              className={`${control} aria-expanded:border-(--ab-gold)/45 aria-expanded:bg-(--ab-gold)/15 aria-expanded:text-[#f0d27a]`}
            >
              <FontAwesomeIcon icon={faCrown} className="h-3.5! shrink-0" /> My Top {takeSize}
            </button>
          )}
          <button
            type="button"
            className={control}
            onClick={() => arenaRef.current?.shuffle()}
          >
            <FontAwesomeIcon icon={faShuffle} className="text-(--ab-gold)" />
            <span className={unlocked ? 'max-[1161px]:sr-only' : ''}>Shuffle</span>
          </button>
          <button
            type="button"
            className={control}
            disabled={!canUndo}
            onClick={() => void arenaRef.current?.undo()}
          >
            <FontAwesomeIcon icon={faRotateLeft} className="text-(--ab-gold)" />
            <span className={unlocked ? 'max-[460px]:sr-only' : ''}>Undo</span>
          </button>
          <button
            type="button"
            className={`${control} min-[981px]:w-[9em]`}
            aria-pressed={soundEnabled}
            onClick={toggleSound}
          >
            <FontAwesomeIcon
              icon={soundEnabled ? faVolumeHigh : faVolumeXmark}
              className="w-[1.5em] shrink-0 text-(--ab-gold)"
            />
            <span className="max-[981px]:sr-only">
              {soundEnabled === undefined ? 'Sound' : soundEnabled ? 'Sound on' : 'Sound off'}
            </span>
          </button>
          <kbd className={`hidden min-h-11 items-center rounded-full border border-white/12 bg-[#0a1220] px-3 font-sans text-xs text-(--ab-dim) transition-colors hover:border-(--ab-gold)/45 ${unlocked ? '2xl:inline-flex' : 'xl:inline-flex'}`}>
            Keys 1 / 2
          </kbd>
        </div>
      </div>

      {!unlocked && (
        <div className="flex min-h-7 items-center justify-center gap-3 px-3 text-center text-xs leading-tight font-semibold text-(--ab-dim)" aria-live="polite">
          <span className="ab-taste-meter w-14 shrink-0" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => <i key={i} data-filled={i < scopePicks} />)}
          </span>
          <span>
            <b className="text-(--ab-gold) tabular-nums">{scopePicks} / 5</b> picks to reveal your {scope?.championName} Top {takeSize} vs Community
          </span>
        </div>
      )}
      <div id="personal-take" ref={takeSection}>
        <AnimatePresence initial={false}>
          {unlocked && takeOpen && take && (
            <motion.div
              ref={takePanel}
              tabIndex={-1}
              className="mx-auto max-w-5xl scroll-mt-[calc(var(--ab-nav-height)+12px)] overflow-hidden px-4 outline-none"
              initial={{ opacity: 0, y: reduceMotion ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
            >
              <PersonalTakeCard state={take} onKeepVoting={keepVoting} />
            </motion.div>
          )}
        </AnimatePresence>
        {unlocked && takeOpen && !take && (
          <p role="status" className="py-4 text-center text-sm text-(--ab-dim)">Loading your Top {takeSize}…</p>
        )}
      </div>

      <div className="mx-auto max-w-[1480px] px-4 py-12 md:px-8 [&>section]:mt-0">
        <TodayStrip hub={hub} current="head-to-head" />
        {stats.tier === 'guest' && (
          <p className="mt-6 text-center text-sm text-(--ab-dim)">
            Your guest picks are saved.{' '}
            <button
              type="button"
              onClick={login}
              className="min-h-11 min-w-11 cursor-pointer font-bold text-(--ab-gold) hover:underline"
            >
              Sign in
            </button>{' '}
            to give them full weight in the community rankings.
          </p>
        )}
      </div>
    </div>
  )
}
