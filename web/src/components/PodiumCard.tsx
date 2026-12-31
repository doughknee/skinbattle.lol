import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCrown, faShuffle } from '@fortawesome/free-solid-svg-icons'
import type { ReactNode } from 'react'
import type { AnswerConfidence } from '~/lib/games/answer'
import { skinFactLine } from '~/lib/games/championPageHelpers'
import type { ChampionWardrobeSkin, RankingRow } from '~/lib/games/types'
import { fallbackToRaw, skinThumb } from '~/lib/img'
import { btnPrimarySm, btnSecondarySm, eyebrowClass, panelCard } from '~/lib/ui'
import { LeaderBadge } from './Verdict'

const n = (v: number): string => v.toLocaleString('en-US')

export function RankingHeading({
  children,
  eyebrow,
}: {
  children: ReactNode
  eyebrow?: string
}) {
  return (
    <>
      {eyebrow && <p className={`${eyebrowClass} mb-2 text-center`}>{eyebrow}</p>}
      <h1 className="ab-page-title flex items-center justify-center gap-2 text-center text-white before:h-px before:flex-1 before:bg-linear-to-l before:from-(--ab-line) before:to-transparent after:h-px after:flex-1 after:bg-linear-to-r after:from-(--ab-line) after:to-transparent md:gap-4">
        <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      </h1>
    </>
  )
}

type PodiumProps = {
  rows: RankingRow[]
  confidence: AnswerConfidence
  ctaLabel: string | null
  hideBadge?: boolean
  champion?: string
  battleSearch?: { champion?: string; skin?: number }
  onVote: () => void
  emptySplash?: string | null
}

