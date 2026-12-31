import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { usePostHog } from '~/lib/posthog'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faFlaskVial, faShuffle } from '@fortawesome/free-solid-svg-icons'
import ErrorState from '~/components/ErrorState'
import { btnChip, btnPrimarySm } from '~/lib/ui'
import { fetchSettleHub } from '~/lib/games/serverFns'
import { ogMeta } from '~/lib/games/ogMeta'
import { robotsMeta } from '~/lib/games/seo'
import {
  hasEnoughBattles,
  MAX_CONFIDENT_UNCERTAINTY,
  MIN_CONFIDENT_BATTLES,
  MIN_CONFIDENT_VOTERS,
} from '~/lib/games/answer'
import { readSessionBattles } from '~/lib/games/settle'
import type { SettleRow } from '~/lib/games/types'

// The participation hub: which champion rankings still need people, by the
// same three checks every champion page judges itself with. A routing page, not
// a landing page - it is noindexed, it lives outside the site map, and every
// row hands the visitor to a scoped battle (/battle?champion=<id>). The
// wording is the model's own numbers: a band against the published bar and a
// head count against the published floor, never a number of votes to go.

export const Route = createFileRoute('/settle')({
  loader: () => fetchSettleHub(),
  head: () => {
    const title = 'Rankings that need you | SkinBattle'
    const description =
      'See which champion skin rankings need votes and pick your favorites in head-to-head battles.'
    return {
      meta: [
        { title },
        { name: 'description', content: description },
        // A live worklist that reorders with every vote: nothing stable to
        // index, and the champion pages are the canonical surfaces anyway.
        ...robotsMeta(false),
        ...ogMeta({ title, description, card: 'games', path: '/settle' }),
      ],
    }
  },
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load the rankings" message={error.message} />
  ),
  component: SettlePage,
})

const PAGE = 24

const n = (v: number) => v.toLocaleString('en-US')

// What the leader still lacks, in the model's own terms.
function detail(row: SettleRow): string {
  const l = row.leader
  if (!l) return `${n(row.total)} ${row.total === 1 ? 'skin' : 'skins'}, none battled yet.`
  return `${l.name} leads at ±${n(l.band)} Elo · ${n(l.battles)} ${l.battles === 1 ? 'battle' : 'battles'} · ${n(l.voters)} ${l.voters === 1 ? 'voter' : 'voters'}`
}

function SettlePage() {
  const { rows, counts } = Route.useLoaderData()
  const posthog = usePostHog()
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? rows : rows.slice(0, PAGE)

  useEffect(() => {
    posthog?.capture('ranking_viewed', {
      page_type: 'settle',
      champion: null,
      ranking_state: null,
      session_battles: readSessionBattles(),
    })
    // Once per visit to the hub.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posthog])

  return (
    <div className="container mx-auto max-w-4xl px-4 pt-24 pb-16 sm:px-6 md:pt-28">
      <header className="animate-fade-up mb-8">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-(--ab-gold) sm:text-sm sm:tracking-[0.28em]">
          Help settle
        </p>
        <h1 className="ab-page-title">Rankings that need you</h1>
        <p className="sr-only">
          {n(counts.provisional)} live rankings need votes · {n(counts.empty)} awaiting
          a first battle · {n(counts.settled)} settled
        </p>
        <div aria-hidden="true" className="my-5 grid grid-cols-3 gap-2 sm:gap-3">
          {[
            { label: 'Live · Needs Votes', count: counts.provisional, tone: 'text-(--ab-live)' },
            { label: 'Awaiting First Battle', count: counts.empty, tone: 'text-slate-200' },
            { label: 'Settled', count: counts.settled, tone: 'text-(--ab-gold)' },
          ].map(({ label, count, tone }) => (
            <div
              key={label}
              className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] px-2 py-3 text-center sm:py-4"
            >
              <p className={`text-2xl font-extrabold tabular-nums sm:text-3xl ${tone}`}>
                {n(count)}
              </p>
              <p className="mt-1 text-xs font-bold text-balance text-(--ab-dim) sm:text-sm">
                {label}
              </p>
            </div>
          ))}
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-(--ab-dim)">
          A settled ranking requires the leader to have a band of
          ±{MAX_CONFIDENT_UNCERTAINTY} Elo or narrower, {MIN_CONFIDENT_BATTLES}+
          battles and {MIN_CONFIDENT_VOTERS}+ separate voters after weighting.
          Each signed-out voter counts as half.{' '}
          <Link
            to="/methodology"
            className="text-(--ab-gold) underline underline-offset-2 transition duration-150 hover:text-gold1"
          >
            How a ranking settles
          </Link>
        </p>
      </header>

      <ol className="stagger flex flex-col gap-3">
        {shown.map((row) => (
          <li
            key={row.championId}
            className="ab-cut-sm border border-(--ab-line) bg-linear-to-br from-[#0e192b] to-[#070d18] flex flex-col gap-4 p-4 transition-colors hover:border-(--ab-gold)/50 sm:flex-row sm:items-center sm:p-5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link
                  to="/champions/$id"
                  params={{ id: row.championId.toLowerCase() }}
                  className="inline-flex min-h-11 items-center font-serif text-xl font-bold text-gold1 transition-colors hover:text-(--ab-gold)"
                >
                  {row.championName}
                </Link>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${
                    row.state === 'provisional'
                      ? 'border-(--ab-live)/45 bg-(--ab-live)/10 text-cyan-200'
                      : 'border-slate-400/30 bg-slate-400/10 text-slate-300'
                  }`}
                >
                  <FontAwesomeIcon icon={faFlaskVial} className="h-3" />
                  {row.state === 'provisional'
                    ? row.missing === 'voters'
                      ? 'Needs more voters'
                      : !hasEnoughBattles(row.leader?.battles)
                        ? 'Needs more battles'
                        : 'Early leader · needs votes'
                    : 'No battles yet'}
                </span>
                <span className="text-xs tabular-nums text-(--ab-dim)">
                  {n(row.rated)} of {n(row.total)} rated
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed tabular-nums text-(--ab-dim)">{detail(row)}</p>
            </div>
            <Link
              to="/battle"
              search={{ champion: row.slug }}
              onClick={() =>
                posthog?.capture('settle_cta_clicked', {
                  page_type: 'settle',
                  champion: row.slug,
                  ranking_state: row.state,
                  cta: 'battle',
                })
              }
              className={`${btnPrimarySm} min-h-11 w-full shrink-0 sm:w-auto`}
            >
              <FontAwesomeIcon icon={faShuffle} className="h-4" />
              Help settle
            </Link>
          </li>
        ))}
      </ol>

      {rows.length > PAGE && !showAll && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className={`${btnChip} ab-cut-sm min-h-11`}
          >
            Show all {n(rows.length)}
          </button>
        </div>
      )}
      {rows.length === 0 && (
        <p className="text-(--ab-dim)">
          No rankings need votes right now. Explore the{' '}
          <Link
            to="/champions"
            className="text-(--ab-gold) underline underline-offset-2 hover:text-gold1"
          >
            champion pages
          </Link>
          .
        </p>
      )}
    </div>
  )
}
