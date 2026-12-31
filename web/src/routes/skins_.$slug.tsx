import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChartLine,
  faLayerGroup,
  faRankingStar,
  faShuffle,
} from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import JsonLd from '~/components/JsonLd'
import ShareSkin from '~/components/ShareSkin'
import {
  btnPrimary,
  btnSecondarySm,
  eyebrowClass,
  pageContainerWide,
  panelCard,
  panelCardGold,
  sectionTitleClass,
} from '~/lib/ui'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { fetchSkinPage, fetchSkinPersonalTake } from '~/lib/games/serverFns'
import { guestRestoreToken, rememberGuestToken } from '~/lib/games/client'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd } from '~/lib/games/jsonLd'
import { robotsMeta, skinIsIndexable } from '~/lib/games/seo'
import { rankingStateOf, unfurlAsk, type RankingState } from '~/lib/games/settle'
import { skinFactLine } from '~/lib/games/championPageHelpers'
import { kebab } from '~/lib/games/slug'
import { skinTitleName } from '~/lib/skinName'
import type {
  SkinLinePeer,
  SkinPageState,
  SkinPeerCard,
  SkinPersonalTake as SkinPersonalTakeState,
} from '~/lib/games/types'

// The skin dossier: one URL per skin, and the answer surface for "what is
// <skin>" and "where does it rank" - its place in its own wardrobe, the
// rivals either side of it, what it costs, when it landed, what line it
// belongs to. Everything that answers that is server-rendered from loader
// data and present with JavaScript off.
//
// The HTML is anonymous: the loader takes no restore token and the state
// carries nothing about the viewer, so every visitor gets the same page and
// the edge can cache it (server.mjs publicSsrCacheControl). The viewer's own
// take is fetched after hydration by SkinPersonalTake.
//
// Two disciplines run through the page. Only VERIFIED attributes are rendered:
// every fact comes from the committed League Wiki snapshot or the live
// catalog, and anything missing is omitted rather than printed empty - ~1,900
// pages that each say "Price: unknown" are ~1,900 thin pages. And the verdict
// is skinAnswerBlock's call, never this page's: a dossier's crowd is its OWN,
// most skins have only a handful of voters, so provisional is the ordinary
// reading here.

// Enough skins for Tier Drop to build a champion board (MIN_BOARD in
// server/tierlist.ts) - same gate as the champion page.
const MIN_TIER_BOARD = 4

export const Route = createFileRoute('/skins_/$slug')({
  // Stable URLs, immutable key: any slug whose trailing ID resolves gets
  // redirected to the canonical spelling - old links survive renames. A slug
  // that resolves to nothing (no trailing id, or one no skin carries) returns
  // a real 404 through notFound(), not a 500.
  loader: async ({ params }) => {
    const state = await fetchSkinPage({ data: { slug: params.slug } })
    if (!state) throw notFound()
    if (state.slug !== params.slug) {
      throw redirect({
        to: '/skins/$slug',
        params: { slug: state.slug },
        statusCode: 301,
      })
    }
    return state
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ title: 'Skin | SkinBattle' }] }
    const title = `${skinTitleName(loaderData.name, loaderData.championName)} | SkinBattle`
    // Generated from this skin's live rating, so it moves as votes land and no
    // two dossiers share a sentence - the only defence against ~1,900
    // near-identical descriptions. No "best" claim the data has not paid for:
    // skinAnswerBlock decides these words, here and in the body both.
    const description = `${loaderData.answer.answer} ${factsLine(loaderData)}`
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        // Never-battled skins are thin/near-duplicate; index once they fight.
        ...robotsMeta(skinIsIndexable(loaderData.community?.battles)),
        // The unfurl is a share, not a snippet: the verdict sentence and the
        // ask, where the search description above stays the stable one.
        ...ogMeta({
          title,
          description: `${loaderData.answer.answer} ${unfurlAsk(loaderData.answer.confidence)}`,
          imagePath: `/og/skin/${loaderData.skinId}`,
          path: `/skins/${loaderData.slug}`,
        }),
      ],
      links: [canonicalLink(`/skins/${loaderData.slug}`)],
    }
  },
  notFoundComponent: () => (
    <ErrorState
      title="No such skin"
      message="That link doesn't resolve to a skin in the catalog."
      retry={false}
      back={{ to: '/rankings/all', label: 'The full ranking' }}
    />
  ),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load this skin" message={error.message} />
  ),
  component: SkinPage,
})

