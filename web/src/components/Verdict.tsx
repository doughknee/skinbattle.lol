import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faFlaskVial, faRankingStar } from '@fortawesome/free-solid-svg-icons'
import type { AnswerBlock, AnswerConfidence } from '~/lib/games/answer'
import { panelCard, panelCardGold } from '~/lib/ui'
import { fallbackToRaw, skinThumb } from '~/lib/img'

export interface VerdictTopSkin {
  rank: number
  name: string
  slug?: string
  splashUrl: string
  rating?: number
  uncertainty?: number
  battles?: number
}

const TONE: Record<
  AnswerConfidence,
  { label: string; accent: string; bar: string }
> = {
  confident: {
    label: 'Settled',
    accent: 'text-(--ab-gold)',
    bar: 'bg-(--ab-gold)/80',
  },
  provisional: {
    label: 'Early leader · needs votes',
    accent: 'text-blue1',
    bar: 'bg-blue2/80',
  },
  empty: {
    label: 'No battles yet',
    accent: 'text-grey1',
    bar: 'bg-icon/40',
  },
}

function PreviewSkin({ skin }: { skin: VerdictTopSkin }) {
  const first = skin.rank === 1
  const layout = first
    ? `${panelCardGold} relative block aspect-[16/9]`
    : `${panelCard} flex min-h-11 items-center gap-3 pr-2 text-sm`
  const content = (
    <>
      <img
        src={skinThumb(skin.splashUrl, 960)}
        srcSet={`${skinThumb(skin.splashUrl, 480)} 480w, ${skinThumb(skin.splashUrl, 960)} 960w`}
        sizes={first ? '(max-width: 448px) 100vw, 448px' : '64px'}
        data-raw={skin.splashUrl}
        onError={fallbackToRaw}
        alt=""
        fetchPriority={first ? 'high' : 'auto'}
        className={`object-cover object-[50%_28%] transition duration-200 group-hover:brightness-110 ${
          first ? 'absolute inset-0 h-full w-full' : 'h-11 w-16 shrink-0'
        }`}
      />
      <span
        className={`font-serif font-bold ${
          first ? 'absolute left-3 top-3 rounded-full bg-(--ab-gold) px-2 py-1 text-(--ab-base)' : 'text-(--ab-gold)'
        }`}
      >
        #{skin.rank}
      </span>
      <span
        className={`min-w-0 text-white group-hover:text-(--ab-gold) ${
          first
            ? 'absolute inset-x-0 bottom-0 bg-linear-to-t from-hextech-black via-hextech-black/80 to-transparent px-3 pb-3 pt-8 font-serif text-lg font-bold leading-tight'
            : ''
        }`}
      >
        {skin.name}
      </span>
    </>
  )
  return skin.slug ? (
    <Link
      to="/skins/$slug"
      params={{ slug: skin.slug }}
      className={`group overflow-hidden transition-colors hover:border-(--ab-gold)/55 ${layout}`}
    >
      {content}
    </Link>
  ) : (
    <div className={`overflow-hidden ${layout}`}>{content}</div>
  )
}

