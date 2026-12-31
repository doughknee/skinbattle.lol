import { createFileRoute, Link } from '@tanstack/react-router'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faMagnifyingGlass,
  faTableCells,
  faTableCellsLarge,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import CatalogTabs, { catalogSort } from '~/components/CatalogTabs'
import { densityButton, densityTrack, pageContainerWide, panelCard } from '~/lib/ui'
import Dropdown from '~/components/Dropdown'
import EmptyState from '~/components/EmptyState'
import ErrorState from '~/components/ErrorState'
import PageHeader from '~/components/PageHeader'
import { RouteSkeleton } from '~/components/Skeletons'
import { championDisplayName } from '~/lib/skinName'
import { fetchChampionsCatalog } from '~/lib/games/serverFns'
import { createSearcher } from '~/lib/search'
import { n } from '~/lib/games/droughtHelpers'
import {
  CHAMPION_FILTER_OPTIONS,
  CHAMPION_SORT_OPTIONS,
  championDroughtBadge,
  championMatchesFilter,
  filterAndSortChampions,
  hasActiveChampionFilters,
  normalizeChampionsSearch,
  shortChampionSkinName,
  type ChampionFilter,
  type ChampionsCatalogSearch,
  type ChampionsSort,
} from '~/lib/games/catalogHelpers'
import type { CatalogChampionEntry } from '~/lib/games/types'

const QUERY_SYNC_MS = 200
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

type Density = 'comfortable' | 'compact'
const DENSITY_KEY = 'sb:championDensity'

const DESCRIPTION =
  'Every League of Legends champion and their skins, ranked by SkinBattle community battles. Pick a champion to see its best skins.'

// Same normalisation the URL gets, so a trailing space while typing does not
// bounce the field back.
const normalQuery = (value: string) => normalizeChampionsSearch({ q: value }).q ?? ''

export const Route = createFileRoute('/champions/')({
  // One lean payload: roster, per-champion skin counts (the same rows the
  // champion page counts), top skin and drought. No full skin list.
  validateSearch: (s: Record<string, unknown>) => normalizeChampionsSearch(s),
  shouldReload: false,
  loader: () => fetchChampionsCatalog(),
  head: () => ({
    meta: [
      { title: 'Champions | SkinBattle' },
      {
        name: 'description',
        content: DESCRIPTION,
      },
      ...ogMeta({
        title: 'Champions | SkinBattle',
        description: DESCRIPTION,
        imagePath: '/og/champions',
        path: '/champions',
      }),
    ],
    links: [canonicalLink('/champions')],
  }),
  pendingComponent: () => (
    <RouteSkeleton quip="Stealing baron..." variant="champions" />
  ),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load champions" message={error.message} />
  ),
  component: ChampionsPage,
})


// ─── roster card ─────────────────────────────────────────────────────────────

const pill =
  'rounded-full border px-2 py-0.5 text-[11px] font-bold uppercase leading-4 tracking-wider tabular-nums'

function proofLine(champion: CatalogChampionEntry, sort: ChampionsSort, name: string) {
  if (sort === 'drought' && champion.droughtDays !== null) {
    return <>{n(champion.droughtDays)}d since last skin</>
  }
  if (champion.topSkin) {
    return (
      <span className="flex items-baseline gap-1">
        <span className="shrink-0 text-(--ab-gold)">#1</span>
        <span className="truncate">{shortChampionSkinName(champion.topSkin.name, name)}</span>
        <span className="shrink-0">· {n(champion.topSkin.rating)} Elo</span>
      </span>
    )
  }
  return (
    <>
      {champion.skinCount} {champion.skinCount === 1 ? 'skin' : 'skins'} · unrated
    </>
  )
}

function compactProof(champion: CatalogChampionEntry, sort: ChampionsSort) {
  if (sort === 'drought' && champion.droughtDays !== null) {
    return <>{n(champion.droughtDays)}d</>
  }
  if (champion.topSkin) {
    return (
      <>
        <span className="text-(--ab-gold)">#1</span> {n(champion.topSkin.rating)} Elo
      </>
    )
  }
  return null
}

