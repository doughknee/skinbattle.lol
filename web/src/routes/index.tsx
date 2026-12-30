import { createFileRoute, Link } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowRight,
  faClock,
  faCrown,
  faPause,
  faPlay,
} from '@fortawesome/free-solid-svg-icons'
import DiagonalDuelArena, { DuelAura } from '~/components/games/DiagonalDuelArena'
import { HomeSkeleton } from '~/components/Skeletons'
import { guestRestoreToken } from '~/lib/games/client'
import { msToNextReset } from '~/lib/games/dailyTz'
import {
  fetchHomeArena,
  type HomeArenaState,
  type HomeShowdown,
} from '~/lib/games/homeArenaFn'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { fetchDailyHub, fetchQuickBattle } from '~/lib/games/serverFns'
import type { DailyHubState, RecentCommunityPick } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { btnGoldChamferSm } from '~/lib/ui'

export const Route = createFileRoute('/')({
  loader: async () => {
    const restoreToken = guestRestoreToken()
    const [home, qb, hub] = await Promise.all([
      fetchHomeArena().catch(() => null),
      fetchQuickBattle({ data: { restoreToken } }).catch(() => null),
      fetchDailyHub({ data: { restoreToken } }).catch(() => null),
    ])
    return { home, qb, hub }
  },
  head: () => ({
    meta: [
      {
        name: 'description',
        content:
          'Every League of Legends skin, ranked by community battles - head-to-head picks and Tier Drop boards. Pick a winner and settle the debate.',
      },
      ...ogMeta({
        title: 'SKINBATTLE.LOL · League of Legends Skin Rankings',
        description:
          'Every League of Legends skin, ranked by community battles - head-to-head picks and Tier Drop boards. Pick a winner and settle the debate.',
        card: 'games',
        path: '/',
      }),
    ],
    links: [canonicalLink('/')],
  }),
  pendingComponent: HomeSkeleton,
  component: HomePage,
})

const heading =
  'font-serif text-2xl xl:text-4xl font-extrabold leading-tight tracking-tight text-white'
const sectionHead = 'mb-4 flex min-h-[36px] items-center'
const zoom = 'ab-card-art object-cover object-[center_38%]'

function Swords() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-[1.25em] shrink-0 text-(--ab-gold)"
    >
      <path d="M3 3l4 1 12 12-3 3L4 7zM14 21l7-7m-3 4 4 4M14 7l3-3 4-1-1 4-3 3M4 15l5 5m-7 2 6-6" />
    </svg>
  )
}

