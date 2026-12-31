import { createFileRoute, Link, notFound, redirect } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faLayerGroup } from '@fortawesome/free-solid-svg-icons'
import { api, type ApiError } from '~/lib/api'
import { fetchChampionWardrobe, fetchRankings } from '~/lib/games/serverFns'
import {
  RankingHeading,
  VisualLeaderboardRows,
  VisualPodium,
} from '~/components/PodiumCard'
import ErrorState from '~/components/ErrorState'
import JsonLd from '~/components/JsonLd'
import TabDock, { tabDockPill } from '~/components/TabDock'
import ShareRanking from '~/components/ShareRanking'
import { RankingSummary } from '~/components/Verdict'
import { ChampionDetailSkeleton } from '~/components/Skeletons'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { championDisplayName } from '~/lib/skinName'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import { breadcrumbJsonLd, itemListJsonLd } from '~/lib/games/jsonLd'
import { answerBlock, type AnswerVoters } from '~/lib/games/answer'
import {
  rankingStateOf,
  readSessionBattles,
  unfurlAsk,
} from '~/lib/games/settle'
import { btnChip, btnPrimarySm, pageContainerWide, panelCard } from '~/lib/ui'
import type { RankingRow } from '~/lib/games/types'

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
  const { champion, wardrobe, rows, voterCount, answer, name, splash } =
    Route.useLoaderData()
  const posthog = usePostHog()
  const [view, setView] = useState('Leaderboard')
  const [sortBy, setSortBy] = useState('release')

  const slug = champion.id.toLowerCase()
  const rankingState = rankingStateOf(answer.confidence)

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

  const skinSortOptions = [
    { value: 'release', label: 'Release Order' },
    { value: 'rating', label: 'Battle Rating' },
  ]

  // The rank badge is the battle-Elo rank within this wardrobe. Skins nobody
  // has battled yet get no badge - ranking zeroes reads as broken.
  const ranked = useMemo(
    () => new Map(rows.map((r) => [r.skinId, r])),
    [rows],
  )

  const sortedSkins = useMemo(() => {
    const skins = [...wardrobe]
    switch (sortBy) {
      case 'rating':
        skins.sort(
          (a, b) =>
            (ranked.get(b.id)?.rating ?? -Infinity) -
              (ranked.get(a.id)?.rating ?? -Infinity) || a.num - b.num,
        )
        break
      default:
        skins.sort((a, b) => a.num - b.num)
    }
    return skins
  }, [wardrobe, sortBy, ranked])

  const battles = rows[0]?.battles
  const summaryStats = battles
    ? `${battles.toLocaleString('en-US')} ${battles === 1 ? 'battle' : 'battles'} for #1` +
      (voterCount ? ` · ${voterCount.toLocaleString('en-US')} ${voterCount === 1 ? 'voter' : 'voters'}` : '')
    : undefined
  const championPath = `/champions/${champion.id.toLowerCase()}`
  const unrated = wardrobe.length - rows.length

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
          Best {name} Skins{' '}
          {rows.length >= 3 && (
            <span className="whitespace-nowrap">
              <span className="text-white/50">·</span> Top 3
            </span>
          )}
        </RankingHeading>
      </header>

      <div className="mt-4 mb-6 flex justify-center">
        <TabDock ariaLabel="Champion view">
          {['Leaderboard', 'All Skins', 'Tier Drop'].map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={view === label}
              onClick={() => setView(label)}
              className={tabDockPill(view === label)}
            >
              {label}
            </button>
          ))}
        </TabDock>
      </div>

      <VisualPodium
        rows={rows}
        confidence={answer.confidence}
        champion={slug}
        ctaLabel={`Vote ${name} skins`}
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
      </RankingSummary>

      {view === 'Leaderboard' && (
        <section aria-label={`${name} skin rankings`}>
          <VisualLeaderboardRows rows={rows} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-(--ab-dim)">
            {unrated > 0 && (
              <p>
                {unrated} {unrated === 1 ? 'skin is' : 'skins are'} waiting for a first vote.{' '}
                <button
                  type="button"
                  onClick={() => setView('All Skins')}
                  className="min-h-11 cursor-pointer font-bold text-(--ab-gold) hover:text-white"
                >
                  See all skins
                </button>
              </p>
            )}
            <Link
              to="/rankings/$slice"
              params={{ slice: `champion-${slug}` }}
              className="ml-auto py-3 font-bold text-(--ab-gold) transition-colors hover:text-white"
            >
              Full ranking →
            </Link>
          </div>
        </section>
      )}

      {view === 'All Skins' && (
        <section aria-label={`All ${name} skins`}>
          <div role="group" aria-label="Sort skins" className="mb-4 flex justify-center gap-2">
            {skinSortOptions.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={sortBy === value}
                onClick={() => setSortBy(value)}
                className={`${btnChip} aria-pressed:border-(--ab-gold)/55 aria-pressed:bg-(--ab-gold)/15 aria-pressed:text-(--ab-gold)`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2.5 min-[761px]:grid-cols-3 min-[761px]:gap-4 min-[1011px]:grid-cols-4 min-[1011px]:gap-5">
            {sortedSkins.map((skin) => {
              const row = ranked.get(skin.id)
              return (
                <Link
                  key={skin.id}
                  to="/skins/$slug"
                  params={{ slug: skin.slug }}
                  className={`${panelCard} group relative flex min-w-0 flex-col overflow-hidden transition-colors hover:border-(--ab-gold)/55 focus-visible:inset-ring-2 focus-visible:inset-ring-white`}
                >
                  <div className="aspect-video overflow-hidden">
                    <img
                      src={skinThumb(skin.splashUrl, 640)}
                      data-raw={skin.splashUrl}
                      onError={fallbackToRaw}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover object-[50%_24%] motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-105"
                    />
                  </div>
                  {row && (
                    <span className="absolute top-2 left-2 rounded-full bg-[#050a12]/90 px-2 py-1 font-sans text-sm font-bold text-(--ab-gold)">
                      #{row.rank}
                    </span>
                  )}
                  <strong className="p-2 font-sans text-sm leading-tight font-bold tracking-tight text-white [overflow-wrap:anywhere] sm:text-[15px] md:p-4">
                    {skin.name}
                  </strong>
                  <span className="mt-auto px-2 pb-3 text-sm font-bold text-(--ab-gold) tabular-nums md:px-4 md:pb-4">
                    {row ? `${row.rating.toLocaleString('en-US')} Elo` : 'Unrated'}
                  </span>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      {view === 'Tier Drop' && (
        <section aria-label="Tier Drop" className={`${panelCard} p-4 text-center md:p-6`}>
          {wardrobe.length >= MIN_TIER_BOARD ? (
            <>
              <div className="mb-6 flex gap-1">
                {wardrobe.slice(0, 8).map((skin) => (
                  <img
                    key={skin.id}
                    src={skinThumb(skin.splashUrl, 320)}
                    data-raw={skin.splashUrl}
                    onError={fallbackToRaw}
                    alt=""
                    className="h-32 min-w-0 flex-1 rounded-lg object-cover object-[50%_28%] md:h-52"
                  />
                ))}
              </div>
              <Link
                to="/battle/tier-drop"
                search={{ set: `champion:${champion.id}` }}
                onClick={() => ctaClick('tier-drop')}
                className={`${btnPrimarySm} max-w-full py-3`}
              >
                <FontAwesomeIcon icon={faLayerGroup} className="shrink-0" />
                Rank all {wardrobe.length} {name} skins in Tier Drop
              </Link>
            </>
          ) : (
            <p className="text-(--ab-dim)">
              Tier Drop needs at least four skins. {name} has {wardrobe.length} so far.
            </p>
          )}
        </section>
      )}

      {champion.lore && (
        <details className={`${panelCard} mt-10 px-4 text-(--ab-dim) transition-colors hover:border-(--ab-gold)/45`}>
          <summary className="min-h-11 cursor-pointer py-4 font-sans text-lg font-bold text-white hover:text-(--ab-gold)">
            About {name} · {champion.title}
          </summary>
          <p className="max-w-3xl pb-4 leading-relaxed">{champion.lore}</p>
        </details>
      )}
    </div>
  )
}
