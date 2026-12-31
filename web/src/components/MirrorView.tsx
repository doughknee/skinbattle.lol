import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link } from '@tanstack/react-router'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCircleInfo,
  faCopy,
  faCrown,
  faFire,
  faLayerGroup,
  faPalette,
  faRankingStar,
  faScaleUnbalanced,
  faShieldHalved,
  faShirt,
  faShuffle,
  faTag,
} from '@fortawesome/free-solid-svg-icons'
import { tabDockPill } from '~/components/TabDock'
import {
  btnChip,
  btnPrimary,
  btnPrimarySm,
  btnSecondarySm,
  eyebrowClass,
  panelCard,
  panelCardGold,
  sectionTitleClass,
} from '~/lib/ui'
import { useAuth } from '~/lib/useAuth'
import { createSearcher } from '~/lib/search'
import { toast } from '~/components/Toaster'
import { fetchMirrorTierPage } from '~/lib/games/serverFns'
import { MIRROR_PAGE_SIZE as PAGE_SIZE } from '~/lib/games/types'
import type { ContrarianTake, MirrorGroupPreview, MirrorState, TasteEntry, TierName } from '~/lib/games/types'
import MirrorSkinModal from './mirror/MirrorSkinModal'
import {
  copyText,
  fmt,
  groupSorts,
  indexMirror,
  redditList,
  roomGap,
  signed,
  skinSorts,
  TIERS,
  TIER_STYLE,
  type Group,
  type MirrorIndex,
  type Page,
  type Scope,
  type Skin,
} from './mirror/mirrorUtils'

const KEEP_IT_BATTLES = 20
const NAMES_KEY = 'sb:mirror-show-names'
const FULL_BOARD_LIMIT = 30
const heroGlow = 'animate-fade-up overflow-hidden bg-radial-[ellipse_at_top] from-(--ab-gold)/15 to-transparent to-75%'
const sectionCard = `${panelCard} p-5 sm:p-6`
const artCard = `${panelCard} ab-art-card relative min-h-11 cursor-pointer overflow-hidden text-left transition-colors hover:border-(--ab-gold)/45 after:hidden focus-visible:-outline-offset-4!`
const toggleChip = (active: boolean) =>
  active ? `${btnChip} border-(--ab-gold)/60! bg-(--ab-gold)/15! text-(--ab-gold)!` : btnChip
const grid = 'grid grid-cols-2 gap-2.5 sm:gap-4 md:grid-cols-4'
const shelves = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3'
const LENSES = [
  { lens: 'highlights', label: 'Highlights', icon: faCrown },
  { lens: 'champion', label: 'By Champion', icon: faShieldHalved },
  { lens: 'line', label: 'By Skin Line', icon: faLayerGroup },
  { lens: 'tier', label: 'Browse by Tier', icon: faRankingStar, tier: 'S' },
] as const

// The same navigation actions are available from every skin and board.
const MirrorContext = createContext<{
  index: MirrorIndex
  totals: Record<TierName, number>
  requestRows: (count: number) => void
  navigate: (page: Page) => void
  inspect: (skin: Skin) => void
} | null>(null)
function useMirror() {
  const value = useContext(MirrorContext)
  if (!value) throw new Error('Mirror controls need a Mirror provider')
  return value
}

function SkinCard({
  skin,
  rank,
  detailed = false,
  compact = false,
}: {
  skin: Skin
  rank?: number
  detailed?: boolean
  compact?: boolean
}) {
  const { inspect } = useMirror()
  const gap = roomGap(skin)
  return (
    <button
      onClick={() => inspect(skin)}
      className={`${artCard} flex min-w-0 flex-col`}
    >
      <span className="relative block aspect-video w-full overflow-hidden">
        <img
          src={skinThumb(skin.splashUrl, 420)}
          data-raw={skin.splashUrl}
          onError={fallbackToRaw}
          alt=""
          loading="lazy"
          decoding="async"
          className="ab-card-art size-full object-cover"
        />
        {rank && (
          <span
            className={`absolute top-1.5 left-1.5 rounded-full bg-(--ab-base)/90 px-2 py-1 text-xs font-extrabold ${rank <= 3 ? 'text-(--ab-gold)' : 'text-white'}`}
          >
            #{rank}
          </span>
        )}
        {detailed && gap !== null && (
          <span className="absolute top-1.5 left-1.5 rounded-full bg-(--ab-base)/95 px-2 py-1 text-xs font-bold text-grey1">
            <b className={gap < 0 ? 'text-danger' : 'text-(--ab-live)'}>{signed(gap)}</b> vs Room
          </span>
        )}
      </span>
      <span className="flex w-full flex-1 flex-col gap-1.5 p-2.5 wrap-anywhere sm:p-3">
        <strong
          className={`font-sans text-sm leading-snug font-bold tracking-tight text-white ${compact ? '' : 'sm:text-base'}`}
        >
          {skin.name}
        </strong>
        <span className="mt-auto flex flex-wrap justify-between gap-x-1 gap-y-0.5 text-xs text-grey1">
          <span>{skin.championName}</span>
          <b className="text-(--ab-gold) tabular-nums">{fmt(skin.rating)} Elo</b>
        </span>
        {detailed && (
          <span className="text-xs text-grey1">
            {fmt(skin.battles)} {skin.battles === 1 ? 'battle' : 'battles'}
          </span>
        )}
      </span>
    </button>
  )
}

