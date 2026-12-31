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
import { btnGoldChamfer, btnGoldChamferSm } from '~/lib/ui'
import { useAuth } from '~/lib/useAuth'
import { createSearcher } from '~/lib/search'
import { toast } from '~/components/Toaster'
import type { ContrarianTake, MirrorState, TasteEntry, TierName } from '~/lib/games/types'
import MirrorSkinModal from './mirror/MirrorSkinModal'
import {
  chip,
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
const PAGE_SIZE = 36
const sectionCard =
  'ab-cut border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-5 sm:p-6'
const titleClass = 'font-serif text-xl font-bold text-balance text-gold1 sm:text-2xl'
const eyebrow = 'text-xs font-extrabold tracking-[0.18em] text-(--ab-gold) uppercase'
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
      className="ab-cut-sm ab-art-card card-sheen-host relative flex min-h-11 min-w-0 cursor-pointer flex-col overflow-hidden border border-white/15 bg-linear-to-br from-[#122037] to-[#070e1a] text-left transition-colors hover:border-(--ab-gold) focus-visible:-outline-offset-4!"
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
        <span className="card-sheen" aria-hidden />
        {rank && (
          <span
            className={`absolute top-0 left-0 px-3 py-1 text-xs font-extrabold ${rank <= 3 ? 'bg-(--ab-gold) text-(--ab-base)' : 'bg-(--ab-base)/90 text-(--ab-gold)'}`}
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
          className={`text-sm leading-snug font-extrabold text-gold1 ${compact ? '' : 'sm:text-base'}`}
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

function GroupCard({ group: g, completion = false }: { group: Group; completion?: boolean }) {
  const { navigate } = useMirror()
  const cover = g.skins[0]
  const champion = g.kind === 'champion'
  const complete = champion && g.skins.length === g.total
  return (
    <button
      className="ab-cut-sm ab-art-card relative grid min-h-11 cursor-pointer grid-cols-[29%_1fr] items-stretch gap-3 overflow-hidden border border-(--ab-line) bg-linear-to-br from-[#122037] to-[#070e1a] text-left transition hover:border-(--ab-gold) focus-visible:-outline-offset-4!"
      onClick={() => navigate({ lens: g.kind, id: g.id })}
    >
      <span
        aria-hidden
        className="relative grid min-h-24 place-items-center overflow-hidden bg-[#0e192b] font-serif text-xl font-bold text-gold1/70"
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
          <strong className="leading-snug wrap-anywhere text-gold1">{g.name}</strong>
          {g.counts.S > 0 && (
            <span className="ab-tier-badge shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-[#c8aa6e]">
              S {g.counts.S}
            </span>
          )}
        </span>
        <span
          className={`w-fit px-1.5 py-0.5 text-xs font-semibold tabular-nums ${complete ? 'bg-(--ab-gold) text-(--ab-base)' : 'bg-white/5 text-grey1'}`}
        >
          {champion
            ? `${g.skins.length}/${g.total} rated${complete ? ' · 100%' : ''}`
            : `${g.skins.length} rated · ${fmt(Math.round(g.average))} avg Elo`}
        </span>
        {completion ? (
          <CompletionBar value={g.skins.length} max={g.total} />
        ) : (
          <span aria-hidden className="flex h-1.5">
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
      <button aria-expanded={open} onClick={() => setOpen(!open)} className={chip(open)}>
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
                className={`flex min-h-11 items-center border border-current/40 bg-(--ab-base) px-3 font-bold tabular-nums ${TIER_STYLE[t].color}`}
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
        <button className={chip(showNames)} onClick={toggleNames} aria-pressed={showNames}>
          <FontAwesomeIcon icon={faTag} /> Show names
        </button>
        <HowTiersWork />
        <button
          onClick={copy}
          className={`${btnGoldChamferSm} cta-sheen w-full sm:ml-auto sm:w-auto`}
        >
          <FontAwesomeIcon icon={faCopy} /> Copy Reddit Tier List
        </button>
      </div>
      <div className="ab-cut bg-(--ab-line) p-px">
        <div className="ab-cut grid gap-2 bg-[#070e1a] p-2 sm:gap-2.5 sm:p-4">
          {TIERS.map((t) => {
            const list = skins.filter((s) => s.tier === t)
            return (
              <div key={t} className={`flex gap-1.5 sm:gap-2 ${TIER_STYLE[t].color}`}>
                <div className="ab-tier-badge flex w-11 shrink-0 flex-col items-center justify-center gap-1 py-1 sm:w-16">
                  <span className="font-serif text-2xl leading-none font-extrabold sm:text-3xl">
                    {t}
                  </span>
                  <span className="rounded-full bg-black/50 px-2 text-xs font-bold tabular-nums [text-shadow:none]">
                    {list.length}
                  </span>
                </div>
                <div className="grid min-h-16 min-w-0 flex-1 grid-cols-3 content-center gap-1.5 bg-(--ab-base) p-1.5 inset-ring inset-ring-white/10 sm:grid-cols-5 lg:grid-cols-7">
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
                      className="ab-art-card relative aspect-video min-h-11 w-full cursor-pointer overflow-hidden border border-current/45 text-left hover:border-(--ab-gold)"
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
                        <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black via-black/85 to-transparent px-1 pt-3 pb-1 text-[10px] leading-tight font-bold text-white sm:text-xs">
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
        <button onClick={() => navigate({ lens: g.kind })} className={chip()}>
          ← All {champion ? 'Champions' : 'Skin Lines'}
        </button>
        {neighbors.map((item) => (
          <button
            key={item.id}
            className={chip()}
            onClick={() => navigate({ lens: g.kind, id: item.id })}
          >
            {item.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className={eyebrow}>{champion ? 'Champion' : 'Skin line'} tier list</p>
          <h2 className={`${titleClass} mt-1 wrap-anywhere`}>{g.name}</h2>
        </div>
        <div className="w-full text-sm text-grey1 tabular-nums sm:w-60">
          <p className="mb-2">
            <b className="text-gold1">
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
        <Link
          to="/battle"
          search={{ champion: g.id.toLowerCase() }}
          className={`${btnGoldChamferSm} cta-sheen mt-5 w-full py-2 text-center sm:w-auto`}
        >
          Battle more {g.name}
        </Link>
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
  paged = false,
}: {
  items: T[]
  keys: (keyof T & string)[]
  sorts: Record<string, (a: T, b: T) => number>
  placeholder: string
  render: (item: T) => ReactNode
  empty: string
  paged?: boolean
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState(Object.keys(sorts)[0])
  const [limit, setLimit] = useState(PAGE_SIZE)
  const results = useRef<HTMLDivElement>(null)
  const focusAfterLoad = useRef<number | null>(null)
  useEffect(() => {
    const firstNew = focusAfterLoad.current
    if (firstNew === null) return
    focusAfterLoad.current = null
    const card = results.current?.children.item(firstNew)
    if (card instanceof HTMLElement) card.focus()
  }, [limit])
  const searcher = useMemo(() => createSearcher(items, { keys }), [items, keys])
  const matches = useMemo(
    () => searcher.search(query).sort(sorts[sort]),
    [query, searcher, sort, sorts],
  )
  const shown = paged ? matches.slice(0, limit) : matches
  const remaining = matches.length - shown.length
  const counter = `Showing ${shown.length} of ${matches.length}`
  const field =
    'min-h-11 min-w-0 w-full border border-[#c8aa6e]/25 bg-[#0b1524] px-3 text-gold1 hover:border-(--ab-gold)/70 sm:text-sm'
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
      {!shown.length ? (
        <p className={sectionCard}>No matches. Try another search.</p>
      ) : (
        <div ref={results} className={paged ? grid : shelves}>{shown.map(render)}</div>
      )}
      {paged && shown.length > 0 && (
        <div className="mt-5 grid justify-items-center gap-2 text-sm text-grey1">
          {counter}
          {remaining > 0 && (
            <button
              className={`${btnGoldChamferSm} cta-sheen`}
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
      <h2 className={`${titleClass} mb-4`}>{champion ? 'Champions' : 'Skin lines'}</h2>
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
  const { index, navigate } = useMirror()
  return (
    <>
      <h2 className={`${titleClass} mb-4`}>Browse by Tier</h2>
      <div role="group" aria-label="Choose tier" className="mb-4 grid grid-cols-5 gap-1.5 sm:gap-3">
        {TIERS.map((t) => (
          <button
            key={t}
            aria-pressed={t === tier}
            onClick={() => navigate({ lens: 'tier', tier: t })}
            className={`flex min-h-11 cursor-pointer flex-col items-center justify-center gap-0.5 border py-1 text-xs font-semibold tabular-nums hover:border-current sm:flex-row sm:gap-2 sm:text-sm ${TIER_STYLE[t].color} ${tier === t ? 'ab-tier-badge' : 'border-white/15 bg-[#0b1524]'}`}
          >
            <b className="font-serif text-lg font-extrabold">{t}</b> ({index.tiers[t].length})
          </button>
        ))}
      </div>
      <Browser<Skin>
        key={tier}
        items={index.tiers[tier]}
        keys={skinKeys}
        sorts={skinSorts}
        paged
        placeholder="Search skin, champion, or skin line…"
        render={(s) => <SkinCard key={s.skinId} skin={s} detailed />}
        empty={`No skins in ${tier} tier yet. Pick another tier to explore.`}
      />
    </>
  )
}

function Highlights({ state }: { state: MirrorState }) {
  const { index, navigate } = useMirror()
  const { S, D } = index.tiers
  const fame = S.length ? S.slice(0, 12) : index.all.slice(0, 8)
  const fallbackTier = index.all[0]?.tier ?? 'A'
  const lowest = (D.length ? D.slice(-8) : index.all.slice(-6)).reverse()
  return (
    <>
      {state.skinsRated <= 30 ? (
        <>
          <h2 className={titleClass}>Your full tier list</h2>
          <TierBoard title="My SkinBattle" skins={index.all} />
        </>
      ) : (
        <>
          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className={`${eyebrow} mb-1 flex items-center gap-2`}>
                  <FontAwesomeIcon icon={faCrown} />
                  {S.length ? 'S Tier' : 'Top rated so far'}
                </p>
                <h2 className={titleClass}>Hall of Fame</h2>
              </div>
              <button
                className={chip()}
                onClick={() => navigate({ lens: 'tier', tier: S.length ? 'S' : fallbackTier })}
              >
                {S.length ? `See all ${S.length} S-tier →` : `Browse ${fallbackTier}-tier →`}
              </button>
            </div>
            <div className={grid}>
              {fame.map((skin, i) => (
                <SkinCard key={skin.skinId} skin={skin} rank={i + 1} />
              ))}
            </div>
          </section>
          <section className="mt-10 border-t border-(--ab-line) pt-7">
            <p className={eyebrow}>Most rated</p>
            <h2 className={`${titleClass} mt-1`}>Jump to a tier board</h2>
            {(['champion', 'line'] as const).map(
              (kind) =>
                index[kind].length > 0 && (
                  <div key={kind} className="mt-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h3 className="font-serif text-lg font-bold text-gold1">
                        {kind === 'champion' ? 'Champions' : 'Skin lines'}
                      </h3>
                      <button className={chip()} onClick={() => navigate({ lens: kind })}>
                        Browse all →
                      </button>
                    </div>
                    <div className={shelves}>
                      {index[kind].slice(0, 3).map((g) => (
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
                <p className={eyebrow}>Lowest rated</p>
                <h2 className={`${titleClass} mt-1`}>Bottom of the Barrel</h2>
              </div>
              {D.length > 8 && (
                <button className={chip()} onClick={() => navigate({ lens: 'tier', tier: 'D' })}>
                  See all {D.length} D-tier →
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
  const { index, navigate } = useMirror()
  const open = (tier: TierName) => navigate({ lens: 'tier', tier })
  return (
    <div>
      <div className="flex items-center justify-between gap-1 text-xs text-grey1">
        <strong className="text-sm text-gold1">Tier distribution</strong>
        Pick a tier to explore
      </div>
      <div aria-hidden className="my-2.5 flex h-2.5 w-full overflow-hidden bg-(--ab-base)">
        {TIERS.map((t) => (
          <span
            key={t}
            style={{ flex: index.tiers[t].length }}
            className={`bg-current shadow-[inset_0_2px_#fff4,inset_-1px_-2px_#050a1244] ${TIER_STYLE[t].color}`}
          />
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1 sm:gap-2">
        {TIERS.map((t) => (
          <button
            key={t}
            aria-label={`Browse ${t} tier (${index.tiers[t].length} skins)`}
            className={`ab-cut-sm ab-tier-badge flex min-h-11 cursor-pointer items-center justify-center gap-1 text-xs font-bold tabular-nums hover:brightness-125 sm:gap-2 sm:text-sm ${TIER_STYLE[t].color}`}
            onClick={() => open(t)}
          >
            <b className="font-serif text-base font-extrabold sm:text-lg">{t}</b>
            <span className="text-gold1 [text-shadow:none]">{index.tiers[t].length}</span>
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
      <h2 className="flex items-center gap-3 font-serif text-xl font-bold text-balance text-gold1 sm:text-2xl">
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
  const { index, inspect } = useMirror()
  const skin = index.byId.get(take.skinId)
  if (!skin) return null
  const hotter = take.gap > 0
  return (
    <li>
      <button
        onClick={() => inspect(skin)}
        className={`group min-h-11 w-full cursor-pointer text-left transition-colors hover:border-(--ab-gold) ab-cut-sm flex flex-col gap-3 border border-l-3 border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] p-3 sm:flex-row sm:items-center sm:gap-4 sm:p-4 ${
          hotter ? 'border-l-(--ab-live)' : 'border-l-danger-border'
        }`}
      >
        <span className="flex min-h-11 min-w-0 items-center gap-3 sm:flex-1">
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
        </span>
        <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-3 sm:border-0 sm:pt-0 lg:gap-6">
          <p className="flex flex-col items-baseline gap-x-2 gap-y-1 text-sm text-grey1 tabular-nums md:flex-row">
            <span>
              You <b className="text-gold1">{fmt(take.personal)}</b>
            </span>
            <span>
              vs Room <b className="text-gold1">{fmt(take.community)}</b> (#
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
          <p className="font-bold text-gold1">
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
          <ul className="flex flex-col gap-2">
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
          className={`${chip()} mt-3 w-full sm:w-auto`}
          onClick={() => navigate({ lens: 'champion' })}
        >
          Explore all {state.championsTouched} champions →
        </button>
      </section>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link to="/battle" className={`${btnGoldChamferSm} cta-sheen w-full sm:w-auto`}>
          <FontAwesomeIcon icon={faShuffle} className="h-4" />
          Keep battling
        </Link>
      </div>
    </>
  )
}

function MirrorProgress({ picks }: { picks: number }) {
  return (
    <div className="max-w-sm text-sm font-bold text-(--ab-gold) tabular-nums" aria-live="polite">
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
              Pick your favorite in each duel. Your Mirror turns those picks and your Tier Drop
              boards into a personal tier list. No account needed.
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

      <section aria-label="Wardrobe completion" className="animate-fade-up mt-6">
        <WardrobeProgress state={state} />
      </section>
    </>
  )
}

// ─── view ───────────────────────────────────────────────────────────────────

function MirrorHero({ state }: { state: MirrorState }) {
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
    <section className="ab-cut animate-fade-up mb-6 bg-linear-to-br from-(--ab-gold) via-[#483d2d] to-[#a48851] p-px">
      <div className="ab-cut relative isolate overflow-hidden bg-linear-to-br from-[#142034] via-[#0c1626] to-(--ab-base) p-4 sm:p-6">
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
                  <dt className="text-xs font-bold text-grey1 sm:text-sm">{label}</dt>
                  <dd className="mt-1 text-xl font-extrabold wrap-anywhere text-gold1 tabular-nums sm:text-2xl lg:text-3xl">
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
              <Link to="/battle" className={`${btnGoldChamferSm} cta-sheen w-full sm:w-auto`}>
                <FontAwesomeIcon icon={faShuffle} className="h-4" />
                Keep Battling
              </Link>
            </div>
          </div>
          {topSkin && (
            <button
              onClick={() => inspect(topSkin)}
              className="min-h-11 cursor-pointer text-left ab-cut-sm ab-art-card card-sheen-host relative min-w-0 overflow-hidden border border-(--ab-line) bg-[#070e1a] focus-visible:-outline-offset-4!"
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
                  <span className="block font-serif leading-snug font-bold wrap-anywhere text-gold1 lg:text-lg">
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
    <section className="ab-cut mb-8 flex flex-col justify-between gap-4 border border-gold2/60 bg-linear-to-r from-gold5/30 via-[#080f1c] to-gold5/20 p-5 md:flex-row md:items-center">
      <p className="text-sm text-grey1 md:text-base">
        <FontAwesomeIcon icon={faFire} className="mr-2 h-4 text-gold2" />
        <b className="text-gold1">
          Your tier list is taking shape, {fmt(battles)} battles in.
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

function PopulatedMirror({ state }: { state: MirrorState }) {
  const index = useMemo(() => indexMirror(state), [state])
  const [page, setPage] = useState<Page>({ lens: 'highlights' })
  const [selected, setSelected] = useState<Skin | null>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const navigate = (next: Page) => {
    setSelected(null)
    setPage(next)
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
      bar.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true })
      bar.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
        block: 'start',
      })
    })
  }
  return (
    <MirrorContext.Provider value={{ index, navigate, inspect: setSelected }}>
      <MirrorHero state={state} />
      {state.tier === 'guest' && state.totalBattles >= KEEP_IT_BATTLES && (
        <KeepItBanner battles={state.totalBattles} />
      )}
      <div
        ref={tabs}
        role="tablist"
        aria-label="Tier lenses"
        className="mb-7 grid scroll-mt-24 grid-cols-2 gap-1.5 md:grid-cols-4 md:gap-2"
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
              className={`ab-cut-sm flex min-h-11 cursor-pointer items-center justify-center gap-2 px-1 text-sm font-extrabold transition-colors focus-visible:-outline-offset-4! md:min-h-12 ${active ? 'bg-(--ab-gold) text-(--ab-base) shadow-[inset_0_-3px_#b88b34] hover:bg-[#ffe79e]' : 'bg-[#0b1524] text-gold1 inset-ring inset-ring-[#c8aa6e]/25 hover:bg-[#c8aa6e]/10 hover:inset-ring-(--ab-gold)'}`}
            >
              <FontAwesomeIcon icon={option.icon} className={active ? '' : 'text-(--ab-gold)'} />
              {option.label}
            </button>
          )
        })}
      </div>
      <div role="tabpanel" id="mirror-panel" aria-labelledby={`lens-${page.lens}`}>
        {page.lens === 'highlights' ? (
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
          lineNames={index.lineNames}
          navigate={navigate}
          dismiss={() => setSelected(null)}
        />
      )}
    </MirrorContext.Provider>
  )
}

export default function MirrorView({ state }: { state: MirrorState }) {
  if (state.totalBattles === 0 && state.skinsRated === 0) return <EmptyMirror state={state} />
  return <PopulatedMirror state={state} />
}
