import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faChevronDown, faLayerGroup, faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons'
import { api, type ApiError } from '~/lib/api'
import { fetchChampionWardrobe, fetchRankings } from '~/lib/games/serverFns'
import {
  RankingHeading,
  VisualLeaderboardRows,
  VisualPodium,
} from '~/components/PodiumCard'
import { catalogSort } from '~/components/CatalogTabs'
import Dropdown from '~/components/Dropdown'
import EmptyState from '~/components/EmptyState'
import PersonalTakeCard from '~/components/games/PersonalTakeCard'
import ErrorState from '~/components/ErrorState'
import JsonLd from '~/components/JsonLd'
import TabDock, { tabDockPill } from '~/components/TabDock'
import ShareRanking from '~/components/ShareRanking'
import { RankingSummary } from '~/components/Verdict'
import { ChampionDetailSkeleton } from '~/components/Skeletons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { championDisplayName } from '~/lib/skinName'
import { guestRestoreToken } from '~/lib/games/client'
import { fetchPersonalTake, type PersonalTakeState } from '~/lib/games/takeCardFn'
import {
  championBattleCta,
  championTitle,
  filterWardrobe,
  skinFactLine,
  sortWardrobe,
  wardrobeSorts,
  wardrobeTraits,
  type WardrobeSort,
  type WardrobeTrait,
} from '~/lib/games/championPageHelpers'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd, itemListJsonLd } from '~/lib/games/jsonLd'
import { answerBlock, type AnswerVoters } from '~/lib/games/answer'
import {
  rankingStateOf,
  readSessionBattles,
  unfurlAsk,
} from '~/lib/games/settle'
import {
  btnChip,
  btnSecondarySm,
  pageContainerWide,
  panelCard,
  panelCardGold,
  sectionTitleClass,
} from '~/lib/ui'
import type { ChampionWardrobeSkin, RankingRow } from '~/lib/games/types'

// The champion page is the site's widest answer surface: 173 of them, one per
// champion, each covering a question people actually ask ("which Ahri skin is
// best"). So everything that answers it - the heading, the verdict, the ranked
// list - is server-rendered from loader data and present with JavaScript off.
//
// It is deliberately NOT gated by seo.ts: a wardrobe is useful even with no
// battle data at all, so all 173 ship regardless of volume. seo.routes.test.ts
// asserts that exception explicitly.

// Enough skins for Tier Drop to build a champion board (MIN_BOARD in
// server/tierlist.ts). Below it the CTA would silently serve the daily board
// instead of this champion's, so it isn't offered.
const MIN_TIER_BOARD = 4