// ─── formatting ─────────────────────────────────────────────────────────────

const n = (v: number) => v.toLocaleString('en-US')

// Parsed as UTC and printed as UTC: a date-only release must name the same day
// in every timezone, and must not shift between the server render and the
// client one.
const fmtDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })

const article = (word: string) => (/^[aeiou]/i.test(word) ? 'An' : 'A')

const primaryLines = (state: SkinPageState) =>
  state.facts?.sets.filter((s) => s !== 'Legacy') ?? []

// The verified attributes as one sentence, for the meta description. Same
// omit-if-missing rule the body uses, so a skin the snapshot has nothing for
// gets a shorter description rather than a hollow one.
function factsLine(state: SkinPageState): string {
  const f = state.facts
  const parts = [`${article(state.championName)} ${state.championName} skin`]
  if (f?.cost != null) parts.push(`${n(f.cost)} RP`)
  if (f?.release) parts.push(`released ${fmtDate(f.release)}`)
  const line = primaryLines(state)[0]
  if (line) parts.push(`part of the ${line} line`)
  return `${parts.join(', ')}.`
}

// The splash corner badge, medal colours matching /og/skin and the
// leaderboards: gold, silver, bronze, then an obsidian pill.
function medalBadge(rank: number): string {
  if (rank === 1) return 'bg-(--ab-gold) text-(--ab-base)'
  if (rank === 2) return 'bg-[#eef3fa] text-[#050a12]'
  if (rank === 3) return 'bg-[#c98a55] text-[#050a12]'
  return 'border border-(--ab-gold)/45 bg-[#050a12]/90 text-(--ab-gold)'
}

// The one-line gap to a neighbour. A tie is equal champion rank; distinct
// ranks whose rounded ratings match are still apart, just by under 1 Elo.
function gapLine(
  peer: SkinPeerCard,
  ownRank: number | null,
  ownRating: number,
  dir: 'behind' | 'ahead of',
): string {
  const who = `#${peer.rank} ${peer.name}`
  if (peer.rank === ownRank) return `Tied with ${who}`
  const gap = Math.abs(peer.rating - ownRating)
  return `${gap === 0 ? '< 1' : n(gap)} Elo ${dir} ${who}`
}

// The hero pill. "Early leader" is only true of the wardrobe's #1, so any
// other provisional skin says what it actually is: a live rating.
function statusPill(
  state: RankingState,
  championRank: number | null,
  championTotal: number,
): { label: string; live: boolean } {
  if (state === 'settled') return { label: 'Settled', live: false }
  if (state === 'empty') return { label: 'No battles yet', live: false }
  return championRank === 1 && championTotal > 1
    ? { label: 'Early leader · needs votes', live: true }
    : { label: 'Live rating · needs votes', live: true }
}

function eloDelta(delta: number): string {
  if (delta === 0) return 'Even'
  return `${delta > 0 ? '+' : '−'}${n(Math.abs(delta))} Elo`
}

const textLink =
  '-mx-1 inline-flex min-h-11 min-w-11 max-w-full items-center px-1 transition-colors hover:text-white'
const crumbLink = `${textLink} whitespace-nowrap`
const goldLink = `${textLink} font-semibold text-(--ab-gold) underline underline-offset-4`
const moreLink =
  'inline-flex min-h-11 items-center text-sm font-bold text-(--ab-gold) transition-colors hover:text-white'
const card = 'rounded-lg border border-white/12 bg-[#0a1220]'
const pillDark = 'rounded-full bg-[#050a12]/90 px-2.5 py-1 text-xs font-extrabold'

// ─── page ───────────────────────────────────────────────────────────────────

