import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCrown,
  faFire,
  faRotateLeft,
  faShuffle,
  faVolumeHigh,
  faVolumeXmark,
} from '@fortawesome/free-solid-svg-icons'
import { usePostHog } from '~/lib/posthog'
import ErrorState from '~/components/ErrorState'
import { toast } from '~/components/Toaster'
import DiagonalDuelArena, {
  DuelAura,
  type DiagonalDuelArenaProps,
  type DiagonalDuelHandle,
} from '~/components/games/DiagonalDuelArena'
import TodayStrip from '~/components/games/TodayStrip'
import PersonalTakeCard from '~/components/games/PersonalTakeCard'
import { initAudio, setMuted } from '~/lib/games/battleSound'
import { guestRestoreToken } from '~/lib/games/client'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { robotsMeta } from '~/lib/games/seo'
import { fetchDailyHub, fetchQuickBattle, fetchRankings } from '~/lib/games/serverFns'
import { fetchPersonalTake, type PersonalTakeState } from '~/lib/games/takeCardFn'
import type { RankingRow } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { countBattleAndMaybeOffer, SUPPORT_URL } from '~/lib/support'
import { useAuth } from '~/lib/useAuth'

function fetchTopThree(champion?: string) {
  const slice = champion ? `champion-${champion}` : 'all'
  return fetchRankings({ data: { slice, limit: 3, includeH2h: false } }).catch(() => null)
}

interface BattleSearch {
  refit?: string
  champion?: string
  // A number, not a string: the router JSON-encodes search values, and a
  // numeric string would travel as ?skin=%22103001%22. Skin ids are small
  // integers, so the number form is exact and reads as ?skin=103001.
  skin?: number
}