export const Route = createFileRoute('/champions/$id')({
  loader: async ({ params }) => {
    // Two sources, one job each. The Go API supplies the champion's title and
    // lore - Riot text nothing else on the site holds. The games catalog
    // supplies the wardrobe: the same rows the champion's ranking slice, the
    // dossiers, /skins and the sitemap are built from, so the heading, the
    // verdict's "M of N" and the directory card all count one set. (The Go
    // copy carries the base look and syncs on its own clock: it gave Ahri 21
    // on the directory to this page's 20, and ran two skins ahead of the
    // catalog the rankings use.)
    //
    // An id nothing resolves - `miss-fortune` for missfortune, a typo, a dead
    // link - is a not-found, not a server fault, and api.champion throws on
    // any non-2xx. Letting that throw escape rendered errorComponent with a
    // 500, which tells a crawler the server is broken and can suppress
    // crawling of all 173 champion pages; a 404 is forgotten cleanly. Only
    // 404 converts: if the API is down that 500 is honest, and turning an
    // outage into 404s would deindex every real page.
    const [champion, catalog] = await Promise.all([
      api.champion(params.id).catch((e: ApiError) => {
        throw e.status === 404 ? notFound() : e
      }),
      fetchChampionWardrobe({ data: { id: params.id } }),
    ])
    if (!catalog) throw notFound()
    // One URL per champion. Both sources resolve an id in any casing, so
    // /champions/Aatrox and /champions/AATROX would each serve this page with
    // a 200 - three URLs, one page, no way for a crawler to pick. Redirect to
    // the lowercase form (what the sitemap and every internal link use), the
    // same way a non-canonical skin slug redirects in skins_.$slug.
    const canonicalId = catalog.championId.toLowerCase()
    if (params.id !== canonicalId) {
      throw redirect({
        to: '/champions/$id',
        params: { id: canonicalId },
        statusCode: 301,
      })
    }

    // The wardrobe proper: base look excluded, release order.
    const wardrobe = catalog.skins

    // Battle-Elo ranks for the wardrobe - display rule: Elo is THE rank;
    // star/ban/vote counts are badges and sorts, never a competing rank.
    // Non-fatal: the page works without the games layer; the ranked list and
    // the badges just drop out and the verdict reads as "no battles yet".
    let rows: RankingRow[] = []
    // Heads behind rows[0]. Taken from the slice rather than counted again
    // here: this is the same slice at offset 0, so its leader IS rows[0], and
    // the verdict rule must not be able to read differently on two pages
    // about the same skin.
    let leaderVoters: AnswerVoters = { members: 0, guests: 0 }
    try {
      const r = await fetchRankings({ data: { slice: `champion-${canonicalId}` } })
      // Rows are rating-desc and capped at 100 - no champion is close, so this
      // is the whole ranking, which is what lets the ItemList mirror it exactly.
      if (r) {
        rows = r.rows
        leaderVoters = r.leaderVoters
      }
    } catch {
      /* unrated wardrobe - no ranked list, no badges */
    }

    const name = championDisplayName(catalog.championId)
    // Built here rather than in the component so head() and the body quote the
    // same sentence. answerBlock is a deterministic template over live ratings
    // - no model runs, and the same data always renders the same words, which
    // is what makes the page quotable. Counts come from what this page shows.
    const answer = answerBlock({
      scope: `${name} skins`,
      leader: rows[0]
        ? {
            name: rows[0].name,
            rating: rows[0].rating,
            uncertainty: rows[0].uncertainty,
            battles: rows[0].battles,
            voters: leaderVoters,
          }
        : null,
      rated: rows.length,
      total: wardrobe.length,
    })

    return {
      champion: { id: catalog.championId, title: champion.title, lore: champion.lore },
      // Hero art: the base look from the catalog, else the Go API's first skin.
      splash: catalog.splashUrl ?? champion.skins[0]?.splash_url ?? null,
      wardrobe,
      drought: catalog.drought,
      rows,
      voterCount: leaderVoters.members + leaderVoters.guests,
      answer,
      name,
    }
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ title: 'Champion | SkinBattle' }] }
    const { champion, wardrobe, name, answer } = loaderData
    // The query this page answers, in the one line search renders. "Best" is
    // the search intent, not a claim: the verdict block on the page decides
    // what the data pays for, in the same words every other page uses. No
    // current #1 in the title - a winner moves with the next vote, a title
    // is cached for weeks.
    const title = `Best ${name} Skins Ranked by Players | SkinBattle`
    // Stable per champion: names the fields the page actually carries and
    // nothing volatile. The live verdict (the current leader, its band, the
    // coverage) is on the page itself, where it can change.
    const description = `Every ${name} skin ranked by SkinBattle community battles, with a rating, uncertainty band and battle count for each of the ${wardrobe.length}, plus the full wardrobe in splash art.`
    const path = `/champions/${champion.id.toLowerCase()}`
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        // The unfurl is a share, not a search snippet: its card is the
        // champion's own ranking slice (live top three over the leader's
        // splash, verdict state on it) and its text is the verdict sentence
        // itself plus the ask - what makes someone click, where the stable
        // search description above stays what makes a crawler trust the page.
        ...ogMeta({
          title,
          description: `${answer.answer} ${unfurlAsk(answer.confidence)}`,
          imagePath: `/og/rankings/champion-${champion.id.toLowerCase()}`,
          path,
        }),
      ],
      links: [canonicalLink(path)],
    }
  },
  pendingComponent: () => (
    <ChampionDetailSkeleton quip="One-shotting the ADC..." />
  ),
  notFoundComponent: () => (
    <ErrorState
      title="No such champion"
      message="That link doesn't resolve to a champion. Champion URLs use the League client's own spelling with no spaces or hyphens - /champions/missfortune."
      retry={false}
      back={{ to: '/champions', label: 'All champions' }}
    />
  ),
  // Only genuine failures land here now - the API being down, not a bad id -
  // so a reload is worth offering.
  errorComponent: ({ error }) => (
    <ErrorState
      title="Couldn't load this champion"
      message={error.message}
      back={{ to: '/champions', label: 'Back to champions' }}
    />
  ),
  component: ChampionPage,
})

