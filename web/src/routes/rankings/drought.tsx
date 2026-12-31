import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowDown,
  faHourglassHalf,
  faMagnifyingGlass,
  faShuffle,
  faSort,
  faSortDown,
  faSortUp,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import PageHeader from '~/components/PageHeader'
import { CopyCitation, ShareDrought } from '~/components/ShareDrought'
import { TabDock, tabDockPill } from '~/components/TabDock'
import { btnChip, btnSecondarySm, eyebrowClass, pageContainerFocused, panelCard, panelCardGold, sectionTitleClass } from '~/lib/ui'
import JsonLd from '~/components/JsonLd'
import { fetchDrought } from '~/lib/games/serverFns'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd, datasetJsonLd } from '~/lib/games/jsonLd'
import { createSearcher } from '~/lib/search'
import {
  CLUB_DAYS,
  DROUGHT_PATH,
  FIRST_DIR,
  MILESTONES,
  championSlug,
  daysLabel,
  droughtBarWidth,
  droughtCitation,
  findSpotlight,
  fmtDate,
  inMilestone,
  milestoneCounts,
  n,
  normalizeChampionParam,
  rowAnchorId,
  sortDroughtRows,
  waitRankLabel,
  years,
  yearsLabel,
  type Milestone,
  type SortDir,
  type SortKey,
} from '~/lib/games/droughtHelpers'
import type { DroughtRow, DroughtState } from '~/lib/games/types'

// The Skin Drought Index: days since every champion's last skin, ranked.
//
// It is the site's most citable page, because it answers a question nothing
// else answers well - and because it needs no community data at all. Every
// number is derived from the committed League Wiki release dates and the live
// catalog, so it was quotable on day one and stays correct without a vote.
//
// Two rules keep it citable. Elapsed days are derived at QUERY time from the
// release date (server/insights.ts) - no stored counter to go stale, no daily
// job that can miss a run and publish yesterday's figure. And the page says
// out loud where the data came from and when, because a number a journalist
// cannot date and attribute is a number they cannot use.
//
// ?champion=<slug> spotlights one champion (the champion page links here with
// it). The loader ignores search and stays anonymous, but SSR does render the
// spotlight banner and row highlight per query URL, so edge caches must key on
// the full URL (they do by default). The canonical
// link never carries the query.

export const Route = createFileRoute('/rankings/drought')({
  validateSearch: (s: Record<string, unknown>): { champion?: string } => {
    const champion = normalizeChampionParam(s.champion)
    return champion ? { champion } : {}
  },
  // Pure derived data - loads before render (SSR-complete first paint),
  // nothing personalized, nothing written.
  loader: () => fetchDrought(),
  head: ({ loaderData }) => {
    // Named and dated from the live leader, so the snippet is this page's own
    // rather than boilerplate - and so a stale SERP entry is visibly stale.
    const leader = loaderData?.rows[0]
    const description = leader
      ? `${leader.championName} has waited longest: ${leader.days.toLocaleString('en-US')} days since ${leader.lastSkinName}. Days since every League champion's last skin, ranked.`
      : 'Days since every League champion’s last skin, ranked. Settle the drought argument with a link.'
    const title = 'The Skin Drought Index | SkinBattle'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        ...ogMeta({
          title,
          description,
          card: 'drought',
          path: DROUGHT_PATH,
        }),
      ],
      links: [canonicalLink(DROUGHT_PATH)],
    }
  },
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load the Drought Index" message={error.message} />
  ),
  component: DroughtPage,
})

const textLink =
  '-mx-1 inline-flex min-h-11 min-w-11 max-w-full items-center px-1 transition-colors hover:text-white'
const sourceLink = `${textLink} text-(--ab-gold) underline underline-offset-4`

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ─── the podium ─────────────────────────────────────────────────────────────

