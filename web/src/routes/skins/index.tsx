import { createFileRoute, Link } from '@tanstack/react-router'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowRight,
  faChevronDown,
  faMagnifyingGlass,
  faTableCells,
  faTableCellsLarge,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import CatalogTabs, { catalogSort } from '~/components/CatalogTabs'
import {
  btnChip,
  btnSecondarySm,
  densityButton,
  densityTrack,
  pageContainerWide,
  panelCard,
} from '~/lib/ui'
import Dropdown from '~/components/Dropdown'
import EmptyState from '~/components/EmptyState'
import ErrorState from '~/components/ErrorState'
import PageHeader from '~/components/PageHeader'
import { RouteSkeleton } from '~/components/Skeletons'
import { fetchSkinsCatalog } from '~/lib/games/serverFns'
import { createSearcher } from '~/lib/search'
import {
  CATALOG_PRICE_TIERS,
  SKIN_SORT_OPTIONS,
  SKIN_TRAIT_OPTIONS,
  filterAndSortSkins,
  hasActiveSkinFilters,
  normalizeSkinsSearch,
  resolveCatalogSliceBridge,
  skinCardFactLine,
  skinCardTag,
} from '~/lib/games/catalogHelpers'
import type { SkinTrait, SkinsCatalogSearch, SkinsSort } from '~/lib/games/catalogHelpers'
import type { CatalogSkinEntry, CatalogSkinLineOption } from '~/lib/games/types'

const PAGE_SIZE = 60
// Until the visitor types, the line picker shows the biggest lines only.
const LINE_TRAY_CAP = 24
const QUERY_SYNC_MS = 250

type Density = 'comfortable' | 'compact'
// Shared with /champions on purpose: one catalog door, one density preference.
const DENSITY_KEY = 'sb:championDensity'

const DESCRIPTION =
  'Every ownable League of Legends skin in one catalog. Filter by price, skin line, release year, or rarity, sort by live battle rating, then open any skin for its rank and price.'

const priceOptions = [
  { value: '', label: 'All prices' },
  ...CATALOG_PRICE_TIERS.map((tier) => ({
    value: String(tier),
    label: `${tier.toLocaleString('en-US')} RP`,
  })),
]

export const Route = createFileRoute('/skins/')({
  validateSearch: (s: Record<string, unknown>) => normalizeSkinsSearch(s),
  // The ownable catalog with live ratings, ranks, and the facet lists.
  // Every card links to a /skins/$slug page that exists.
  shouldReload: false,
  loader: () => fetchSkinsCatalog(),
  head: () => ({
    meta: [
      { title: 'All Skins | SkinBattle' },
      { name: 'description', content: DESCRIPTION },
      ...ogMeta({
        title: 'All Skins | SkinBattle',
        description: DESCRIPTION,
        imagePath: '/og/skins',
        path: '/skins',
      }),
    ],
    links: [canonicalLink('/skins')],
  }),
  pendingComponent: () => (
    <RouteSkeleton quip="Opening the wardrobe..." variant="champions" />
  ),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load the catalog" message={error.message} />
  ),
  component: AllSkinsPage,
})

// ─── catalog card ────────────────────────────────────────────────────────────

function rankBadgeClass(rank: number) {
  if (rank === 1) return 'bg-(--ab-gold) text-(--ab-base)'
  if (rank === 2) return 'bg-[#eef3fa] text-[#050a12]'
  if (rank === 3) return 'bg-[#c98a55] text-[#050a12]'
  return 'bg-[#050a12]/88 text-white outline outline-white/15 -outline-offset-1'
}

// The caption plate has one fixed height per density, and the card reserves
// exactly that below the splash, so rows never shift while art streams in.
const CAPTION = {
  comfortable: { plate: 'h-[5.75rem]', reserve: 'pb-[5.75rem]' },
  compact: { plate: 'h-[3.75rem]', reserve: 'pb-[3.75rem]' },
} as const

