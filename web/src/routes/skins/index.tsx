import { createFileRoute, Link } from '@tanstack/react-router'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faMagnifyingGlass,
  faTableCells,
  faTableCellsLarge,
} from '@fortawesome/free-solid-svg-icons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import CatalogTabs from '~/components/CatalogTabs'
import Dropdown from '~/components/Dropdown'
import EmptyState from '~/components/EmptyState'
import ErrorState from '~/components/ErrorState'
import PageHeader from '~/components/PageHeader'
import { RouteSkeleton } from '~/components/Skeletons'
import { fetchCatalog } from '~/lib/games/serverFns'
import { btnSecondarySm } from '~/lib/ui'
import { createSearcher } from '~/lib/search'
import type { CatalogSkinEntry } from '~/lib/games/types'

const PAGE_SIZE = 60

const sortOptions = [
  { value: 'az', label: 'A → Z' },
  { value: 'za', label: 'Z → A' },
  { value: 'champion', label: 'By Champion' },
]

type Density = 'comfortable' | 'compact'
// Shared with /champions on purpose: one catalog door, one density preference.
const DENSITY_KEY = 'sb:championDensity'

export const Route = createFileRoute('/skins/')({
  // The games catalog, base looks excluded - the exact set /skins/$slug,
  // the ranking slices and the sitemap are built from, so every card here
  // links to a page that exists and the count matches every other page.
  // Both lenses of the catalog door share this one call.
  loader: async () => {
    const { skins, champions } = await fetchCatalog()
    return { skins, championCount: champions.length }
  },
  head: () => ({
    meta: [
      { title: 'All Skins | SkinBattle' },
      {
        name: 'description',
        content:
          'Every League of Legends skin in one catalog. Browse the full list by name or champion, then open any skin for its rating, rank, and price.',
      },
      ...ogMeta({
        title: 'All Skins | SkinBattle',
        description:
          'Every League of Legends skin in one catalog. Browse the full list by name or champion, then open any skin for its rating, rank, and price.',
        card: 'games',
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

function SkinCard({ skin, compact }: { skin: CatalogSkinEntry; compact: boolean }) {
  return (
    // Reserve the splash plus the caption even while the browser skips an
    // offscreen link. Its intrinsic size estimate never sizes the grid row.
    <li
      className={`card-sheen-host group relative box-content aspect-[16/9] w-full overflow-hidden bg-hextech-black/60 transition-shadow duration-150 hover:shadow-glow ${compact ? 'pb-14' : 'pb-16'}`}
    >
      <Link
        to="/skins/$slug"
        params={{ slug: skin.slug }}
        className="absolute inset-0 block [content-visibility:auto] [contain-intrinsic-size:240px]"
      >
        <span className="block aspect-[16/9] w-full overflow-hidden">
          <img
            src={skinThumb(skin.splashUrl, 768)}
            data-raw={skin.splashUrl}
            onError={fallbackToRaw}
            alt=""
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover object-[50%_16%] transition duration-500 ease-out group-hover:scale-105 group-hover:brightness-110 group-hover:saturate-[1.06]"
          />
        </span>
        <span aria-hidden className="card-sheen" />
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 outline outline-icon/25 -outline-offset-1 transition duration-300 group-hover:outline-gold2"
        />
        <span className="block px-1 py-1 sm:px-2">
          <span
            title={skin.name}
            className={`line-clamp-2 text-gold1 transition-colors duration-150 group-hover:text-gold2 ${compact ? 'min-h-8 text-xs leading-4' : 'min-h-[2.5rem] text-sm leading-snug lg:font-serif lg:font-bold'}`}
          >
            {skin.name}
          </span>
          <span className="block truncate text-xs text-grey1">
            {skin.championName}
          </span>
        </span>
      </Link>
    </li>
  )
}

// ─── page ────────────────────────────────────────────────────────────────────

function AllSkinsPage() {
  const { skins, championCount } = Route.useLoaderData()

  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const filterSkins = (value: string) => {
    setQuery(value)
    setLimit(PAGE_SIZE)
  }
  const [sortBy, setSortBy] = useState('az')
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
    () => createSearcher(skins, { keys: ['name', 'championName'] }),
    [skins],
  )

  // Search and sort the full catalog before taking the visible page.
  const visible = useMemo(() => {
    const filtered = searcher.search(query)
    switch (sortBy) {
      case 'za':
        filtered.sort((a, b) => b.name.localeCompare(a.name))
        break
      case 'champion':
        filtered.sort(
          (a, b) =>
            a.championName.localeCompare(b.championName) || a.num - b.num,
        )
        break
      default:
        filtered.sort((a, b) => a.name.localeCompare(b.name))
    }
    return filtered
  }, [searcher, query, sortBy])

  const page = visible.slice(0, limit)
  const remaining = visible.length - page.length
  const compact = density === 'compact'
  const densityBtn = (active: boolean) =>
    `flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center outline -outline-offset-1 transition duration-150 ${
      active
        ? 'bg-gold5/30 text-gold1 outline-gold2'
        : 'bg-hextech-black/40 text-grey1 outline-icon/30 hover:text-gold1 hover:outline-icon'
    }`

  return (
    <div className="container mx-auto max-w-5xl px-6 pt-28 pb-16">
      <PageHeader
        eyebrow="The catalog"
        title="All Skins"
        subtitle={`Every League of Legends skin you can own: ${skins.length.toLocaleString()} across ${championCount} champions, not counting each champion's base look. Open any one for its rating, rank, and price.`}
        className="mb-8"
      />

      <CatalogTabs current="/skins" />

      {/* Toolbar: search / sort / density - the same controls as the By
          Champion lens, so switching views doesn't switch idioms. */}
      <div className="mb-6 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,20rem)_11rem_auto_1fr] sm:gap-3">
        <div className="relative col-span-full h-10 min-w-0 sm:col-span-1">
          <FontAwesomeIcon
            icon={faMagnifyingGlass}
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 -translate-y-1/2 text-gold2"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => filterSkins(e.target.value)}
            placeholder="Filter skins…"
            aria-label="Filter skins"
            className="h-10 w-full bg-hextech-black/40 pl-9 pr-3 text-sm text-gold1 placeholder-grey1 outline outline-icon/30 -outline-offset-1 hover:outline-icon"
          />
        </div>
        <div className="h-10 min-w-0">
          <Dropdown
            options={sortOptions}
            onSelect={(value) => {
              setSortBy(value)
              setLimit(PAGE_SIZE)
            }}
            label={
              sortOptions.find((o) => o.value === sortBy)?.label ?? 'Sort By'
            }
            selectedValue={sortBy}
          />
        </div>
        <div className="flex h-10 w-21 shrink-0 gap-1" role="group" aria-label="Grid density">
          <button
            onClick={() => changeDensity('comfortable')}
            aria-label="Comfortable grid"
            aria-pressed={!compact}
            title="Comfortable grid"
            className={densityBtn(!compact)}
          >
            <FontAwesomeIcon icon={faTableCellsLarge} className="h-4" />
          </button>
          <button
            onClick={() => changeDensity('compact')}
            aria-label="Compact grid"
            aria-pressed={compact}
            title="Compact grid"
            className={densityBtn(compact)}
          >
            <FontAwesomeIcon icon={faTableCells} className="h-4" />
          </button>
        </div>
        <p className="justify-self-end whitespace-nowrap text-xs text-grey1 tabular-nums sm:text-sm">
          {page.length.toLocaleString('en-US')} of {visible.length.toLocaleString('en-US')}
        </p>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={faMagnifyingGlass}
          title={`No skins match “${query}”`}
          message="Try a different name, or clear the search to see the whole catalog."
          action={{ label: 'Clear search', onClick: () => filterSkins('') }}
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
              <button
                type="button"
                className={btnSecondarySm}
                onClick={() => setLimit((count) => count + PAGE_SIZE)}
              >
                Show more skins ({remaining.toLocaleString('en-US')} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