function GroupCard({ group: g, completion = false }: { group: Group | MirrorGroupPreview; completion?: boolean }) {
  const { navigate } = useMirror()
  const cover = 'cover' in g ? g.cover : g.skins[0]
  const rated = 'rated' in g ? g.rated : g.skins.length
  const champion = g.kind === 'champion'
  const complete = champion && rated === g.total
  return (
    <button
      className={`${artCard} grid grid-cols-[29%_1fr] items-stretch gap-3`}
      onClick={() => navigate({ lens: g.kind, id: g.id })}
    >
      <span
        aria-hidden
        className="relative grid min-h-24 place-items-center overflow-hidden bg-[#0e192b] font-sans text-xl font-bold text-white/70"
      >
        {g.name.slice(0, 2)}
        <img
          key={cover.skinId}
          src={skinThumb(cover.splashUrl, 280)}
          data-raw={cover.splashUrl}
          onError={(event) => {
            if (event.currentTarget.dataset.fellBack) event.currentTarget.hidden = true
            else fallbackToRaw(event)
          }}
          alt=""
          loading="lazy"
          className="ab-card-art absolute inset-0 size-full object-cover object-[50%_25%]"
        />
      </span>
      <span className="flex min-w-0 flex-col justify-center gap-2 py-3 pr-3">
        <span className="flex items-center justify-between gap-1.5">
          <strong className="font-sans leading-snug font-bold tracking-tight wrap-anywhere text-white">{g.name}</strong>
          {g.counts.S > 0 && (
            <span className="ab-tier-badge shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-(--ab-gold)">
              S {g.counts.S}
            </span>
          )}
        </span>
        <span
          className={`w-fit rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${complete ? 'bg-(--ab-gold)/10 text-(--ab-gold)' : 'bg-white/5 text-grey1'}`}
        >
          {champion
            ? `${rated}/${g.total} rated${complete ? ' · 100%' : ''}`
            : `${rated} rated · ${fmt(Math.round(g.average))} avg Elo`}
        </span>
        {completion ? (
          <CompletionBar value={rated} max={g.total} />
        ) : (
          <span aria-hidden className="flex h-1.5 overflow-hidden rounded-full">
            {TIERS.map((t) => (
              <span
                key={t}
                className={`bg-current ${TIER_STYLE[t].color}`}
                style={{ flex: g.counts[t] }}
              />
            ))}
          </span>
        )}
      </span>
    </button>
  )
}