function SkinCard({ skin, compact }: { skin: CatalogSkinEntry; compact: boolean }) {
  const caption = CAPTION[compact ? 'compact' : 'comfortable']
  const tag = compact ? null : skinCardTag(skin)
  const elo = skin.rating === null ? null : Math.round(skin.rating).toLocaleString('en-US')
  const facts = compact ? '' : skinCardFactLine(skin)

  return (
    <li
      className={`${panelCard} ab-catalog-card card-sheen-host group relative min-w-0 overflow-hidden hover:border-(--ab-gold)/55 focus-within:border-(--ab-gold)/55 before:block before:aspect-video ${caption.reserve}`}
    >
      <Link
        to="/skins/$slug"
        params={{ slug: skin.slug }}
        className="absolute inset-0 block"
      >
        <span className="relative block aspect-video w-full overflow-hidden">
          <img
            src={skinThumb(skin.splashUrl, 768)}
            srcSet={`${skinThumb(skin.splashUrl, 360)} 360w, ${skinThumb(skin.splashUrl, 768)} 768w`}
            sizes="(max-width: 640px) 48vw, (max-width: 1024px) 32vw, 24vw"
            data-raw={skin.splashUrl}
            onErrorCapture={(event) => event.currentTarget.removeAttribute('srcset')}
            onError={fallbackToRaw}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-[50%_16%] motion-safe:transition motion-safe:duration-500 motion-safe:ease-out motion-safe:group-hover:scale-105 group-hover:brightness-110"
          />
          {skin.rank !== null && (
            <span
              className={`absolute top-1.5 left-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[11px] font-bold tabular-nums shadow-md sm:text-xs ${rankBadgeClass(skin.rank)}`}
            >
              <span className="sr-only">Rank </span>#{skin.rank.toLocaleString('en-US')}
            </span>
          )}
          {tag && (
            <span className="absolute top-1.5 right-1.5 inline-flex h-6 items-center rounded-full bg-[#050a12]/80 px-2 text-[11px] font-semibold text-(--ab-gold) outline outline-(--ab-gold)/35 -outline-offset-1">
              {tag}
            </span>
          )}
        </span>
        <span aria-hidden className="card-sheen" />
        <span
          className={`ab-skin-caption relative flex flex-col overflow-hidden ${caption.plate} ${compact ? 'px-1.5 py-1' : 'px-2 py-1.5 sm:px-2.5'}`}
        >
          <span
            title={skin.name}
            className={`line-clamp-2 font-sans font-bold tracking-tight text-white [overflow-wrap:anywhere] ${compact ? 'h-8 text-[13px] leading-4' : 'h-10 text-sm leading-5 sm:text-[15px]'}`}
          >
            {skin.name}
          </span>
          <span
            className={`mt-0.5 flex min-w-0 items-baseline justify-between gap-2 ${compact ? 'text-[11px] leading-4' : 'text-xs leading-[1.125rem]'}`}
          >
            <span className="min-w-0 truncate text-[#cbd5e5]">{skin.championName}</span>
            {elo === null ? (
              <span className="shrink-0 text-(--ab-dim)">Unrated</span>
            ) : (
              <span className="shrink-0 font-bold text-(--ab-gold) tabular-nums">
                {elo}
                {compact ? <span className="sr-only"> Elo</span> : ' Elo'}
              </span>
            )}
          </span>
          {!compact && (
            <span className="mt-0.5 block h-4 truncate text-xs leading-4 text-(--ab-dim)">
              {facts}
            </span>
          )}
        </span>
      </Link>
    </li>
  )
}

// ─── skin line picker ────────────────────────────────────────────────────────

