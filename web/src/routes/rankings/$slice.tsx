import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import {
  RankingHeading,
  VisualLeaderboardRows,
  VisualPodium,
} from '~/components/PodiumCard'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronDown,
  faFlaskVial,
  faHourglassHalf,
  faLayerGroup,
  faMagnifyingGlass,
} from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import JsonLd from '~/components/JsonLd'
import ShareRanking from '~/components/ShareRanking'
import { RankingSummary } from '~/components/Verdict'
import { btnChip, btnSecondarySm } from '~/lib/ui'
import { fetchRankings, fetchRankingsIndex, fetchRoadmap } from '~/lib/games/serverFns'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd, itemListJsonLd } from '~/lib/games/jsonLd'
import { robotsMeta, sliceIsIndexable } from '~/lib/games/seo'
import {
  rankingStateOf,
  readSessionBattles,
  settleCta,
  unfurlAsk,
} from '~/lib/games/settle'
import { createSearcher } from '~/lib/search'
import type {
  RankingRow,
  RankingsIndex,
  RankingsState,
  SliceLink,
} from '~/lib/games/types'

export const Route = createFileRoute('/rankings/$slice')({
  // The slice index ships alongside the rows so the in-page picker can hop
  // between slices without a detour through /rankings.
  loader: async ({ params }) => {
    const [state, index, battlesCast] = await Promise.all([
      fetchRankings({ data: { slice: params.slice } }),
      fetchRankingsIndex(),
      // totalVotes includes Tier Drop boards. Match Home's head-to-head count.
      params.slice === 'all'
        ? fetchRoadmap().then((r) => r.battles).catch(() => null)
        : null,
    ])
    if (!state) throw notFound()
    return { state, index, battlesCast }
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ title: 'Rankings | SkinBattle' }] }
    const { state } = loaderData
    // Title and description are STATIC per slice - both come from the slice
    // definition, never from live counts. A SERP snippet is cached for weeks,
    // so a description that said "412 of 1,904 rated" would be advertising a
    // number the page stopped showing long before anyone clicked it.
    //
    // The catalog-wide page owns the broad query ("best League of Legends
    // skins") and says so in the one line search renders. No current #1 in
    // any title: a winner changes with the next vote, a title is cached.
    const title =
      state.slice === 'all'
        ? 'Best League of Legends Skins Ranked by Players | SkinBattle'
        : `${state.title} | SkinBattle`
    return {
      meta: [
        { title },
        { name: 'description', content: state.subtitle },
        // Keep near-empty slices out of the index until they hold real data.
        ...robotsMeta(sliceIsIndexable(state.ratedCount)),
        // The unfurl text is the verdict sentence plus the ask, not the search
        // description: a share has to make someone click, a snippet has to
        // stay stable. Same split the champion page makes.
        ...ogMeta({
          title,
          description: `${state.answer.answer} ${unfurlAsk(state.answer.confidence)}`,
          imagePath: `/og/rankings/${state.slice}`,
          path: `/rankings/${state.slice}`,
        }),
      ],
      links: [canonicalLink(`/rankings/${state.slice}`)],
    }
  },
  notFoundComponent: () => (
    <ErrorState
      title="No such slice"
      message="That ranking slice doesn't exist. The full ranking has a slice bar for every price tier, line, champion, and year."
      retry={false}
      back={{ to: '/rankings/all', label: 'The full ranking' }}
    />
  ),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load this ranking" message={error.message} />
  ),
  component: RankingSlicePage,
})

// ─── the ranking ────────────────────────────────────────────────────────────

const n = (v: number): string => v.toLocaleString('en-US')

// ISO day, not a rendered clock: the freshness a reader cares about is when the
// ratings were last rebuilt, which is a property of the data. Printing "today"
// because the page rendered today would be the exact lie this block exists to
// prevent. Null on a database that has never been refit - the cell drops out
// rather than printing a placeholder.
const isoDay = (iso: string | null): string | null =>
  iso && !Number.isNaN(Date.parse(iso))
    ? new Date(iso).toISOString().slice(0, 10)
    : null

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-widest text-grey1">
        {label}
      </dt>
      <dd className="mt-1 font-serif text-lg font-bold tabular-nums text-gold1">
        {children}
      </dd>
    </div>
  )
}

