import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCrown, faShuffle } from '@fortawesome/free-solid-svg-icons'
import type { ReactNode } from 'react'
import type { AnswerConfidence } from '~/lib/games/answer'
import type { RankingRow } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { LeaderBadge } from './Verdict'

const n = (v: number): string => v.toLocaleString('en-US')

export function RankingHeading({ children }: { children: ReactNode }) {
  return (
    <h1 className="flex items-center justify-center gap-2 text-center font-serif text-2xl leading-tight font-extrabold tracking-tight text-balance text-(--ab-gold) before:h-px before:flex-1 before:bg-linear-to-l before:from-(--ab-line) before:to-transparent after:h-px after:flex-1 after:bg-linear-to-r after:from-(--ab-line) after:to-transparent md:gap-4 md:text-4xl">
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </h1>
  )
}

type PodiumProps = {
  rows: RankingRow[]
  confidence: AnswerConfidence
  ctaLabel: string
  champion?: string
  onVote: () => void
  emptySplash?: string | null
}

export function VisualPodium({
  rows,
  confidence,
  ctaLabel,
  champion,
  onVote,
  emptySplash,
}: PodiumProps) {
  const vote = (
    <Link
      to="/battle"
      search={champion ? { champion: champion.toLowerCase() } : {}}
      onClick={onVote}
      className="ab-btn-gold relative z-20 mt-3 min-h-11 max-w-full px-3 py-2 text-center text-xs leading-tight lg:mt-4 lg:min-h-[54px] lg:px-7 lg:text-sm"
    >
      <FontAwesomeIcon icon={faShuffle} className="shrink-0" />
      {ctaLabel}
    </Link>
  )

  if (!rows.length) {
    return (
      <div className="ab-cut relative isolate flex min-h-60 flex-col items-center justify-center border border-(--ab-line) bg-[#0b1626] p-4">
        {emptySplash && (
          <img
            src={emptySplash}
            alt=""
            className="absolute inset-0 -z-10 size-full object-cover object-[50%_24%] opacity-45"
          />
        )}
        <LeaderBadge confidence={confidence} />
        {vote}
      </div>
    )
  }

  // Rank order stays intact for readers and stacked layouts. Only a complete
  // podium moves silver to the left of gold on wide screens.
  const layout = rows.length >= 3
    ? 'grid-cols-2 min-[761px]:grid-cols-[1fr_1.24fr_1fr] min-[761px]:[&>:nth-child(2)]:-order-1'
    : rows.length === 2
      ? 'grid-cols-1 min-[761px]:grid-cols-[1.24fr_1fr]'
      : 'mx-auto max-w-3xl grid-cols-1'

  return (
    <div className={`relative isolate grid items-end gap-2 min-[761px]:gap-2.5 ${layout}`}>
      {rows.slice(0, 3).map((row) => (
        <PodiumCard key={row.skinId} row={row} confidence={confidence}>
          {row.rank === 1 && vote}
        </PodiumCard>
      ))}
    </div>
  )
}

export default function PodiumCard({
  row,
  confidence,
  children,
}: {
  row: RankingRow
  confidence?: AnswerConfidence
  children?: ReactNode
}) {
  const first = row.rank === 1
  const frame = first
    ? 'col-span-full h-[clamp(260px,55vw,310px)] min-[761px]:col-span-1 min-[761px]:h-[clamp(360px,34vw,540px)]'
    : 'h-[clamp(175px,37vw,210px)] min-[761px]:h-[clamp(290px,28vw,460px)]'
  const rim = first
    ? 'border-2 border-(--ab-gold)'
    : row.rank === 2 ? 'border border-[#c0d0e175]' : 'border border-[#9b6545]'
  const art = skinThumb(row.splashUrl, 960)

  return (
    <div className={`relative min-w-0 ${frame}`}>
      {first && (
        <img
          aria-hidden
          alt=""
          className="ab-aura absolute inset-0 -z-10 size-full object-cover"
          src={skinThumb(row.splashUrl, 96, 65)}
          loading="lazy"
          decoding="async"
          data-raw={row.splashUrl}
          onError={fallbackToRaw}
        />
      )}
      <div className={`ab-cut ab-art-card group relative isolate flex h-full flex-col items-center justify-end overflow-hidden bg-[#0b1626] px-[4%] pb-4 text-center text-white transition-colors hover:border-(--ab-gold) min-[761px]:pb-[8%] ${rim}`}>
        <img
          src={art}
          data-raw={row.splashUrl}
          onError={fallbackToRaw}
          alt=""
          fetchPriority={first ? 'high' : 'auto'}
          className="absolute inset-0 -z-20 size-full object-cover object-[50%_28%] ab-card-art"
        />
        <div
          className={`absolute inset-0 -z-10 ${first
            ? 'bg-[linear-gradient(transparent_24%,rgba(7,10,18,0.94)_92%)]'
            : 'bg-[linear-gradient(0deg,#040913,#050812b0_29%,transparent_68%)]'}`}
        />
        <div className="absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-2 lg:inset-x-3.5 lg:top-3.5">
          <span className={`flex shrink-0 items-center gap-1.5 bg-[#050a12]/80 px-2.5 py-1 font-serif text-lg font-extrabold tabular-nums ${first ? 'text-(--ab-gold)' : ''}`}>
            {first && <FontAwesomeIcon icon={faCrown} />}
            #{row.rank}
          </span>
          {first && confidence && <LeaderBadge confidence={confidence} />}
        </div>
        {/* Stretch the title's hit area over the art. The vote link sits above it. */}
        <Link
          to="/skins/$slug"
          params={{ slug: row.slug }}
          className={`text-shadow-hero inline-flex min-h-6 items-center max-w-full font-serif leading-[1.1] font-extrabold text-balance [overflow-wrap:anywhere] after:absolute after:inset-0 after:z-10 hover:text-(--ab-gold) focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-white lg:text-2xl ${first ? 'text-2xl' : 'text-sm min-[761px]:text-lg'}`}
        >
          {row.name}
        </Link>
        <span className="text-shadow-hero mt-1 text-sm font-bold text-(--ab-gold) tabular-nums md:text-base">
          {n(row.rating)} Elo
        </span>
        {children}
      </div>
    </div>
  )
}

