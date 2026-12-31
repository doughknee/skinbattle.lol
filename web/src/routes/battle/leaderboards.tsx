import { createFileRoute, Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faArrowLeft,
  faArrowRight,
  faCrown,
  faFire,
  faTrophy,
} from '@fortawesome/free-solid-svg-icons'
import GameBreadcrumb from '~/components/games/GameBreadcrumb'
import PageHeader from '~/components/PageHeader'
import ErrorState from '~/components/ErrorState'
import {
  btnPrimarySm,
  btnSecondarySm,
  pageContainerFocused,
  panelCard,
  panelCardGold,
  sectionTitleClass,
} from '~/lib/ui'
import { useAuth } from '~/lib/useAuth'
import { fetchLeaderboards } from '~/lib/games/serverFns'
import { canonicalLink, ogMeta } from '~/lib/games/ogMeta'
import type { GameId } from '~/lib/games/types'

export const Route = createFileRoute('/battle/leaderboards')({
  loader: () => fetchLeaderboards(),
  head: () => ({
    meta: [
      { title: 'Leaderboards | SkinBattle' },
      {
        name: 'description',
        content:
          'Streaks, fastest daily solves, and battle volume: the named players of SkinBattle.',
      },
      ...ogMeta({
        title: 'Leaderboards | SkinBattle',
        description:
          'Streaks, fastest daily solves, and battle volume: the named players of SkinBattle.',
        card: 'leaderboards',
        path: '/battle/leaderboards',
      }),
    ],
    links: [canonicalLink('/battle/leaderboards')],
  }),
  errorComponent: ({ error }) => (
    <ErrorState title="Couldn't load the leaderboards" message={error.message} />
  ),
  component: LeaderboardsPage,
})

const GAME_NAMES: Record<GameId, string> = {
  splashdle: 'Splashdle',
  'price-check': 'Price Point',
  'chroma-vision': 'Chroma Vision',
}

const medal = (rank: number) => {
  switch (rank) {
    case 1: return 'bg-(--ab-gold) text-(--ab-base)'
    case 2: return 'bg-[#c0d0e1] text-(--ab-base)'
    case 3: return 'bg-[#d29871] text-(--ab-base)'
    default: return 'bg-white/5 text-(--ab-dim)'
  }
}

function Board({
  title,
  rows,
  empty,
}: {
  title: string
  rows: { rank: number; name: string; detail: ReactNode }[]
  empty: ReactNode
}) {
  return (
    <div className={`${panelCard} @container flex min-w-0 flex-col p-4`}>
      <h3 className="mb-3 font-sans text-base font-bold text-white">{title}</h3>
      {rows.length > 0 ? (
        <ol className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li
              key={r.rank}
              className={`grid min-h-11 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 rounded-lg px-1 py-1 text-sm @[16rem]:grid-cols-[auto_minmax(0,1fr)_auto] ${
                r.rank === 1 ? 'bg-linear-to-r from-(--ab-gold)/12 to-transparent' : ''
              }`}
            >
              <span className={`row-span-2 inline-flex h-7 w-11 @[16rem]:row-span-1 items-center justify-center gap-1 rounded-full text-xs font-extrabold tabular-nums ${medal(r.rank)}`}>
                {r.rank === 1 && <FontAwesomeIcon icon={faCrown} className="h-3!" />}
                #{r.rank}
              </span>
              <span className="min-w-0 truncate font-bold text-white" title={r.name}>{r.name}</span>
              <span className="col-start-2 text-xs tabular-nums text-(--ab-dim) @[16rem]:col-start-3">{r.detail}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-(--ab-dim)">{empty}</p>
      )}
    </div>
  )
}

function LeaderboardsPage() {
  const state = Route.useLoaderData()
  const { isAuthenticated, login } = useAuth()

  return (
    <div className={pageContainerFocused}>
      <GameBreadcrumb label="Leaderboards" />
      <PageHeader
        eyebrow="Community · named players only"
        title="Leaderboards"
        subtitle="Daily solves, winning streaks, and head-to-head battles."
      />

      {!isAuthenticated && (
        <aside className={`${panelCardGold} animate-fade-up mb-8 flex flex-col gap-4 bg-radial-[ellipse_at_top] from-(--ab-gold)/15 to-transparent to-80% p-5 md:flex-row md:items-center`}>
          <span className="flex flex-1 items-center gap-4 text-sm text-(--ab-dim)">
            <FontAwesomeIcon icon={faTrophy} className="h-6! shrink-0 text-(--ab-gold)" />
            <span>
              <strong className="mb-1 block font-sans text-base font-bold text-white">
                {state.memberCount > 0
                  ? `Join ${state.memberCount.toLocaleString('en-US')} other ${state.memberCount === 1 ? 'player' : 'players'}`
                  : 'Be the first player on the boards'}
              </strong>
              Your guest streaks and battles carry over when you sign in.
            </span>
          </span>
          <button onClick={login} className={btnPrimarySm}>
            Sign in to claim your spot
          </button>
        </aside>
      )}

      <section className="animate-fade-up">
        <h2 className={`${sectionTitleClass} mb-1`}>
          Today's solves
        </h2>
        <p className="mb-4 text-sm text-(--ab-dim)">
          Fewest guesses wins. Earlier solves break ties. Resets at midnight US Central.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {state.todayBoards.map((b) => (
            <Board
              key={b.game}
              title={GAME_NAMES[b.game]}
              rows={b.entries.map((e) => ({
                rank: e.rank,
                name: e.name,
                detail: `solved in ${e.guesses}/6`,
              }))}
              empty={
                <Link
                  to={`/battle/${b.game}`}
                  className={`${btnSecondarySm} group w-full py-2 text-center`}
                >
                  Play {GAME_NAMES[b.game]}
                  <FontAwesomeIcon icon={faArrowRight} className="shrink-0 transition-transform group-hover:translate-x-1" />
                </Link>
              }
            />
          ))}
        </div>
      </section>

      <section className="animate-fade-up mt-12">
        <h2 className={`${sectionTitleClass} mb-1`}>
          Streaks
        </h2>
        <p className="mb-4 text-sm text-(--ab-dim)">
          Consecutive days won, per daily. Best streak breaks ties.
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {state.streakBoards.map((b) => (
            <Board
              key={b.game}
              title={GAME_NAMES[b.game]}
              rows={b.entries.map((e) => ({
                rank: e.rank,
                name: e.name,
                detail: (
                  <>
                    <FontAwesomeIcon icon={faFire} className="mr-1 h-3 text-(--ab-gold)" />
                    {e.current} · best {e.best}
                  </>
                ),
              }))}
              empty="No streaks on the board yet."
            />
          ))}
        </div>
      </section>

      <section className="animate-fade-up mt-12">
        <h2 className={`${sectionTitleClass} mb-1`}>
          Battles
        </h2>
        <p className="mb-4 text-sm text-(--ab-dim)">
          Head-to-Head verdicts delivered. Every one sharpens the rankings.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {state.battleBoards.map((b) => (
            <Board
              key={b.period}
              title={b.period === 'week' ? 'This week' : 'All time'}
              rows={b.entries.map((e) => ({
                rank: e.rank,
                name: e.name,
                detail: `${e.battles.toLocaleString()} battles`,
              }))}
              empty="No member battles in this window yet."
            />
          ))}
        </div>
      </section>

      <div className="mt-12 flex flex-wrap items-center gap-3">
        <Link to="/battle" className={btnSecondarySm}>
          <FontAwesomeIcon icon={faArrowLeft} className="h-4" />
          Back to the battle
        </Link>
      </div>
    </div>
  )
}