// Catalogued and ranked are DIFFERENT numbers, and this block exists so the
// page can never quietly merge them: a skin joins the ranking only once someone
// has battled it, so "every skin" and "the ranking" are not the same set. The
// battle count covers head-to-head picks, while ratings also use Tier Drop.
function DatasetDetails({
  state,
  battlesCast,
}: {
  state: RankingsState
  battlesCast: number | null
}) {
  const rebuilt = isoDay(state.refitAt)
  const waiting = Math.max(0, state.totalCount - state.ratedCount)
  return (
    <>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
        <Stat label="Skins catalogued">{n(state.totalCount)}</Stat>
        <Stat label="Skins ranked">{n(state.ratedCount)}</Stat>
        {/* Sitewide, so it is only shown where the slice is the whole site.
            Per-skin battle counts cannot be summed into a slice total - each
            head-to-head increments both sides. */}
        {battlesCast !== null && (
          <Stat label="Battles cast">{n(battlesCast)}</Stat>
        )}
        <Stat label="Median battles each">{n(state.medianBattles)}</Stat>
        {rebuilt && (
          <Stat label="Ratings rebuilt">
            <time dateTime={state.refitAt ?? undefined}>{rebuilt}</time>
          </Stat>
        )}
      </dl>
      <p>
        {battlesCast !== null && 'The battle total counts head-to-head picks only. '}
        Head-to-head picks and Tier Drop placements both contribute to ratings.
        {waiting > 0 && ` Still waiting for a first vote on ${n(waiting)} ${waiting === 1 ? 'skin' : 'skins'}.`}
      </p>
    </>
  )
}

// ─── slice picker ───────────────────────────────────────────────────────────

