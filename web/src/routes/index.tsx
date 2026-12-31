import { createFileRoute, Link } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowRight,
  faCheck,
  faCrown,
  faExpand,
  faPause,
  faPlay,
} from '@fortawesome/free-solid-svg-icons'
import DiagonalDuelArena, {
  DuelAura,
  duelPreloads,
  warmSplashUrls,
} from '~/components/games/DiagonalDuelArena'
import PersonalTakeCard from '~/components/games/PersonalTakeCard'
import { HomeSkeleton } from '~/components/Skeletons'
import { toast } from '~/components/Toaster'
import { guestRestoreToken } from '~/lib/games/client'
import {
  DailyResetTime,
  DailySweepBanner,
  DailySweepPips,
  useDailySweep,
} from '~/components/games/DailySweepBanner'
import {
  fetchHomeArena,
  type HomeArenaState,
  type HomeShowdown,
} from '~/lib/games/homeArenaFn'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { fetchDailyHub, fetchQuickBattle } from '~/lib/games/serverFns'
import { fetchPersonalTake, type PersonalTakeState } from '~/lib/games/takeCardFn'
import type { DailySweepState, RecentCommunityPick } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { DAILY_ARCADE } from '~/lib/siteMap'
import { btnPrimarySm, panelCard } from '~/lib/ui'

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
  head: ({ loaderData }) => ({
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
    links: [canonicalLink('/'), ...duelPreloads(loaderData?.qb)],
  }),
  pendingComponent: HomeSkeleton,
  component: HomePage,
})

const heading =
  'font-serif text-2xl xl:text-4xl font-extrabold leading-tight tracking-tight text-white'