function SkinPage() {
  const state = Route.useLoaderData()
  const posthog = usePostHog()
  const rankingState = rankingStateOf(state.answer.confidence)

  useEffect(() => {
    posthog?.capture('skin_page_viewed', {
      skin_id: state.skinId,
      skin_name: state.name,
      champion_id: state.championId,
      champion_name: state.championName,
      elo_rank: state.community?.rank ?? null,
      champion_rank: state.championRank,
      battles: state.community?.battles ?? 0,
      ranking_state: rankingState,
    })
    // Fire once the idle client is available, then once per skin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posthog, state.skinId])

  const f = state.facts
  const year = f?.release?.slice(0, 4)
  const subtitle = [
    `${article(state.championName)} ${state.championName} skin`,
    year,
    f?.cost != null ? `${n(f.cost)} RP` : null,
  ].filter(Boolean)

  return (
    <div className={pageContainerWide}>
      {/* The trail the site's own IA describes: /skins is the catalog door,
          /champions its second lens, and this skin sits under its champion. */}
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Skins', path: '/skins' },
          { name: state.championName, path: `/champions/${state.championId.toLowerCase()}` },
          { name: state.name, path: `/skins/${state.slug}` },
        ])}
      />

      <header className="animate-fade-up mb-5">
        <nav aria-label="Breadcrumb" className="mb-1 text-sm font-semibold">
          <ol className="flex flex-wrap items-center gap-x-2 text-(--ab-dim)">
            <li>
              <Link to="/" className={crumbLink}>
                Home
              </Link>
            </li>
            <li aria-hidden className="text-icon/60">/</li>
            <li>
              <Link to="/skins" className={crumbLink}>
                Skins
              </Link>
            </li>
            <li aria-hidden className="text-icon/60">/</li>
            <li>
              <Link to="/champions/$id" params={{ id: state.championId.toLowerCase() }} className={crumbLink}>
                {state.championName}
              </Link>
            </li>
            <li aria-hidden className="text-icon/60">/</li>
            <li aria-current="page" className="min-w-0 text-(--ab-gold) [overflow-wrap:anywhere]">
              {state.name}
            </li>
          </ol>
        </nav>

        <h1 className="ab-page-title flex flex-wrap items-center gap-x-3 gap-y-2 [overflow-wrap:anywhere]">
          {state.name}
          {(state.isNew || f?.availability === 'Upcoming') && (
            <span className="rounded-full bg-blue5/90 px-2 py-1 font-sans text-xs font-bold uppercase tracking-wider text-blue1 outline outline-blue3 -outline-offset-1">
              {f?.availability === 'Upcoming' ? 'Upcoming' : 'New this patch'}
            </span>
          )}
        </h1>
        <p className="mt-1 text-base text-(--ab-dim) sm:text-lg">
          {subtitle.join(' · ')}
        </p>
      </header>

      <Hero state={state} rankingState={rankingState} />

      <SkinPersonalTake
        key={state.skinId}
        skinId={state.skinId}
        championId={state.championId}
        championName={state.championName}
      />

      <Facts state={state} />
      <Wardrobe state={state} />
      <LinePeers state={state} />
    </div>
  )
}

// ─── hero ───────────────────────────────────────────────────────────────────