function ChampionCard({
  champion,
  sort,
  compact,
}: {
  champion: CatalogChampionEntry
  sort: ChampionsSort
  compact: boolean
}) {
  const name = championDisplayName(champion.championId)
  const skinCount = champion.skinCount
  const badge = championDroughtBadge(champion.droughtDays, { always: sort === 'drought' })
  const proof = compact ? compactProof(champion, sort) : proofLine(champion, sort, name)
  const countLabel = `${skinCount} ${skinCount === 1 ? 'skin' : 'skins'}`
  const drought = badge && champion.droughtDays !== null
    ? `, ${n(champion.droughtDays)} ${champion.droughtDays === 1 ? 'day' : 'days'} since last skin`
    : ''
  const label = `${name} wardrobe, ${countLabel}${drought}`
  const badgeStyle = compact ? `${pill} max-sm:px-1.5 max-sm:tracking-normal` : pill

  return (
    <li
      id={`champ-${champion.championId}`}
      className={`${panelCard} ab-catalog-card card-sheen-host group relative aspect-[16/9] w-full scroll-mt-28 overflow-hidden hover:border-(--ab-gold)/55 focus-within:border-(--ab-gold)/55 [content-visibility:auto] [contain-intrinsic-size:180px_102px]`}
    >
      <Link
        to="/champions/$id"
        params={{ id: champion.championId.toLowerCase() }}
        aria-label={label}
        title={label}
        className="absolute inset-0 z-0 block"
      >
        <img
          src={skinThumb(champion.splashUrl, 768)}
          srcSet={`${skinThumb(champion.splashUrl, 360)} 360w, ${skinThumb(champion.splashUrl, 768)} 768w`}
          sizes="(max-width: 640px) 48vw, (max-width: 1024px) 32vw, 24vw"
          data-raw={champion.splashUrl}
          onErrorCapture={(event) => event.currentTarget.removeAttribute('srcset')}
          onError={fallbackToRaw}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover object-[50%_16%] motion-safe:transition motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-105 group-hover:brightness-110"
        />
      </Link>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-[1] bg-linear-to-t from-[#060b14]/95 via-[#060b14]/35 to-transparent"
      />
      <span aria-hidden className="card-sheen" />

      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start gap-1 p-1 sm:p-2">
        {badge && (
          <span
            className={`${badgeStyle} ${
              badge.club
                ? 'border-(--ab-gold)/55 bg-[#050a12]/90 text-(--ab-gold)'
                : 'border-(--ab-live)/45 bg-[#050a12]/90 text-[#8efaf0]'
            } ${compact && sort !== 'drought' ? 'max-sm:hidden' : ''}`}
          >
            {badge.label}
          </span>
        )}
        <span className={`${badgeStyle} ml-auto border-white/12 bg-[#050a12]/90 text-[#d7deea]`}>
          {compact ? skinCount : countLabel}
        </span>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-1.5 sm:p-2">
        <h2 className="text-shadow-hero truncate font-sans text-sm font-bold tracking-tight text-white sm:text-[15px]">
          {name}
        </h2>
        {proof && (
          <p
            className={`text-shadow-hero truncate font-sans font-semibold leading-4 text-[#c8d1e0] tabular-nums ${
              compact ? 'hidden text-[11px] sm:block' : 'text-xs'
            }`}
          >
            {proof}
          </p>
        )}
      </div>
    </li>
  )
}

// ─── page ────────────────────────────────────────────────────────────────────

const firstLetter = (champion: CatalogChampionEntry) =>
  championDisplayName(champion.championId).charAt(0).toUpperCase()

const chip = (active: boolean) =>
  `inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-xs font-bold whitespace-nowrap transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
    active
      ? 'border-(--ab-gold)/45 bg-(--ab-gold)/14 text-(--ab-gold)'
      : 'border-white/12 bg-[#0a1220] text-[#c8d1e0] hover:border-white/25 hover:text-white'
  }`

function ChampionsPage() {
  const { champions, totalSkins } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const sort: ChampionsSort = search.sort ?? 'az'
  const filter: ChampionFilter = search.filter ?? 'all'

  const [density, setDensity] = useState<Density>('comfortable')
  const [hoveredLetter, setHoveredLetter] = useState<number | null>(null)

  const update = (patch: Partial<ChampionsCatalogSearch>) =>
    navigate({
      search: (prev) => normalizeChampionsSearch({ ...prev, ...patch }),
      replace: true,
      resetScroll: false,
    })

  // Filter immediately. Router acknowledgements must not replace newer keystrokes.
  const [draft, setDraft] = useState(search.q ?? '')
  const lastWrittenQ = useRef(search.q)
  const pendingQuery = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(pendingQuery.current), [])
  useEffect(() => {
    if (search.q === lastWrittenQ.current) return
    clearTimeout(pendingQuery.current)
    lastWrittenQ.current = search.q
    setDraft(search.q ?? '')
  }, [search.q])

  const changeQuery = (value: string) => {
    setDraft(value)
    clearTimeout(pendingQuery.current)
    const q = normalQuery(value) || undefined
    if (q === lastWrittenQ.current) return
    const write = () => {
      lastWrittenQ.current = q
      void update({ q })
    }
    if (q) pendingQuery.current = setTimeout(write, QUERY_SYNC_MS)
    else write()
  }

  const clearFilters = () => {
    clearTimeout(pendingQuery.current)
    lastWrittenQ.current = undefined
    setDraft('')
    navigate({
      search: (prev) => normalizeChampionsSearch({ sort: prev.sort }),
      replace: true,
      resetScroll: false,
    })
  }

  // Density preference persists across visits. Read in an effect so SSR and
  // the first client render agree.
  useEffect(() => {
    if (localStorage.getItem(DENSITY_KEY) === 'compact') setDensity('compact')
  }, [])
  const changeDensity = (d: Density) => {
    setDensity(d)
    localStorage.setItem(DENSITY_KEY, d)
  }

  // Index the display name (a derived value) and the id.
  const searcher = useMemo(
    () =>
      createSearcher(
        champions.map((c) => ({
          c,
          name: championDisplayName(c.championId),
          id: c.championId,
        })),
        { keys: ['name', 'id'] },
      ),
    [champions],
  )

  const query = normalQuery(draft)
  const matchedIds = useMemo(
    () =>
      query
        ? new Set(searcher.search(query).map((r) => r.c.championId))
        : undefined,
    [searcher, query],
  )
  const textMatched = useMemo(
    () => (matchedIds ? champions.filter((c) => matchedIds.has(c.championId)) : champions),
    [champions, matchedIds],
  )

  const visible = useMemo(
    () => filterAndSortChampions(champions, { sort, filter }, matchedIds),
    [champions, sort, filter, matchedIds],
  )

  const chipCounts = useMemo(() => {
    const counts = new Map<ChampionFilter, number>()
    for (const option of CHAMPION_FILTER_OPTIONS) {
      counts.set(
        option.value,
        textMatched.filter((c) => championMatchesFilter(c, option.value)).length,
      )
    }
    return counts
  }, [textMatched])

  const filtersActive = hasActiveChampionFilters({ q: query, filter })
  const droughtLens = sort === 'drought' || filter === 'club-1000' || filter === 'two-years'

  // First champion per letter in the current order - the jump-rail targets.
  // Only meaningful while the roster is alphabetical.
  const alphabetical = sort === 'az' || sort === 'za'
  const letterTarget = useMemo(() => {
    const map = new Map<string, string>()
    if (!alphabetical) return map
    for (const c of visible) {
      const l = firstLetter(c)
      if (!map.has(l)) map.set(l, c.championId)
    }
    return map
  }, [visible, alphabetical])

  const jumpTo = (id: string) => {
    document.getElementById(`champ-${id}`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    })
  }

  const compact = density === 'compact'
  const filterLabel = CHAMPION_FILTER_OPTIONS.find((o) => o.value === filter)?.label

  return (
    <div className={`${pageContainerWide} isolate`}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-[radial-gradient(ellipse_70%_100%_at_25%_0%,color-mix(in_srgb,var(--ab-gold)_12%,transparent),transparent)]"
      />
      <PageHeader
        eyebrow="The Catalog"
        title="Champions"
        subtitle={`Browse all ${champions.length} League of Legends champions and see how their skins rank in SkinBattle community battles: ${n(totalSkins)} skins, not counting base looks.`}
      />

      <CatalogTabs
        current="/champions"
        skinCount={totalSkins}
        championCount={champions.length}
      />

      {/* Toolbar: search / sort / density / count */}
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,20rem)_12rem_auto_1fr] sm:gap-3">
        {/* Full row on phones so the field never wraps mid-toolbar */}
        <div className="ab-catalog-toolbar relative col-span-full min-w-0 sm:col-span-1">
          <FontAwesomeIcon
            icon={faMagnifyingGlass}
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 -translate-y-1/2 text-(--ab-gold)"
          />
          <input
            type="search"
            value={draft}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder="Filter champions…"
            aria-label="Filter champions"
            className="block min-h-11 w-full rounded-full border border-white/12 bg-[#0a1220]! pr-4 pl-9 text-base placeholder-grey1 sm:text-sm"
          />
        </div>
        <div className={`ab-catalog-toolbar ${catalogSort}`}>
          <Dropdown
            options={CHAMPION_SORT_OPTIONS}
            onSelect={(value) => update({ sort: value as ChampionsSort })}
            label={CHAMPION_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Sort By'}
            selectedValue={sort}
          />
        </div>
        <div className={densityTrack} role="group" aria-label="Grid density">
          <button
            onClick={() => changeDensity('comfortable')}
            aria-label="Comfortable grid"
            aria-pressed={!compact}
            title="Comfortable grid"
            className={densityButton}
          >
            <FontAwesomeIcon icon={faTableCellsLarge} className="h-4" />
          </button>
          <button
            onClick={() => changeDensity('compact')}
            aria-label="Compact grid"
            aria-pressed={compact}
            title="Compact grid"
            className={densityButton}
          >
            <FontAwesomeIcon icon={faTableCells} className="h-4" />
          </button>
        </div>
        <p
          aria-live="polite"
          className="justify-self-end whitespace-nowrap text-xs text-grey1 tabular-nums sm:text-sm"
        >
          {visible.length} of {champions.length}
        </p>
      </div>

      {/* Quick filters with live counts */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Quick filters"
          className="flex max-w-full flex-wrap gap-1.5 sm:gap-2"
        >
          {CHAMPION_FILTER_OPTIONS.map((option) => {
            const active = option.value === filter
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                onClick={() => update({ filter: option.value })}
                className={chip(active)}
              >
                {option.label}
                <span
                  className={`tabular-nums text-[11px] font-semibold ${active ? 'text-(--ab-gold)/80' : 'text-grey1'}`}
                >
                  {chipCounts.get(option.value) ?? 0}
                </span>
              </button>
            )
          })}
          {filtersActive && (
            <button type="button" onClick={clearFilters} className={chip(false)}>
              <FontAwesomeIcon icon={faXmark} className="h-3 text-(--ab-gold)" />
              Clear filters
            </button>
          )}
        </div>
        {droughtLens && (
          <Link
            to="/rankings/drought"
            className="inline-flex min-h-11 items-center text-xs font-bold text-(--ab-gold) hover:text-white sm:ml-auto sm:text-sm"
          >
            Open full Drought Index →
          </Link>
        )}
      </div>

      {/* Roster: the A–Z index is bound to the left of the grid. It starts at
          the first card, sticks while you scroll the grid, then scrolls away
          with it (so it never rides over the footer). Cards take the rest. */}
      <div className="flex items-start gap-5">
        {alphabetical && visible.length > 0 && (
          <nav
            aria-label="Jump to letter"
            onMouseLeave={() => setHoveredLetter(null)}
            className="sticky top-24 hidden shrink-0 flex-col items-center xl:flex"
          >
            {ALPHABET.map((letter, i) => {
              const target = letterTarget.get(letter)
              const d = hoveredLetter == null ? 99 : Math.abs(i - hoveredLetter)
              const scale = [2.3, 1.75, 1.4, 1.18, 1.06][d] ?? 1
              return (
                <button
                  key={letter}
                  type="button"
                  aria-disabled={!target}
                  onMouseEnter={() => setHoveredLetter(i)}
                  onClick={() => target && jumpTo(target)}
                  aria-label={`Jump to ${letter}`}
                  style={{ transform: `scale(${scale})` }}
                  className={`flex h-6 w-6 items-center justify-center font-sans text-xs font-bold leading-none motion-safe:transition-transform motion-safe:duration-150 motion-reduce:transform-none! ${
                    target
                      ? 'cursor-pointer text-(--ab-gold) hover:text-white'
                      : 'cursor-default text-grey2/60'
                  }`}
                >
                  {letter}
                </button>
              )
            })}
          </nav>
        )}

        <div className="min-w-0 flex-1">
          {visible.length === 0 ? (
            <EmptyState
              icon={faMagnifyingGlass}
              title={
                query
                  ? `No champions match “${query}”${filter !== 'all' ? ` with ${filterLabel}` : ''}`
                  : `No champions match ${filterLabel}`
              }
              message="Try a different name or filter, or reset to see the full roster."
              action={{ label: 'Reset filters', onClick: clearFilters }}
              compact
            />
          ) : (
            // Replace only the grid. Keep the toolbar and its scroll anchor in place.
            <ul
              key={density}
              className={
                compact
                  ? 'grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                  : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'
              }
            >
              {visible.map((champion) => (
                <ChampionCard
                  key={champion.championId}
                  champion={champion}
                  sort={sort}
                  compact={compact}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