const sectionHead = 'mb-2.5 flex min-h-[30px] items-center'
const artCard = `${panelCard} ab-art-card relative isolate flex overflow-hidden transition-colors hover:border-(--ab-gold)/55 focus-visible:outline-offset-[-3px]!`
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
  const sweep = useDailySweep(hub?.dailySweep)
  const arena = useRef<HTMLElement>(null)
  const [activePair, setActivePair] = useState(qb?.pair)
  const [selectedPool, setSelectedPool] = useState<string | null>(null)
  const [pinnedSkinId, setPinnedSkinId] = useState<string | null>(null)
  const [confirmedPool, setConfirmedPool] = useState(qb?.scope?.slug ?? null)
  const [poolRequestKey, setPoolRequestKey] = useState(0)
  const [picks, setPicks] = useState(qb?.stats.scopeBattles ?? qb?.stats.total ?? 0)
  const [battles, setBattles] = useState(home?.community.battles)
  const showdowns = useMemo(() => home?.showdowns ?? [], [home?.showdowns])
  const warmPools = useMemo(
    () => showdowns.map((s) => ({ champion: s.championSlug, skin: s.skinId })),
    [showdowns],
  )
  const upsets = showdowns.filter((s) => s.isUpset)
  const poolLoading = selectedPool !== confirmedPool

  function restorePool() {
    const previous = showdowns.find((s) => s.championSlug === confirmedPool)
    setSelectedPool(confirmedPool)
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
      <div className="mx-auto w-[calc(100%-2*clamp(16px,4vw,68px))] max-w-[1480px] pt-[calc(var(--ab-nav-height)+clamp(12px,2svh,22px))] pb-16">
        <div className="grid grid-cols-1 gap-4 min-[761px]:gap-[clamp(18px,2vw,32px)] lg:grid-cols-[64fr_36fr]">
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
                    warmPools={warmPools}
                    onPairChange={setActivePair}
                    onStatsChange={(stats, scope) => {
                      setPicks(stats.scopeBattles ?? stats.total)
                      setBattles(stats.community)
                      setConfirmedPool(scope?.slug ?? null)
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
                <div className="rounded-lg row-span-2 grid place-content-center justify-items-center gap-4 bg-[#080f1c]">
                  <p>Couldn’t load this matchup.</p>
                  <Link to="/battle" className={btnPrimarySm}>
                    Open Battle
                  </Link>
                </div>
              )}
            </div>
          </section>
          {qb && (
            // Keep the confirmed pool's strip in place while a new pool loads,
            // so swapping pools fades instead of resizing the rows below it.
            <div className="relative col-span-full -mt-1 min-h-11 min-w-0 lg:order-3">
              <div
                inert={poolLoading}
                aria-hidden={poolLoading || undefined}
                className={`motion-safe:transition-opacity motion-safe:duration-150 ${poolLoading ? 'opacity-0' : ''}`}
              >
                <TasteStrip key={confirmedPool ?? 'all'} picks={picks} selectedPool={confirmedPool} />
              </div>
              <p
                role="status"
                className={`pointer-events-none absolute inset-x-0 top-0 grid h-11 place-items-center text-sm text-(--ab-dim) motion-safe:transition-opacity motion-safe:duration-150 ${poolLoading ? '' : 'opacity-0'}`}
              >
                {poolLoading ? 'Loading picks…' : ''}
              </p>
            </div>
          )}
          <DailyArcade art={home?.arcadeArt} sweep={sweep} />
          {sweep?.allDone && (
            // Full-width below the row so the arcade rail stays flush with the duel.
            <div className="col-span-full min-w-0 lg:order-4">
              <DailySweepBanner sweep={sweep} variant="ribbon" />
            </div>
          )}
        </div>
        {home && <CommunityPicks initial={home.recentPicks} />}
        {qb && upsets.length > 0 && (
          <section className="mt-5 min-[761px]:mt-6">
            <h2 className={`${heading} mb-3.5`}>Biggest Upsets Right Now</h2>
            <div className="grid grid-cols-1 gap-4 min-[761px]:grid-cols-3">
              {upsets.map((s) => (
                <div key={s.skinId} className="min-w-0 [--art-zoom:1.05]">
                  <button
                    type="button"
                    aria-label={`Challenge ${s.skinName}, ${s.cost} RP, ranked #${s.rank} for ${s.championName}`}
                    onClick={() => challenge(s, true)}
                    className={`${artCard} size-full min-h-[128px] cursor-pointer items-end justify-between gap-2 p-4 text-left min-[761px]:min-h-[168px] min-[981px]:p-6`}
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
                      <span className="mt-3 flex flex-wrap items-center gap-1.5 text-xs font-extrabold lg:text-sm">
                        {s.cost !== null && (
                          <span className="rounded-full bg-[#0a1220]/95 px-2.5 py-1.5 whitespace-nowrap text-(--ab-gold) inset-ring inset-ring-white/10">
                            {s.cost.toLocaleString('en-US')} RP
                          </span>
                        )}
                        <span className="rounded-full bg-(--ab-gold) px-2.5 py-1.5 whitespace-nowrap text-(--ab-base)">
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
      aria-label="Filter duel by champion"
      className="ab-cut-bottom min-w-0 border-t border-(--ab-line) bg-[#080f1c] min-[761px]:flex min-[761px]:min-h-[50px] min-[981px]:min-h-[54px]"
    >
      <span className="block shrink-0 px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] whitespace-nowrap text-(--ab-dim) min-[761px]:flex min-[761px]:items-center min-[761px]:border-r min-[761px]:border-(--ab-line) min-[761px]:px-3.5 min-[761px]:py-0 min-[761px]:text-[11px]">
        Filter duel:
      </span>
      <div className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[null, ...showdowns].map((s) => (
          <button
            key={s?.championId ?? 'all'}
            type="button"
            aria-pressed={selected === (s?.championSlug ?? null)}
            onPointerEnter={s ? () => warmSplashUrls([s.splashUrl]) : undefined}
            onTouchStart={s ? () => warmSplashUrls([s.splashUrl]) : undefined}
            onClick={() => challenge(s)}
            className="flex min-h-11 min-w-max flex-1 shrink-0 cursor-pointer items-center justify-center gap-1 px-2.5 text-xs whitespace-nowrap text-[#e3e7f1] transition-colors hover:bg-[#d6b66f0a] hover:text-(--ab-gold) focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ab-gold)]! aria-pressed:bg-[#d6b66f14] aria-pressed:text-(--ab-gold) aria-pressed:shadow-[inset_0_-2px_var(--ab-gold)] min-[981px]:gap-2 lg:text-sm"
          >
            {s ? (
              <>
                <img
                  alt=""
                  src={skinThumb(s.splashUrl, 96)}
                  loading="lazy"
                  data-raw={s.splashUrl}
                  onError={fallbackToRaw}
                  className="rounded-md hidden size-[34px] object-cover min-[1161px]:block"
                />
                {s.championName}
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
    </div>
  )
}

const arcadePill =
  'absolute top-2 right-2 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] leading-4 min-[761px]:top-3 min-[761px]:right-3 min-[761px]:px-3 min-[761px]:py-1.5 min-[761px]:text-xs lg:static'

const arcadeCards = [
  {
    key: 'tierDrop',
    id: 'tier-drop',
    name: 'Tier Drop',
    label: 'S–D board',
    detail: (
      <span className="flex gap-1">
        <span className="size-1.5 rounded-full bg-(--ab-gold)" />
        <span className="size-1.5 rounded-full bg-[#0ac8b9]" />
        <span className="size-1.5 rounded-full bg-[#67bcff]" />
        <span className="size-1.5 rounded-full bg-[#bf9aff]" />
      </span>
    ),
    blurb: 'Rank a full champion set',
    to: '/battle/tier-drop',
  },
  {
    key: 'splashdle',
    id: 'splashdle',
    name: 'Splashdle',
    label: 'Zoom puzzle',
    detail: <FontAwesomeIcon icon={faExpand} className="h-3!" />,
    blurb: 'Spot the skin from a crop',
    to: '/battle/splashdle',
  },
  {
    key: 'chromaVision',
    id: 'chroma-vision',
    name: 'Chroma Vision',
    label: 'Color mode',
    detail: (
      <span className="flex h-2 overflow-hidden rounded-full">
        <span className="w-2 bg-[#ff937d]" />
        <span className="w-2 bg-[#e6bd75]" />
        <span className="w-2 bg-[#53d9d2]" />
        <span className="w-2 bg-[#b294ff]" />
      </span>
    ),
    blurb: 'Name by palette alone',
    to: '/battle/chroma-vision',
  },
  {
    key: 'pricePoint',
    id: 'price-check',
    name: 'Price Point',
    label: '5 rounds',
    detail: (
      <span className="rounded-full border border-(--ab-gold)/40 bg-(--ab-gold)/10 px-1 text-[9px] leading-3 tracking-wide">
        1350 RP
      </span>
    ),
    blurb: 'Call the exact RP price',
    to: '/battle/price-point',
  },
] as const

// Use the switcher's order, excluding shortcuts without a game card.
const arcade = DAILY_ARCADE
  .map((page) => arcadeCards.find((card) => card.to === page.to))
  .filter((card) => card !== undefined)

function DailyArcade({
  art,
  sweep,
}: {
  art?: HomeArenaState['arcadeArt']
  sweep: DailySweepState | null
}) {
  return (
    <section className="min-w-0">
      <div className={`${sectionHead} flex-wrap justify-between gap-1`}>
        <h2 className={heading}>Daily Arcade</h2>
        <div className="flex flex-col items-end gap-0.5 text-xs leading-3.5 text-(--ab-dim) min-[480px]:max-lg:flex-row min-[480px]:max-lg:items-center min-[480px]:max-lg:gap-3">
          {sweep && (
            <span
              className="inline-flex items-center gap-2 font-bold text-(--ab-gold) tabular-nums"
              aria-label={`${sweep.completed} of ${sweep.total} dailies cleared`}
            >
              <DailySweepPips completed={sweep.completed} />
              {sweep.completed}/{sweep.total}
            </span>
          )}
          <span className="whitespace-nowrap">Resets in <DailyResetTime /></span>
        </div>
      </div>
      <div className="grid grid-cols-2 grid-rows-[repeat(2,126px)] gap-2.5 min-[761px]:grid-rows-[repeat(2,144px)] min-[761px]:gap-3 lg:h-[var(--ab-frame-height)] lg:grid-cols-1 lg:grid-rows-4 lg:gap-2.5">
        {arcade.map((game) => {
          const item = sweep?.items.find((g) => g.id === game.id)
          const url = art?.[game.key]
          return (
            <Link
              key={game.key}
              to={game.to}
              className="ab-art-card group relative isolate flex min-h-[126px] min-w-0 items-end justify-between gap-2 overflow-hidden rounded-md border border-white/12 bg-[#0b1322] p-2.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-[border-color,box-shadow] duration-200 after:hidden hover:border-[#d6b66f]/60 hover:shadow-[0_10px_28px_rgba(0,0,0,0.55)] focus-visible:outline-offset-[-3px]! min-[761px]:p-3.5 lg:min-h-11 lg:items-center lg:px-4 lg:py-2.5"
            >
              {url && (
                <img
                  src={skinThumb(url, 480)}
                  decoding="async"
                  data-raw={url}
                  onError={fallbackToRaw}
                  alt=""
                  className="ab-card-art absolute inset-0 -z-20 size-full object-cover object-[center_26%]"
                />
              )}
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(0deg,rgba(6,10,18,0.94)_0%,rgba(6,10,18,0.68)_52%,rgba(6,10,18,0.18)_100%)] lg:bg-[linear-gradient(90deg,rgba(6,10,18,0.94)_0%,rgba(6,10,18,0.78)_44%,rgba(6,10,18,0.22)_100%)]"
              />
              <span className="flex min-w-0 flex-col items-start gap-0.5 text-shadow-hero min-[981px]:gap-1">
                <span className="flex items-center gap-1.5 whitespace-nowrap text-[10px] leading-3.5 font-extrabold uppercase tracking-[0.12em] min-[981px]:gap-2 min-[981px]:tracking-[0.14em] text-(--ab-gold)">
                  {game.label}
                  <span aria-hidden className="inline-flex items-center">{game.detail}</span>
                </span>
                <b className="font-sans text-base leading-tight font-extrabold tracking-tight text-white lg:text-lg">
                  {game.name}
                </b>
                <span className="text-xs leading-3.5 text-balance text-[#e2e7f0] min-[761px]:text-sm min-[761px]:leading-4">
                  {game.blurb}
                </span>
              </span>
              {item?.done ? (
                <span className={`${arcadePill} border-(--ab-live)/50 bg-[#060b14]/90 font-bold text-[#8efaf0]`}>
                  <FontAwesomeIcon icon={faCheck} className="h-3!" />
                  <span className="sr-only min-[761px]:not-sr-only">
                    {item.id === 'tier-drop' ? 'Ranked' : item.won ? 'Solved' : 'Played'}
                  </span>
                </span>
              ) : (
                <span className={`${arcadePill} border-[#d6b66f]/45 bg-[#060b14]/85 font-extrabold uppercase tracking-[0.08em] text-[#f3e6c8] transition-colors group-hover:border-(--ab-gold) group-hover:bg-(--ab-gold) group-hover:text-(--ab-base) group-focus-visible:border-(--ab-gold) group-focus-visible:bg-(--ab-gold) group-focus-visible:text-(--ab-base)`}>
                  Play
                  <FontAwesomeIcon icon={faArrowRight} className="h-3! motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                </span>
              )}
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function TasteStrip({ picks, selectedPool }: { picks: number; selectedPool: string | null }) {
  const [takeOpen, setTakeOpen] = useState(false)
  const [takeState, setTakeState] = useState<PersonalTakeState | null>(null)
  const revealed = useRef(picks >= 5)
  const unlocked = picks >= 5

  // This strip mounts with confirmed stats for one pool. Returning players
  // can open it on demand, and undoing and re-voting won't reopen it.
  useEffect(() => {
    if (!unlocked) setTakeOpen(false)
    else if (!revealed.current) {
      revealed.current = true
      setTakeOpen(true)
    }
  }, [unlocked])

  useEffect(() => {
    if (!takeOpen || !unlocked) {
      setTakeState(null)
      return
    }
    let current = true
    fetchPersonalTake({ data: { restoreToken: guestRestoreToken(), champion: selectedPool } })
      .then((next) => {
        if (!current) return
        if (next.championSlug !== selectedPool || !next.yourTop3.length) {
          throw new Error('Personal rankings unavailable for this pool')
        }
        setTakeState(next)
      })
      .catch(() => {
        if (!current) return
        setTakeOpen(false)
        toast('Could not load your picks. Tap My Top 3 to retry.', 'error')
      })
    return () => {
      current = false
    }
  }, [picks, selectedPool, takeOpen, unlocked])

  return (
    <div className="mx-auto max-w-5xl">
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#fff3cd] sm:text-sm">
        {unlocked ? (
          <button
            type="button"
            aria-expanded={takeOpen}
            aria-controls="home-personal-take"
            onClick={() => setTakeOpen((open) => !open)}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-full border border-[#d6b66f]/50 bg-[#d6b66f]/14 px-4 text-xs font-extrabold uppercase tracking-[0.08em] text-[#f3e6c8] transition-colors hover:border-(--ab-gold) hover:bg-(--ab-gold) hover:text-(--ab-base) aria-expanded:bg-(--ab-gold) aria-expanded:text-(--ab-base)"
          >
            <FontAwesomeIcon icon={faCrown} /> My Top 3
          </button>
        ) : (
          <div className="flex items-center gap-2 sm:gap-3" aria-live="polite">
            <span>
              {picks}/5 picks<span className="sr-only sm:not-sr-only"> to reveal your top 3</span>
            </span>
            <span className="ab-taste-meter w-16 shrink-0 sm:w-36" aria-hidden>
              {[0, 1, 2, 3, 4].map((i) => (
                <i key={i} data-filled={i < picks} />
              ))}
            </span>
          </div>
        )}
        <Link
          to="/profile"
          className="group inline-flex min-h-11 min-w-11 items-center gap-2 font-bold text-(--ab-gold) hover:text-white"
        >
          {unlocked ? 'View' : 'Preview'} your Mirror
          <FontAwesomeIcon
            icon={faArrowRight}
            className="motion-safe:transition-transform motion-safe:group-hover:translate-x-1"
          />
        </Link>
      </div>
      <div id="home-personal-take">
        {unlocked && takeOpen && (
          <div className="mt-3 motion-safe:animate-fade-in">
            {takeState ? (
              <PersonalTakeCard compact state={takeState} onKeepVoting={() => setTakeOpen(false)} />
            ) : (
              <p role="status" className="text-center text-sm text-(--ab-dim)">Loading your Top 3…</p>
            )}
          </div>
        )}
      </div>
    </div>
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
      className="mt-4 flex min-w-0 flex-wrap items-center gap-x-3 border-y border-(--ab-line) py-1 text-xs"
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
        className="ab-ticker min-w-0 basis-full pl-4 md:flex-1 motion-safe:data-[moving=true]:[&:not(:has(:focus-visible))]:[mask-image:linear-gradient(90deg,transparent,black_36px,black_calc(100%-36px),transparent)]!"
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
                  className="mr-2 inline-flex min-h-11 items-center whitespace-nowrap rounded-full pr-3 pl-2 text-[#f4f6fb] inset-ring inset-ring-white/10 transition-colors hover:bg-(--ab-gold)/10 hover:inset-ring-(--ab-gold) focus-visible:-outline-offset-4!"
                >
                  <img
                    alt=""
                    width={22}
                    height={22}
                    src={skinThumb(pick.winnerSplashUrl, 64, 75)}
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
        className={`${artCard} group min-h-[210px] flex-col items-start justify-center gap-1.5 p-5 text-shadow-hero min-[761px]:min-h-[230px] min-[761px]:px-[5%] min-[761px]:py-[3%]`}
      >
        {/* The mask fades the splash's left edge so it never shows a hard seam. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 -z-20 w-4/5 overflow-hidden [mask-image:linear-gradient(90deg,transparent_0%,black_28%,black_100%)] [-webkit-mask-image:linear-gradient(90deg,transparent_0%,black_28%,black_100%)]"
        >
          <img
            alt=""
            loading="lazy"
            src={skinThumb(skin.splashUrl, 960)}
            data-raw={skin.splashUrl}
            onError={fallbackToRaw}
            className="ab-card-art size-full object-cover object-[center_22%]"
          />
        </span>
        <span className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,#040712_0%,#040712e8_28%,#04071270_52%,transparent_80%)]" />
        <span className="flex items-center gap-2 text-sm text-(--ab-gold)">
          <FontAwesomeIcon icon={faCrown} />{' '}
          {skin.rating === null ? 'Skin Spotlight' : 'Top-Rated Spotlight'}
        </span>
        <strong className="font-serif text-2xl lg:text-4xl leading-tight font-extrabold">
          {skin.name}
        </strong>
        {skin.rating !== null && (
          <b className="rounded-full bg-[#0a1220]/90 px-3 py-1 text-sm text-(--ab-gold) inset-ring inset-ring-white/10">
            {skin.rating.toLocaleString('en-US')} Elo
          </b>
        )}
        <span
          className={`${btnPrimarySm} mt-2.5 text-shadow-none group-hover:bg-[#e5c882]!`}
        >
          Challenge <FontAwesomeIcon icon={faArrowRight} />
        </span>
      </Link>
    </div>
  )
}