export function VisualLeaderboardRows({
  rows,
  showChampion = false,
}: {
  rows: RankingRow[]
  showChampion?: boolean
}) {
  if (!rows.length) return null
  const ratings = rows.map((row) => row.rating)
  const min = Math.min(...ratings)
  const range = Math.max(...ratings) - min

  return (
    <ol aria-label="Leaderboard" className="text-white tabular-nums">
      {rows.map((row) => {
        const fill = range ? 10 + (90 * (row.rating - min)) / range : 100
        const wins = row.wins ?? 0
        const h2h = row.h2hBattles ?? 0
        return (
          <li
            key={row.skinId}
            className="group relative grid grid-cols-[minmax(30px,max-content)_24%_minmax(0,1fr)_72px] grid-rows-[auto_auto_auto] items-center gap-x-2 gap-y-1 border-t border-white/12 py-3 text-[11px] font-semibold transition-colors hover:bg-white/[0.03] min-[761px]:grid-cols-[52px_16%_minmax(0,1fr)_18%_14%_12%] min-[761px]:grid-rows-1 min-[761px]:gap-x-[2%] min-[761px]:py-4 min-[761px]:text-sm"
          >
            <span className="row-span-3 font-serif text-sm font-extrabold text-(--ab-gold) min-[761px]:row-span-1 min-[761px]:text-lg">
              #{row.rank}
            </span>
            <img
              src={skinThumb(row.splashUrl, 320)}
              data-raw={row.splashUrl}
              onError={fallbackToRaw}
              alt=""
              loading="lazy"
              decoding="async"
              className="ab-cut row-span-3 aspect-video w-full object-cover object-[50%_24%] min-[761px]:row-span-1"
            />
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <Link
                to="/skins/$slug"
                params={{ slug: row.slug }}
                className="inline-flex min-h-6 items-center font-serif text-sm leading-tight font-bold transition-colors after:absolute after:inset-0 hover:text-(--ab-gold) min-[761px]:text-lg"
              >
                {row.name}
              </Link>
              {showChampion && (
                <span className="mt-1 block text-(--ab-dim)">{row.championName}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1 min-[761px]:block">
              <b>{n(row.rating)} Elo</b>{' '}
              <span className="text-(--ab-dim) min-[761px]:text-xs">±{n(row.uncertainty)}</span>
              <span aria-hidden className="block h-[3px] min-w-6 flex-1 bg-white/12 min-[761px]:mt-2 min-[761px]:h-[5px]">
                <span
                  className="block h-full bg-[linear-gradient(90deg,#d4af37,#f0d27a)]"
                  style={{ width: `${fill}%` }}
                />
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-1 min-[761px]:block">
              {h2h > 0 ? (
                <>
                  <b>{Math.round((100 * wins) / h2h)}% wins</b>
                  <small className="block text-[11px] text-(--ab-dim) min-[761px]:mt-1 min-[761px]:text-xs">
                    {n(wins)} / {n(h2h)} h2h
                  </small>
                </>
              ) : (
                <span>{n(row.battles)} {row.battles === 1 ? 'battle' : 'battles'}</span>
              )}
            </div>
            <Link
              to="/battle"
              search={{ champion: row.championId?.toLowerCase(), skin: Number(row.skinId) }}
              aria-label={`Challenge ${row.name}`}
              className="ab-cut relative z-10 col-start-4 row-span-3 row-start-1 flex min-h-11 flex-col items-center justify-center gap-1 bg-[rgba(212,175,55,0.12)] py-2 font-bold text-(--ab-gold) transition-colors group-hover:bg-[#f0d27a] group-hover:text-[#050a12] focus-visible:bg-[#f0d27a] focus-visible:text-[#050a12] min-[761px]:col-start-auto min-[761px]:row-span-1 min-[761px]:row-start-auto min-[761px]:max-[1100px]:text-xs min-[1100px]:flex-row min-[1100px]:gap-2"
            >
              <FontAwesomeIcon icon={faShuffle} className="size-4" />
              <span>Challenge</span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}

export { VisualLeaderboardRows as LeaderboardVisualRows }