function HowTiersWork() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button aria-expanded={open} onClick={() => setOpen(!open)} className={toggleChip(open)}>
        <FontAwesomeIcon icon={faCircleInfo} /> How tiers work
      </button>
      {open && (
        <div className={`${sectionCard} order-last w-full text-sm leading-relaxed text-grey1`}>
          Each skin starts at 1,500. Picking it in a duel or placing it higher in Tier Drop earns it
          points. Skins you pass over lose points.
          <ul className="mt-3 flex flex-wrap gap-2">
            {TIERS.map((t) => (
              <li
                key={t}
                className={`flex min-h-11 items-center rounded-full border border-current/40 bg-(--ab-base) px-3 font-bold tabular-nums ${TIER_STYLE[t].color}`}
              >
                {t} {TIER_STYLE[t].band}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function TierBoard({ skins, title }: { skins: Skin[]; title: string }) {
  const { inspect } = useMirror()
  const [showNames, setShowNames] = useState(true)
  useEffect(() => {
    try {
      setShowNames(localStorage.getItem(NAMES_KEY) !== '0')
    } catch {
      /* Storage is optional. */
    }
  }, [])
  function toggleNames() {
    setShowNames(!showNames)
    try {
      localStorage.setItem(NAMES_KEY, showNames ? '0' : '1')
    } catch {
      /* Keep the in-memory preference. */
    }
  }
  async function copy() {
    if (await copyText(redditList(title, skins))) toast('Copied! Ready to paste', 'success')
    else toast('Could not copy. Check clipboard access and try again.', 'error')
  }
  return (
    <>
      <div className="my-4 flex flex-wrap items-center gap-2">
        <button className={toggleChip(showNames)} onClick={toggleNames} aria-pressed={showNames}>
          <FontAwesomeIcon icon={faTag} /> Show names
        </button>
        <HowTiersWork />
        <button
          onClick={copy}
          className={`${btnPrimarySm} w-full sm:ml-auto sm:w-auto`}
        >
          <FontAwesomeIcon icon={faCopy} /> Copy Reddit Tier List
        </button>
      </div>
      <div className={panelCard}>
        <div className="grid gap-2 p-2 sm:gap-2.5 sm:p-4">
          {TIERS.map((t) => {
            const list = skins.filter((s) => s.tier === t)
            return (
              <div key={t} className={`flex gap-1.5 sm:gap-2 ${TIER_STYLE[t].color}`}>
                <div className="ab-tier-badge flex w-11 shrink-0 flex-col items-center justify-center gap-1 rounded-lg py-1 sm:w-16">
                  <span className="font-serif text-2xl leading-none font-extrabold sm:text-3xl">
                    {t}
                  </span>
                  <span className="rounded-full bg-black/50 px-2 text-xs font-bold tabular-nums [text-shadow:none]">
                    {list.length}
                  </span>
                </div>
                <div className="grid min-h-16 min-w-0 flex-1 grid-cols-3 content-center gap-1.5 rounded-lg bg-(--ab-base) p-1.5 inset-ring inset-ring-white/10 sm:grid-cols-5 lg:grid-cols-7">
                  {list.length === 0 && (
                    <span className="col-span-full pl-2 text-sm text-grey1">
                      No skins in this tier
                    </span>
                  )}
                  {list.map((s) => (
                    <button
                      key={s.skinId}
                      onClick={() => inspect(s)}
                      title={`${s.name} · ${fmt(s.rating)} Elo`}
                      aria-label={s.name}
                      className={`${artCard} aspect-video w-full`}
                    >
                      <img
                        src={skinThumb(s.splashUrl, 280)}
                        data-raw={s.splashUrl}
                        onError={fallbackToRaw}
                        alt=""
                        loading="lazy"
                        className="ab-card-art absolute inset-0 size-full object-cover"
                      />
                      {showNames && (
                        <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black via-black/85 to-transparent px-1 pt-3 pb-1 font-sans text-[10px] leading-tight font-bold tracking-tight text-white sm:text-xs">
                          <span className="line-clamp-2">{s.name}</span>
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

function FocusedBoard({ group: g }: { group: Group }) {
  const { index, navigate } = useMirror()
  const champion = g.kind === 'champion'
  const list = index[g.kind]
  const pos = list.indexOf(g)
  const neighbors = [...list.slice(pos + 1), ...list.slice(0, Math.max(0, pos))].slice(0, 3)
  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2">
        <button onClick={() => navigate({ lens: g.kind })} className={btnChip}>
          ← All {champion ? 'Champions' : 'Skin Lines'}
        </button>
        {neighbors.map((item) => (
          <button
            key={item.id}
            className={btnChip}
            onClick={() => navigate({ lens: g.kind, id: item.id })}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className={eyebrowClass}>{champion ? 'Champion' : 'Skin line'} tier list</p>
          <h2 className={`${sectionTitleClass} mt-1 wrap-anywhere`}>{g.name}</h2>
        </div>
        <div className="w-full text-sm text-grey1 tabular-nums sm:w-60">
          <p className="mb-2">
            <b className="text-white">
              {g.skins.length}
              {champion && ` / ${g.total}`} rated
            </b>{' '}
            · {fmt(Math.round(g.average))} avg Elo
          </p>
          {champion && <CompletionBar value={g.skins.length} max={g.total} />}
        </div>
      </div>
      <TierBoard title={g.name} skins={g.skins} />
      {champion && (
        <div className="mt-5 flex flex-wrap gap-2">
          <Link
            to="/battle"
            search={{ champion: g.id.toLowerCase() }}
            className={`${btnSecondarySm} w-full py-2 text-center sm:w-auto`}
          >
            Battle more {g.name}
          </Link>
          <Link
            to="/champions/$id"
            params={{ id: g.id.toLowerCase() }}
            className={`${btnSecondarySm} w-full py-2 text-center sm:w-auto`}
          >
            Community {g.name} rankings
          </Link>
        </div>
      )}
    </>
  )
}

const skinKeys: (keyof Skin)[] = ['name', 'championName', 'lines']
const groupKeys: (keyof Group)[] = ['name']

function Browser<T>({
  items,
  keys,
  sorts,
  placeholder,
  render,
  empty,
  total = items.length,
  requestRows,
}: {
  items: T[]
  keys: (keyof T & string)[]
  sorts: Record<string, (a: T, b: T) => number>
  placeholder: string
  render: (item: T) => ReactNode
  empty: string
  total?: number
  requestRows?: (count: number) => void
}) {
  const paged = !!requestRows
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState(Object.keys(sorts)[0])
  const [limit, setLimit] = useState<number>(PAGE_SIZE)
  // Search and non-default sorts need the complete tier. Normal browsing
  // only requests the visible page, preserving keyboard focus on expansion.
  const needsAll = !!query || sort !== Object.keys(sorts)[0]
  const target = needsAll ? total : Math.min(limit, total)
  const loading = target > items.length && paged
  useEffect(() => {
    requestRows?.(target)
  }, [requestRows, target])
  const results = useRef<HTMLDivElement>(null)
  const focusAfterLoad = useRef<number | null>(null)
  useEffect(() => {
    const firstNew = focusAfterLoad.current
    if (firstNew === null || loading) return
    focusAfterLoad.current = null
    const card = results.current?.children.item(firstNew)
    if (card instanceof HTMLElement) card.focus()
  }, [limit, loading])
  const searcher = useMemo(() => createSearcher(items, { keys }), [items, keys])
  const matches = useMemo(
    () => searcher.search(query).sort(sorts[sort]),
    [query, searcher, sort, sorts],
  )
  const shown = paged ? matches.slice(0, limit) : matches
  const count = query ? matches.length : total
  const remaining = count - shown.length
  const counter = loading ? 'Loading skins…' : `Showing ${shown.length} of ${count}`
  const field =
    'min-h-11 min-w-0 w-full rounded-full border border-white/12 bg-[#0b1524] px-4 text-white transition-colors hover:border-(--ab-gold)/45 focus:border-(--ab-gold) sm:text-sm'
  if (!items.length) return <p className={`${sectionCard} text-grey1`}>{empty}</p>
  return (
    <>
      <div className="ab-catalog-toolbar grid gap-2 sm:grid-cols-[1fr_13rem]">
        <input
          type="search"
          aria-label={placeholder}
          placeholder={placeholder}
          className={`${field} placeholder:text-sm placeholder:text-grey1`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        />
        <select
          aria-label="Sort"
          className={field}
          value={sort}
          onChange={(e) => {
            setSort(e.target.value)
            setLimit(PAGE_SIZE)
          }}
        >
          {Object.keys(sorts).map((label) => (
            <option key={label}>{label}</option>
          ))}
        </select>
      </div>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <span role="status" className="text-sm text-grey1 tabular-nums">
          {counter}
        </span>
        {paged && <HowTiersWork />}
      </div>
      {loading && needsAll ? null : !shown.length ? (
        <p className={sectionCard}>No matches. Try another search.</p>
      ) : (
        <div ref={results} className={paged ? grid : shelves}>{shown.map(render)}</div>
      )}
      {paged && !loading && shown.length > 0 && (
        <div className="mt-5 grid justify-items-center gap-2 text-sm text-grey1">
          {counter}
          {remaining > 0 && (
            <button
              className={btnSecondarySm}
              onClick={() => {
                focusAfterLoad.current = shown.length
                setLimit((n) => n + PAGE_SIZE)
              }}
            >
              Load {Math.min(PAGE_SIZE, remaining)} more
            </button>
          )}
        </div>
      )}
    </>
  )
}

function GroupLens({ kind, id }: { kind: Scope; id?: string }) {
  const { index } = useMirror()
  const champion = kind === 'champion'
  const group = id && index.maps[kind].get(id)
  if (group) return <FocusedBoard group={group} />
  return (
    <>
      <h2 className={`${sectionTitleClass} mb-4`}>{champion ? 'Champions' : 'Skin lines'}</h2>
      <Browser<Group>
        key={kind}
        items={index[kind]}
        keys={groupKeys}
        sorts={groupSorts[kind]}
        placeholder={champion ? 'Find a champion…' : 'Find a skin line…'}
        render={(g) => <GroupCard key={g.id} group={g} />}
        empty={
          champion
            ? 'Battle to rate your first champion.'
            : 'Rate at least two skins from the same line to unlock its tier board.'
        }
      />
    </>
  )
}

function TierExplorer({ tier }: { tier: TierName }) {
  const { index, navigate, totals, requestRows } = useMirror()
  return (
    <>
      <h2 className={`${sectionTitleClass} mb-4`}>Browse by Tier</h2>
      <div role="group" aria-label="Choose tier" className="mb-4 grid grid-cols-5 gap-1.5 sm:gap-3">
        {TIERS.map((t) => (
          <button
            key={t}
            aria-pressed={t === tier}
            onClick={() => navigate({ lens: 'tier', tier: t })}
            className={`flex min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full border py-1 text-xs font-semibold tabular-nums hover:border-current sm:flex-row sm:gap-2 sm:text-sm ${TIER_STYLE[t].color} ${tier === t ? 'ab-tier-badge' : 'border-white/15 bg-[#0b1524]'}`}
          >
            <b className="font-serif text-lg font-extrabold">{t}</b> ({totals[t]})
          </button>
        ))}
      </div>
      <Browser<Skin>
        key={tier}
        items={index.tiers[tier]}
        keys={skinKeys}
        sorts={skinSorts}
        total={totals[tier]}
        requestRows={requestRows}
        placeholder="Search skin, champion, or skin line…"
        render={(s) => <SkinCard key={s.skinId} skin={s} detailed />}
        empty={`No skins in ${tier} tier yet. Pick another tier to explore.`}
      />
    </>
  )
}

function Highlights({ state }: { state: MirrorState }) {
  const { index, navigate, totals } = useMirror()
  const { S, D } = index.tiers
  const fame = S.length ? S.slice(0, 12) : index.all.slice(0, 8)
  const fallbackTier = index.all[0]?.tier ?? 'A'
  const lowest = state.lowest
  return (
    <>
      {state.skinsRated <= FULL_BOARD_LIMIT ? (
        <>
          <h2 className={sectionTitleClass}>Your full tier list</h2>
          <TierBoard title="My SkinBattle" skins={index.all} />
        </>
      ) : (
        <>
          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className={`${eyebrowClass} mb-1 flex items-center gap-2`}>
                  <FontAwesomeIcon icon={faCrown} />
                  {S.length ? 'S Tier' : 'Top rated so far'}
                </p>
                <h2 className={sectionTitleClass}>Hall of Fame</h2>
              </div>
              <button
                className={btnChip}
                onClick={() => navigate({ lens: 'tier', tier: S.length ? 'S' : fallbackTier })}
              >
                {S.length ? `See all ${totals.S} S-tier →` : `Browse ${fallbackTier}-tier →`}
              </button>
            </div>
            <div className={grid}>
              {fame.map((skin, i) => (
                <SkinCard key={skin.skinId} skin={skin} rank={i + 1} />
              ))}
            </div>
          </section>
          <section className="mt-10 border-t border-(--ab-line) pt-7">
            <p className={eyebrowClass}>Most rated</p>
            <h2 className={`${sectionTitleClass} mt-1`}>Jump to a tier board</h2>
            {(['champion', 'line'] as const).map(
              (kind) =>
                state.mostRated[kind].length > 0 && (
                  <div key={kind} className="mt-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="font-sans text-lg font-bold tracking-tight text-white">
                        {kind === 'champion' ? 'Champions' : 'Skin lines'}
                      </h3>
                      <button className={btnChip} onClick={() => navigate({ lens: kind })}>
                        Browse all →
                      </button>
                    </div>
                    <div className={shelves}>
                      {state.mostRated[kind].map((g) => (
                        <GroupCard key={g.id} group={g} />
                      ))}
                    </div>
                  </div>
                ),
            )}
          </section>
          <section className="mt-10 border-t border-(--ab-line) pt-7">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className={eyebrowClass}>Lowest rated</p>
                <h2 className={`${sectionTitleClass} mt-1`}>Bottom of the Barrel</h2>
              </div>
              {D.length > 8 && (
                <button className={btnChip} onClick={() => navigate({ lens: 'tier', tier: 'D' })}>
                  See all {totals.D} D-tier →
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {lowest.map((s) => (
                <SkinCard key={s.skinId} skin={s} compact />
              ))}
            </div>
          </section>
        </>
      )}
      <Insights state={state} />
    </>
  )
}

function Distribution() {
  const { totals, navigate } = useMirror()
  const open = (tier: TierName) => navigate({ lens: 'tier', tier })
  return (
    <div>
      <div className="flex items-center justify-between gap-1 text-xs text-grey1">
        <strong className="font-sans text-sm font-bold tracking-tight text-white">Tier distribution</strong>
        Pick a tier to explore
      </div>
      <div aria-hidden className="my-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-(--ab-base)">
        {TIERS.map((t) => (
          <span
            key={t}
            style={{ flex: totals[t] }}
            className={`bg-current shadow-[inset_0_2px_#fff4,inset_-1px_-2px_#050a1244] ${TIER_STYLE[t].color}`}
          />
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1 sm:gap-2">
        {TIERS.map((t) => (
          <button
            key={t}
            aria-label={`Browse ${t} tier (${totals[t]} skins)`}
            className={`rounded-full ab-tier-badge flex min-h-11 cursor-pointer items-center justify-center gap-1 text-xs font-bold tabular-nums hover:brightness-125 sm:gap-2 sm:text-sm ${TIER_STYLE[t].color}`}
            onClick={() => open(t)}
          >
            <b className="font-serif text-base font-extrabold sm:text-lg">{t}</b>
            <span className="text-white [text-shadow:none]">{totals[t]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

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
      <h2 className={`${sectionTitleClass} flex items-center gap-3`}>
        <FontAwesomeIcon icon={icon} className="h-5 shrink-0 text-(--ab-gold)" />
        {title}
      </h2>
      <p className="mt-1 text-sm text-grey1">{sub}</p>
    </div>
  )
}

function DeltaBadge({ value, label }: { value: number; label?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 flex-col items-center rounded-full border px-3 py-1 text-lg font-extrabold tabular-nums ${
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
  const { inspect } = useMirror()
  const skin = take.skin
  const hotter = take.gap > 0
  return (
    <li>
      <button
        onClick={() => inspect(skin)}
        className={`group flex min-h-11 w-full cursor-pointer flex-col gap-3 border-l-2 p-3 text-left transition-colors focus-visible:-outline-offset-4! hover:bg-white/[0.04] sm:flex-row sm:items-center sm:gap-4 sm:p-4 ${
          hotter ? 'border-l-(--ab-live)/60' : 'border-l-rose-400/60'
        }`}
      >
        <span className="flex min-h-11 min-w-0 items-center gap-3 sm:flex-1">
          <span className="relative w-24 shrink-0 overflow-hidden rounded-lg lg:w-32">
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
            <span className="block font-sans leading-snug font-bold tracking-tight text-white transition-colors group-hover:text-(--ab-gold) lg:text-lg">
              {take.name}
            </span>
            <span className="text-sm text-grey1">{take.championName}</span>
          </span>
        </span>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3 sm:border-0 sm:pt-0 lg:gap-6">
          <p className="flex flex-col items-baseline gap-x-2 gap-y-1 text-sm text-grey1 tabular-nums md:flex-row">
            <span>
              You <b className="text-white">{fmt(take.personal)}</b>
            </span>
            <span>
              vs Room <b className="text-white">{fmt(take.community)}</b> (#
              {take.communityRank})
            </span>
          </p>
          <DeltaBadge value={take.gap} label={hotter ? 'Hotter' : 'Colder'} />
        </div>
      </button>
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
    <div className={`${sectionCard} relative overflow-hidden`}>
      <span
        aria-hidden
        className={`absolute inset-x-0 top-0 h-px bg-linear-to-r to-transparent ${positive ? 'from-(--ab-live)' : 'from-danger-border'}`}
      />
      <h3 className="mb-2 font-sans text-lg font-bold tracking-tight text-white">{title}</h3>
      {entries.length > 0 ? (
        <ul>
          {entries.map((e) => (
            <li
              key={e.id}
              className="flex min-h-12 items-center justify-between gap-3 border-b border-white/8 py-2 last:border-b-0"
            >
              <div className="min-w-0">
                <p className="font-sans font-bold tracking-tight wrap-anywhere text-white">{e.name}</p>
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
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[#263449]" aria-hidden>
      <span
        className="block h-full rounded-full bg-(--ab-gold)"
        style={{ width: `${pct}%` }}
      />
    </span>
  )
}

function catalogPercent(state: MirrorState) {
  const progress = state.catalogTotal > 0 ? (100 * state.skinsRated) / state.catalogTotal : 0
  // Reserve 0% and 100% for genuinely empty and complete wardrobes.
  return progress > 0 && progress < 1 ? '<1' : Math.floor(progress)
}

function WardrobeProgress({ state }: { state: MirrorState }) {
  const pct = catalogPercent(state)
  return (
    <div className={sectionCard}>
      <div className="mb-3 flex items-center justify-between gap-4 tabular-nums">
        <div className="text-sm text-grey1">
          <p className="font-sans font-bold tracking-tight text-white">
            {fmt(state.skinsRated)} of {fmt(state.catalogTotal)} skins rated
          </p>
          <p>
            {state.championsTouched} of {state.championsTotal} champions touched
          </p>
        </div>
        <span className="text-2xl font-extrabold text-(--ab-gold) sm:text-3xl">{pct}%</span>
      </div>
      <CompletionBar value={state.skinsRated} max={state.catalogTotal} />
    </div>
  )
}

function Insights({ state }: { state: MirrorState }) {
  const { index, navigate } = useMirror()
  return (
    <>
      <section id="contrarian" className="animate-fade-up mt-12 scroll-mt-24">
        <SectionHeading
          icon={faScaleUnbalanced}
          title="Your most contrarian takes"
          sub="Where you and the community disagree the hardest, in both directions."
        />
        {state.contrarian.length > 0 ? (
          <ul className={`${panelCard} divide-y divide-white/[0.07] overflow-hidden`}>
            {state.contrarian.map((t) => (
              <TakeRow key={t.skinId} take={t} />
            ))}
          </ul>
        ) : (
          <div className={sectionCard}>
            <p className="text-sm text-grey1">
              No verdicts yet. A take counts once you've fought a skin at least twice and the
              community has fought it at least 8 times. Keep battling and check back as the room
              fills in.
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
              Your profile needs at least two rated skins from the same skin line or champion before
              a pattern counts. Keep battling. The matchmaker will get you there.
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
        {state.skinsRated <= 30 && (
          <div className={`${shelves} mt-3`}>
            {state.completion.map(({ championId }) => {
              const group = index.maps.champion.get(championId)
              return group && <GroupCard key={championId} group={group} completion />
            })}
          </div>
        )}
        <button
          className={`${btnChip} mt-3 w-full sm:w-auto`}
          onClick={() => navigate({ lens: 'champion' })}
        >
          Explore all {state.championsTouched} champions →
        </button>
      </section>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link to="/battle" className={`${btnSecondarySm} w-full sm:w-auto`}>
          <FontAwesomeIcon icon={faShuffle} className="h-4" />
          Keep battling
        </Link>
      </div>
    </>
  )
}

function MirrorProgress({ picks }: { picks: number }) {
  return (
    <div className="w-full text-sm font-bold text-(--ab-gold) tabular-nums" aria-live="polite">
      {picks} / 5 picks to {picks ? 'sharpen' : 'reveal'} your mirror
      <div className="mt-3 flex gap-1.5" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <i
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i < picks ? 'bg-(--ab-gold)' : 'bg-white/15'}`}
          />
        ))}
      </div>
    </div>
  )
}

function EmptyMirror({ state }: { state: MirrorState }) {
  return (
    <>
      <section className={`${panelCard} ${heroGlow}`}>
        <div className="grid items-center gap-6 p-4 sm:p-6 md:grid-cols-[2fr_3fr] lg:gap-10 lg:p-8">
          <div>
            <h2 className={`${sectionTitleClass} lg:text-3xl`}>
              Your taste in skins
            </h2>
            <p className="mt-2 mb-5 leading-relaxed text-grey1">
              Pick your favorite in each duel. Your Mirror turns those picks and your Tier Drop
              boards into a personal tier list. No account needed.
            </p>
            <MirrorProgress picks={state.totalBattles} />
            <Link
              to="/battle"
              className={`${btnPrimary} mt-6 w-full px-3! text-center sm:w-auto`}
            >
              <FontAwesomeIcon icon={faShuffle} className="h-4" />
              Fight Your First Battle
            </Link>
          </div>
          <div className="grid gap-2" aria-hidden>
            {Object.entries(TIER_STYLE).map(([tier, { color, cards }]) => (
              <div key={tier} className={`flex gap-2 ${color}`}>
                <div className="ab-tier-badge grid w-10 shrink-0 place-items-center rounded-lg font-serif text-2xl font-extrabold lg:w-14">
                  {tier}
                </div>
                <div className="grid min-w-0 flex-1 grid-cols-5 gap-1 rounded-lg bg-(--ab-base)/70 p-1.5 inset-ring inset-ring-white/10 sm:gap-2">
                  {Array.from({ length: cards }, (_, i) => (
                    <div
                      key={i}
                      className="ab-mystery card-sheen-host relative grid h-8 min-w-0 place-items-center overflow-hidden rounded-lg font-sans text-lg font-bold sm:h-auto sm:aspect-video"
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

      <section aria-label="Wardrobe completion" className="animate-fade-up mt-6">
        <WardrobeProgress state={state} />
      </section>
    </>
  )
}

// ─── view ───────────────────────────────────────────────────────────────────

function MirrorHero({ state, boardOpen }: { state: MirrorState; boardOpen: boolean }) {
  const battleButton = boardOpen ? btnSecondarySm : btnPrimarySm
  const { index, inspect } = useMirror()
  const topSkin = index.all[0]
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
    <section className={`${panelCardGold} ${heroGlow} mb-6`}>
      <div className="relative isolate p-4 sm:p-6">
        {topSkin && (
          <img
            aria-hidden
            alt=""
            src={skinThumb(topSkin.splashUrl, 96, 65)}
            className="ab-aura absolute inset-y-0 right-0 -z-10 h-full w-full object-cover opacity-15! md:w-2/3"
          />
        )}
        <div className="grid items-center gap-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,0.95fr)]">
          <div className="grid min-w-0 gap-3">
            <h2 className={eyebrowClass}>
              Personal archive
            </h2>
            {state.totalBattles > 0 && state.totalBattles < 5 && (
              <MirrorProgress picks={state.totalBattles} />
            )}
            <dl className="grid grid-cols-3 gap-2 sm:gap-3">
              {stats.map(({ label, value, total }) => (
                <div
                  key={label}
                  className={`${panelCard} px-1 py-3 text-center sm:py-4`}
                >
                  <dt className="text-xs font-bold text-grey1 sm:text-sm">{label}</dt>
                  <dd className="mt-1 text-xl font-extrabold wrap-anywhere text-white tabular-nums sm:text-2xl lg:text-3xl">
                    {fmt(value)}
                    {total !== undefined && (
                      <span className="block text-xs font-medium text-grey1 sm:text-sm">
                        of {fmt(total)}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            <Distribution />
            <div>
              <Link to="/battle" className={`${battleButton} w-full sm:w-auto`}>
                <FontAwesomeIcon icon={faShuffle} className="h-4" />
                Keep Battling
              </Link>
            </div>
          </div>
          {topSkin && (
            <button
              onClick={() => inspect(topSkin)}
              className={`${artCard} card-sheen-host min-w-0`}
            >
              <div className="relative overflow-hidden">
                <img
                  src={skinThumb(topSkin.splashUrl, 720)}
                  data-raw={topSkin.splashUrl}
                  onError={fallbackToRaw}
                  decoding="async"
                  fetchPriority="high"
                  alt=""
                  className="ab-card-art aspect-video w-full object-cover"
                />
                <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 bg-linear-to-b from-black/85 to-transparent p-3 pb-8">
                  <span className="text-shadow-hero text-xs font-extrabold tracking-widest text-(--ab-gold) uppercase">
                    #1 Your Top Skin
                  </span>
                  <span
                    className={`ab-tier-badge rounded-full px-3 py-1 text-xs font-extrabold ${TIER_STYLE[topSkin.tier].color}`}
                  >
                    {topSkin.tier} Tier
                  </span>
                </div>
                <span className="card-sheen" aria-hidden />
              </div>
              <div className="flex items-center justify-between gap-3 p-3 sm:p-4">
                <div className="min-w-0">
                  <span className="block font-serif leading-snug font-bold wrap-anywhere text-white lg:text-lg">
                    {topSkin.name}
                  </span>
                  <p className="text-sm text-grey1">{topSkin.championName}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xl font-extrabold text-(--ab-gold) tabular-nums">
                    {fmt(topSkin.rating)}
                  </p>
                  <p className="text-xs text-grey1">Personal Elo</p>
                </div>
              </div>
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

function KeepItBanner({ battles }: { battles: number }) {
  const { login } = useAuth()
  return (
    <section className={`${panelCardGold} mb-8 flex flex-col justify-between gap-4 p-5 md:flex-row md:items-center`}>
      <p className="text-sm text-grey1 md:text-base">
        <FontAwesomeIcon icon={faFire} className="mr-2 h-4 text-(--ab-gold)" />
        <b className="font-sans font-bold tracking-tight text-white">
          Your tier list is taking shape, {fmt(battles)} battles in.
        </b>{' '}
        Right now it lives in this browser. Create an account to keep it.
      </p>
      <button
        onClick={login}
        className={`${btnSecondarySm} shrink-0 whitespace-nowrap`}
      >
        Keep my tier list
      </button>
    </section>
  )
}

function PopulatedMirror({ state }: { state: MirrorState }) {
  const [page, setPage] = useState<Page>({ lens: 'highlights' })
  const [target, requestRows] = useState<number>(PAGE_SIZE)
  const [failed, setFailed] = useState(false)
  const [tiers, setTiers] = useState(state.tiers)
  useEffect(() => {
    setTiers(state.tiers)
    setFailed(false)
  }, [state.tiers])
  const index = useMemo(() => indexMirror({ ...state, tiers }), [state, tiers])
  const totals = Object.fromEntries(tiers.map((t) => [t.tier, t.total])) as Record<TierName, number>
  // Group boards and their exports span tiers. Complete the index only
  // when opening these lenses, or for a small unpaginated board.
  const wholeBoard = page.lens === 'champion' || page.lens === 'line' ||
    (page.lens === 'highlights' && state.skinsRated <= FULL_BOARD_LIMIT)
  const pending = tiers.find((t) => t.hasMore && (wholeBoard ||
    (page.lens === 'tier' && page.tier === t.tier && target > t.skins.length)))
  useEffect(() => {
    if (!pending || failed) return
    let cancelled = false
    const offset = pending.skins.length
    const limit = wholeBoard ? PAGE_SIZE : Math.min(PAGE_SIZE, target - offset)
    fetchMirrorTierPage({
      data: { restoreToken: state.guestToken, tier: pending.tier, offset, limit },
    }).then((result) => {
      if (cancelled) return
      // A live vote can move skins across page or tier boundaries. Prefer
      // the newest data for an overlapping ID and use the server's new total.
      const incoming = new Map(result.skins.map((skin) => [skin.skinId, skin]))
      const merged = new Map(pending.skins.map((skin) => [skin.skinId, skin]))
      for (const [id, skin] of incoming) merged.set(id, skin)
      const skins = [...merged.values()]
      // If shifting offsets left a gap at the end or made no progress,
      // restart this tier at zero instead of repeating a stale offset.
      const restart = skins.length > result.total ||
        (skins.length < result.total && (!result.hasMore || skins.length === offset))
      setTiers((current) => current.map((t) => {
        if (t === pending) {
          return restart
            ? { ...result, skins: [], hasMore: result.total > 0 }
            : { ...result, skins }
        }
        const remaining = t.skins.filter((skin) => !incoming.has(skin.skinId))
        const moved = t.skins.length - remaining.length
        return moved ? { ...t, skins: remaining, total: t.total - moved } : t
      }))
    }).catch(() => {
      if (!cancelled) setFailed(true)
    })
    return () => { cancelled = true }
  }, [pending, failed, target, wholeBoard, state.guestToken])
  const [selected, setSelected] = useState<Skin | null>(null)
  const tabs = useRef<HTMLDivElement>(null)
  // Give the board's copy action priority when it shares the page with the hero.
  const boardOpen =
    (page.lens === 'highlights' && state.skinsRated <= FULL_BOARD_LIMIT) ||
    ('id' in page && !!page.id && index.maps[page.lens].has(page.id))
  const navigate = (next: Page) => {
    setSelected(null)
    setPage(next)
    setFailed(false)
    if (page.lens !== 'tier' || next.lens !== 'tier' || page.tier !== next.tier) {
      requestRows(PAGE_SIZE)
    }
    // Tier switches inside the explorer should keep keyboard focus on the chosen tier.
    if (
      page.lens === 'tier' &&
      next.lens === 'tier' &&
      document.activeElement?.closest('#mirror-panel')
    )
      return
    requestAnimationFrame(() => {
      const bar = tabs.current
      if (!bar) return
      const active = bar.querySelector<HTMLButtonElement>('[aria-selected="true"]')
      active?.focus({ preventScroll: true })
      bar.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
        block: 'start',
      })
    })
  }
  return (
    <MirrorContext.Provider value={{ index, totals, requestRows, navigate, inspect: setSelected }}>
      <MirrorHero state={state} boardOpen={boardOpen} />
      {state.tier === 'guest' && state.totalBattles >= KEEP_IT_BATTLES && (
        <KeepItBanner battles={state.totalBattles} />
      )}
      <div
        ref={tabs}
        role="tablist"
        aria-label="Tier lenses"
        className="relative mb-7 grid w-full grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#0a1220] p-1 font-sans sm:inline-flex sm:w-auto sm:rounded-full scroll-mt-24 align-top"
      >
        {LENSES.map((option, i) => {
          const active = page.lens === option.lens
          return (
            <button
              role="tab"
              key={option.lens}
              id={`lens-${option.lens}`}
              aria-selected={active}
              aria-controls="mirror-panel"
              tabIndex={active ? 0 : -1}
              onClick={() => navigate(option)}
              onKeyDown={(event) => {
                const count = LENSES.length
                const next: Record<string, number> = {
                  ArrowRight: (i + 1) % count,
                  ArrowLeft: (i + count - 1) % count,
                  Home: 0,
                  End: count - 1,
                }
                if (next[event.key] !== undefined) {
                  event.preventDefault()
                  navigate(LENSES[next[event.key]])
                }
              }}
              className={tabDockPill(active)}
            >
              <FontAwesomeIcon icon={option.icon} />
              {option.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id="mirror-panel" aria-labelledby={`lens-${page.lens}`}>
        {failed && (
          <div role="alert" className={sectionCard}>
            Couldn’t load more skins.{' '}
            <button className={btnChip} onClick={() => window.location.reload()}>Reload profile</button>
          </div>
        )}
        {wholeBoard && pending ? (
          !failed && <p role="status" className={sectionCard}>Loading skins…</p>
        ) : page.lens === 'highlights' ? (
          <Highlights state={state} />
        ) : page.lens === 'tier' ? (
          <TierExplorer tier={page.tier} />
        ) : (
          <GroupLens kind={page.lens} id={page.id} />
        )}
      </div>
      {selected && (
        <MirrorSkinModal
          skin={selected}
          lineNames={new Set(state.lineNames)}
          navigate={navigate}
          dismiss={() => setSelected(null)}
        />
      )}
    </MirrorContext.Provider>
  )
}

export default function MirrorView({ state }: { state: MirrorState }) {
  if (state.totalBattles === 0 && state.skinsRated === 0) return <EmptyMirror state={state} />
  return <PopulatedMirror key={state.guestToken} state={state} />
}