export const Route = createFileRoute('/battle/')({
  // ?refit=<secret> is the manual Bradley-Terry refit trigger (cron/curl
  // hits this URL; the loader passes it through to the server).
  // ?champion=<id> scopes the session to one wardrobe - the "help settle"
  // loop every ranking surface links into - and ?skin=<id> pins that skin
  // into the first pair (the dossier's "Help rank <skin>"). Both are shaped
  // here and resolved on the server; anything unresolvable deals from the
  // whole catalog and the page says nothing about settling. A hand-typed
  // ?skin=103001 arrives JSON-parsed as a number; a quoted one as a string,
  // so both spellings are accepted and normalised.
  validateSearch: (s: Record<string, unknown>): BattleSearch => ({
    ...(typeof s.refit === 'string' ? { refit: s.refit } : {}),
    ...(typeof s.champion === 'string' && /^[a-z0-9]{1,32}$/i.test(s.champion)
      ? { champion: s.champion.toLowerCase() }
      : {}),
    ...((typeof s.skin === 'string' || typeof s.skin === 'number') &&
    /^\d{1,12}$/.test(String(s.skin))
      ? { skin: Number(s.skin) }
      : {}),
  }),
  loaderDeps: ({ search }) => ({
    refit: search.refit,
    champion: search.champion,
    skin: search.skin === undefined ? undefined : String(search.skin),
  }),
  // The first frame includes both fighters and the standings in the dock.
  loader: async ({ deps }) => {
    const restoreToken = guestRestoreToken()
    const [qb, hub, rankings] = await Promise.all([
      fetchQuickBattle({
        data: {
          restoreToken,
          refit: deps.refit,
          champion: deps.champion,
          skin: deps.skin,
        },
      }),
      fetchDailyHub({ data: { restoreToken } }),
      fetchTopThree(deps.champion),
    ])
    // A missing or single-skin wardrobe resolves to the global battle pool.
    const board =
      deps.champion === qb.scope?.slug ? rankings : await fetchTopThree(qb.scope?.slug)
    return { qb, hub, topThree: board?.rows ?? [] }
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
      // Start the splash downloads from the <head>, before the body parses or
      // React hydrates: the visible pair at high priority, the on-deck pair at
      // low. (The CommunityDragon preconnect lives in the root document, so the
      // socket is already warming by the time these preloads fire.)
      links: [
        canonicalLink('/battle'),
        ...(loaderData
          ? [
              { pair: loaderData.qb.pair, priority: 'high' as const },
              { pair: loaderData.qb.next, priority: 'low' as const },
            ].flatMap(({ pair, priority }) =>
              [pair.a, pair.b].map((s) => ({
                rel: 'preload',
                as: 'image',
                href: s.splashUrl,
                fetchPriority: priority,
              })),
            )
          : []),
      ],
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

const control =
  'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 font-bold transition-colors hover:text-(--ab-gold) disabled:cursor-not-allowed disabled:text-(--ab-dim) disabled:opacity-70 min-[981px]:gap-2'
const rankControl = `${control} col-start-2 row-start-1 justify-self-end text-right leading-tight min-[761px]:shrink-0`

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
        className="h-8 w-[clamp(34px,10vw,54px)] shrink-0 rounded object-cover object-[center_38%] min-[761px]:w-9 min-[981px]:h-9 min-[981px]:w-11 min-[1161px]:h-10 min-[1161px]:w-[54px]"
      />
      <b className="text-(--ab-gold)">#{row.rank}</b>
      <span className="hidden min-w-0 text-left leading-tight whitespace-normal min-[1161px]:line-clamp-2">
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
  const { qb, hub, topThree } = Route.useLoaderData()
  const { skin } = Route.useSearch()
  const { scope } = qb
  const { login } = useAuth()
  const posthog = usePostHog()
  const arenaRef = useRef<DiagonalDuelHandle>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const refreshId = useRef(0)
  const sessionPicks = useRef(0)
  const [standings, setStandings] = useState(topThree)
  const [stats, setStats] = useState(qb.stats)
  const [activePair, setActivePair] = useState(qb.pair)
  const [streak, setStreak] = useState(0)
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
  const takeToggle = useRef<HTMLButtonElement>(null)
  const scrollRequested = useRef(false)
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
    if (scopePicks !== 5 || previous >= 5 || revealed.current) return
    revealed.current = true
    const key = `sb:take-revealed:${scope?.slug ?? 'all'}`
    try {
      if (sessionStorage.getItem(key)) return
      sessionStorage.setItem(key, '1')
    } catch {
      // The ref still prevents a repeat reveal after an undo.
    }
    setTakeOpen(true)
    toast(`Your Top ${takeSize} is ready! Tap My Top ${takeSize} to compare.`, 'success')
  }, [scopePicks, scope?.slug, takeSize])

  useEffect(() => {
    if (!takeOpen || !unlocked) {
      scrollRequested.current = false
      setTake(null)
      return
    }
    let current = true
    fetchPersonalTake({ data: { restoreToken: guestRestoreToken(), champion: scope?.slug } })
      .then((next) => {
        if (!current) return
        if (!next.yourTop3.length) throw new Error('Missing personal rankings')
        setTake(next)
      })
      .catch(() => {
        if (!current) return
        setTakeOpen(false)
        toast(`Could not load your picks. Tap My Top ${takeSize} to retry.`, 'error')
      })
    return () => {
      current = false
    }
  }, [takeOpen, unlocked, scopePicks, scope?.slug, takeSize])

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
      // The automatic reveal stays below the fold until the player asks for it.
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
      refreshId.current++
    }
  }, [])

  function challenge(skinId: string) {
    setPin(skinId)
    setPoolRequestKey((k) => k + 1)
  }

  async function refreshStandings() {
    const request = ++refreshId.current
    const board = await fetchTopThree(qb.scope?.slug)
    if (!board || request !== refreshId.current) return
    setStandings(board.rows)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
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
  }) => {
    setStreak(streak)
    if ((result.stats.scopeBattles ?? result.stats.total) === 10) {
      toast(`10 duels in! Your Top ${takeSize} updated`, 'info')
    }
    void refreshStandings()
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
      battle_mode: 'shuffle',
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
        onStatsChange={(updated) => setStats(updated)}
        onCanUndoChange={setCanUndo}
        onVoteComplete={handleVote}
        onUndoComplete={() => {
          setStreak((n) => Math.max(0, n - 1))
          void refreshStandings()
        }}
      />
      <div className="mx-auto grid h-[var(--ab-hud-height)] w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1480px] grid-cols-[auto_1fr] grid-rows-[46px_44px] items-center gap-x-2 py-1 text-xs font-semibold tabular-nums min-[761px]:flex min-[761px]:justify-center min-[761px]:gap-2 min-[761px]:whitespace-nowrap min-[861px]:gap-3 min-[981px]:gap-[clamp(14px,1.5vw,32px)] min-[1161px]:text-sm min-[1600px]:text-base">
        <div
          ref={stripRef}
          role="group"
          aria-label={`${scope?.championName ?? 'Global'} top ${takeSize}`}
          className="col-start-1 row-start-1 grid w-[clamp(184px,52vw,238px)] min-w-0 grid-cols-3 items-center gap-2 min-[761px]:w-[198px] min-[981px]:w-[252px] min-[981px]:gap-4 min-[1161px]:w-[min(50vw,760px)]"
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
            <span>{scope.championName} Rankings</span>
          </Link>
        ) : (
          <Link to="/rankings/$slice" params={{ slice: 'all' }} className={rankControl}>
            <FontAwesomeIcon icon={faCrown} className="text-(--ab-gold)" /> Rankings
          </Link>
        )}
        <div className="col-span-2 row-start-2 flex items-center justify-between border-t border-(--ab-line) min-[761px]:contents">
          <span className="inline-flex shrink-0 items-center gap-1 text-(--ab-gold) min-[761px]:order-first min-[981px]:gap-2">
            <FontAwesomeIcon
              icon={faFire}
              className="ab-flame"
              data-heat={streak >= 10 ? 10 : streak >= 5 ? 5 : streak >= 3 ? 3 : 0}
            />
            <b className="min-w-[3ch] text-center tabular-nums">{streak}</b>
            <span className={unlocked ? 'max-[981px]:sr-only' : ''}>streak</span>
          </span>
          {unlocked && (
            <button
              ref={takeToggle}
              type="button"
              aria-expanded={takeOpen}
              aria-controls="personal-take"
              onClick={toggleTake}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#d6b66f]/50 bg-[#d6b66f]/14 px-3 text-xs font-extrabold uppercase tracking-[0.08em] text-[#f3e6c8] transition-colors hover:border-(--ab-gold) hover:bg-(--ab-gold) hover:text-(--ab-base) aria-expanded:bg-(--ab-gold) aria-expanded:text-(--ab-base) min-[981px]:px-4"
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
            <span className={unlocked ? 'max-[981px]:sr-only' : ''}>Shuffle</span>
          </button>
          <button
            type="button"
            className={control}
            disabled={!canUndo}
            onClick={() => void arenaRef.current?.undo()}
          >
            <FontAwesomeIcon icon={faRotateLeft} className="text-(--ab-gold)" /> Undo
          </button>
          <button
            type="button"
            className={`${control} shrink-0 ${unlocked ? 'min-[981px]:w-[7.2em] min-[981px]:justify-start!' : 'w-[7.2em] justify-start!'}`}
            aria-pressed={soundEnabled}
            onClick={toggleSound}
          >
            <FontAwesomeIcon
              icon={soundEnabled ? faVolumeHigh : faVolumeXmark}
              className="w-[1.5em] shrink-0 text-(--ab-gold)"
            />
            <span className={unlocked ? 'max-[981px]:sr-only' : ''}>
              {soundEnabled === undefined ? 'Sound' : soundEnabled ? 'Sound on' : 'Sound off'}
            </span>
          </button>
          <kbd className={`hidden items-center gap-1 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 font-sans text-xs text-(--ab-dim) ${unlocked ? '2xl:inline-flex' : 'xl:inline-flex'}`}>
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
      <div id="personal-take">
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