function PickChip({
  link,
  current,
  onPick,
}: {
  link: SliceLink
  current: string
  onPick: () => void
}) {
  const active = link.slice === current
  return (
    <Link
      to="/rankings/$slice"
      params={{ slice: link.slice }}
      onClick={onPick}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-8 max-w-full items-center gap-1.5 px-2.5 text-xs font-bold outline -outline-offset-1 transition duration-150 ${
        active
          ? 'bg-gold5/40 text-gold1 outline-gold2'
          : 'bg-hextech-black/40 text-gold1 outline-icon/25 hover:bg-gold5/25 hover:outline-gold2/70'
      }`}
    >
      {link.label}
      {link.count > 0 && (
        <span className={active ? 'font-normal text-gold1' : 'font-normal text-grey1'}>
          {link.count}
        </span>
      )}
    </Link>
  )
}

// The slice bar: slice discovery folded into the ranking itself (this
// replaced the /rankings hub page - a filter ON the list beats a directory
// of links TO it). One trigger per dimension, one tray at a time; the group
// the current slice belongs to wears its label on the trigger.

type GroupKey = 'prices' | 'lines' | 'champions' | 'years'

const SLICE_GROUPS: { key: GroupKey; name: string; searchable: boolean }[] = [
  { key: 'prices', name: 'Price tier', searchable: false },
  { key: 'lines', name: 'Skin line', searchable: true },
  { key: 'champions', name: 'Champion', searchable: true },
  { key: 'years', name: 'Year', searchable: false },
]

// Long groups render a two-dozen teaser until the search narrows them.
const TRAY_CAP = 24

function SliceBar({
  index,
  current,
}: {
  index: RankingsIndex
  current: string
}) {
  const [openKey, setOpenKey] = useState<GroupKey | null>(null)
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  const activeKey = useMemo<GroupKey | null>(
    () =>
      SLICE_GROUPS.find((g) => index[g.key].some((l) => l.slice === current))
        ?.key ?? null,
    [index, current],
  )
  const currentLabel = activeKey
    ? index[activeKey].find((l) => l.slice === current)?.label
    : undefined

  useEffect(() => {
    if (!openKey) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpenKey(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenKey(null)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [openKey])

  const close = () => {
    setOpenKey(null)
    setQuery('')
  }

  const open = SLICE_GROUPS.find((g) => g.key === openKey)
  const q = query.trim().toLowerCase()
  const searcher = useMemo(
    () => (open ? createSearcher(index[open.key], { keys: ['label'] }) : null),
    [index, open],
  )
  const links = searcher ? searcher.search(query) : []
  const capped = open ? open.searchable && !q && links.length > TRAY_CAP : false
  const shown = capped ? links.slice(0, TRAY_CAP) : links

  return (
    <div ref={ref} className="relative">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Link
          to="/rankings/$slice"
          params={{ slice: 'all' }}
          onClick={close}
          aria-current={current === 'all' ? 'page' : undefined}
          className={`flex min-h-11 items-center px-3 text-sm font-bold outline -outline-offset-1 transition duration-150 ${
            current === 'all'
              ? 'bg-gold5/40 text-gold1 outline-gold2'
              : 'bg-hextech-black/40 text-gold1 outline-icon/30 hover:bg-gold5/25 hover:outline-gold2/70'
          }`}
        >
          Full ranking
        </Link>
        {SLICE_GROUPS.map((g) => {
          const isOpen = openKey === g.key
          const isActive = activeKey === g.key
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => {
                setQuery('')
                setOpenKey(isOpen ? null : g.key)
              }}
              aria-expanded={isOpen}
              className={`flex min-h-11 max-w-full cursor-pointer items-center gap-2 px-3 text-sm font-bold outline -outline-offset-1 transition duration-150 ${
                isActive
                  ? 'bg-gold5/40 text-gold1 outline-gold2'
                  : isOpen
                    ? 'bg-hextech-black/60 text-gold1 outline-gold2/70'
                    : 'bg-hextech-black/40 text-gold1 outline-icon/30 hover:bg-gold5/25 hover:outline-gold2/70'
              }`}
            >
              {isActive && currentLabel ? (
                <>
                  <span className="font-normal">{g.name}</span>
                  <span className="max-w-36 truncate">{currentLabel}</span>
                </>
              ) : (
                g.name
              )}
              <FontAwesomeIcon
                icon={faChevronDown}
                className={`h-3 text-gold2 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
              />
            </button>
          )
        })}
      </div>

      {open && (
        <div className="animate-pop absolute inset-x-0 top-full z-30 mt-2 max-h-96 overflow-y-auto bg-hextech-black/95 p-4 shadow-2xl outline outline-gold2/30 -outline-offset-1 backdrop-blur">
          {open.searchable && (
            <div className="relative mb-3">
              <FontAwesomeIcon
                icon={faMagnifyingGlass}
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 -translate-y-1/2 text-grey1"
              />
              <input
                autoFocus
                aria-label={`Find a ${open.name.toLowerCase()}`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Find a ${open.name.toLowerCase()}…`}
                className="h-10 w-full bg-hextech-black/60 pl-9 pr-3 text-sm text-gold1 outline outline-icon/30 -outline-offset-1 placeholder:text-grey1 focus:outline-gold2"
              />
            </div>
          )}
          {shown.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {shown.map((l) => (
                <PickChip
                  key={l.slice}
                  link={l}
                  current={current}
                  onPick={close}
                />
              ))}
              {capped && (
                <span className="flex h-8 items-center px-1.5 text-xs text-grey1">
                  and {links.length - TRAY_CAP} more, type to find them
                </span>
              )}
            </div>
          ) : (
            <p className="py-2 text-sm text-grey1">
              Nothing here matches "{query.trim()}".
            </p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── page ───────────────────────────────────────────────────────────────────

// A crawlable directory of every ranking slice, rendered server-side so search
// engines (and no-JS users) can walk the whole slice graph from descriptive
// anchor text. The interactive SliceBar up top is JS-gated - its slice links
// only exist after a click - so without this the price/line/champion/year
// slices are orphaned (sitemap-only: no internal links, no anchor signal).
// Native <details> keeps the ~200 links present in the DOM (Google crawls
// inside closed <details>) without a wall of text. The group holding the
// current slice opens by default.
function SliceDirectory({
  index,
  current,
}: {
  index: RankingsIndex
  current: string
}) {
  return (
    <nav
      aria-label="All rankings"
      className="mt-12 border-t border-icon/15 pt-6"
    >
      <h2 className="mb-3 font-serif text-lg font-bold text-gold1">
        Explore every ranking
      </h2>
      <div className="flex flex-col gap-2">
        {SLICE_GROUPS.map((g) => {
          const links = index[g.key]
          if (!links.length) return null
          const hasCurrent = links.some((l) => l.slice === current)
          return (
            <details
              key={g.key}
              open={hasCurrent}
              className="bg-hextech-black/30 px-4 py-2.5 outline outline-icon/15 -outline-offset-1"
            >
              <summary className="cursor-pointer select-none text-sm font-bold text-gold1 marker:text-gold2">
                {g.name}
                <span className="ml-1.5 font-normal text-grey1">
                  {links.length}
                </span>
              </summary>
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {links.map((link) => {
                  const active = link.slice === current
                  return (
                    <li key={link.slice}>
                      <Link
                        to="/rankings/$slice"
                        params={{ slice: link.slice }}
                        aria-current={active ? 'page' : undefined}
                        className={`flex items-center gap-1 px-2 py-1 text-xs outline -outline-offset-1 transition duration-150 ${
                          active
                            ? 'bg-gold5/40 text-gold1 outline-gold2'
                            : 'bg-hextech-black/40 text-gold1 outline-icon/20 hover:bg-gold5/20 hover:text-gold1 hover:outline-gold2/60'
                        }`}
                      >
                        {link.label}
                        {link.count > 0 && (
                          <span className={active ? 'text-gold1' : 'text-grey1'}>
                            {link.count}
                          </span>
                        )}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </details>
          )
        })}
      </div>
    </nav>
  )
}

// A price / line / year slice has an exact Tier Drop board (server/tierlist.ts
// resolveBoard): the same grammar with ':' for '-' at the first separator.
// Champion slices go to the scoped head-to-head instead, and the catalog-wide
// slice has no board. Below MIN_BOARD skins the board falls back to the daily,
// so the link is only offered where it can keep its promise.
const tierBoardFor = (slice: string, totalCount: number): string | null => {
  const m = /^(price|line|year)-(.+)$/.exec(slice)
  return m && totalCount >= 4 ? `${m[1]}:${m[2]}` : null
}

function RankingSlicePage() {
  const { state, index, battlesCast } = Route.useLoaderData()
  const posthog = usePostHog()

  // The ask follows the verdict (settle.ts): a champion slice asks for help
  // settling that champion by name; the catalog-wide list asks for help
  // shaping the rankings; every other slice asks for help with this one.
  const champion = /^champion-(.+)$/.exec(state.slice)?.[1]?.toLowerCase() ?? null
  const championName = champion
    ? (state.rows[0]?.championName ??
      index.champions.find((l) => l.slice === state.slice)?.label ??
      null)
    : null
  const rankingState = rankingStateOf(state.answer.confidence)
  const ask =
    champion && championName
      ? settleCta(rankingState, championName)
      : state.slice === 'all'
        ? {
            label: 'Help shape the rankings',
            hint: 'Every battle is evidence in this list. Pick the skin you like more, and the ranking listens.',
          }
        : {
            label: 'Help shape this ranking',
            hint: 'Battles are dealt across the whole catalog; a Tier Drop board covers exactly this set in one pass.',
          }
  const tierBoard = tierBoardFor(state.slice, state.totalCount)
  // The share names the set, not the page title: "975 RP skins", not "Best
  // 975 RP skins" - the ranking decides what is best, the share just quotes it.
  const shareTitle =
    championName ??
    (state.slice === 'all'
      ? 'League of Legends skins'
      : state.title.replace(/^Best /, ''))

  useEffect(() => {
    posthog?.capture('ranking_viewed', {
      page_type: 'ranking-slice',
      slice: state.slice,
      champion,
      ranking_state: rankingState,
      rated: state.ratedCount,
      total: state.totalCount,
      session_battles: readSessionBattles(),
    })
    // Once per slice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posthog, state.slice])

  const ctaClick = (cta: 'battle' | 'tier-drop') =>
    posthog?.capture('settle_cta_clicked', {
      page_type: 'ranking-slice',
      slice: state.slice,
      champion,
      ranking_state: rankingState,
      cta,
    })

  // Pages pulled through "Show more", keyed to their slice so an in-page
  // slice switch can never splice one list's tail onto another's head.
  const [extra, setExtra] = useState<{ slice: string; rows: RankingRow[] }>({
    slice: state.slice,
    rows: [],
  })
  const [loadingMore, setLoadingMore] = useState(false)

  const rows =
    extra.slice === state.slice ? [...state.rows, ...extra.rows] : state.rows
  const remaining = state.ratedCount - rows.length
  const battles = state.rows[0]?.battles
  const voterCount = state.leaderVoters.members + state.leaderVoters.guests
  const summaryStats = battles
    ? `${n(battles)} ${battles === 1 ? 'battle' : 'battles'} for #1` +
      (voterCount ? ` · ${n(voterCount)} ${voterCount === 1 ? 'voter' : 'voters'}` : '')
    : undefined

  async function loadMore() {
    if (loadingMore || remaining <= 0) return
    setLoadingMore(true)
    try {
      const next = await fetchRankings({
        data: { slice: state.slice, offset: rows.length },
      })
      if (next) {
        // Ratings keep moving between page loads, so a skin can drift across
        // the offset boundary; dedupe by id to avoid double rows / dup keys.
        setExtra((prev) => {
          const base = prev.slice === state.slice ? prev.rows : []
          const seen = new Set([
            ...state.rows.map((r) => r.skinId),
            ...base.map((r) => r.skinId),
          ])
          return {
            slice: state.slice,
            rows: [...base, ...next.rows.filter((r) => !seen.has(r.skinId))],
          }
        })
      }
    } finally {
      setLoadingMore(false)
    }
  }

  const fullyLoaded =
    remaining <= 0 && extra.slice === state.slice && extra.rows.length > 0

  // Crawlers see the SSR set (state.rows), in leaderboard order,
  // so ItemList positions ARE the visible positions - nothing re-sorts on the
  // client. Capped at 50 so the markup stays lean: this is a summary of the
  // ranking, not a serialisation of the catalog.
  const listItems = state.rows.slice(0, 50).map((r) => ({
    name: `${r.name} (${r.championName})`,
    path: `/skins/${r.slug}`,
  }))
  // "Full ranking" names the page; an ItemList needs to name its subject.
  const listName =
    state.slice === 'all'
      ? 'League of Legends skins ranked by community battles'
      : state.title

  // One crumb per URL: the catalog-wide page IS the Rankings landing, so
  // its trail stops there rather than naming the same URL twice. The visible
  // breadcrumb below renders this same list.
  const trail = [
    { name: 'Home', path: '/' },
    { name: 'Rankings', path: '/rankings/all' },
    ...(state.slice === 'all'
      ? []
      : [{ name: state.title, path: `/rankings/${state.slice}` }]),
  ]

  return (
    <div className="mx-auto max-w-[1360px] overflow-x-clip px-4 pt-[calc(var(--ab-nav-height)+24px)] pb-16 md:px-8">
      <JsonLd
        data={[
          breadcrumbJsonLd(trail),
          ...(listItems.length
            ? [itemListJsonLd({ name: listName, items: listItems })]
            : []),
        ]}
      />
      <header className="mb-4">
        <nav aria-label="Breadcrumb" className="mb-2 text-sm font-semibold">
          <ol className="flex flex-wrap items-center gap-2 text-grey1">
            {trail.map((crumb, i) => {
              const last = i === trail.length - 1
              return (
                <li key={crumb.path} className="flex items-center gap-2">
                  {i > 0 && (
                    <span aria-hidden className="text-icon/50">
                      /
                    </span>
                  )}
                  {last ? (
                    <span aria-current="page" className="text-gold2">
                      {crumb.name}
                    </span>
                  ) : (
                    <Link
                      to={crumb.path}
                      className="inline-flex min-h-6 items-center transition duration-150 hover:text-gold1"
                    >
                      {crumb.name}
                    </Link>
                  )}
                </li>
              )
            })}
          </ol>
        </nav>
        <RankingHeading>{state.title.replace(/\bskins\b/, 'Skins')}</RankingHeading>
      </header>

      <div className="relative z-30 mb-4 md:mb-6">
        <SliceBar index={index} current={state.slice} />
      </div>

      <VisualPodium
        rows={rows}
        confidence={state.answer.confidence}
        champion={champion ?? undefined}
        ctaLabel={ask.label}
        onVote={() => ctaClick('battle')}
      />
      <RankingSummary
        answer={state.answer}
        rated={state.ratedCount}
        total={state.totalCount}
        summaryStats={summaryStats}
        label="Verdict & dataset details"
        details={
          <>
            <DatasetDetails state={state} battlesCast={battlesCast} />
            <p>{ask.hint}</p>
          </>
        }
      >
        {tierBoard && (
          <Link
            to="/battle/tier-drop"
            search={{ set: tierBoard }}
            onClick={() => ctaClick('tier-drop')}
            className="inline-flex min-h-11 items-center gap-2 font-bold text-(--ab-gold) hover:text-white"
          >
            <FontAwesomeIcon icon={faLayerGroup} className="h-4" />
            Rank in Tier Drop
          </Link>
        )}
        <ShareRanking
          title={shareTitle}
          champion={!!championName}
          top={state.rows.map((r) => r.name)}
          state={rankingState}
          battles={state.rows[0]?.battles ?? 0}
          path={`/rankings/${state.slice}`}
          pageType="ranking-slice"
          championSlug={champion}
        />
      </RankingSummary>

      {rows.length > 0 && (
        <>
          <p className="mb-3 text-sm text-(--ab-dim)" aria-live="polite">
            {rows.length < state.ratedCount
              ? `Top ${n(rows.length)} of ${n(state.ratedCount)} ranked skins`
              : `${n(state.ratedCount)} ranked ${state.ratedCount === 1 ? 'skin' : 'skins'}`}
          </p>
          <VisualLeaderboardRows rows={rows} showChampion={!champion} />

          {remaining > 0 && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={loadMore}
                disabled={loadingMore}
                className={btnChip}
              >
                <FontAwesomeIcon icon={faChevronDown} className="h-3.5" />
                {loadingMore
                  ? 'Loading more skins...'
                  : `Show more (${n(remaining)} to go)`}
              </button>
            </div>
          )}
          {fullyLoaded && (
            <p className="mt-6 text-center text-sm text-grey1">
              That's the whole list. Every ranked skin in this slice is above.
            </p>
          )}
        </>
      )}

      <div className="mt-10 flex flex-wrap items-center gap-3">
        {state.slice !== 'all' && (
          <Link
            to="/settle"
            className="py-3 text-sm font-bold text-(--ab-gold) underline underline-offset-4 transition-colors hover:text-white"
          >
            <FontAwesomeIcon icon={faFlaskVial} className="mr-1.5 h-3.5" />
            Rankings that need you
          </Link>
        )}
        <Link to="/rankings/drought" className={btnSecondarySm}>
          <FontAwesomeIcon icon={faHourglassHalf} className="h-4" />
          Drought Index
        </Link>
      </div>

      <SliceDirectory index={index} current={state.slice} />
    </div>
  )
}
