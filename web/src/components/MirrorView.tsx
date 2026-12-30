import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faChevronDown,
  faCircleInfo,
  faFilter,
  faFire,
  faPalette,
  faRankingStar,
  faScaleUnbalanced,
  faShirt,
  faShuffle,
  faTag,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { btnGoldChamfer, btnGoldChamferSm } from '~/lib/ui'
import { championIconUrl, useDDragonVersion } from '~/lib/ddragon'
import { useAuth } from '~/lib/useAuth'
import { createSearcher } from '~/lib/search'
import type {
  ChampionCompletion,
  ContrarianTake,
  MirrorSkin,
  MirrorState,
  MirrorTier,
  TasteEntry,
  TierName,
} from '~/lib/games/types'

// The Mirror - the tier list your battles build. Lives on /profile (the
// profile IS the mirror); extracted as a view so the route stays a thin
// tab shell. Rendering is strictly read-only; the route's loader is what
// fetches state (peekUser - no user minted by looking).

// The sign-in nudge appears once the tier list is worth keeping (the design
// doc's ~20-battle conversion moment). Passive - nothing on this page gates.
const KEEP_IT_BATTLES = 20

const sectionCard =
  'ab-cut border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-5 sm:p-6'

const TIER_STYLE = {
  S: { color: 'text-[#c8aa6e]', band: '1590+', cards: 2 },
  A: { color: 'text-[#0ac8b9]', band: '1520-1589', cards: 4 },
  B: { color: 'text-[#67bcff]', band: '1480-1519', cards: 5 },
  C: { color: 'text-[#bf9aff]', band: '1410-1479', cards: 3 },
  D: { color: 'text-[#a5b6cc]', band: '<1410', cards: 2 },
} satisfies Record<TierName, { color: string; band: string; cards: number }>

const TIER_PREVIEW_LIMIT = 16

function SectionHeading({
  icon,
  title,
  sub,
}: {
  icon: typeof faRankingStar
  title: string
  sub: string
}) {
  return (
    <div className="mb-4">
      <h2 className="flex items-center gap-3 font-serif text-xl font-bold text-balance text-gold1 sm:text-2xl">
        <FontAwesomeIcon
          icon={icon}
          className="h-5 shrink-0 text-(--ab-gold)"
        />
        {title}
      </h2>
      <p className="mt-1 text-sm text-grey1">{sub}</p>
    </div>
  )
}

// ─── tier list ──────────────────────────────────────────────────────────────

// "Show names" preference - splash-only tiles by default; the name overlay is
// opt-in and persists across visits.
const NAMES_KEY = 'sb:mirror-show-names'

// Compact toolbar control, gold-lit while its state is active.
const toolbarChip = (active: boolean) =>
  `flex min-h-11 cursor-pointer items-center justify-center gap-2 border px-3 text-sm font-bold transition-colors hover:border-(--ab-gold)/70 ${
    active
      ? 'border-(--ab-gold)/70 bg-[#c8aa6e]/15 text-(--ab-gold) shadow-[inset_0_0_10px_#d4af3714]'
      : 'border-[#c8aa6e]/25 bg-[#0b1524] text-gold1'
  }`

function SkinTile({
  skin,
  tier,
  showName,
}: {
  skin: MirrorSkin
  tier: TierName
  showName: boolean
}) {
  return (
    <li
      title={`${skin.name} · ${skin.rating} · ${skin.battles} ${skin.battles === 1 ? 'battle' : 'battles'}`}
      className={TIER_STYLE[tier].color}
    >
      <Link
        to="/skins/$slug"
        params={{ slug: skin.slug }}
        className="ab-art-card card-sheen-host group relative block aspect-video min-h-11 w-full overflow-hidden border border-current/45 bg-(--ab-base) transition-colors hover:border-(--ab-gold)"
      >
        <img
          src={skinThumb(skin.splashUrl, 224)}
          data-raw={skin.splashUrl}
          onError={fallbackToRaw}
          alt={skin.name}
          loading="lazy"
          decoding="async"
          className="ab-card-art absolute inset-0 size-full object-cover"
        />
        <span className="card-sheen" aria-hidden />
        {showName && (
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black via-black/85 to-transparent px-1.5 pt-3 pb-1 text-[10px] leading-tight font-bold text-white"
          >
            {skin.name}
          </span>
        )}
        <span className="absolute top-1 right-1 hidden rounded-sm bg-[#050a12]/90 px-1 text-[10px] font-bold text-gold1 tabular-nums opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sm:block">
          {skin.rating.toLocaleString()}
        </span>
      </Link>
    </li>
  )
}