// Medal colours matching the skin dossier, the leaderboards and /og/skin.
function medalBadge(rank: number): string {
  if (rank === 1) return 'bg-(--ab-gold) text-(--ab-base)'
  if (rank === 2) return 'bg-[#eef3fa] text-[#050a12]'
  return 'bg-[#c98a55] text-[#050a12]'
}

function ClubPill({ className = 'inline-flex' }: { className?: string }) {
  return (
    <span className={`${className} shrink-0 items-center rounded-full border border-(--ab-gold)/55 bg-[#050a12]/85 px-2 py-1 text-[11px] leading-none font-bold tracking-wider text-(--ab-gold) uppercase`}>
      1,000-Day Club
    </span>
  )
}

function DroughtPodiumCard({ row }: { row: DroughtRow }) {
  const first = row.rank === 1
  const frame = first
    ? 'col-span-full min-h-[clamp(270px,58vw,320px)] min-[761px]:col-span-1 min-[761px]:min-h-[clamp(360px,34vw,460px)]'
    : 'min-h-[clamp(220px,52vw,240px)] min-[761px]:min-h-[clamp(300px,28vw,400px)]'
  const rim = first ? 'border-(--ab-gold)/45' : 'border-white/10'

  return (
    <div className={`relative grid min-w-0 ${frame}`}>
      {first && (
        <img
          aria-hidden
          alt=""
          className="ab-aura absolute inset-0 -z-10 size-full object-cover"
          src={skinThumb(row.lastSkinSplashUrl, 96, 65)}
          loading="lazy"
          decoding="async"
          data-raw={row.lastSkinSplashUrl}
          onError={fallbackToRaw}
        />
      )}
      <div className={`ab-art-card group relative isolate flex min-w-0 flex-col items-center overflow-hidden rounded-lg border bg-[#0a1220] px-[5%] pt-2.5 pb-4 text-center text-white transition-colors hover:border-(--ab-gold) min-[761px]:pb-[7%] lg:pt-3.5 ${rim}`}>
        <img
          src={skinThumb(row.lastSkinSplashUrl, 960)}
          data-raw={row.lastSkinSplashUrl}
          onError={fallbackToRaw}
          alt=""
          fetchPriority={first ? 'high' : 'auto'}
          decoding="async"
          className="ab-card-art absolute inset-0 -z-20 size-full object-cover object-[50%_28%]"
        />
        <div
          className={`absolute inset-0 -z-10 ${first
            ? 'bg-[linear-gradient(transparent_14%,rgba(7,10,18,0.96)_78%)]'
            : 'bg-[linear-gradient(0deg,#040913,#050812d0_42%,transparent_78%)]'}`}
        />
        <div className="mb-auto flex w-full flex-wrap items-start justify-between gap-1 pb-4">
          <span className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-1 font-serif text-sm font-extrabold tabular-nums lg:px-2.5 lg:text-base ${medalBadge(row.rank)}`}>
            {first && <FontAwesomeIcon icon={faHourglassHalf} className="h-3.5" />}
            #{row.rank}
          </span>
          {/* On a phone the secondary cards are too narrow: the pill wraps onto the
              art. #1 and the section eyebrow already say it. */}
          {row.days >= CLUB_DAYS && (
            <ClubPill className={first ? 'inline-flex' : 'hidden min-[761px]:inline-flex'} />
          )}
        </div>
        {/* The champion name's hit area stretches over the whole card. */}
        <Link
          to="/champions/$id"
          params={{ id: row.championId.toLowerCase() }}
          className={`text-shadow-hero inline-flex min-h-11 max-w-full items-end font-serif leading-[1.1] font-extrabold text-balance break-words after:absolute after:inset-0 after:z-10 after:rounded-lg hover:text-(--ab-gold) focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-white ${first ? 'text-2xl lg:text-3xl' : 'text-base min-[761px]:text-xl'}`}
        >
          {row.championName}
        </Link>
        <p className="text-shadow-hero mt-1 font-sans leading-none font-extrabold text-(--ab-gold) tabular-nums">
          <span className={first ? 'text-4xl lg:text-5xl' : 'text-2xl min-[761px]:text-3xl'}>
            {n(row.days)}
          </span>{' '}
          <span className="text-sm font-bold">{row.days === 1 ? 'day' : 'days'}</span>
        </p>
        <p className="text-shadow-hero mt-1 text-xs font-semibold text-white tabular-nums sm:text-sm">
          {yearsLabel(row.days)}
        </p>
        <p className="text-shadow-hero mt-2 max-w-full text-xs leading-snug text-(--ab-dim) break-words sm:text-sm">
          Since <span className="font-semibold text-white">{row.lastSkinName}</span>
          <span className="block">
            <time dateTime={row.lastSkinDate}>{fmtDate(row.lastSkinDate)}</time>
          </span>
        </p>
      </div>
    </div>
  )
}

// VisualPodium's grammar: rank order in the DOM, silver moved left of gold
// only when the podium is complete and the screen is wide.
function DroughtPodium({ rows }: { rows: DroughtRow[] }) {
  const top = rows.slice(0, 3)
  if (!top.length) return null
  const layout = top.length >= 3
    ? 'grid-cols-2 min-[761px]:grid-cols-[1fr_1.24fr_1fr] min-[761px]:[&>:nth-child(2)]:-order-1'
    : top.length === 2
      ? 'grid-cols-1 min-[761px]:grid-cols-[1.24fr_1fr]'
      : 'mx-auto max-w-xl grid-cols-1'
  return (
    <div className={`relative isolate grid items-end gap-2 min-[761px]:gap-2.5 ${layout}`}>
      {top.map((row) => (
        <DroughtPodiumCard key={row.championId} row={row} />
      ))}
    </div>
  )
}

function StatPill({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-white/10 bg-[#050a12] px-3 text-xs">
      <dt className="text-(--ab-dim)">{label}</dt>
      <dd className="font-bold text-white tabular-nums">{children}</dd>
    </div>
  )
}

// The direct answer, under the podium. Which champion, how long, since what,
// and when - the four things the question actually asks.
function AnswerStrip({ state, clubCount }: { state: DroughtState; clubCount: number }) {
  const leader = state.rows[0]
  if (!leader) return null
  return (
    <div className={`${panelCardGold} mt-3 p-4 sm:p-5`}>
      <p className="text-base leading-snug text-white sm:text-lg">
        <Link
          to="/champions/$id"
          params={{ id: leader.championId.toLowerCase() }}
          className={sourceLink}
        >
          {leader.championName}
        </Link>{' '}
        has waited longest at{' '}
        <strong className="text-(--ab-gold) tabular-nums">{daysLabel(leader.days)}</strong>{' '}
        (about {yearsLabel(leader.days)}) since{' '}
        <Link
          to="/skins/$slug"
          params={{ slug: leader.lastSkinSlug }}
          className={sourceLink}
        >
          {leader.lastSkinName}
        </Link>{' '}
        landed on{' '}
        <time dateTime={leader.lastSkinDate}>
          {fmtDate(leader.lastSkinDate, 'long')}
        </time>
        .
      </p>
      <dl className="mt-3 flex flex-wrap gap-2">
        <StatPill label="Champions measured">{n(state.stats.champions)}</StatPill>
        <StatPill label="1,000+ day club">{n(clubCount)}</StatPill>
        <StatPill label="2+ years">{n(state.stats.overTwoYears)}</StatPill>
        <StatPill label="Average wait">{daysLabel(state.stats.averageDays)}</StatPill>
        <StatPill label="Counted as of">
          <time dateTime={state.date}>{fmtDate(state.date)}</time>
        </StatPill>
      </dl>
      <div className="mt-4 flex flex-wrap gap-2">
        <ShareDrought top={state.rows.slice(0, 3)} />
        <CopyCitation date={state.date} />
      </div>
    </div>
  )
}

// ─── the spotlight ──────────────────────────────────────────────────────────

const spotlightAction = `${btnChip} min-h-11 px-3 text-xs sm:text-sm`

function SpotlightBanner({
  spotlight,
  onJump,
  onClear,
}: {
  spotlight: NonNullable<ReturnType<typeof findSpotlight>>
  onJump: () => void
  onClear: () => void
}) {
  const name = spotlight.kind === 'ranked' ? spotlight.row.championName : spotlight.championName
  const id = championSlug(spotlight.kind === 'ranked' ? spotlight.row.championId : spotlight.championId)
  return (
    <section
      id="drought-spotlight"
      aria-label={`${name} spotlight`}
      className={`${panelCardGold} relative mb-4 scroll-mt-24 p-4 pr-14 shadow-[inset_3px_0_0_var(--ab-gold)] sm:p-5 sm:pr-16`}
    >
      <p className={eyebrowClass}>
        {spotlight.kind === 'ranked' ? waitRankLabel(spotlight.row.rank) : 'Not ranked yet'}
      </p>
      {spotlight.kind === 'ranked' ? (
        <p className="mt-1.5 text-sm leading-snug text-white sm:text-base">
          <strong className="font-bold">{name}</strong> has waited{' '}
          <strong className="text-(--ab-gold) tabular-nums">{daysLabel(spotlight.row.days)}</strong>{' '}
          ({yearsLabel(spotlight.row.days)}) since{' '}
          <span className="font-semibold">{spotlight.row.lastSkinName}</span> (
          <time dateTime={spotlight.row.lastSkinDate}>{fmtDate(spotlight.row.lastSkinDate)}</time>).
        </p>
      ) : (
        <p className="mt-1.5 text-sm leading-snug text-white sm:text-base">
          {name} is not in the index yet: the facts snapshot has no release
          date for any of their skins, so there is no wait to count.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {spotlight.kind === 'ranked' && (
          <button type="button" onClick={onJump} className={spotlightAction}>
            <FontAwesomeIcon icon={faArrowDown} className="h-3.5" />
            Jump to row
          </button>
        )}
        <Link to="/champions/$id" params={{ id }} className={spotlightAction}>
          {name} skins
        </Link>
        {(spotlight.kind === 'ranked' || spotlight.skinCount > 0) && (
          <Link to="/battle" search={{ champion: id }} className={spotlightAction}>
            <FontAwesomeIcon icon={faShuffle} className="h-3.5" />
            Battle {name}
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={onClear}
        aria-label="Clear spotlight"
        className="absolute top-2 right-2 inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-(--ab-dim) transition-colors hover:bg-white/[0.06] hover:text-white"
      >
        <FontAwesomeIcon icon={faXmark} className="h-4" />
      </button>
    </section>
  )
}

// ─── the table ──────────────────────────────────────────────────────────────

// A real <table>, because "champion, days, last skin, date" is tabular data
// and nothing else. Server-rendered in rank order, so a crawler, a reader with
// scripts off and an answer engine all get the same ordered list the browser
// paints; sorting only re-orders what is already there.
//
// At 390px the thumbnail stacks above the champion name and Battle collapses
// to an icon, so every column (years and art included) fits without a
// horizontal scroll.
const COLUMNS: { key: SortKey; label: ReactNode; className: string }[] = [
  { key: 'champion', label: 'Champion', className: 'text-left' },
  {
    key: 'days',
    label: (
      <>
        <span className="sm:hidden">Days</span>
        <span className="max-sm:hidden">Days waiting</span>
      </>
    ),
    className: 'w-[5.5rem] pr-2 text-left sm:w-32 sm:pr-4 lg:w-40',
  },
  { key: 'released', label: 'Last skin', className: 'text-left' },
  {
    key: 'skins',
    label: 'Skins',
    className: 'hidden w-20 pr-3 text-right sm:table-cell',
  },
]

function SortHeader({
  column,
  sort,
  onSort,
}: {
  column: (typeof COLUMNS)[number]
  sort: { key: SortKey; dir: SortDir }
  onSort: (key: SortKey) => void
}) {
  const active = sort.key === column.key
  return (
    <th
      scope="col"
      className={`py-2 font-normal ${column.className}`}
      aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(column.key)}
        className={`inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1 py-1 text-left transition-colors hover:text-white sm:gap-2 ${
          active ? 'text-(--ab-gold)' : ''
        }`}
      >
        {column.label}
        <FontAwesomeIcon
          icon={!active ? faSort : sort.dir === 1 ? faSortUp : faSortDown}
          className={`h-3 shrink-0 ${active ? '' : 'opacity-40'}`}
        />
      </button>
    </th>
  )
}

function DroughtTable({
  rows,
  longestDays,
  spotlightId,
  sort,
  onSort,
}: {
  rows: DroughtRow[]
  longestDays: number
  spotlightId: string | null
  sort: { key: SortKey; dir: SortDir }
  onSort: (key: SortKey) => void
}) {
  return (
    <div className={`${panelCard} overflow-hidden`}>
      <table className="w-full table-fixed border-collapse text-left text-sm sm:text-base">
        <caption className="sr-only">
          Days since each champion's last skin
        </caption>
        <thead className="border-b border-white/10 bg-white/[0.04] text-xs text-(--ab-dim) uppercase sm:tracking-widest">
          <tr>
            {/* The drought rank is an identity, not a row position: it stays
                with the champion when another column does the sorting. */}
            <th scope="col" className="w-8 py-2 pr-2 text-right font-normal sm:w-11">
              #
            </th>
            {COLUMNS.map((column) => (
              <SortHeader
                key={column.key}
                column={column}
                sort={sort}
                onSort={onSort}
              />
            ))}
            <th scope="col" className="w-12 py-2 pr-1.5 font-normal lg:w-28 lg:pr-3">
              <span className="sr-only">Battle</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const id = championSlug(r.championId)
            const spotlit = id === spotlightId
            return (
              <tr
                key={r.championId}
                id={rowAnchorId(r.championId)}
                data-spotlight={spotlit || undefined}
                className={`scroll-mt-28 border-b border-white/10 align-top transition-colors last:border-0 ${
                  spotlit
                    ? 'bg-(--ab-gold)/10 [&>td:first-child]:shadow-[inset_3px_0_0_var(--ab-gold)]'
                    : 'hover:bg-white/5 focus-within:bg-white/5'
                }`}
              >
                <td className={`py-3 pr-2 text-right font-serif text-sm font-bold tabular-nums ${spotlit || r.rank <= 3 ? 'text-(--ab-gold)' : 'text-(--ab-dim)'}`}>
                  {r.rank}
                </td>
                <td className="py-2 pr-2 sm:pr-3">
                  <div className="flex min-w-0 flex-col gap-1 lg:flex-row lg:items-center lg:gap-3">
                    <img
                      src={skinThumb(r.lastSkinSplashUrl, 192)}
                      data-raw={r.lastSkinSplashUrl}
                      onError={fallbackToRaw}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      width={64}
                      height={36}
                      className="mt-1 aspect-video w-14 shrink-0 rounded-md object-cover sm:w-16 lg:mt-0"
                    />
                    <Link
                      to="/champions/$id"
                      params={{ id }}
                      data-drought-champ-link
                      className="inline-flex min-h-11 min-w-11 max-w-full items-center break-words font-sans leading-tight font-bold text-white transition duration-150 hover:text-(--ab-gold)"
                    >
                      {r.championName}
                    </Link>
                  </div>
                </td>
                <td className="py-3 pr-2 sm:pr-4">
                  <span className="block font-bold text-(--ab-gold) tabular-nums">
                    {n(r.days)}
                    <span className="max-sm:hidden"> {r.days === 1 ? 'day' : 'days'}</span>
                  </span>
                  <span className="block text-xs text-(--ab-dim) tabular-nums">
                    {years(r.days)} {years(r.days) === '1.0' ? 'yr' : 'yrs'}
                  </span>
                  <span aria-hidden className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <span
                      className="block h-full rounded-full bg-(--ab-gold)"
                      style={{ width: `${droughtBarWidth(r.days, longestDays)}%` }}
                    />
                  </span>
                </td>
                <td className="py-2 pr-2">
                  <Link
                    to="/skins/$slug"
                    params={{ slug: r.lastSkinSlug }}
                    className="inline-flex min-h-11 min-w-11 max-w-full items-center break-words leading-tight text-(--ab-dim) transition duration-150 hover:text-white"
                  >
                    {r.lastSkinName}
                  </Link>
                  <span className="block text-xs text-(--ab-dim)">
                    <time dateTime={r.lastSkinDate}>
                      {fmtDate(r.lastSkinDate)}
                    </time>
                  </span>
                </td>
                <td className="hidden py-3 pr-3 text-right text-(--ab-dim) tabular-nums sm:table-cell">
                  {r.skinCount}
                </td>
                <td className="py-2 pr-1.5 text-right lg:pr-3">
                  <Link
                    to="/battle"
                    search={{ champion: id }}
                    aria-label={`Battle ${r.championName} skins`}
                    className="inline-flex size-11 items-center justify-center gap-2 rounded-full border border-white/12 bg-[#050a12] text-xs font-bold text-[#e8ecf4] transition-colors hover:border-(--ab-gold)/50 hover:text-(--ab-gold) lg:w-auto lg:px-4 lg:text-sm"
                  >
                    <FontAwesomeIcon icon={faShuffle} className="h-3.5" />
                    <span className="max-lg:hidden">Battle</span>
                  </Link>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ─── provenance ─────────────────────────────────────────────────────────────

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs tracking-widest text-(--ab-dim) uppercase">{label}</dt>
      <dd className="mt-1 font-sans text-lg font-bold text-white">
        {children}
      </dd>
    </div>
  )
}

// Who made this number, out of what, and when. A journalist or an answer
// engine that cannot attribute a figure cannot use it - and the distinction
// matters in both directions here: Riot owns the game data, the derivation is
// ours, and neither implies the other endorses anything.
function SourceBlock({ state }: { state: DroughtState }) {
  return (
    <section
      aria-labelledby="source-heading"
      className={`${panelCard} animate-fade-up mt-10 p-5 sm:p-6`}
    >
      <h2
        id="source-heading"
        className={sectionTitleClass}
      >
        What this rests on
      </h2>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Champions measured">{n(state.stats.champions)}</Stat>
        <Stat label="Longest drought">{daysLabel(state.stats.longestDays)}</Stat>
        <Stat label="Average wait">{daysLabel(state.stats.averageDays)}</Stat>
        <Stat label="Waiting 2+ years">{n(state.stats.overTwoYears)}</Stat>
        <Stat label="Counted as of">
          <time dateTime={state.date}>{fmtDate(state.date)}</time>
        </Stat>
      </dl>
      <p className="mt-4 max-w-2xl text-sm text-(--ab-dim)">
        Release dates come from the committed League Wiki SkinData snapshot,
        taken at patch {state.patch} on{' '}
        <time dateTime={state.snapshotAt}>
          {fmtDate(state.snapshotAt, 'long')}
        </time>
        ; champions and skins come from Riot's own catalog. Riot Games owns the
        game data and does not endorse this site. The index itself - the elapsed
        days, the ranking, the averages - is SkinBattle's, recomputed on every
        request from that day's date rather than read off a stored counter.
        Skin counts exclude each champion's base look, the same way{' '}
        <Link
          to="/skins"
          className={sourceLink}
        >
          the catalog
        </Link>{' '}
        and the champion pages count.{' '}
        <Link
          to="/methodology"
          className={sourceLink}
        >
          How SkinBattle's data is built
        </Link>
        .
      </p>
      <p className="mt-3 max-w-2xl text-sm text-(--ab-dim) [overflow-wrap:anywhere]">
        Cite as: <span className="text-white">{droughtCitation(state.date)}</span>
      </p>
    </section>
  )
}

// ─── page ───────────────────────────────────────────────────────────────────

function DroughtPage() {
  const state = Route.useLoaderData()
  const { champion: spotlightSlug } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [filter, setFilter] = useState('')
  const [milestone, setMilestone] = useState<Milestone>('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: 'days',
    dir: -1,
  })
  // Bumped to ask for a scroll once the next render has the row on screen.
  const [scrollRequest, setScrollRequest] = useState(0)

  const counts = useMemo(() => milestoneCounts(state.rows), [state.rows])
  const spotlight = useMemo(() => findSpotlight(state, spotlightSlug), [state, spotlightSlug])
  const spotlightId = spotlight?.kind === 'ranked' ? championSlug(spotlight.row.championId) : null

  const searcher = useMemo(
    () => createSearcher(state.rows, { keys: ['championName'] }),
    [state.rows],
  )

  const rows = useMemo(
    () =>
      sortDroughtRows(
        searcher.search(filter).filter((r) => inMilestone(r, milestone)),
        sort.key,
        sort.dir,
      ),
    [searcher, filter, milestone, sort],
  )

  const onSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key ? { key, dir: (s.dir * -1) as SortDir } : { key, dir: FIRST_DIR[key] },
    )

  // Make sure the spotlit row is in the current view, then scroll to it.
  const jumpToSpotlight = () => {
    if (spotlight?.kind !== 'ranked') return
    if (!inMilestone(spotlight.row, milestone)) setMilestone('all')
    if (filter && !searcher.search(filter).some((r) => r.championId === spotlight.row.championId)) {
      setFilter('')
    }
    setScrollRequest((x) => x + 1)
  }

  // Arriving with ?champion= (the champion page's drought link) lands on the
  // banner, not a row thousands of pixels down whose position lazy art can
  // still shift: the banner already carries the rank, days and actions.
  useEffect(() => {
    if (!spotlight) return
    document
      .getElementById('drought-spotlight')
      ?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotlightSlug])

  // "Jump to row": scroll to it and move focus there, so keyboard and screen
  // reader users land on the row too, not back on the banner button.
  useEffect(() => {
    if (!scrollRequest || !spotlightId) return
    const row = document.getElementById(`drought-champ-${spotlightId}`)
    if (!row) return
    row.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' })
    row.querySelector<HTMLElement>('[data-drought-champ-link]')?.focus({ preventScroll: true })
  }, [scrollRequest, spotlightId])

  const clearSpotlight = () =>
    navigate({ search: {}, replace: true, resetScroll: false })

  return (
    <div className={pageContainerFocused}>
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: 'Home', path: '/' },
            { name: 'Rankings', path: '/rankings/all' },
            { name: 'The Skin Drought Index', path: DROUGHT_PATH },
          ]),
          datasetJsonLd({
            name: 'The Skin Drought Index',
            description:
              "Days since each League of Legends champion's most recent skin release, ranked longest first.",
            path: DROUGHT_PATH,
            dateModified: state.date,
            basedOn: [
              `League of Legends Wiki SkinData snapshot (patch ${state.patch})`,
              'Riot Games champion and skin catalog',
            ],
          }),
        ]}
      />

      <nav aria-label="Breadcrumb" className="mb-3 text-sm font-semibold">
        <ol className="flex flex-wrap items-center gap-x-2 text-(--ab-dim)">
          <li>
            <Link to="/" className={textLink}>
              Home
            </Link>
          </li>
          <li aria-hidden className="text-icon/50">
            /
          </li>
          <li>
            <Link
              to="/rankings/$slice"
              params={{ slice: 'all' }}
              className={textLink}
            >
              Rankings
            </Link>
          </li>
          <li aria-hidden className="text-icon/50">
            /
          </li>
          <li aria-current="page" className="text-(--ab-gold)">
            The Skin Drought Index
          </li>
        </ol>
      </nav>
      <PageHeader
        eyebrow="Rankings · Drought Index"
        title="The Skin Drought Index"
        subtitle="Days since every champion's last skin, ranked. Settle the argument with a link."
        className="mb-6"
      />

      {state.rows.length > 0 && (
        <section aria-labelledby="answer-heading" className="animate-fade-up">
          <h2 id="answer-heading" className={`${eyebrowClass} mb-3`}>
            {counts.club > 0 ? 'Longest waits · The 1,000-Day Club' : 'Longest waits'}
          </h2>
          <DroughtPodium rows={state.rows} />
          <AnswerStrip state={state} clubCount={counts.club} />
        </section>
      )}

      <section aria-labelledby="index-heading" className="animate-fade-up mt-10">
        <h2 id="index-heading" className={`${sectionTitleClass} mb-4`}>
          Every champion's wait
        </h2>

        {spotlight && (
          <SpotlightBanner
            spotlight={spotlight}
            onJump={jumpToSpotlight}
            onClear={clearSpotlight}
          />
        )}

        <TabDock ariaLabel="Filter by wait" className="mb-3">
          {MILESTONES.map(({ key, label }) => {
            const count = counts[key]
            const active = milestone === key
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                disabled={key !== 'all' && count === 0}
                onClick={() => setMilestone(key)}
                className={`${tabDockPill(active)} disabled:cursor-not-allowed disabled:opacity-45`}
              >
                {label}
                <span className={`tabular-nums ${active ? '' : 'text-(--ab-dim)'}`}>{n(count)}</span>
              </button>
            )
          })}
        </TabDock>

        <div className="mb-4 flex items-center gap-3">
          <div className="relative min-w-0 flex-1">
            <FontAwesomeIcon
              icon={faMagnifyingGlass}
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 -translate-y-1/2 text-(--ab-dim)"
            />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Find a champion…"
              aria-label="Find a champion"
              className="min-h-11 w-full rounded-full border border-white/12 bg-[#0a1220] pr-4 pl-9 text-white transition-colors placeholder:text-(--ab-dim) hover:border-(--ab-gold)/45 focus:border-(--ab-gold)"
            />
          </div>
          <span aria-live="polite" className="shrink-0 text-sm text-(--ab-dim) tabular-nums">
            {rows.length} of {state.stats.champions}
          </span>
        </div>

        {rows.length > 0 ? (
          <DroughtTable
            rows={rows}
            longestDays={state.stats.longestDays}
            spotlightId={spotlightId}
            sort={sort}
            onSort={onSort}
          />
        ) : (
          <p className={`${panelCard} flex min-h-16 items-center justify-center p-4 text-sm text-(--ab-dim) [overflow-wrap:anywhere]`}>
            {filter.trim()
              ? `No champion matches "${filter.trim()}" in this view.`
              : 'No champion fits this view right now.'}
          </p>
        )}
      </section>

      {state.undated.length > 0 && (
        <p className="mt-6 max-w-2xl text-sm text-(--ab-dim)">
          Not yet measurable, because the facts snapshot has no release date for
          any of their skins:{' '}
          {state.undated.map((u) => u.championName).join(', ')}. They are left
          out of the ranking and the averages rather than counted as zero.
        </p>
      )}

      <SourceBlock state={state} />

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <Link
          to="/rankings/$slice"
          params={{ slice: 'all' }}
          className={btnSecondarySm}
        >
          Full ranking
        </Link>
      </div>
    </div>
  )
}