function HomePage() {
  const { home, qb, hub } = Route.useLoaderData()
  const arena = useRef<HTMLElement>(null)
  const [activePair, setActivePair] = useState(qb?.pair)
  const [selectedPool, setSelectedPool] = useState<string | null>(null)
  const [pinnedSkinId, setPinnedSkinId] = useState<string | null>(null)
  const confirmedPool = useRef(qb?.scope?.slug ?? null)
  const [poolRequestKey, setPoolRequestKey] = useState(0)
  const [picks, setPicks] = useState(qb?.stats.total ?? 0)
  const [battles, setBattles] = useState(home?.community.battles)
  const showdowns = home?.showdowns ?? []
  const upsets = showdowns.filter((s) => s.isUpset)

  function restorePool() {
    const previous = showdowns.find((s) => s.championSlug === confirmedPool.current)
    setSelectedPool(confirmedPool.current)
    setPinnedSkinId(previous?.skinId ?? null)
  }

  function challenge(s: HomeShowdown | null, scroll = false) {
    setSelectedPool(s?.championSlug ?? null)
    setPinnedSkinId(s?.skinId ?? null)
    setPoolRequestKey((k) => k + 1)
    if (scroll) {
      arena.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      })
    }
  }

  return (
    <div className="overflow-clip bg-(--ab-base) font-sans font-semibold tabular-nums">
      <div className="mx-auto w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1480px] pt-[calc(var(--ab-nav-height)+clamp(18px,3svh,36px))] pb-16">
        <div className="grid grid-cols-1 gap-[26px] min-[761px]:grid-cols-[64fr_36fr] min-[761px]:gap-[clamp(18px,2.2vw,40px)]">
          <section
            ref={arena}
            className="relative isolate min-w-0 scroll-mt-[calc(var(--ab-nav-height)+18px)]"
          >
            {activePair && <DuelAura pair={activePair} />}
            <div className={`${sectionHead} gap-3.5`}>
              <h1 className={heading}>Skin Duel</h1>
              {qb && (
                <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.13em] text-[#8efaf0]">
                  <span className="ab-live-dot" aria-hidden />
                  Live
                </span>
              )}
            </div>
            <div className="ab-hub-frame">
              {qb ? (
                <>
                  <DiagonalDuelArena
                    variant="embedded"
                    initialPair={qb.pair}
                    initialNext={qb.next}
                    initialStats={qb.stats}
                    initialScope={qb.scope}
                    initialGuestToken={qb.guestToken}
                    poolChampion={selectedPool}
                    pinnedSkinId={pinnedSkinId}
                    poolRequestKey={poolRequestKey}
                    onPairChange={setActivePair}
                    onStatsChange={(stats, scope) => {
                      setPicks(stats.total)
                      setBattles(stats.community)
                      confirmedPool.current = scope?.slug ?? null
                    }}
                    onPoolError={restorePool}
                  />
                  <ShowdownDock
                    showdowns={showdowns}
                    selected={selectedPool}
                    challenge={challenge}
                  />
                </>
              ) : (
                <div className="ab-cut row-span-2 grid place-content-center justify-items-center gap-4 bg-[#080f1c]">
                  <p>Couldn’t load this matchup.</p>
                  <Link to="/battle" className={btnGoldChamferSm}>
                    Open Battle
                  </Link>
                </div>
              )}
            </div>
          </section>
          <DailyArcade art={home?.arcadeArt} hub={hub} />
        </div>
        {qb && <TasteStrip picks={picks} />}
        {home && <CommunityPicks initial={home.recentPicks} />}
        {qb && upsets.length > 0 && (
          <section className="mt-6 min-[761px]:mt-9">
            <h2 className={`${heading} mb-5`}>Biggest Upsets Right Now</h2>
            <div className="grid grid-cols-1 gap-4 min-[761px]:grid-cols-3">
              {upsets.map((s) => (
                <div key={s.skinId} className="ab-upset-frame min-w-0">
                  <button
                    type="button"
                    aria-label={`Challenge ${s.skinName}, ${s.cost} RP, ranked #${s.rank} for ${s.championName}`}
                    onClick={() => challenge(s, true)}
                    className="ab-cut ab-art-card relative isolate flex size-full min-h-[128px] cursor-pointer items-end justify-between gap-2 overflow-hidden bg-[#080f1c] p-4 text-left focus-visible:shadow-[inset_0_0_0_3px_white] min-[761px]:min-h-[168px] min-[981px]:p-6"
                  >
                    <img
                      src={skinThumb(s.splashUrl, 640)}
                      data-raw={s.splashUrl}
                      onError={fallbackToRaw}
                      alt=""
                      loading="lazy"
                      className={`${zoom} absolute inset-0 -z-20 size-full`}
                    />
                    <span className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,#040712fa,#040712a8_46%,transparent_95%)]" />
                    <span className="min-w-0">
                      <strong className="text-shadow-hero block text-lg leading-tight text-white">
                        {s.skinName}
                      </strong>
                      <span className="ab-cut-sm mt-3 inline-flex items-stretch text-sm font-extrabold">
                        {s.cost !== null && (
                          <span className="bg-[#070e19] px-3 py-1.5 whitespace-nowrap text-(--ab-gold) inset-ring inset-ring-(--ab-line)">
                            {s.cost.toLocaleString('en-US')} RP
                          </span>
                        )}
                        <span className="bg-(--ab-gold) px-3 py-1.5 whitespace-nowrap text-(--ab-base)">
                          Rank #{s.rank}
                        </span>
                      </span>
                    </span>
                    <span className="mb-1 text-xl min-[761px]:max-[981px]:hidden">
                      <Swords />
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
        {home?.spotlight && <Spotlight skin={home.spotlight} />}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t border-(--ab-line) pt-4 text-sm text-(--ab-dim) min-[761px]:justify-between">
          {home && (
            <p className="text-center leading-relaxed">
              <b className="text-white">
                {home.community.champions.toLocaleString('en-US')}
              </b>{' '}
              champions ·{' '}
              <b className="text-white">
                {home.community.catalog.toLocaleString('en-US')}
              </b>{' '}
              skins ·{' '}
              <b className="text-white">
                {(battles ?? home.community.battles).toLocaleString('en-US')}
              </b>{' '}
              battles cast
            </p>
          )}
          <div className="flex items-center gap-6 text-(--ab-gold)">
            <Link
              to="/rankings/$slice"
              params={{ slice: 'all' }}
              className="inline-flex min-h-11 items-center hover:underline"
            >
              Rankings
            </Link>
            <Link
              to="/champions"
              className="inline-flex min-h-11 items-center hover:underline"
            >
              Champions
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

function rankLabel(s: HomeShowdown) {
  return s.rank === null ? 'Unrated' : `#${s.rank}${s.isUpset ? '?!' : ''}`
}

function ShowdownDock({
  showdowns,
  selected,
  challenge,
}: {
  showdowns: HomeShowdown[]
  selected: string | null
  challenge: (skin: HomeShowdown | null) => void
}) {
  return (
    <div
      role="group"
      aria-label="Showdown pool"
      className="ab-cut-bottom grid grid-cols-4 border-t border-(--ab-line) bg-[#080f1c]"
    >
      {[null, ...showdowns].map((s) => (
        <button
          key={s?.championId ?? 'all'}
          type="button"
          aria-pressed={selected === (s?.championSlug ?? null)}
          aria-label={s?.rank ? `${s.championName}, ranked #${s.rank}` : undefined}
          onClick={() => challenge(s)}
          className="flex min-h-14 min-w-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap text-xs text-[#e3e7f1] transition-colors first:flex-col hover:bg-linear-to-b hover:from-transparent hover:to-[#d4af3723] hover:text-(--ab-gold) hover:shadow-[inset_0_-3px_var(--ab-gold)] aria-pressed:bg-linear-to-b aria-pressed:from-transparent aria-pressed:to-[#d4af3723] aria-pressed:text-(--ab-gold) aria-pressed:shadow-[inset_0_-3px_var(--ab-gold)] min-[761px]:min-h-[58px] min-[761px]:first:flex-row min-[981px]:min-h-[68px] min-[981px]:gap-2 lg:text-sm"
        >
          {s ? (
            <>
              <img
                alt=""
                src={skinThumb(s.splashUrl, 96)}
                data-raw={s.splashUrl}
                onError={fallbackToRaw}
                className="ab-cut-sm hidden size-[34px] object-cover min-[1161px]:block"
              />
              <span>
                {s.championName}{' '}
                <b className="block leading-tight text-(--ab-gold) min-[761px]:inline">
                  {rankLabel(s)}
                </b>
              </span>
            </>
          ) : (
            <>
              <Swords />
              All Skins
            </>
          )}
        </button>
      ))}
    </div>
  )
}

const arcade = [
  {
    key: 'splashdle',
    id: 'splashdle',
    name: 'Splashdle',
    blurb: 'Name the splash',
    to: '/battle/splashdle',
  },
  {
    key: 'tierDrop',
    id: null,
    name: 'Tier Drop',
    blurb: "Rank a champion's skins",
    to: '/battle/tier-drop',
  },
  {
    key: 'chromaVision',
    id: 'chroma-vision',
    name: 'Chroma Vision',
    blurb: 'Match the colors',
    to: '/battle/chroma-vision',
  },
  {
    key: 'pricePoint',
    id: 'price-check',
    name: 'Price Point',
    blurb: 'Guess the RP cost',
    to: '/battle/price-point',
  },
] as const

function ResetClock() {
  const [time, setTime] = useState('--:--:--')
  useEffect(() => {
    function tick() {
      const seconds = Math.ceil(msToNextReset(Date.now()) / 1000)
      setTime(
        [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':'),
      )
    }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [])
  return (
    <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-(--ab-dim) min-[761px]:max-[1161px]:flex-col min-[761px]:max-[1161px]:items-end min-[761px]:max-[1161px]:gap-0">
      <FontAwesomeIcon icon={faClock} className="hidden min-[1161px]:inline" />
      Resets in{' '}
      <time className="inline-block w-[4.8em] text-right text-[#6eeadd] tabular-nums">
        {time}
      </time>
    </span>
  )
}

function DailyArcade({
  art,
  hub,
}: {
  art?: HomeArenaState['arcadeArt']
  hub: DailyHubState | null
}) {
  return (
    <section className="min-w-0">
      <div className={`${sectionHead} justify-between gap-1 lg:gap-2`}>
        <h2 className={`${heading} min-[761px]:max-[981px]:text-lg min-[761px]:max-[981px]:tracking-[-0.04em]`}>Daily Arcade</h2>
        <ResetClock />
      </div>
      <div className="grid grid-cols-1 grid-rows-[repeat(4,92px)] gap-2 min-[761px]:h-[var(--ab-frame-height)] min-[761px]:grid-rows-4 min-[761px]:gap-3">
        {arcade.map((game) => {
          const status = hub?.games.find((g) => g.id === game.id)?.status
          const url = art?.[game.key]
          return (
            <Link
              key={game.key}
              to={game.to}
              className="ab-cut ab-art-card group relative isolate flex min-w-0 items-center justify-between gap-2 overflow-hidden bg-[linear-gradient(110deg,#223046,#091423_80%)] pr-[5%] pl-[44%] text-left shadow-[inset_0_0_0_1px_rgba(197,211,225,0.15)] focus-visible:shadow-[inset_0_0_0_3px_white] min-[761px]:pl-[36%] min-[981px]:pl-[38%] min-[1161px]:pl-[43%]"
            >
              {url && (
                <img
                  src={skinThumb(url, 640)}
                  srcSet={`${skinThumb(url, 360)} 360w, ${skinThumb(url, 640)} 640w`}
                  sizes="(max-width: 760px) 49vw, (max-width: 1160px) 15vw, 18vw"
                  decoding="async"
                  data-raw={url}
                  onErrorCapture={(event) => event.currentTarget.removeAttribute('srcset')}
                  onError={fallbackToRaw}
                  alt=""
                  className={`${zoom} absolute inset-y-0 left-0 -z-10 h-full w-[53%] [mask-image:linear-gradient(90deg,black_55%,transparent)] min-[761px]:max-[1161px]:w-[45%]`}
                />
              )}
              <span className="min-w-0 text-shadow-hero">
                <b className="block text-base lg:text-lg leading-tight font-extrabold">
                  {game.name}
                </b>
                <span className="mt-1 block text-xs text-[#d3d9e4] lg:text-sm">
                  {game.blurb}
                </span>
              </span>
              <FontAwesomeIcon
                icon={faArrowRight}
                className="shrink-0 text-(--ab-live) motion-safe:transition-transform motion-safe:group-hover:translate-x-1 min-[761px]:max-[981px]:hidden"
              />
              {(status === 'won' || status === 'lost') && (
                <span className="absolute bottom-2 left-2 rounded-full bg-[#050a12eb] px-2 py-1 text-xs font-bold text-[#8efaf0]">
                  {status === 'won' ? 'Solved' : 'Played'}
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function TasteStrip({ picks }: { picks: number }) {
  return (
    <Link
      to="/profile"
      className="group mx-auto mt-5 flex min-h-11 w-fit max-w-full flex-col items-center justify-center gap-3 px-4 py-2 text-sm text-[#fff3cd] hover:text-white min-[761px]:flex-row min-[761px]:gap-5"
    >
      <span aria-live="polite" className="text-center">
        {picks < 5
          ? `${picks} / 5 picks to reveal your mirror`
          : 'Your personal tier list is ready'}
      </span>
      <span className="ab-taste-meter w-[min(260px,70vw)]" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} data-filled={i < picks} />
        ))}
      </span>
      <span className="flex items-center gap-2 font-bold text-(--ab-gold)">
        {picks === 0 ? 'Preview' : 'View'} your Mirror
        <FontAwesomeIcon
          icon={faArrowRight}
          className="motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
        />
      </span>
    </Link>
  )
}

// The initial feed comes with the SSR arena. Refresh only the public picks,
// without asking the server to rebuild the rankings or deal another pair.
const fetchRecentPicks = createServerFn({ method: 'GET' }).handler(async () => {
  const { recentCommunityPicks } = await import('~/lib/games/server/home')
  return recentCommunityPicks()
})

function CommunityPicks({ initial }: { initial: RecentCommunityPick[] }) {
  const [picks, setPicks] = useState(initial)
  const [paused, setPaused] = useState(false)
  const strip = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (paused) return
    let cancelled = false
    let refreshing = false
    const reading = () =>
      document.hidden || strip.current?.matches(':hover, :focus-within')
    const timer = window.setInterval(async () => {
      if (refreshing || reading()) return
      refreshing = true
      try {
        const latest = await fetchRecentPicks()
        if (!cancelled && !reading()) setPicks(latest)
      } catch {
        // A transient failure leaves the last confirmed matchups in place.
      } finally {
        refreshing = false
      }
    }, 30_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [paused])

  if (!picks.length) return null
  const moving = picks.length >= 4
  return (
    <section
      aria-label="Recent Community Picks"
      className="mt-5 flex min-w-0 flex-wrap items-center gap-x-3 border-y border-(--ab-line) py-1 text-xs"
    >
      <h2 className="flex min-h-11 items-center gap-2 font-bold text-[#f4f6fb]">
        <span aria-hidden className="ab-live-dot" />
        Recent Community Picks
      </h2>
      {moving && (
        <button
          type="button"
          className="ml-auto grid size-11 cursor-pointer place-items-center text-(--ab-dim) hover:text-(--ab-gold) motion-reduce:hidden md:order-last"
          aria-label={paused ? 'Resume community picks' : 'Pause community picks'}
          onClick={() => setPaused(!paused)}
        >
          <FontAwesomeIcon icon={paused ? faPlay : faPause} />
        </button>
      )}
      <div
        ref={strip}
        className="ab-ticker min-w-0 basis-full md:flex-1"
        data-moving={moving && !paused}
      >
        <div
          className="ab-ticker-track flex w-max"
          style={{ animationDuration: `${picks.length * 8}s` }}
        >
          {/* A second pass makes the loop seamless. Only the first is tabbable. */}
          {[false, true].map((copy) => (
            <div key={String(copy)} aria-hidden={copy || undefined} className="flex">
              {picks.map((pick, i) => (
                <Link
                  key={`${pick.createdAt}-${i}`}
                  to="/battle"
                  search={{ champion: pick.championSlug }}
                  tabIndex={copy ? -1 : undefined}
                  aria-label={`${pick.winnerName} beat ${pick.loserName}. Battle ${pick.championName} skins`}
                  title={`Battle ${pick.championName} skins`}
                  className="mr-2 inline-flex min-h-11 items-center whitespace-nowrap rounded-full pr-3 pl-2 text-[#f4f6fb] inset-ring inset-ring-white/10 transition-colors hover:bg-[#d4af37]/10 hover:inset-ring-(--ab-gold) focus-visible:-outline-offset-4!"
                >
                  <img
                    alt=""
                    width={22}
                    height={22}
                    src={skinThumb(pick.winnerSplashUrl, 64, 75)}
                    loading="lazy"
                    decoding="async"
                    data-raw={pick.winnerSplashUrl}
                    onError={fallbackToRaw}
                    className="mr-2 size-[22px] rounded-md object-cover ring-1 ring-(--ab-line)"
                  />
                  <span className="font-bold text-(--ab-gold)">{pick.winnerName}</span>
                  <span className="mx-1.5 text-(--ab-dim)"> beat </span>
                  {pick.loserName}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function Spotlight({ skin }: { skin: NonNullable<HomeArenaState['spotlight']> }) {
  return (
    <div className="relative isolate mt-6">
      <img
        alt=""
        loading="lazy"
        src={skinThumb(skin.splashUrl, 96, 65)}
        decoding="async"
        data-raw={skin.splashUrl}
        onError={fallbackToRaw}
        className="ab-aura absolute inset-0 -z-10 size-full object-cover"
      />
      <Link
        to="/battle"
        search={{ champion: skin.championSlug, skin: Number(skin.skinId) }}
        className="ab-cut ab-art-card group relative isolate flex min-h-[210px] flex-col items-start justify-center gap-1.5 overflow-hidden bg-[#080f1c] p-5 text-shadow-hero focus-visible:shadow-[inset_0_0_0_3px_white] min-[761px]:min-h-[230px] min-[761px]:px-[5%] min-[761px]:py-[3%]"
      >
        <img
          alt=""
          loading="lazy"
          src={skinThumb(skin.splashUrl, 640)}
          data-raw={skin.splashUrl}
          onError={fallbackToRaw}
          className={`${zoom} absolute inset-y-0 right-0 -z-20 h-full w-4/5`}
        />
        <span className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#040712fa,#040712b0_40%,transparent_85%)]" />
        <span className="flex items-center gap-2 text-sm text-(--ab-gold)">
          <FontAwesomeIcon icon={faCrown} />{' '}
          {skin.rating === null ? 'Skin Spotlight' : 'Top-Rated Spotlight'}
        </span>
        <strong className="font-serif text-2xl lg:text-4xl leading-tight font-extrabold">
          {skin.name}
        </strong>
        {skin.rating !== null && <b>{skin.rating.toLocaleString('en-US')} Elo</b>}
        <span
          className={`${btnGoldChamferSm} mt-2.5 text-shadow-none group-hover:bg-[#ffe79e]`}
        >
          Challenge <FontAwesomeIcon icon={faArrowRight} />
        </span>
      </Link>
    </div>
  )
}