function SkinLinePicker({
  lines,
  current,
  onPick,
}: {
  lines: CatalogSkinLineOption[]
  current: string | undefined
  onPick: (slug: string | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const byCount = useMemo(
    () => [...lines].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    [lines],
  )
  const searcher = useMemo(() => createSearcher(byCount, { keys: ['name'] }), [byCount])
  const typed = query.trim() !== ''
  const matches = typed ? searcher.search(query) : byCount.slice(0, LINE_TRAY_CAP)
  const hidden = typed ? 0 : byCount.length - matches.length
  const currentName = lines.find((l) => l.slug === current)?.name

  const pick = (slug: string | undefined) => {
    onPick(slug)
    setOpen(false)
    setQuery('')
    trigger.current?.focus()
  }

  return (
    <div ref={ref} className="col-span-full sm:col-span-1">
      <button
        ref={trigger}
        type="button"
        onClick={() => {
          setQuery('')
          setOpen((o) => !o)
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-full border px-3 text-left text-sm transition-colors duration-150 hover:border-(--ab-gold)/50 sm:w-52 md:min-h-10 ${currentName ? 'border-(--ab-gold)/55 bg-(--ab-gold)/15 text-(--ab-gold)' : 'border-white/12 bg-[#0a1220] text-[#e8ecf4]'}`}
      >
        <span className="truncate">{currentName ?? 'All skin lines'}</span>
        <FontAwesomeIcon
          icon={faChevronDown}
          className={`h-3 shrink-0 text-(--ab-gold) transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pick a skin line"
          className="animate-pop absolute inset-x-0 top-full z-30 mt-2 max-h-96 overflow-y-auto rounded-lg border border-white/12 bg-[#0b1322] p-3 shadow-2xl [overflow-wrap:anywhere] sm:right-auto sm:w-[26rem]"
        >
          <div className="relative mb-3">
            <FontAwesomeIcon
              icon={faMagnifyingGlass}
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 -translate-y-1/2 text-grey1"
            />
            <input
              autoFocus
              type="search"
              aria-label="Find a skin line"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a skin line…"
              className="min-h-11 w-full rounded-full border border-white/12 bg-[#0a1220] pl-9 pr-4 text-base text-white transition-colors hover:border-(--ab-gold)/45 placeholder:text-(--ab-dim) focus:border-(--ab-gold) focus-visible:outline-offset-[-3px]! sm:text-sm"
            />
          </div>
          <ul className="grid gap-0.5">
            {!typed && (
              <li>
                <LineOption
                  name="All skin lines"
                  active={!current}
                  onClick={() => pick(undefined)}
                />
              </li>
            )}
            {matches.map((l) => (
              <li key={l.slug}>
                <LineOption
                  name={l.name}
                  count={l.count}
                  active={l.slug === current}
                  onClick={() => pick(l.slug)}
                />
              </li>
            ))}
          </ul>
          {typed && matches.length === 0 && (
            <p className="px-3 py-2 text-sm text-grey1">
              No skin line matches "{query.trim()}".
            </p>
          )}
          {hidden > 0 && (
            <p className="px-3 pt-2 text-xs text-grey1">
              and {hidden.toLocaleString('en-US')} more, type to find them
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function LineOption({
  name,
  count,
  active,
  onClick,
}: {
  name: string
  count?: number
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 text-left text-sm transition duration-150 md:min-h-9 ${active ? 'bg-(--ab-gold)/16 font-semibold text-(--ab-gold)' : 'text-(--ab-dim) hover:bg-white/5 hover:text-white'}`}
    >
      <span className="min-w-0 truncate">{name}</span>
      {count !== undefined && (
        <span className="shrink-0 text-xs text-grey1 tabular-nums">
          {count.toLocaleString('en-US')}
        </span>
      )}
    </button>
  )
}

// ─── page ────────────────────────────────────────────────────────────────────

const chipActive = 'border-(--ab-gold)/55! bg-(--ab-gold)/15! text-(--ab-gold)!'

function AllSkinsPage() {
  const { skins, championCount, skinLines, years } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()

  const update = (patch: Partial<SkinsCatalogSearch>) =>
    navigate({
      search: (prev) => normalizeSkinsSearch({ ...prev, ...patch }),
      replace: true,
      resetScroll: false,
    })

  // Filter immediately. Router acknowledgements must not replace newer keystrokes.
  const [draft, setDraft] = useState(search.q ?? '')
  const settledQ = normalizeSkinsSearch({ q: draft }).q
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
    const q = normalizeSkinsSearch({ q: value }).q
    if (q === lastWrittenQ.current) return
    const write = () => {
      lastWrittenQ.current = q
      void update({ q })
    }
    if (q) pendingQuery.current = setTimeout(write, QUERY_SYNC_MS)
    else write()
  }

  const [facetsOpen, setFacetsOpen] = useState(false)
  const facetCount = [search.price, search.year, search.line].filter(Boolean).length
  const [density, setDensity] = useState<Density>('comfortable')
  // Read in an effect so SSR and the first client render agree.
  useEffect(() => {
    if (localStorage.getItem(DENSITY_KEY) === 'compact') setDensity('compact')
  }, [])
  const changeDensity = (d: Density) => {
    setDensity(d)
    localStorage.setItem(DENSITY_KEY, d)
  }

  const searcher = useMemo(
    () => createSearcher(skins, { keys: ['name', 'championName', 'sets'] }),
    [skins],
  )

  const live: SkinsCatalogSearch = { ...search, q: settledQ }
  const visible = useMemo(() => {
    const matchedIds = settledQ
      ? new Set(searcher.search(settledQ).map((s) => s.id))
      : undefined
    return filterAndSortSkins(skins, live, matchedIds)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skins, searcher, settledQ, search.sort, search.trait, search.price, search.line, search.year])

  // Any change to what is shown starts the grid over at one page.
  const viewKey = [settledQ, search.sort, search.trait, search.price, search.line, search.year].join('|')
  const [paging, setPaging] = useState({ key: viewKey, limit: PAGE_SIZE })
  const limit = paging.key === viewKey ? paging.limit : PAGE_SIZE
  const showMore = () => setPaging({ key: viewKey, limit: limit + PAGE_SIZE })

  const page = visible.slice(0, limit)
  const remaining = visible.length - page.length
  const compact = density === 'compact'
  const filtered = hasActiveSkinFilters(live)
  const bridge = resolveCatalogSliceBridge(live, skinLines, visible.length)
  const trait = search.trait ?? 'all'
  const sort = search.sort ?? 'az'

  const clearFilters = () => {
    clearTimeout(pendingQuery.current)
    lastWrittenQ.current = undefined
    setDraft('')
    update({ q: undefined, trait: undefined, price: undefined, line: undefined, year: undefined })
  }
  // A 1,350 RP trait and a price pick answer the same question; the newest
  // pick wins so the two never cancel each other out.
  const pickTrait = (value: SkinTrait) =>
    update(value === '1350' ? { trait: value, price: undefined } : { trait: value })
  const pickPrice = (value: string) => {
    const price = value ? Number(value) : undefined
    update(price !== undefined && trait === '1350' ? { price, trait: undefined } : { price })
  }

  const yearOptions = [
    { value: '', label: 'All years' },
    ...years.map((y) => ({ value: y, label: y })),
  ]

  return (
    <div className={`${pageContainerWide} isolate`}>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 bg-[radial-gradient(ellipse_70%_100%_at_25%_0%,color-mix(in_srgb,var(--ab-gold)_12%,transparent),transparent)]"
      />
      <PageHeader
        eyebrow="The Catalog"
        title="All Skins"
        subtitle={`Every ownable League of Legends skin: ${skins.length.toLocaleString('en-US')} across ${championCount} champions, with live battle ratings, RP prices, and skin lines.`}
      />

      <CatalogTabs
        current="/skins"
        skinCount={skins.length}
        championCount={championCount}
      />

      {/* Row 1: search / sort / density / count - the same controls as the
          By Champion lens, so switching views doesn't switch idioms. */}
      <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,20rem)_12rem_auto_1fr] sm:gap-3">
        <div className="ab-catalog-toolbar relative col-span-full min-w-0 sm:col-span-1">
          <FontAwesomeIcon
            icon={faMagnifyingGlass}
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 -translate-y-1/2 text-(--ab-gold)"
          />
          <input
            type="search"
            value={draft}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder="Filter by skin, champion, or line…"
            aria-label="Filter by skin, champion, or skin line"
            className="block min-h-11 w-full rounded-full border border-white/12 bg-[#0a1220]! pr-4 pl-9 text-base placeholder-grey1 sm:text-sm"
          />
        </div>
        <div className={`ab-catalog-toolbar ${catalogSort}`}>
          <Dropdown
            options={SKIN_SORT_OPTIONS}
            onSelect={(value) => update({ sort: value as SkinsSort })}
            label={SKIN_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Sort by'}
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
          {page.length.toLocaleString('en-US')} of {visible.length.toLocaleString('en-US')}
        </p>
      </div>

      {/* Row 2: trait chips plus the price, year, and skin line facets. */}
      <div className="relative mb-3 flex flex-wrap items-center gap-2 sm:mb-6">
        <div
          role="group"
          aria-label="Skin traits"
          className="flex min-w-0 flex-1 flex-nowrap gap-1 overflow-x-auto [scrollbar-width:none] sm:max-w-full sm:flex-none sm:flex-wrap sm:gap-2 sm:overflow-visible [&::-webkit-scrollbar]:hidden"
        >
          {SKIN_TRAIT_OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              aria-pressed={trait === o.value}
              onClick={() => pickTrait(o.value)}
              className={`${btnChip} shrink-0 whitespace-nowrap max-sm:px-2! max-sm:text-xs! max-sm:focus-visible:outline-offset-[-3px]! ${trait === o.value ? chipActive : ''}`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-controls="skin-facets"
          aria-expanded={facetsOpen}
          onClick={() => setFacetsOpen((open) => !open)}
          className={`${btnChip} shrink-0 px-2.5! text-xs! sm:hidden ${facetCount ? chipActive : ''}`}
        >
          Filters{facetCount > 0 && ` · ${facetCount}`}
          <FontAwesomeIcon icon={faChevronDown} className={`h-3 transition-transform ${facetsOpen ? 'rotate-180' : ''}`} />
        </button>
        <div
          id="skin-facets"
          className={`${facetsOpen ? 'grid' : 'hidden'} order-last w-full grid-cols-2 gap-2 sm:order-none sm:flex sm:w-auto sm:flex-wrap`}
        >
          <div className="min-w-0 sm:w-36">
            <Dropdown
              options={priceOptions}
              onSelect={pickPrice}
              label={search.price ? `${search.price.toLocaleString('en-US')} RP` : 'All prices'}
              selectedValue={search.price ? String(search.price) : ''}
            />
          </div>
          <div className="min-w-0 sm:w-32">
            <Dropdown
              options={yearOptions}
              onSelect={(value) => update({ year: value || undefined })}
              label={search.year ?? 'All years'}
              selectedValue={search.year ?? ''}
            />
          </div>
          <SkinLinePicker
            lines={skinLines}
            current={search.line}
            onPick={(line) => update({ line })}
          />
        </div>
        {filtered && (
          <button type="button" onClick={clearFilters} className={`${btnChip} max-sm:px-2! max-sm:text-xs!`}>
            <FontAwesomeIcon icon={faXmark} className="h-3.5" />
            Clear filters
          </button>
        )}
      </div>

      {bridge && visible.length > 0 && (
        <div
          className={`${panelCard} mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-(--ab-gold)/35 bg-[linear-gradient(90deg,color-mix(in_srgb,var(--ab-gold)_10%,transparent),transparent_70%)] px-4 py-3`}
        >
          <p className="min-w-0 text-sm text-[#e8ecf4]">
            <span className="font-bold text-white">Best {bridge.label} Skins</span>
            <span className="text-grey1">
              {' '}
              · {visible.length.toLocaleString('en-US')}{' '}
              {visible.length === 1 ? 'skin' : 'skins'}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/rankings/$slice"
              params={{ slice: bridge.slice }}
              className={`${btnChip} ${chipActive}`}
            >
              See {bridge.label} ranking
              <FontAwesomeIcon icon={faArrowRight} className="h-3" />
            </Link>
            {bridge.tierBoard && (
              <Link
                to="/battle/tier-drop"
                search={{ set: bridge.tierBoard }}
                className={btnChip}
              >
                Rank in Tier Drop
              </Link>
            )}
          </div>
        </div>
      )}

      {visible.length === 0 ? (
        <EmptyState
          icon={faMagnifyingGlass}
          title={settledQ ? `No skins match “${settledQ}”` : 'No skins match these filters'}
          message="Try a different search or loosen a filter, or clear them all to see the whole catalog."
          action={{ label: 'Clear filters', onClick: clearFilters }}
          compact
        />
      ) : (
        <>
          {/* The toolbar stays mounted when the grid changes density. */}
          <ul
            key={density}
            className={
              compact
                ? '-mx-3 grid grid-cols-3 gap-2 sm:mx-0 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
                : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'
            }
          >
            {page.map((skin) => (
              <SkinCard key={skin.id} skin={skin} compact={compact} />
            ))}
          </ul>
          {remaining > 0 && (
            <div className="mt-6 flex justify-center">
              <button type="button" className={btnSecondarySm} onClick={showMore}>
                Show more skins ({remaining.toLocaleString('en-US')} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