// ─── page ───────────────────────────────────────────────────────────────────

function ChampionPage() {
  const { champion, wardrobe, drought, rows, voterCount, answer, name, splash } =
    Route.useLoaderData()
  const posthog = usePostHog()
  const slug = champion.id.toLowerCase()
  const rankingState = rankingStateOf(answer.confidence)
  const battle = championBattleCta(wardrobe, rankingState, name)

  // The loop's landing event: which ranking, in what state, and whether this
  // visit has already battled (so "ranking viewed after a battle" is a filter,
  // not a second event). Once per champion, like skin_page_viewed.
  useEffect(() => {
    posthog?.capture('ranking_viewed', {
      page_type: 'champion',
      champion: slug,
      ranking_state: rankingState,
      rated: rows.length,
      total: wardrobe.length,
      session_battles: readSessionBattles(),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posthog, slug])

  const ctaClick = (which: 'battle' | 'tier-drop') =>
    posthog?.capture('settle_cta_clicked', {
      page_type: 'champion',
      champion: slug,
      ranking_state: rankingState,
      cta: which,
    })

  const battles = rows[0]?.battles
  const summaryStats = battles
    ? `${battles.toLocaleString('en-US')} ${battles === 1 ? 'battle' : 'battles'} for #1` +
      (voterCount ? ` · ${voterCount.toLocaleString('en-US')} ${voterCount === 1 ? 'voter' : 'voters'}` : '')
    : undefined
  const championPath = `/champions/${champion.id.toLowerCase()}`

  return (
    <div className={pageContainerWide}>
      {/* The ranked list and this markup are built from the same `rows` array
          in the same order, so ItemList positions are the visible positions -
          nothing re-sorts on the client. */}
      <JsonLd
        data={[
          breadcrumbJsonLd([
            { name: 'Home', path: '/' },
            { name: 'Champions', path: '/champions' },
            { name, path: championPath },
          ]),
          ...(rows.length > 0
            ? [
                itemListJsonLd({
                  name: `${name} skins ranked by community battles`,
                  items: rows.map((r) => ({
                    name: r.name,
                    path: `/skins/${r.slug}`,
                  })),
                }),
              ]
            : []),
        ]}
      />

      <header>
        <nav aria-label="Breadcrumb" className="mb-2 text-sm font-semibold">
          <ol className="flex flex-wrap items-center gap-2 text-grey1">
            <li>
              <Link
                to="/champions"
                className="inline-flex min-h-11 items-center transition duration-150 hover:text-white"
              >
                Champions
              </Link>
            </li>
            <li aria-hidden className="text-icon/50">/</li>
            <li aria-current="page" className="text-(--ab-gold)">{name}</li>
          </ol>
        </nav>
        <RankingHeading eyebrow="Champion Rankings">
          Best {name} Skins
        </RankingHeading>
        <p className="mt-1 mb-4 flex min-h-11 flex-wrap items-center justify-center gap-x-2 text-center text-sm text-(--ab-dim)">
          {champion.title && (
            <>
              <span>{championTitle(champion.title)}</span>
              <span aria-hidden>·</span>
            </>
          )}
          <span>{wardrobe.length} {wardrobe.length === 1 ? 'skin' : 'skins'}</span>
          {drought && (
            <>
              <span aria-hidden className="max-sm:hidden">·</span>
              <Link
                to="/rankings/drought"
                search={{ champion: slug }}
                className="inline-flex min-h-11 items-center font-semibold text-(--ab-gold) transition-colors hover:text-white max-sm:basis-full max-sm:justify-center"
              >
                Last skin {drought.days.toLocaleString('en-US')}d ago
              </Link>
            </>
          )}
        </p>
      </header>

      <VisualPodium
        rows={rows}
        confidence={answer.confidence}
        champion={slug}
        battleSearch={battle.search}
        hideBadge={wardrobe.length <= 1}
        ctaLabel={wardrobe.length > 0 ? battle.label : null}
        onVote={() => ctaClick('battle')}
        emptySplash={splash}
      />
      <RankingSummary
        answer={answer}
        rated={rows.length}
        total={wardrobe.length}
        summaryStats={summaryStats}
        label="How ratings work"
      >
        <div className="flex basis-full justify-center gap-2 sm:contents max-sm:[&>*]:min-w-0! max-sm:[&>*]:flex-1 max-sm:[&>*]:px-3! max-sm:[&>*]:text-xs!">
          {wardrobe.length >= MIN_TIER_BOARD && (
            <Link
              to="/battle/tier-drop"
              search={{ set: `champion:${champion.id}` }}
              onClick={() => ctaClick('tier-drop')}
              className={btnSecondarySm}
            >
              <FontAwesomeIcon icon={faLayerGroup} className="h-4" />
              Rank in Tier Drop
            </Link>
          )}
          <ShareRanking
            title={name}
            champion
            top={rows.map((r) => r.name)}
            state={rankingState}
            battles={battles ?? 0}
            path={championPath}
            pageType="champion"
            championSlug={slug}
          />
        </div>
      </RankingSummary>

      <ChampionTake key={`take-${slug}`} slug={slug} name={name} />
      <Standings key={slug} wardrobe={wardrobe} rows={rows} name={name} slug={slug} />

      {champion.lore && (
        <details className={`${panelCard} mt-6 px-4 text-(--ab-dim) transition-colors hover:border-(--ab-gold)/45`}>
          <summary className="min-h-11 cursor-pointer py-4 font-sans text-lg font-bold text-white hover:text-(--ab-gold)">
            About {name}
          </summary>
          <p className="max-w-3xl pb-4 leading-relaxed">{champion.lore}</p>
        </details>
      )}
    </div>
  )
}

// The cached page stays anonymous. A new champion unmounts this comparison
// along with its pending request and expanded state.
function ChampionTake({ slug, name }: { slug: string; name: string }) {
  const [take, setTake] = useState<PersonalTakeState | null>(null)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchPersonalTake({
      data: { restoreToken: guestRestoreToken(), champion: slug },
      signal: controller.signal,
    }).then((result) => {
      // A single-skin pool falls back to global battles.
      if (!controller.signal.aborted && result.championSlug === slug) setTake(result)
    }).catch(() => {})
    return () => controller.abort()
  }, [slug])

  if (!take || take.picksInScope <= 0) return null
  const unlockAt = take.poolSize <= 2 ? 1 : 5
  if (take.picksInScope < unlockAt) {
    return (
      <div className={`${panelCard} flex flex-wrap items-center gap-3 px-4 py-3`}>
        <div className="flex flex-1 flex-col gap-2 text-sm font-semibold text-(--ab-dim) sm:flex-row sm:items-center sm:gap-3" aria-live="polite">
          <span className="ab-taste-meter w-24 shrink-0" aria-hidden>
            {Array.from({ length: unlockAt }, (_, i) => (
              <i key={i} data-filled={i < take.picksInScope} />
            ))}
          </span>
          <span>
            <b className="text-(--ab-gold) tabular-nums">{take.picksInScope} / {unlockAt}</b>{' '}
            picks to unlock your {name} Top 3
          </span>
        </div>
        <Link to="/battle" search={{ champion: slug }} className={btnSecondarySm}>
          Keep voting
        </Link>
      </div>
    )
  }
  if (!take.yourTop3.length) return null
  const size = take.yourTop3.length
  return (
    <div className="space-y-2">
      <div className={`${panelCardGold} flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3`}>
        <p className="min-w-0 flex-auto font-bold text-white wrap-anywhere">
          <span className="text-(--ab-gold)">Your {name} #1:</span> {take.yourTop3[0].skinName}
        </p>
        <span className="rounded-full bg-(--ab-gold)/10 px-2.5 py-1 text-xs font-bold text-(--ab-gold)">
          {take.communityTop3.length
            ? `${take.top3Overlap}/${size} with community`
            : `Your Top ${size} ready`}
        </span>
        <button
          type="button"
          className={`${btnSecondarySm} max-sm:w-full`}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          Compare Top {size}
          <FontAwesomeIcon icon={faChevronDown} className={`size-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {expanded && <PersonalTakeCard compact state={take} />}
    </div>
  )
}

const views = ['Ranked', 'Wardrobe'] as const
const sortOptions = wardrobeSorts.map((label) => ({ label, value: label }))
const chipClass = `${btnChip} px-2.5! text-xs! aria-pressed:border-(--ab-gold)/50 aria-pressed:bg-(--ab-gold)/10 aria-pressed:text-(--ab-gold) sm:px-4! sm:text-sm!`

function Standings({
  wardrobe, rows, name, slug,
}: {
  wardrobe: ChampionWardrobeSkin[]
  rows: RankingRow[]
  name: string
  slug: string
}) {
  const [view, setView] = useState<(typeof views)[number]>('Ranked')
  const [query, setQuery] = useState('')
  const [trait, setTrait] = useState<WardrobeTrait>('All')
  const [sort, setSort] = useState<WardrobeSort>('Battle Rating')

  const showSort = view === 'Wardrobe' && wardrobe.length > 1
  const showFilters = wardrobe.length > 6
  const traits = wardrobeTraits(wardrobe)
  const matching = filterWardrobe(wardrobe, query, trait)
  const ranked = new Map(rows.map((row) => [row.skinId, row]))
  const metaBySkinId = new Map(matching.map((skin) => [skin.id, skin]))
  const unrated = matching.filter((skin) => !ranked.has(skin.id))

  return (
    <section aria-labelledby="standings-title" className="mt-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id="standings-title" className={sectionTitleClass}>Standings &amp; Wardrobe</h2>
        {wardrobe.length > 1 && (
          <TabDock ariaLabel="Champion view">
            {views.map((label) => (
              <button
                key={label}
                type="button"
                className={tabDockPill(view === label)}
                aria-pressed={view === label}
                onClick={() => setView(label)}
              >
                {label}
              </button>
            ))}
          </TabDock>
        )}
      </div>

      {(showFilters || showSort) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="ab-catalog-toolbar flex w-full min-w-0 items-center gap-2 lg:max-w-xl lg:flex-1">
            {showFilters && (
              <label className="relative min-w-0 flex-1">
                <FontAwesomeIcon
                  icon={faMagnifyingGlass}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-(--ab-gold)"
                />
                <input
                  type="search"
                  aria-label={`Filter ${name} skins`}
                  placeholder={`Filter ${name} skins…`}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="block min-h-11 w-full min-w-0 rounded-full bg-[#0a1220]! pr-3 pl-9 text-base placeholder:text-sm placeholder:text-(--ab-dim) sm:text-sm"
                />
              </label>
            )}
            {showSort && (
              <div
                role="group"
                aria-label="Sort skins"
                className={`${catalogSort} w-37 shrink-0 sm:w-44 [&_button]:min-h-11! max-sm:[&_button]:text-xs`}
              >
                <Dropdown
                  options={sortOptions}
                  label={sort}
                  selectedValue={sort}
                  onSelect={(value) => setSort(value as WardrobeSort)}
                />
              </div>
            )}
          </div>
          {showFilters && traits.length > 1 && (
            <div role="group" aria-label="Filter by skin type" className="flex flex-wrap gap-1.5">
              {traits.map((label) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={trait === label}
                  className={chipClass}
                  onClick={() => setTrait(label)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {wardrobe.length === 0 ? (
        <EmptyState compact icon={faLayerGroup} title="No skins yet" message={`${name} only has a base look so far.`} />
      ) : matching.length === 0 ? (
        <EmptyState
          compact
          icon={faMagnifyingGlass}
          title="No matching skins"
          message={`Try a different name or show all ${name} skins.`}
          action={{
            label: 'Clear filters',
            onClick: () => {
              setQuery('')
              setTrait('All')
            },
          }}
        />
      ) : view === 'Ranked' ? (
        <>
          <VisualLeaderboardRows
            rows={rows.filter((row) => metaBySkinId.has(row.skinId))}
            metaBySkinId={metaBySkinId}
          />
          {unrated.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-2 font-bold text-(--ab-dim)">Waiting for first vote</h3>
              <ul className="divide-y divide-white/10">
                {unrated.map((skin) => (
                  <li key={skin.id} className="relative flex items-center gap-3 py-3">
                    <SkinArt skin={skin} thumbnail />
                    <SkinTitle skin={skin} />
                    <Link
                      to="/battle"
                      search={{ champion: slug, skin: Number(skin.id) }}
                      aria-label={`Vote first for ${skin.name}`}
                      className={`${btnSecondarySm} relative z-10 shrink-0 max-sm:px-3! max-sm:text-xs!`}
                    >
                      Vote first
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <ul className="grid auto-rows-fr grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {sortWardrobe(matching, sort, ranked).map((skin) => (
            <WardrobeCard key={skin.id} skin={skin} row={ranked.get(skin.id)} slug={slug} />
          ))}
        </ul>
      )}

      <div className="mt-4 text-right">
        <Link
          to="/rankings/$slice"
          params={{ slice: 'all' }}
          className="inline-flex min-h-11 items-center text-sm font-bold text-(--ab-gold) transition-colors hover:text-white"
        >
          See full League rankings →
        </Link>
      </div>
    </section>
  )
}

function SkinArt({ skin, thumbnail }: { skin: ChampionWardrobeSkin; thumbnail?: boolean }) {
  return (
    <img
      src={skinThumb(skin.splashUrl, thumbnail ? 160 : 480)}
      data-raw={skin.splashUrl}
      onError={fallbackToRaw}
      alt=""
      loading="lazy"
      decoding="async"
      className={`aspect-video object-cover object-[50%_28%] ${thumbnail
        ? 'w-16 shrink-0 rounded-md sm:w-24'
        : 'w-full transition-transform duration-300 motion-safe:group-hover:scale-105'}`}
    />
  )
}

function SkinTitle({ skin }: { skin: ChampionWardrobeSkin }) {
  const facts = skinFactLine(skin)
  return (
    <Link
      to="/skins/$slug"
      params={{ slug: skin.slug }}
      className="min-h-11 min-w-0 flex-1 text-white transition-colors wrap-anywhere after:absolute after:inset-0 after:rounded-lg hover:text-(--ab-gold) focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-white"
    >
      <span className="block font-serif font-bold leading-tight">{skin.name}</span>
      {facts && <span className="mt-1 block text-xs font-semibold text-(--ab-dim)">{facts}</span>}
    </Link>
  )
}

function WardrobeCard({ skin, row, slug }: { skin: ChampionWardrobeSkin; row?: RankingRow; slug: string }) {
  const badge = skin.availability === 'Legacy' ? 'Legacy' : skin.rarity
  return (
    <li className={`${panelCard} group relative flex min-w-0 flex-col transition-colors hover:border-(--ab-gold)/50`}>
      <div className="relative overflow-hidden rounded-t-lg">
        <SkinArt skin={skin} />
        {row && (
          <span className="absolute top-3 left-3 rounded-full bg-[#050a12]/90 px-3 py-1 text-sm font-extrabold text-(--ab-gold)">
            #{row.rank}
          </span>
        )}
        {badge && (
          <span className="absolute top-3 right-3 rounded-full bg-[#050a12]/90 px-3 py-1 text-xs font-bold text-white">
            {badge}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <SkinTitle skin={skin} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <span className="text-sm font-bold text-(--ab-gold) tabular-nums">
            {row ? `${row.rating.toLocaleString('en-US')} Elo` : 'Unrated'}
          </span>
          <Link
            to="/battle"
            search={{ champion: slug, skin: Number(skin.id) }}
            aria-label={`Challenge ${skin.name}`}
            className={`${btnSecondarySm} relative z-10 px-3!`}
          >
            Challenge
          </Link>
        </div>
      </div>
    </li>
  )
}
