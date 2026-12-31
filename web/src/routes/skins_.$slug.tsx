import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowLeft,
  faChartLine,
  faRankingStar,
  faShuffle,
} from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import JsonLd from '~/components/JsonLd'
import Verdict from '~/components/Verdict'
import { btnGoldChamferSm } from '~/lib/ui'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { fetchSkinPage } from '~/lib/games/serverFns'
import { guestRestoreToken, rememberGuestToken } from '~/lib/games/client'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd } from '~/lib/games/jsonLd'
import { robotsMeta, skinIsIndexable } from '~/lib/games/seo'
import { rankingStateOf, unfurlAsk } from '~/lib/games/settle'
import { kebab } from '~/lib/games/slug'
import { skinTitleName } from '~/lib/skinName'
import type { SkinPageState } from '~/lib/games/types'

// The skin dossier: one URL per skin, and the answer surface for "what is
// <skin>" - what it costs, when it landed, what line it belongs to, and where
// the community puts it. Everything that answers that is server-rendered from
// loader data and present with JavaScript off.
//
// Two disciplines run through the page. Only VERIFIED attributes are rendered:
// every fact comes from the committed League Wiki snapshot or the live
// catalog, and anything missing is omitted rather than printed empty - ~1,900
// pages that each say "Price: unknown" are ~1,900 thin pages. And the verdict
// is skinAnswerBlock's call, never this page's: a dossier's crowd is its OWN,
// most skins have only a handful of voters, so provisional is the ordinary
// reading here and gets the same panel, prominence and weight a settled one
// would.