function TierRow({
  tier,
  showNames,
  filtering,
}: {
  tier: MirrorTier
  showNames: boolean
  filtering: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const count = tier.skins.length
  const collapsible = !filtering && count > TIER_PREVIEW_LIMIT
  const visible =
    collapsible && !expanded
      ? tier.skins.slice(0, TIER_PREVIEW_LIMIT)
      : tier.skins

  return (
    <div className="flex gap-2">
      <div
        className={`ab-tier-badge w-12 shrink-0 sm:w-16 ${TIER_STYLE[tier.tier].color}`}
      >
        <div className="sticky top-24 flex flex-col items-center gap-1 py-2">
          <span className="font-serif text-2xl leading-none font-extrabold sm:text-3xl">
            {tier.tier}
          </span>
          <span className="rounded-full bg-black/50 px-2 text-xs font-bold tabular-nums [text-shadow:none]">
            {count}
          </span>
        </div>
      </div>
      <div className="min-w-0 flex-1 bg-(--ab-base) p-1.5 inset-ring inset-ring-white/10 sm:p-2">
        <ul
          id={`tier-${tier.tier}`}
          className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:gap-2 md:grid-cols-7 lg:grid-cols-8"
        >
          {visible.map((s) => (
            <SkinTile
              key={s.skinId}
              skin={s}
              tier={tier.tier}
              showName={showNames}
            />
          ))}
          {count === 0 && (
            <li className="col-span-full flex min-h-12 items-center px-2 text-sm text-grey1">
              {filtering ? 'No matching skins' : 'No skins here yet'}
            </li>
          )}
        </ul>
        {collapsible && (
          <button
            type="button"
            className={`${toolbarChip(false)} mt-2 w-full scroll-mt-24`}
            aria-expanded={expanded}
            aria-controls={`tier-${tier.tier}`}
            onClick={({ currentTarget }) => {
              setExpanded(!expanded)
              // Keep the control in view when hundreds of tiles disappear above it.
              if (expanded) {
                requestAnimationFrame(() =>
                  currentTarget.scrollIntoView({ block: 'nearest' }),
                )
              }
            }}
          >
            {expanded
              ? 'Show fewer'
              : `Show all ${count} in ${tier.tier} (+${count - TIER_PREVIEW_LIMIT} more)`}
            <FontAwesomeIcon
              icon={faChevronDown}
              className={`h-3 ${expanded ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </div>
    </div>
  )
}

interface ChampionOption {
  id: string
  name: string
  count: number
}

// Searchable multi-select over the champions present in the user's rated
// skins. Selection lives in the parent; empty selection means "show all".
function ChampionFilter({
  options,
  selected,
  onToggle,
  onClear,
}: {
  options: ChampionOption[]
  selected: ReadonlySet<string>
  onToggle: (id: string) => void
  onClear: () => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  // Close if clicked outside (same pattern as Dropdown.tsx).
  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  const searcher = useMemo(
    () => createSearcher(options, { keys: ['name'] }),
    [options],
  )
  const visible = useMemo(() => searcher.search(query), [searcher, query])
  const label =
    selected.size === 0
      ? 'All champions'
      : selected.size === 1
        ? (options.find((o) => selected.has(o.id))?.name ?? '1 champion')
        : `${selected.size} champions`

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={toolbarChip(isOpen || selected.size > 0)}
      >
        <FontAwesomeIcon icon={faFilter} className="h-3.5" />
        <span className="max-w-40 truncate">{label}</span>
        <FontAwesomeIcon
          icon={faChevronDown}
          className={`h-3 transition-transform duration-300 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="absolute left-0 z-20 mt-2 w-[min(18rem,calc(100vw-2rem))] border border-(--ab-gold)/45 bg-[#080f1c] shadow-2xl">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search champions..."
            aria-label="Search champions"
            className="min-h-11 w-full border-b border-(--ab-line) bg-[#0b1524] px-3 text-gold1 placeholder:text-grey1/70 focus:border-(--ab-gold) sm:text-sm"
          />
          <ul
            role="listbox"
            aria-multiselectable
            className="max-h-56 overflow-y-auto"
          >
            {visible.map((o) => {
              const on = selected.has(o.id)
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => onToggle(o.id)}
                    className={`flex min-h-11 w-full cursor-pointer items-center gap-2.5 focus-visible:-outline-offset-2! px-3 py-2 text-left text-sm transition duration-150 ${
                      on
                        ? 'bg-gold5/30 font-semibold text-gold1'
                        : 'text-grey1 hover:bg-[#162337] hover:text-gold1'
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center outline -outline-offset-1 ${
                        on ? 'bg-gold5/40 outline-gold2/60' : 'outline-icon/40'
                      }`}
                    >
                      {on && (
                        <FontAwesomeIcon icon={faCheck} className="h-2.5" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{o.name}</span>
                    <span className="shrink-0 text-xs text-grey1/70">
                      {o.count}
                    </span>
                  </button>
                </li>
              )
            })}
            {visible.length === 0 && (
              <li className="px-3 py-3 text-sm wrap-anywhere text-grey1/70">
                No champions match "{query}"
              </li>
            )}
          </ul>
          <button
            type="button"
            onClick={onClear}
            disabled={selected.size === 0}
            className="min-h-11 w-full cursor-pointer border-t border-(--ab-line) text-sm font-semibold text-gold2 transition duration-150 hover:bg-gold5/20 disabled:cursor-default disabled:text-grey1/50 disabled:hover:bg-transparent"
          >
            Clear filter
          </button>
        </div>
      )}
    </div>
  )
}

function TierListSection({ state }: { state: MirrorState }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [showNames, setShowNames] = useState(false)
  const [howOpen, setHowOpen] = useState(false)

  // Read the persisted preference in an effect so SSR and the first client
  // render agree (same pattern as the champions grid density).
  useEffect(() => {
    try {
      if (localStorage.getItem(NAMES_KEY) === '1') setShowNames(true)
    } catch {
      // Private mode / storage disabled: default stays off.
    }
  }, [])

  const toggleNames = () => {
    const next = !showNames
    setShowNames(next)
    try {
      localStorage.setItem(NAMES_KEY, next ? '1' : '0')
    } catch {
      // Private mode / storage disabled: the toggle still works for the visit.
    }
  }

  // Champions present in the rated skins, with how many tiles each holds.
  const options = useMemo<ChampionOption[]>(() => {
    const byId = new Map<string, ChampionOption>()
    for (const t of state.tiers)
      for (const s of t.skins) {
        const o = byId.get(s.championId) ?? {
          id: s.championId,
          name: s.championName,
          count: 0,
        }
        o.count += 1
        byId.set(s.championId, o)
      }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [state.tiers])

  const filtering = selected.size > 0
  const tiers = useMemo(
    () =>
      filtering
        ? state.tiers.map((t) => ({
            ...t,
            skins: t.skins.filter((s) => selected.has(s.championId)),
          }))
        : state.tiers,
    [state.tiers, selected, filtering],
  )

  const toggleChampion = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const clearChampions = () => setSelected(new Set())

  const shown = tiers.reduce((n, t) => n + t.skins.length, 0)
  const total = state.tiers.reduce((n, t) => n + t.skins.length, 0)

  return (
    <section id="tier-list" className="animate-fade-up scroll-mt-24">
      <SectionHeading
        icon={faRankingStar}
        title="Your tier list"
        sub="Your head-to-head picks and Tier Drop boards set each skin’s rating. The highest ratings come first."
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ChampionFilter
          options={options}
          selected={selected}
          onToggle={toggleChampion}
          onClear={clearChampions}
        />
        {filtering && (
          <button
            type="button"
            onClick={clearChampions}
            className={toolbarChip(false)}
          >
            <FontAwesomeIcon icon={faXmark} className="h-3.5" />
            Clear
          </button>
        )}
        <button
          type="button"
          onClick={toggleNames}
          aria-pressed={showNames}
          className={toolbarChip(showNames)}
        >
          <FontAwesomeIcon icon={faTag} className="h-3.5" />
          Show names
        </button>
        <button
          type="button"
          onClick={() => setHowOpen(!howOpen)}
          aria-expanded={howOpen}
          aria-controls="tier-explainer"
          className={`sm:ml-auto ${toolbarChip(howOpen)}`}
        >
          <FontAwesomeIcon icon={faCircleInfo} className="h-3.5" />
          How tiers work
        </button>
      </div>

      {howOpen && (
        <div
          id="tier-explainer"
          className={`${sectionCard} mb-3 text-sm leading-relaxed text-grey1`}
        >
          <p>
            Each skin starts at 1,500. Picking it in a duel or placing it higher
            in Tier Drop earns it points. Skins you pass over lose points. A
            skin changes tiers only when its rating crosses a threshold.
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {Object.entries(TIER_STYLE).map(([tier, { color, band }]) => (
              <li
                key={tier}
                className={`rounded-full border border-current/40 bg-(--ab-base) px-3 py-1 font-bold tabular-nums ${color}`}
              >
                {tier} {band}
              </li>
            ))}
          </ul>
        </div>
      )}

      {filtering && (
        <p className="mb-3 text-xs text-grey1">
          Showing {shown} of {total} rated {total === 1 ? 'skin' : 'skins'}
        </p>
      )}

      <div className="ab-cut bg-(--ab-line) p-px">
        <div className="ab-cut flex flex-col gap-2.5 bg-[#070e1a] p-2.5 sm:p-4">
          {tiers.map((t) => (
            <TierRow
              key={t.tier}
              tier={t}
              showNames={showNames}
              filtering={filtering}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

// ─── contrarian takes ───────────────────────────────────────────────────────

function DeltaBadge({ value, label }: { value: number; label?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 flex-col items-center rounded-sm border px-3 py-1 text-lg font-extrabold tabular-nums ${
        value > 0
          ? 'border-(--ab-live)/50 bg-(--ab-live)/10 text-(--ab-live) shadow-[0_0_14px_#0ac8b91a]'
          : 'border-danger-border/60 bg-danger-surface/30 text-danger shadow-[0_0_14px_#ff64821a]'
      }`}
    >
      {value > 0 ? '+' : ''}
      {value}
      {label && <span className="text-xs font-bold">{label}</span>}
    </span>
  )
}

function TakeRow({ take }: { take: ContrarianTake }) {
  const hotter = take.gap > 0
  return (
    <li
      className={`ab-cut-sm flex flex-col gap-3 border border-l-3 border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-3 sm:flex-row sm:items-center sm:gap-4 sm:p-4 ${
        hotter ? 'border-l-(--ab-live)' : 'border-l-danger-border'
      }`}
    >
      <Link
        to="/skins/$slug"
        params={{ slug: take.slug }}
        className="group flex min-h-11 min-w-0 items-center gap-3 sm:flex-1"
      >
        <span className="ab-art-card relative w-24 shrink-0 overflow-hidden lg:w-32">
          <img
            src={skinThumb(take.splashUrl, 256)}
            data-raw={take.splashUrl}
            onError={fallbackToRaw}
            alt=""
            loading="lazy"
            decoding="async"
            className="ab-card-art aspect-video w-full object-cover"
          />
        </span>
        <span className="min-w-0 wrap-anywhere">
          <span className="block font-serif leading-snug font-bold text-gold1 transition-colors group-hover:text-(--ab-gold) lg:text-lg">
            {take.name}
          </span>
          <span className="text-sm text-grey1">{take.championName}</span>
        </span>
      </Link>
      <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3 sm:border-0 sm:pt-0 lg:gap-6">
        <p className="flex flex-col items-baseline gap-x-2 gap-y-1 text-sm text-grey1 tabular-nums md:flex-row">
          <span>
            You <b className="text-gold1">{take.personal.toLocaleString()}</b>
          </span>
          <span>
            vs Room{' '}
            <b className="text-gold1">{take.community.toLocaleString()}</b> (#
            {take.communityRank})
          </span>
        </p>
        <DeltaBadge value={take.gap} label={hotter ? 'Hotter' : 'Colder'} />
      </div>
    </li>
  )
}

// ─── taste profile ──────────────────────────────────────────────────────────

function TasteList({
  title,
  entries,
  positive,
  empty,
}: {
  title: string
  entries: TasteEntry[]
  positive: boolean
  empty: string
}) {
  return (
    <div className={`${sectionCard} relative`}>
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-0.5 bg-linear-to-r to-transparent ${positive ? 'from-(--ab-live)' : 'from-danger-border'}`}
      />
      <h3 className="mb-2 font-serif text-lg font-bold text-gold1">{title}</h3>
      {entries.length > 0 ? (
        <ul>
          {entries.map((e) => (
            <li
              key={e.id}
              className="flex min-h-12 items-center justify-between gap-3 border-b border-white/8 py-2 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="font-bold wrap-anywhere text-gold1">{e.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-grey1">
                  <span className="rounded-full border border-white/15 bg-(--ab-base) px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                    {e.kind === 'line' ? 'Skin line' : 'Champion'}
                  </span>
                  <span>{e.skinsRated} skins rated</span>
                </div>
              </div>
              <DeltaBadge value={e.delta} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-grey1">{empty}</p>
      )}
    </div>
  )
}

// ─── wardrobe completion ────────────────────────────────────────────────────

function CompletionBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? (100 * value) / max : 0
  return (
    <span className="block h-1.5 w-full bg-[#263449]" aria-hidden>
      <span
        className="block h-full bg-linear-to-r from-gold5 via-(--ab-gold) to-[#fff1be] shadow-[0_0_10px_#ffbd4a66]"
        style={{ width: `${pct}%` }}
      />
    </span>
  )
}

function catalogPercent(state: MirrorState) {
  const progress =
    state.catalogTotal > 0 ? (100 * state.skinsRated) / state.catalogTotal : 0
  // Reserve 0% and 100% for genuinely empty and complete wardrobes.
  return progress > 0 && progress < 1 ? '<1' : Math.floor(progress)
}

function WardrobeProgress({ state }: { state: MirrorState }) {
  const pct = catalogPercent(state)
  return (
    <div className={sectionCard}>
      <div className="mb-3 flex items-center justify-between gap-4 tabular-nums">
        <div className="text-sm text-grey1">
          <p className="font-bold text-gold1">
            {state.skinsRated.toLocaleString()} of{' '}
            {state.catalogTotal.toLocaleString()} skins rated
          </p>
          <p>
            {state.championsTouched} of {state.championsTotal} champions touched
          </p>
        </div>
        <span className="text-2xl font-extrabold text-(--ab-gold) sm:text-3xl">
          {pct}%
        </span>
      </div>
      <CompletionBar value={state.skinsRated} max={state.catalogTotal} />
    </div>
  )
}

function ChampionRow({
  c,
  splashUrl,
  ddVersion,
}: {
  c: ChampionCompletion
  splashUrl?: string
  ddVersion: string
}) {
  const [failedSplash, setFailedSplash] = useState<string>()
  return (
    <li>
      <Link
        to="/champions/$id"
        params={{ id: c.championId.toLowerCase() }}
        className="flex min-h-14 items-center gap-3 border border-white/10 bg-[#0a1322] px-3 py-2.5 transition hover:border-(--ab-gold)/60"
      >
        <span
          aria-hidden
          className="relative grid size-10 shrink-0 place-items-center overflow-hidden border border-(--ab-line) bg-[#0e192b] font-serif text-sm font-bold text-gold1/70"
        >
          {c.championName.slice(0, 2)}
          {splashUrl && splashUrl !== failedSplash ? (
            <img
              key={splashUrl}
              src={skinThumb(splashUrl, 160)}
              data-raw={splashUrl}
              onError={(event) => {
                if (event.currentTarget.dataset.fellBack) {
                  setFailedSplash(splashUrl)
                } else {
                  fallbackToRaw(event)
                }
              }}
              alt=""
              loading="lazy"
              className="absolute inset-0 size-full object-cover object-[50%_25%]"
            />
          ) : (
            ddVersion && (
              <img
                key={ddVersion}
                src={championIconUrl(c.championId, ddVersion)}
                alt=""
                loading="lazy"
                onError={(event) => {
                  event.currentTarget.hidden = true
                }}
                className="absolute inset-0 size-full object-cover"
              />
            )
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-sm font-bold wrap-anywhere text-gold1">
              {c.championName}
            </span>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${
                c.rated === c.total
                  ? 'bg-(--ab-gold) text-(--ab-base)'
                  : 'bg-white/10 text-grey1'
              }`}
            >
              {c.rated}/{c.total}
            </span>
          </span>
          <CompletionBar value={c.rated} max={c.total} />
        </span>
      </Link>
    </li>
  )
}

// ─── empty state ────────────────────────────────────────────────────────────

function MirrorProgress({ picks }: { picks: number }) {
  return (
    <div
      className="max-w-sm text-sm font-bold text-(--ab-gold) tabular-nums"
      aria-live="polite"
    >
      {picks} / 5 picks to {picks ? 'sharpen' : 'reveal'} your mirror
      <div className="ab-taste-meter mt-3" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} data-filled={i < picks} />
        ))}
      </div>
    </div>
  )
}

function EmptyMirror({ state }: { state: MirrorState }) {
  return (
    <>
      <section className="ab-cut animate-fade-up bg-linear-to-br from-(--ab-gold) via-[#483d2d] to-[#a48851] p-px">
        <div className="ab-cut grid items-center gap-6 bg-linear-to-br from-[#142034] to-(--ab-base) p-4 sm:p-6 md:grid-cols-[2fr_3fr] lg:gap-10 lg:p-8">
          <div>
            <h2 className="font-serif text-2xl font-bold text-gold1 lg:text-3xl">
              Your taste in skins
            </h2>
            <p className="mt-2 mb-5 leading-relaxed text-grey1">
              Pick your favorite in each duel. Your Mirror turns those picks and
              your Tier Drop boards into a personal tier list. No account
              needed.
            </p>
            <MirrorProgress picks={state.totalBattles} />
            <Link
              to="/battle"
              className={`${btnGoldChamfer} cta-sheen mt-6 w-full px-3! text-center`}
            >
              <FontAwesomeIcon icon={faShuffle} className="h-4" />
              Fight Your First Battle
            </Link>
          </div>
          <div className="grid gap-2" aria-hidden>
            {Object.entries(TIER_STYLE).map(([tier, { color, cards }]) => (
              <div key={tier} className={`flex gap-2 ${color}`}>
                <div className="ab-tier-badge grid w-10 shrink-0 place-items-center font-serif text-2xl font-extrabold lg:w-14">
                  {tier}
                </div>
                <div className="grid min-w-0 flex-1 grid-cols-5 gap-1 bg-[#050a12]/70 p-1.5 inset-ring inset-ring-white/10 sm:gap-2">
                  {Array.from({ length: cards }, (_, i) => (
                    <div
                      key={i}
                      className="ab-mystery card-sheen-host relative grid h-8 min-w-0 place-items-center overflow-hidden font-serif text-lg font-bold sm:h-auto sm:aspect-video"
                    >
                      ?
                      <span className="card-sheen" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-label="Wardrobe completion"
        className="animate-fade-up mt-6"
      >
        <WardrobeProgress state={state} />
      </section>
    </>
  )
}

// ─── view ───────────────────────────────────────────────────────────────────

const MIRROR_LINKS = [
  ['#tier-list', 'Tier list'],
  ['#contrarian', 'Takes'],
  ['#taste', 'Taste'],
  ['#wardrobe', 'Wardrobe'],
] as const

function MirrorHero({ state }: { state: MirrorState }) {
  const topTier = state.tiers.find((tier) => tier.skins.length > 0)
  const topSkin = topTier?.skins[0]
  const pct = catalogPercent(state)
  const stats = [
    { label: 'Battles Cast', value: state.totalBattles },
    {
      label: 'Skins Rated',
      value: state.skinsRated,
      total: state.catalogTotal,
    },
    {
      label: 'Champions',
      value: state.championsTouched,
      total: state.championsTotal,
    },
  ]

  return (
    <section className="ab-cut animate-fade-up mb-6 bg-linear-to-br from-(--ab-gold) via-[#483d2d] to-[#a48851] p-px">
      <div className="ab-cut relative isolate overflow-hidden bg-linear-to-br from-[#142034] via-[#0c1626] to-(--ab-base) p-5 sm:p-7">
        {topSkin && (
          <img
            aria-hidden
            alt=""
            src={skinThumb(topSkin.splashUrl, 96, 65)}
            className="ab-aura absolute inset-y-0 right-0 -z-10 h-full w-full object-cover md:w-2/3"
          />
        )}
        <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
          <div className="grid min-w-0 gap-4">
            <h2 className="text-xs font-extrabold tracking-[0.18em] text-(--ab-gold) uppercase sm:text-sm">
              Personal archive
            </h2>
            {state.totalBattles > 0 && state.totalBattles < 5 && (
              <MirrorProgress picks={state.totalBattles} />
            )}
            <dl className="grid grid-cols-3 gap-2 sm:gap-3">
              {stats.map(({ label, value, total }) => (
                <div
                  key={label}
                  className="bg-[#070e1a]/90 px-1 py-3 text-center inset-ring inset-ring-(--ab-line) sm:py-4"
                >
                  <dt className="text-xs font-bold text-grey1 sm:text-sm">
                    {label}
                  </dt>
                  <dd className="mt-1 text-xl font-extrabold wrap-anywhere text-gold1 tabular-nums sm:text-2xl lg:text-3xl">
                    {value.toLocaleString()}
                    {total !== undefined && (
                      <span className="block text-xs font-medium text-grey1 sm:text-sm">
                        of {total.toLocaleString()}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="hidden gap-2 md:grid">
              <div className="flex items-center justify-between text-xs text-grey1">
                Catalog progress
                <span className="font-bold text-(--ab-gold) tabular-nums">
                  {pct}%
                </span>
              </div>
              <CompletionBar value={state.skinsRated} max={state.catalogTotal} />
            </div>
            <div>
              <Link
                to="/battle"
                className={`${btnGoldChamferSm} cta-sheen w-full sm:w-auto`}
              >
                <FontAwesomeIcon icon={faShuffle} className="h-4" />
                Keep Battling
              </Link>
              <nav
                aria-label="Mirror sections"
                className="mt-2 flex flex-wrap justify-between gap-x-1 sm:justify-start sm:gap-x-4"
              >
                {MIRROR_LINKS.map(([href, label]) => (
                  <a
                    key={href}
                    href={href}
                    className="flex min-h-11 items-center px-1 text-sm font-bold text-gold1 transition-colors hover:text-(--ab-gold) hover:underline"
                  >
                    {label}
                  </a>
                ))}
              </nav>
            </div>
          </div>
          {topSkin && topTier && (
            <Link
              to="/skins/$slug"
              params={{ slug: topSkin.slug }}
              className="ab-cut-sm ab-art-card card-sheen-host relative min-w-0 overflow-hidden border border-(--ab-line) bg-[#070e1a] focus-visible:-outline-offset-4!"
            >
              <div className="relative overflow-hidden">
                <img
                  src={topSkin.splashUrl}
                  alt=""
                  className="ab-card-art aspect-video w-full object-cover"
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-linear-to-b from-black/85 to-transparent p-3 pb-8">
                  <span className="text-shadow-hero text-xs font-extrabold tracking-widest text-(--ab-gold) uppercase">
                    #1 Your top skin
                  </span>
                  <span
                    className={`ab-tier-badge rounded-full px-3 py-1 text-xs font-extrabold ${TIER_STYLE[topTier.tier].color}`}
                  >
                    {topTier.tier} Tier
                  </span>
                </div>
                <span className="card-sheen" aria-hidden />
              </div>
              <div className="flex items-center justify-between gap-3 p-3 sm:p-4">
                <div className="min-w-0">
                  <h3 className="font-serif leading-snug font-bold wrap-anywhere text-gold1 lg:text-lg">
                    {topSkin.name}
                  </h3>
                  <p className="text-sm text-grey1">{topSkin.championName}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-extrabold text-(--ab-gold) tabular-nums">
                    {topSkin.rating.toLocaleString()}
                  </p>
                  <p className="text-xs text-grey1">Personal Elo</p>
                </div>
              </div>
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}

function KeepItBanner({ battles }: { battles: number }) {
  const { login } = useAuth()
  return (
    <section className="ab-cut mb-8 flex flex-col justify-between gap-4 border border-gold2/60 bg-linear-to-r from-gold5/30 via-[#080f1c] to-gold5/20 p-5 md:flex-row md:items-center">
      <p className="text-sm text-grey1 md:text-base">
        <FontAwesomeIcon icon={faFire} className="mr-2 h-4 text-gold2" />
        <b className="text-gold1">
          Your tier list is taking shape, {battles.toLocaleString()} battles in.
        </b>{' '}
        Right now it lives in this browser. Create an account to keep it.
      </p>
      <button
        onClick={login}
        className={`${btnGoldChamferSm} cta-sheen shrink-0 whitespace-nowrap`}
      >
        Keep my tier list
      </button>
    </section>
  )
}

export default function MirrorView({ state }: { state: MirrorState }) {
  const ddVersion = useDDragonVersion()
  const topSplashByChampion = useMemo(() => {
    const splashes = new Map<string, string>()
    // Tiers and their skins are both ordered highest first.
    for (const tier of state.tiers) {
      for (const { championId, splashUrl } of tier.skins) {
        if (!splashes.has(championId)) splashes.set(championId, splashUrl)
      }
    }
    return splashes
  }, [state.tiers])
  if (state.skinsRated === 0) {
    return <EmptyMirror state={state} />
  }

  return (
    <>
      <MirrorHero state={state} />

      {state.tier === 'guest' && state.totalBattles >= KEEP_IT_BATTLES && (
        <KeepItBanner battles={state.totalBattles} />
      )}

      <TierListSection state={state} />

      <section id="contrarian" className="animate-fade-up mt-12 scroll-mt-24">
        <SectionHeading
          icon={faScaleUnbalanced}
          title="Your most contrarian takes"
          sub="Where you and the community disagree the hardest, in both directions."
        />
        {state.contrarian.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {state.contrarian.map((t) => (
              <TakeRow key={t.skinId} take={t} />
            ))}
          </ul>
        ) : (
          <div className={sectionCard}>
            <p className="text-sm text-grey1">
              No verdicts yet. A take counts once you've fought a skin at least
              twice and the community has fought it at least 8 times. Keep
              battling and check back as the room fills in.
            </p>
          </div>
        )}
      </section>

      <section id="taste" className="animate-fade-up mt-12 scroll-mt-24">
        <SectionHeading
          icon={faPalette}
          title="Taste profile"
          sub="Skin lines and champions you rate well above or below your own average."
        />
        {state.tasteOver.length > 0 || state.tasteUnder.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TasteList
              title="You over-index on"
              entries={state.tasteOver}
              positive
              empty="No clear favorites yet. Battle more skins from the same champions."
            />
            <TasteList
              title="You under-index on"
              entries={state.tasteUnder}
              positive={false}
              empty="Nothing you're notably cold on, yet."
            />
          </div>
        ) : (
          <div className={sectionCard}>
            <p className="text-sm text-grey1">
              Your profile needs at least two rated skins from the same skin
              line or champion before a pattern counts. Keep battling. The
              matchmaker will get you there.
            </p>
          </div>
        )}
      </section>

      <section id="wardrobe" className="animate-fade-up mt-12 scroll-mt-24">
        <SectionHeading
          icon={faShirt}
          title="Wardrobe completion"
          sub="See how much of each champion’s wardrobe you’ve rated."
        />
        <WardrobeProgress state={state} />
        <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {state.completion.map((c) => (
            <ChampionRow
              key={c.championId}
              c={c}
              splashUrl={topSplashByChampion.get(c.championId)}
              ddVersion={ddVersion}
            />
          ))}
        </ul>
        {state.completionMore > 0 && (
          <p className="mt-3 text-sm text-grey1">
            …and {state.completionMore} more champions you've touched.
          </p>
        )}
      </section>

      <div className="mt-12 flex flex-wrap items-center gap-3">
        <Link
          to="/battle"
          className={`${btnGoldChamferSm} cta-sheen w-full sm:w-auto`}
        >
          <FontAwesomeIcon icon={faShuffle} className="h-4" />
          Keep battling
        </Link>
      </div>
    </>
  )
}