function Hero({ state, rankingState }: { state: SkinPageState; rankingState: RankingState }) {
  const posthog = usePostHog()
  const c = state.community
  const champSlug = state.championId.toLowerCase()
  const pill = statusPill(rankingState, state.championRank, state.championTotal)
  const showRankBadge = state.championRank !== null && state.championTotal > 1
  // Over head-to-head battles only: `battles` also counts Tier Drop
  // placements, which have no "win".
  const winRate = c && c.h2hBattles > 0 ? Math.round((100 * c.wins) / c.h2hBattles) : null
  const above = state.rivals.above
  const below = state.rivals.below
  // A one-skin wardrobe has no champion pool to battle in, so the pin goes
  // out without a champion filter - championBattleCta's rule.
  const battleSearch =
    state.championTotal > 1
      ? { champion: champSlug, skin: Number(state.skinId) }
      : { skin: Number(state.skinId) }

  const ctaClick = (cta: 'battle' | 'tier-drop') =>
    posthog?.capture('settle_cta_clicked', {
      page_type: 'skin',
      champion: champSlug,
      skin_id: state.skinId,
      ranking_state: rankingState,
      cta,
    })

  const proof = c
    ? [
        `${n(c.battles)} ${c.battles === 1 ? 'battle' : 'battles'}`,
        winRate !== null ? `${winRate}% won` : null,
        state.votersCount > 0
          ? `${n(state.votersCount)} ${state.votersCount === 1 ? 'voter' : 'voters'}`
          : null,
      ].filter(Boolean)
    : []

  return (
    <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-[1.2fr_0.8fr] lg:gap-6">
      {/* Splash first on every width: it is the thing the page is about. */}
      <div className="animate-fade-up relative isolate min-w-0">
        <img
          src={skinThumb(state.splashUrl, 96, 65)}
          data-raw={state.splashUrl}
          onError={fallbackToRaw}
          alt=""
          aria-hidden
          decoding="async"
          className="ab-aura absolute inset-0 -z-10 size-full rounded-lg object-cover opacity-25!"
        />
        <div className={`${panelCardGold} relative aspect-video overflow-hidden`}>
          <img
            src={state.splashUrl}
            alt={`${state.name} splash art`}
            fetchPriority="high"
            decoding="async"
            className="size-full object-cover"
          />
          <span
            className={`${pillDark} absolute top-3 left-3 inline-flex items-center gap-2 border border-white/12 ${
              rankingState === 'settled' ? 'text-(--ab-gold)' : pill.live ? 'text-blue1' : 'text-(--ab-dim)'
            }`}
          >
            {pill.live && <span className="ab-live-dot" aria-hidden />}
            {pill.label}
          </span>
          {showRankBadge && (
            <span
              className={`absolute top-3 right-3 rounded-full px-3 py-1 font-serif text-base font-extrabold tabular-nums shadow-lg ${medalBadge(state.championRank!)}`}
              aria-label={`Number ${state.championRank} ${state.championName} skin`}
            >
              #{state.championRank}
            </span>
          )}
        </div>
      </div>

      <section
        aria-labelledby="standing-heading"
        className={`${panelCard} animate-fade-up flex min-w-0 flex-col gap-4 p-5 sm:p-6`}
      >
        <div>
          <h2 id="standing-heading" className={eyebrowClass}>
            Champion standing
          </h2>
          {state.championRank !== null && state.championTotal > 1 ? (
            <p className="mt-2 flex flex-wrap items-baseline gap-x-2 font-serif text-white">
              <span className="text-5xl font-extrabold text-(--ab-gold) tabular-nums">
                #{state.championRank}
              </span>
              <span className="text-xl font-bold [overflow-wrap:anywhere]">
                of {n(state.championTotal)} {state.championName} skins
              </span>
            </p>
          ) : (
            <p className="mt-2 font-serif text-3xl font-extrabold text-white [overflow-wrap:anywhere]">
              {c
                ? state.championTotal <= 1
                  ? `Only ${state.championName} skin`
                  : 'Rated overall'
                : 'Not battled yet'}
            </p>
          )}

          {c ? (
            <dl className="mt-3 space-y-1 text-sm text-(--ab-dim)">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt className="sr-only">Rating</dt>
                <dd className="text-lg font-bold text-white tabular-nums">
                  {n(c.rating)} Elo <span className="text-(--ab-dim)">± {c.uncertainty}</span>
                </dd>
              </div>
              <div>
                <dt className="sr-only">Overall rank</dt>
                <dd className="tabular-nums">
                  #{n(c.rank)} of {n(state.ratedTotal)} overall
                </dd>
              </div>
              <div>
                <dt className="sr-only">Evidence</dt>
                <dd className="tabular-nums">{proof.join(' · ')}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-2 text-sm text-(--ab-dim)">
              No community rating yet. The first vote puts it on the board.
            </p>
          )}

          {c && above && (
            <Link
              to="/skins/$slug"
              params={{ slug: above.slug }}
              className={`${goldLink} mt-1 text-sm [overflow-wrap:anywhere]`}
            >
              {gapLine(above, state.championRank, c.rating, 'behind')}
            </Link>
          )}
          {c && !above && below && state.championRank === 1 && (
            <Link
              to="/skins/$slug"
              params={{ slug: below.slug }}
              className={`${goldLink} mt-1 text-sm [overflow-wrap:anywhere]`}
            >
              {gapLine(below, state.championRank, c.rating, 'ahead of')}
            </Link>
          )}
        </div>

        <div className="mt-auto flex flex-col gap-3">
          {/* The battle opens on THIS skin, against a wardrobe-mate, so the
              visitor's vote lands on the skin they came for. */}
          <Link
            to="/battle"
            search={battleSearch}
            onClick={() => ctaClick('battle')}
            aria-label={`Challenge ${state.name}`}
            className={`${btnPrimary} w-full text-center [overflow-wrap:anywhere]`}
          >
            <FontAwesomeIcon icon={faShuffle} className="h-4" />
            <span className="sm:hidden">Battle this skin</span>
            <span className="hidden sm:inline">Challenge {state.name}</span>
          </Link>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>*:last-child:nth-child(odd)]:col-span-2 [&>*]:min-w-0 max-sm:[&>*]:px-3! max-sm:[&>*]:text-xs! sm:[&>*]:flex-auto sm:[&>*]:px-4!">
            <ShareSkin
              name={state.name}
              championName={state.championName}
              championSlug={champSlug}
              skinId={state.skinId}
              championRank={state.championRank}
              championTotal={state.championTotal}
              globalRank={c?.rank ?? null}
              ratedTotal={state.ratedTotal}
              battles={c?.battles ?? 0}
              state={rankingState}
              path={`/skins/${state.slug}`}
            />
            <Link
              to="/champions/$id"
              params={{ id: state.championId.toLowerCase() }}
              className={`${btnSecondarySm} text-center [overflow-wrap:anywhere]`}
            >
              <FontAwesomeIcon icon={faRankingStar} className="h-4" />
              {state.championName} rankings
            </Link>
            {state.championTotal >= MIN_TIER_BOARD && (
              <Link
                to="/battle/tier-drop"
                search={{ set: `champion:${state.championId}` }}
                onClick={() => ctaClick('tier-drop')}
                aria-label={`Rank ${state.championName} in Tier Drop`}
                className={`${btnSecondarySm} text-center`}
              >
                <FontAwesomeIcon icon={faLayerGroup} className="h-4" />
                Tier Drop
              </Link>
            )}
          </div>
          <details className="group text-sm text-(--ab-dim)">
            <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-bold text-(--ab-gold) transition-colors hover:text-white">
              <span
                aria-hidden
                className="size-2 shrink-0 -rotate-45 border-r-2 border-b-2 motion-safe:transition-transform group-open:rotate-45"
              />
              How this rating works
            </summary>
            <div className="space-y-2 pt-1 leading-relaxed">
              <p className="text-white">{state.answer.answer}</p>
              <p>{state.answer.basis}</p>
              {/* /methodology directly: /rankings/elo 301s here. */}
              <Link to="/methodology" className={goldLink}>
                Read the full methodology →
              </Link>
            </div>
          </details>
        </div>
      </section>
    </div>
  )
}

