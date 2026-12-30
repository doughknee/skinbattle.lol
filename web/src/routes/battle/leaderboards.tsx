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
import GameBreadcrumb, { dailyCta } from '~/components/games/GameBreadcrumb'
import PageHeader from '~/components/PageHeader'
import ErrorState from '~/components/ErrorState'
import { btnSecondarySm } from '~/lib/ui'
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

// Same metals as the champion podium.
const medal = (rank: number) => {
  switch (rank) {
    case 1: return 'from-gold1 via-(--ab-gold) to-(--ab-accent) text-(--ab-base) shadow-glow-sm'
    case 2: return 'from-white to-[#c0d0e1] text-(--ab-base)'
    case 3: return 'from-gold1 to-[#9b6545] text-(--ab-base)'
    default: return 'text-grey1'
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
    <div className="flex min-w-0 flex-col border border-(--ab-line) bg-linear-to-br from-blue6/70 to-hextech-black/80 p-4">
      <h3 className="mb-3 font-serif text-lg font-bold text-gold1">{title}</h3>
      {rows.length > 0 ? (
        <ol className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li
              key={r.rank}
              className={`flex min-h-11 items-center gap-2 px-1 text-sm ${
                r.rank === 1 ? 'bg-linear-to-r from-gold2/20 to-gold5/5' : ''
              }`}
            >
              <span className={`inline-flex h-7 w-11 shrink-0 items-center justify-center gap-1 rounded-full bg-linear-to-b text-xs font-extrabold tabular-nums ${medal(r.rank)}`}>
                {r.rank === 1 && <FontAwesomeIcon icon={faCrown} className="h-3!" />}
                #{r.rank}
              </span>
              <span className="min-w-0 truncate font-bold text-gold1" title={r.name}>{r.name}</span>
              <span className="ml-auto shrink-0 text-xs tabular-nums text-grey1">{r.detail}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-grey1">{empty}</p>
      )}
    </div>
  )
}

function LeaderboardsPage() {
  const state = Route.useLoaderData()
  const { isAuthenticated, login } = useAuth()

  return (
    <div className="container mx-auto max-w-4xl px-6 pt-28 pb-16">
      <GameBreadcrumb label="Leaderboards" />
      <PageHeader
        eyebrow="Community · named players only"
        title="Leaderboards"
        subtitle="Daily solves, winning streaks, and head-to-head battles."
        className="mb-8 max-sm:[&_h1]:text-[1.75rem] max-sm:[&_h1]:tracking-tight max-sm:[&>p:first-child]:text-xs max-sm:[&>p:first-child]:tracking-[0.16em]"
      />

      {!isAuthenticated && (
        <aside className="ab-cut animate-fade-up mb-8 flex flex-col gap-4 border border-gold2/60 bg-linear-to-r from-gold5/30 via-hextech-black to-gold5/20 p-5 shadow-[inset_0_1px_0_var(--ab-line)] md:flex-row md:items-center">
          <span className="flex flex-1 items-center gap-4 text-sm text-gold1">
            <FontAwesomeIcon icon={faTrophy} className="h-6! shrink-0 text-(--ab-gold)" />
            <span>
              <strong className="mb-1 block text-base text-(--ab-gold)">
                {state.memberCount > 0
                  ? `Join ${state.memberCount.toLocaleString('en-US')} other ${state.memberCount === 1 ? 'player' : 'players'}`
                  : 'Be the first player on the boards'}
              </strong>
              Your guest streaks and battles carry over when you sign in.
            </span>
          </span>
          <button onClick={login} className={dailyCta}>
            Sign in to claim your spot
          </button>
        </aside>
      )}

      <section className="animate-fade-up">
        <h2 className="mb-1 font-serif text-2xl font-bold text-gold2">
          Today's solves
        </h2>
        <p className="mb-4 text-sm text-grey1">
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
                  className="group inline-flex min-h-11 w-full items-center justify-center gap-2 border border-gold2/50 bg-gold5/20 px-3 py-2 text-center font-bold text-(--ab-gold) transition hover:border-(--ab-gold) hover:bg-gold5/40 hover:shadow-glow"
                >
                  Be #1 today · Play {GAME_NAMES[b.game]}
                  <FontAwesomeIcon icon={faArrowRight} className="shrink-0 transition-transform group-hover:translate-x-1" />
                </Link>
              }
            />
          ))}
        </div>
      </section>

      <section className="animate-fade-up mt-12">
        <h2 className="mb-1 font-serif text-2xl font-bold text-gold2">
          Streaks
        </h2>
        <p className="mb-4 text-sm text-grey1">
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
                    <FontAwesomeIcon icon={faFire} className="mr-1 h-3 text-gold2" />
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
        <h2 className="mb-1 font-serif text-2xl font-bold text-gold2">
          Battle volume
        </h2>
        <p className="mb-4 text-sm text-grey1">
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