export default function Verdict({
  answer,
  rated,
  total,
  summaryStats,
  topSkins,
  provisionalLabel = TONE.provisional.label,
  ask,
  children,
}: {
  answer: AnswerBlock
  rated: number
  total: number
  summaryStats?: string
  topSkins?: VerdictTopSkin[]
  provisionalLabel?: string
  ask?: ReactNode
  children?: ReactNode
}) {
  const tone = TONE[answer.confidence]
  const pct = Math.min(100, (100 * rated) / Math.max(1, total))
  const preview = topSkins?.slice(0, 3)

  const accent = {
    confident: 'from-transparent via-(--ab-gold) to-transparent',
    provisional: 'from-blue4 via-(--ab-live) to-blue4',
    empty: 'from-grey2 via-icon/40 to-grey2',
  }[answer.confidence]

  return (
    <section
      aria-labelledby="verdict-heading"
      className={`${panelCard} animate-fade-up min-w-0 overflow-hidden`}
    >
      <div
        className={`relative grid gap-3 p-5 md:gap-x-6 md:p-6 ${
          preview?.length ? 'lg:grid-cols-[1.15fr_0.85fr]' : ''
        }`}
      >
        <div aria-hidden className={`absolute inset-x-0 top-0 h-px bg-linear-to-r ${accent}`} />
        <div className="min-w-0">
          <h2
            id="verdict-heading"
            className="flex flex-wrap items-center gap-2 font-sans text-xs font-bold uppercase tracking-widest text-white"
          >
            <span className="inline-flex items-center gap-2">
              <FontAwesomeIcon
                icon={answer.confidence === 'confident' ? faRankingStar : faFlaskVial}
                className="h-3.5 shrink-0"
              />
              Community verdict
            </span>
            <span className={`rounded-full border border-current/30 bg-current/10 px-2.5 py-1 text-xs tracking-wide normal-case ${tone.accent}`}>
              {answer.confidence === 'provisional' ? provisionalLabel : tone.label}
            </span>
          </h2>
          <p className="mt-3 text-lg leading-snug text-white md:text-xl">{answer.answer}</p>
          {ask && <div className="mt-3 flex flex-wrap items-center gap-2">{ask}</div>}
        </div>

        {preview && preview.length > 0 && (
          <ol
            aria-label="Top ranked skins"
            className="grid w-full min-w-0 max-w-md content-start justify-self-center gap-2 lg:col-start-2 lg:row-start-1 lg:row-span-2"
          >
            {preview.map((skin) => (
              <li key={skin.rank}>
                <PreviewSkin skin={skin} />
              </li>
            ))}
          </ol>
        )}

        <div className="min-w-0 text-sm">
          <p className="text-white">{summaryStats || answer.basis.split('. ')[0]}</p>
          <details className="group mt-1 text-grey1">
            <summary className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-left text-(--ab-gold) transition-colors hover:text-white">
              <span aria-hidden className="size-2 shrink-0 -rotate-45 border-b-2 border-r-2 motion-safe:transition-transform group-open:rotate-45" />
              How this verdict is calculated
            </summary>
            <p className="mt-2">{answer.basis}</p>
          </details>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-xs uppercase tracking-widest text-grey1">
            {rated.toLocaleString('en-US')} of {total.toLocaleString('en-US')} rated
          </p>
          {children && (
            <div className="mt-4 flex flex-wrap items-center gap-2">{children}</div>
          )}
        </div>
      </div>
    </section>
  )
}

export function LeaderBadge({ confidence }: { confidence: AnswerConfidence }) {
  return (
    <span className="whitespace-nowrap rounded-full border border-(--ab-gold)/35 bg-[#050a12]/90 px-2.5 py-1.5 text-center text-[11px] leading-tight font-extrabold text-(--ab-gold) uppercase xl:tracking-wide">
      {TONE[confidence].label}
    </span>
  )
}

// Keep the evidence server-rendered, with the full explanation one tap away.
export function RankingSummary({
  answer,
  summaryStats,
  rated,
  total,
  label,
  details,
  children,
}: {
  answer: AnswerBlock
  summaryStats?: string
  rated: number
  total: number
  label: string
  details?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 py-3 text-center text-sm text-(--ab-dim)">
      <p className="tabular-nums max-lg:basis-full">
        {summaryStats && `${summaryStats} · `}
        {rated.toLocaleString('en-US')} of {total.toLocaleString('en-US')} rated
      </p>
      {children}
      <details className="min-w-0 open:basis-full max-sm:basis-full">
        <summary className="mx-auto w-fit cursor-pointer py-3 font-bold text-(--ab-gold) transition-colors hover:text-white">
          {label}
        </summary>
        <div className={`${panelCard} mx-auto max-w-3xl space-y-3 p-4 text-left leading-relaxed`}>
          <p className="font-bold text-white">{answer.answer}</p>
          <p>{answer.basis}</p>
          {details}
          <Link
            to="/methodology"
            className="inline-flex min-h-11 items-center py-1 font-bold text-(--ab-gold) underline underline-offset-4 hover:text-white"
          >
            Read full methodology →
          </Link>
        </div>
      </details>
    </div>
  )
}