export const Route = createFileRoute('/skins_/$slug')({
  // Stable URLs, immutable key: any slug whose trailing ID resolves gets
  // redirected to the canonical spelling - old links survive renames. A slug
  // that resolves to nothing (no trailing id, or one no skin carries) returns
  // a real 404 through notFound(), not a 500 - verified against production,
  // which is why this route is not part of DONI-92's defect.
  loader: async ({ params }) => {
    const state = await fetchSkinPage({
      data: { slug: params.slug, restoreToken: guestRestoreToken() },
    })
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

// ─── facts ──────────────────────────────────────────────────────────────────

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

const skinArticle = (championName: string) =>
  /^[aeiou]/i.test(championName) ? 'An' : 'A'

// The verified attributes as one sentence, for the meta description. Same
// omit-if-missing rule the body uses, so a skin the snapshot has nothing for
// gets a shorter description rather than a hollow one.
function factsLine(state: SkinPageState): string {
  const f = state.facts
  const parts = [`${skinArticle(state.championName)} ${state.championName} skin`]
  if (f?.cost != null) parts.push(`${f.cost.toLocaleString('en-US')} RP`)
  if (f?.release) parts.push(`released ${fmtDate(f.release)}`)
  const line = f?.sets.filter((s) => s !== 'Legacy')[0]
  if (line) parts.push(`part of the ${line} line`)
  return `${parts.join(', ')}.`
}

// "New this patch" badge window: League patches land ~biweekly, so three
// weeks catches the current drop plus stragglers.
const isNew = (release: string | null | undefined) =>
  !!release && Date.now() - Date.parse(`${release}T00:00:00Z`) < 21 * 86_400_000

// One row of the attribute list. Only rendered by callers that already know
// the value exists - the omit-if-missing decision lives at each call site, so
// no path reaches here with nothing to print.
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-md border border-white/10 bg-[#0a1220] p-3.5 [overflow-wrap:anywhere] sm:p-4">
      <dt className="text-xs font-semibold uppercase tracking-widest text-grey1">
        {label}
      </dt>
      <dd className="font-sans text-lg font-bold text-white tabular-nums">{children}</dd>
    </div>
  )
}

const textLink =
  '-mx-1 inline-flex min-h-11 min-w-11 max-w-full items-center px-1 transition-colors hover:text-gold1'
const factLink = `${textLink} text-(--ab-gold) underline underline-offset-4`
const secondaryButton =
  'inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.045] px-4 py-2 text-center text-sm font-semibold text-[#e2e7f0] transition-colors hover:border-[#d6b66f]/50 hover:text-white focus-visible:-outline-offset-4!'

// ─── page ───────────────────────────────────────────────────────────────────

function SkinPage() {
  const state = Route.useLoaderData()
  const posthog = usePostHog()

  useEffect(() => {
    rememberGuestToken(state.guestToken)
  }, [state.guestToken])

  const rankingState = rankingStateOf(state.answer.confidence)

  useEffect(() => {
    posthog?.capture('skin_page_viewed', {
      skin_id: state.skinId,
      skin_name: state.name,
      champion_id: state.championId,
      champion_name: state.championName,
      elo_rank: state.community?.rank ?? null,
      battles: state.community?.battles ?? 0,
      ranking_state: rankingState,
    })
    // Fire once the idle client is available, then once per skin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posthog, state.skinId])

  const c = state.community
  const f = state.facts
  // Over head-to-head battles only: `battles` also counts Tier Drop
  // placements, which have no "win".
  const winRate =
    c && c.h2hBattles > 0 ? Math.round((100 * c.wins) / c.h2hBattles) : null
  const lines = f?.sets.filter((s) => s !== 'Legacy') ?? []
  const n = (v: number) => v.toLocaleString('en-US')

  return (
    <div className="container mx-auto max-w-6xl px-4 pt-[calc(var(--ab-nav-height)+24px)] pb-16 sm:px-6">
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

      <header className="animate-fade-up mb-6">
        <nav aria-label="Breadcrumb" className="mb-3 text-sm font-semibold">
          <ol className="flex flex-wrap items-center gap-x-2 text-grey1">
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
                to="/skins"
                className={textLink}
              >
                Skins
              </Link>
            </li>
            <li aria-hidden className="text-icon/50">
              /
            </li>
            <li>
              <Link
                to="/champions/$id"
                params={{ id: state.championId.toLowerCase() }}
                className={textLink}
              >
                {state.championName}
              </Link>
            </li>
            <li aria-hidden className="text-icon/50">
              /
            </li>
            <li aria-current="page" className="min-w-0 text-gold2 [overflow-wrap:anywhere]">
              {state.name}
            </li>
          </ol>
        </nav>

        <h1 className="ab-page-title flex flex-wrap items-center gap-3">
          {state.name}
          {(isNew(f?.release) || f?.availability === 'Upcoming') && (
            <span className="rounded-full bg-blue5/90 px-2 py-1 font-sans text-xs font-bold uppercase tracking-wider text-blue1 outline outline-blue3 -outline-offset-1">
              {f?.availability === 'Upcoming' ? 'Upcoming' : 'New this patch'}
            </span>
          )}
        </h1>
        <p className="mt-1 text-lg italic text-(--ab-gold)">
          {skinArticle(state.championName)}{' '}
          <Link
            to="/champions/$id"
            params={{ id: state.championId.toLowerCase() }}
            className={textLink}
          >
            {state.championName}
          </Link>{' '}
          skin
        </p>
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="animate-fade-up relative isolate min-w-0">
          <img
            src={skinThumb(state.splashUrl, 96, 65)}
            data-raw={state.splashUrl}
            onError={fallbackToRaw}
            alt=""
            aria-hidden
            decoding="async"
            className="ab-aura absolute inset-0 -z-10 size-full rounded-md object-cover opacity-25!"
          />
          <div className="aspect-video overflow-hidden rounded-md border border-white/12 bg-[#0a1220]">
            <img
              src={state.splashUrl}
              alt={`${state.name} splash art`}
              fetchPriority="high"
              decoding="async"
              className="size-full object-cover"
            />
          </div>
        </div>
        <Verdict
          answer={state.answer}
          provisionalLabel="Live rating · needs votes"
          rated={state.ratedTotal}
          total={state.catalogTotal}
        >
          {/* Keeps its promise now: the battle opens on THIS skin, against a
              wardrobe-mate, and every pair after is dealt from the same
              wardrobe - so the visitor's vote lands on the skin they came for. */}
          <Link
            to="/battle"
            search={{
              champion: state.championId.toLowerCase(),
              skin: Number(state.skinId),
            }}
            onClick={() =>
              posthog?.capture('settle_cta_clicked', {
                page_type: 'skin',
                champion: state.championId.toLowerCase(),
                skin_id: state.skinId,
                ranking_state: rankingState,
                cta: 'battle',
              })
            }
            className={`${btnGoldChamferSm} cta-sheen w-full py-2 text-center [overflow-wrap:anywhere]`}
          >
            <FontAwesomeIcon icon={faShuffle} className="h-4" />
            Help rank {state.name}
          </Link>
          <Link
            to="/rankings/$slice"
            params={{ slice: `champion-${state.championId.toLowerCase()}` }}
            className={`${secondaryButton} w-full`}
          >
            <FontAwesomeIcon icon={faRankingStar} className="h-4" />
            {state.championName} skins, ranked
          </Link>
          {/* /methodology directly: /rankings/elo 301s here, and an internal
              link through a redirect wastes the hop. */}
          <Link to="/methodology" className={`${secondaryButton} w-full`}>
            How this rating is computed
          </Link>
        </Verdict>
      </div>

      {/* ── Verified attributes ──────────────────────────────── */}
      <section aria-labelledby="facts-heading" className="animate-fade-up mt-10">
        <h2
          id="facts-heading"
          className="mb-3 font-sans text-lg font-bold text-white"
        >
          The facts
        </h2>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Fact label="Champion">
            <Link
              to="/champions/$id"
              params={{ id: state.championId.toLowerCase() }}
              className={factLink}
            >
              {state.championName}
            </Link>
          </Fact>

          {c && (
            <>
              <Fact label="Community rating">
                {n(c.rating)}{' '}
                <span className="text-base text-grey1">± {c.uncertainty}</span>
              </Fact>
              <Fact label="Rank">
                #{n(c.rank)}{' '}
                <span className="text-base text-grey1">
                  of {n(state.ratedTotal)} ranked
                </span>
              </Fact>
              <Fact label="Battles">
                {n(c.battles)}
                {winRate !== null && (
                  <span className="text-base text-grey1">
                    {' '}
                    · {winRate}% won head-to-head
                  </span>
                )}
              </Fact>
            </>
          )}

          {f?.cost != null && (
            <Fact label="Price">
              <Link
                to="/rankings/$slice"
                params={{ slice: `price-${f.cost}` }}
                className={factLink}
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
                    className={factLink}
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
                <span className="text-base text-grey1">
                  {' '}
                  · vaulted, not currently buyable
                </span>
              )}
            </Fact>
          )}

          {f?.rarity && <Fact label="Rarity">{f.rarity}</Fact>}
        </dl>

        {/* Provenance, because the two halves of this page come from different
            places and only one of them is ours. Chromas are deliberately absent:
            no source this repo commits carries them, and an attribute that
            cannot be verified does not get printed. */}
        <p className="mt-5 max-w-2xl text-sm text-grey1">
          Splash art, champion and skin names are Riot Games'. Prices, release
          dates and skin lines come from the committed League Wiki snapshot
          {f ? '' : ', which holds nothing for this skin yet'}. The rating and
          the rank are SkinBattle's own, computed from community battles -{' '}
          <Link to="/methodology" className={factLink}>
            how that works
          </Link>
          .
        </p>
      </section>

      {/* ── The viewer's own take ────────────────────────────── */}
      {state.personal && (
        <section className="animate-fade-up mt-10 rounded-md border border-white/10 bg-[#0a1220] p-5 sm:p-6">
          <h2 className="flex items-center gap-2 font-sans text-lg font-bold text-white">
            <FontAwesomeIcon icon={faChartLine} className="h-4 text-(--ab-gold)" />
            Your take
          </h2>
          <p className="mt-3 font-sans text-3xl font-bold text-white tabular-nums">
            {n(state.personal.rating)}
          </p>
          <p className="text-sm text-grey1">
            from {n(state.personal.battles)}{' '}
            {state.personal.battles === 1 ? 'battle' : 'battles'} of yours
            {state.personal.gap !== null &&
              Math.abs(state.personal.gap) >= 50 && (
                <>
                  {' '}
                  ·{' '}
                  <b
                    className={
                      state.personal.gap > 0 ? 'text-blue2' : 'text-danger'
                    }
                  >
                    {state.personal.gap > 0 ? '+' : '−'}
                    {Math.abs(state.personal.gap)} vs the room
                  </b>
                </>
              )}
          </p>
          <Link
            to="/profile"
            className={`${secondaryButton} mt-4`}
          >
            See your full Mirror →
          </Link>
        </section>
      )}

      {/* ── Where to go next ─────────────────────────────────── */}
      {state.related.length > 0 && (
        <section aria-labelledby="related-heading" className="mt-12">
          <h2
            id="related-heading"
            className="mb-1 font-sans text-2xl font-bold text-white"
          >
            More {state.championName} skins
          </h2>
          <p className="mb-4 text-sm text-grey1">
            The next few in release order.{' '}
            <Link
              to="/champions/$id"
              params={{ id: state.championId.toLowerCase() }}
              className={factLink}
            >
              See the whole wardrobe
            </Link>
            .
          </p>
          <ul className="stagger grid grid-cols-2 gap-3 sm:grid-cols-3">
            {state.related.map((r) => (
              <li key={r.skinId} className="ab-catalog-card min-w-0 rounded-md">
                <Link
                  to="/skins/$slug"
                  params={{ slug: r.slug }}
                  className="ab-art-card group relative flex h-full flex-col overflow-hidden rounded-md border border-white/10 bg-[#0a1220] transition-colors after:hidden hover:border-[#d6b66f]/55"
                >
                  <img
                    src={skinThumb(r.splashUrl, 768)}
                    data-raw={r.splashUrl}
                    onError={fallbackToRaw}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="ab-card-art aspect-video w-full object-cover"
                  />
                  <span className="ab-skin-caption relative flex-1 px-3 pt-1 pb-3 font-sans text-sm leading-snug font-bold tracking-tight text-white [overflow-wrap:anywhere] sm:text-[15px]">
                    {r.name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <Link
          to="/champions/$id"
          params={{ id: state.championId.toLowerCase() }}
          className={secondaryButton}
        >
          <FontAwesomeIcon icon={faArrowLeft} className="h-4" />
          {state.championName}'s wardrobe
        </Link>
        <Link
          to="/rankings/$slice"
          params={{ slice: 'all' }}
          className={secondaryButton}
        >
          <FontAwesomeIcon icon={faRankingStar} className="h-4" />
          Full ranking
        </Link>
        <Link to="/skins" className={secondaryButton}>
          All skins
        </Link>
      </div>
    </div>
  )
}