export function VisualPodium({
  rows,
  confidence,
  ctaLabel,
  hideBadge = false,
  champion,
  battleSearch = champion ? { champion: champion.toLowerCase() } : {},
  onVote,
  emptySplash,
}: PodiumProps) {
  const vote = ctaLabel && (
    <Link
      to="/battle"
      search={battleSearch}
      onClick={onVote}
      className={`${btnPrimarySm} relative z-20 mt-3 max-w-full py-2 text-center leading-tight max-lg:px-3! max-lg:text-xs! lg:mt-4 lg:min-h-12 lg:px-6`}
    >
      <FontAwesomeIcon icon={faShuffle} className="shrink-0" />
      {ctaLabel}
    </Link>
  )

  if (!rows.length) {
    return (
      <div className={`${panelCard} relative isolate flex min-h-60 flex-col items-center justify-center overflow-hidden p-4`}>
        {emptySplash && (
          <img
            src={emptySplash}
            alt=""
            className="absolute inset-0 -z-10 size-full object-cover object-[50%_24%] opacity-45"
          />
        )}
        {!hideBadge && <LeaderBadge confidence={confidence} />}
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
        <PodiumCard key={row.skinId} row={row} confidence={hideBadge ? undefined : confidence}>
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
    ? 'col-span-full min-h-[clamp(260px,55vw,310px)] min-[761px]:col-span-1 min-[761px]:min-h-[clamp(360px,34vw,540px)]'
    : 'min-h-[clamp(175px,37vw,210px)] min-[761px]:min-h-[clamp(290px,28vw,460px)]'
  const rim = first ? 'border-(--ab-gold)/45' : 'border-white/10'
  const art = skinThumb(row.splashUrl, 960)

  return (
    <div className={`relative grid min-w-0 ${frame}`}>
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
      <div className={`ab-art-card group relative isolate flex min-w-0 flex-col items-center overflow-hidden rounded-lg border bg-[#0a1220] px-[4%] pt-2.5 pb-4 text-center text-white transition-colors hover:border-(--ab-gold) min-[761px]:pb-[8%] lg:pt-3.5 ${rim}`}>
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
        <div className="mb-auto flex w-full flex-wrap items-start justify-between gap-1 pb-4">
          <span className={`flex shrink-0 items-center gap-1 rounded-full bg-[#0a1220]/85 px-2 py-1 font-serif text-base font-extrabold tabular-nums min-[761px]:max-lg:px-1.5 min-[761px]:max-lg:text-sm lg:px-2.5 lg:text-lg ${first ? 'text-(--ab-gold)' : ''}`}>
            {first && <FontAwesomeIcon icon={faCrown} />}
            #{row.rank}
          </span>
          {first && confidence && <LeaderBadge confidence={confidence} />}
        </div>
        {/* Stretch the title's hit area over the art. The vote link sits above it. */}
        <Link
          to="/skins/$slug"
          params={{ slug: row.slug }}
          className={`text-shadow-hero inline-flex min-h-11 max-w-full items-end font-serif leading-[1.1] font-extrabold text-balance [overflow-wrap:anywhere] after:absolute after:inset-0 after:z-10 after:rounded-lg hover:text-(--ab-gold) focus-visible:after:inset-ring-2 focus-visible:after:inset-ring-white lg:text-2xl ${first ? 'text-2xl' : 'text-sm min-[761px]:text-lg'}`}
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
  metaBySkinId,
}: {
  rows: RankingRow[]
  showChampion?: boolean
  metaBySkinId?: ReadonlyMap<string, ChampionWardrobeSkin>
}) {
  if (!rows.length) return null
  const ratings = rows.map((row) => row.rating)
  const min = Math.min(...ratings)
  const range = Math.max(...ratings) - min

  return (
    <ol aria-label="Leaderboard" className="space-y-2 rounded-lg text-white tabular-nums">
      {rows.map((row) => {
        const fill = range ? 10 + (90 * (row.rating - min)) / range : 100
        const wins = row.wins ?? 0
        const h2h = row.h2hBattles ?? 0
        const meta = [showChampion && row.championName, skinFactLine(metaBySkinId?.get(row.skinId) ?? row)]
          .filter(Boolean).join(' · ')
        return (
          <li
            key={row.skinId}
            className={`${panelCard} relative grid grid-cols-[auto_24%_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 p-3 text-xs font-semibold transition-colors hover:bg-[#101c30] min-[761px]:grid-cols-[52px_16%_minmax(0,1fr)_18%_14%_max-content] min-[761px]:gap-x-[2%] min-[761px]:p-4 min-[761px]:text-sm`}
          >
            <span className="font-serif text-sm font-extrabold text-(--ab-gold) min-[761px]:text-lg">
              #{row.rank}
            </span>
            <img
              src={skinThumb(row.splashUrl, 320)}
              data-raw={row.splashUrl}
              onError={fallbackToRaw}
              alt=""
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-md object-cover object-[50%_24%]"
            />
            <Link
              to="/skins/$slug"
              params={{ slug: row.slug }}
              className="col-span-2 flex min-h-11 min-w-0 flex-col justify-center transition-colors wrap-anywhere after:absolute after:inset-0 hover:text-(--ab-gold) min-[761px]:col-span-1"
            >
              <span className="font-serif text-sm leading-tight font-bold min-[761px]:text-lg">
                {row.name}
              </span>
              {meta && (
                <span className="mt-1 block text-xs text-(--ab-dim)">{meta}</span>
              )}
            </Link>
            <div className="col-span-3 flex flex-wrap items-center gap-1 min-[761px]:col-span-1 min-[761px]:block">
              <b>{n(row.rating)} Elo</b>{' '}
              <span className="text-(--ab-dim) min-[761px]:text-xs">±{n(row.uncertainty)}</span>
              <span aria-hidden className="block h-[3px] min-w-6 flex-1 overflow-hidden rounded-full bg-white/12 min-[761px]:mt-2 min-[761px]:h-[5px]">
                <span
                  className="block h-full bg-(--ab-gold)"
                  style={{ width: `${fill}%` }}
                />
              </span>
            </div>
            <div className="col-span-3 flex flex-wrap items-center gap-x-1 min-[761px]:col-span-1 min-[761px]:block">
              {h2h > 0 ? (
                <>
                  <b>{Math.round((100 * wins) / h2h)}% wins</b>
                  <small className="block text-xs text-(--ab-dim) min-[761px]:mt-1">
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
              className={`${btnSecondarySm} relative z-10 col-start-4 row-span-2 row-start-2 max-[1100px]:px-2! max-[1100px]:text-xs! min-[761px]:col-start-auto min-[761px]:row-span-1 min-[761px]:row-start-auto`}
            >
              <FontAwesomeIcon icon={faShuffle} className="size-4 max-[1100px]:hidden!" />
              <span>Challenge</span>
            </Link>
          </li>
        )
      })}
    </ol>
  )
}

export { VisualLeaderboardRows as LeaderboardVisualRows }