// ─── the viewer's own take ──────────────────────────────────────────────────

// Fetched after hydration so the cached HTML stays anonymous. Renders only
// for a viewer who has battled this skin; everyone else sees nothing.
function SkinPersonalTake({
  skinId,
  championId,
  championName,
}: {
  skinId: string
  championId: string
  championName: string
}) {
  const [take, setTake] = useState<SkinPersonalTakeState | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetchSkinPersonalTake({
      data: { skinId, championId, restoreToken: guestRestoreToken() },
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted || !result) return
        rememberGuestToken(result.guestToken)
        setTake(result)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [skinId, championId])

  if (!take) return null
  const gap = take.gap
  return (
    <section
      aria-label="Your take"
      className={`${panelCardGold} animate-fade-up mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-5`}
    >
      <p className="flex items-center gap-2 text-sm font-bold text-(--ab-gold)">
        <FontAwesomeIcon icon={faChartLine} className="h-4" />
        Your take
      </p>
      <p className="font-sans text-lg font-bold text-white tabular-nums">
        {n(take.rating)} Elo
        <span className="ml-2 text-sm font-semibold text-(--ab-dim)">
          from {n(take.battles)} {take.battles === 1 ? 'battle' : 'battles'}
        </span>
      </p>
      {gap !== null && (
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
            gap > 0
              ? 'bg-blue2/15 text-blue1'
              : gap < 0
                ? 'bg-danger/15 text-danger'
                : 'bg-white/10 text-white'
          }`}
        >
          {gap === 0 ? 'Same as the room' : `${gap > 0 ? '+' : '−'}${n(Math.abs(gap))} vs room`}
        </span>
      )}
      {take.championRank !== null && take.championRated > 1 && (
        <span className="text-sm text-(--ab-dim) tabular-nums">
          Your #{take.championRank} of {take.championRated} rated {championName} skins
        </span>
      )}
      <Link to="/profile" className={`${moreLink} sm:ml-auto`}>
        See your Mirror →
      </Link>
    </section>
  )
}

// ─── facts ──────────────────────────────────────────────────────────────────

// One row of the attribute list. Only rendered by callers that already know
// the value exists - the omit-if-missing decision lives at each call site.
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={`${card} flex min-w-0 flex-col gap-1 p-3.5 [overflow-wrap:anywhere] sm:p-4`}>
      <dt className="text-xs font-semibold uppercase tracking-widest text-(--ab-dim)">{label}</dt>
      <dd className="font-sans text-lg font-bold text-white tabular-nums">{children}</dd>
    </div>
  )
}

function Facts({ state }: { state: SkinPageState }) {
  const f = state.facts
  const lines = primaryLines(state)
  return (
    <section aria-labelledby="facts-heading" className="animate-fade-up mt-10">
      <h2 id="facts-heading" className={`${sectionTitleClass} mb-3`}>
        The facts
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))]">
        {f?.cost != null && (
          <Fact label="Price">
            <Link
              to="/rankings/$slice"
              params={{ slice: `price-${f.cost}` }}
              className={goldLink}
              title={`Best ${n(f.cost)} RP skins`}
            >
              {n(f.cost)} RP
            </Link>
          </Fact>
        )}
        {f?.release && (
          <Fact label="Released">
            <time dateTime={f.release}>{fmtDate(f.release)}</time>
          </Fact>
        )}
        {lines.length > 0 && (
          <Fact label={lines.length === 1 ? 'Skin line' : 'Skin lines'}>
            {lines.map((s, i) => (
              <span key={s}>
                {i > 0 && ', '}
                <Link
                  to="/rankings/$slice"
                  params={{ slice: `line-${kebab(s)}` }}
                  className={goldLink}
                  title={`Best ${s} skins`}
                >
                  {s}
                </Link>
              </span>
            ))}
          </Fact>
        )}
        {f?.availability && (
          <Fact label="Availability">
            {f.availability}
            {f.availability === 'Legacy' && (
              <span className="block text-sm font-semibold text-(--ab-dim)">
                Vaulted, not currently buyable
              </span>
            )}
          </Fact>
        )}
        {f?.rarity && <Fact label="Rarity">{f.rarity}</Fact>}
        <Fact label="Champion">
          <Link to="/champions/$id" params={{ id: state.championId.toLowerCase() }} className={goldLink}>
            {state.championName}
          </Link>
        </Fact>
      </dl>

      {/* Provenance, because the two halves of this page come from different
          places and only one of them is ours. Chromas are deliberately absent:
          no source this repo commits carries them, and an attribute that
          cannot be verified does not get printed. */}
      <p className="mt-4 max-w-3xl text-sm text-(--ab-dim)">
        Splash art, champion and skin names are Riot Games'. Prices, release
        dates and skin lines come from the committed League Wiki snapshot
        {f ? '' : ', which holds nothing for this skin yet'}. The rating and
        ranks are SkinBattle's own, computed from community battles.{' '}
        <Link to="/methodology" className={goldLink}>
          How that works
        </Link>
      </p>
    </section>
  )
}

// ─── the wardrobe ───────────────────────────────────────────────────────────

interface CardSkin {
  slug: string
  name: string
  splashUrl: string
  rank: number | null
  rating: number | null
  cost: number | null
  release: string | null
}

function SkinCard({
  skin,
  label,
  delta,
  rankLabel,
  subline,
}: {
  skin: CardSkin
  label?: string
  delta?: number | null
  rankLabel?: string
  subline?: string
}) {
  const facts = subline ?? skinFactLine(skin)
  return (
    <li className="min-w-0">
      <Link
        to="/skins/$slug"
        params={{ slug: skin.slug }}
        className={`${card} group relative flex h-full flex-col overflow-hidden transition-colors hover:border-(--ab-gold)/55`}
      >
        <div className="relative overflow-hidden">
          <img
            src={skinThumb(skin.splashUrl, 480)}
            srcSet={`${skinThumb(skin.splashUrl, 480)} 480w, ${skinThumb(skin.splashUrl, 768)} 768w`}
            sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 50vw"
            data-raw={skin.splashUrl}
            onError={fallbackToRaw}
            alt=""
            loading="lazy"
            decoding="async"
            className="aspect-video w-full object-cover object-[50%_28%] transition-transform duration-300 motion-safe:group-hover:scale-105"
          />
          {skin.rank !== null && (
            <span className={`${pillDark} absolute top-2 left-2 text-(--ab-gold) tabular-nums`}>
              {rankLabel ?? `#${skin.rank}`}
            </span>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
          {label && <span className="text-xs font-bold uppercase tracking-widest text-(--ab-gold)">{label}</span>}
          <span className="font-serif text-sm leading-snug font-bold text-white [overflow-wrap:anywhere] group-hover:text-(--ab-gold) sm:text-base">
            {skin.name}
          </span>
          {facts && <span className="text-xs font-semibold text-(--ab-dim)">{facts}</span>}
          <span className="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs font-bold tabular-nums sm:text-sm">
            <span className={skin.rating !== null ? 'text-white' : 'text-(--ab-dim)'}>
              {skin.rating !== null ? `${n(skin.rating)} Elo` : 'Unrated'}
            </span>
            {delta != null && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  delta > 0
                    ? 'bg-blue2/15 text-blue1'
                    : delta < 0
                      ? 'bg-danger/15 text-danger'
                      : 'bg-white/10 text-white'
                }`}
              >
                {eloDelta(delta)}
              </span>
            )}
          </span>
        </div>
      </Link>
    </li>
  )
}

function Wardrobe({ state }: { state: SkinPageState }) {
  if (state.championTotal <= 1) return null
  const c = state.community
  const { leader, above, below } = state.rivals
  const rivals = (
    [
      leader && { peer: leader, label: '#1 to beat' },
      above && { peer: above, label: 'Ranked above' },
      below && { peer: below, label: 'Ranked below' },
    ] as ({ peer: SkinPeerCard; label: string } | null)[]
  ).filter((r): r is { peer: SkinPeerCard; label: string } => r !== null)
  const shown = new Set(rivals.map((r) => r.peer.skinId))
  const rest = state.related.filter((r) => !shown.has(r.skinId))
  if (!rivals.length && !rest.length) return null

  return (
    <section aria-labelledby="wardrobe-heading" className="mt-12">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id="wardrobe-heading" className={sectionTitleClass}>
            {rivals.length ? 'Wardrobe rivals' : `More ${state.championName} skins`}
          </h2>
          <p className="mt-1 text-sm text-(--ab-dim)">
            {rivals.length
              ? `The ${state.championName} skins either side of ${state.name}.`
              : `The next few in release order.`}
          </p>
        </div>
        <Link to="/champions/$id" params={{ id: state.championId.toLowerCase() }} className={moreLink}>
          See all {n(state.championTotal)} {state.championName} skins →
        </Link>
      </div>

      {rivals.length > 0 && (
        <ul className="stagger grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
          {rivals.map(({ peer, label }) => (
            <SkinCard
              key={peer.skinId}
              skin={peer}
              label={label}
              delta={c ? peer.rating - c.rating : null}
            />
          ))}
        </ul>
      )}

      {rest.length > 0 && (
        <>
          {rivals.length > 0 && (
            <h3 className="mt-8 mb-3 font-sans text-base font-bold text-white">
              More {state.championName} skins
            </h3>
          )}
          <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {rest.map((r) => (
              <SkinCard key={r.skinId} skin={r} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

// ─── the skin line ──────────────────────────────────────────────────────────

function LinePeers({ state }: { state: SkinPageState }) {
  const peers = state.linePeers
  if (!peers || peers.skins.length === 0) return null
  return (
    <section aria-labelledby="line-heading" className="mt-12">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id="line-heading" className={`${sectionTitleClass} [overflow-wrap:anywhere]`}>
            More in {peers.line}
          </h2>
          <p className="mt-1 text-sm text-(--ab-dim)">
            Other {peers.line} skins, highest rated first.
          </p>
        </div>
        <Link to="/rankings/$slice" params={{ slice: `line-${peers.lineSlug}` }} className={moreLink}>
          See full {peers.line} ranking →
        </Link>
      </div>
      <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {peers.skins.map((p: SkinLinePeer) => (
          <SkinCard
            key={p.skinId}
            skin={{ ...p, rank: p.globalRank }}
            rankLabel={p.globalRank !== null ? `#${n(p.globalRank)} overall` : undefined}
            subline={p.championName}
          />
        ))}
      </ul>
    </section>
  )
}

