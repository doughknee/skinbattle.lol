import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faFlaskVial, faRankingStar } from '@fortawesome/free-solid-svg-icons'
import type { AnswerBlock, AnswerConfidence } from '~/lib/games/answer'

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
  { label: string; wrap: string; accent: string; bar: string }
> = {
  confident: {
    label: 'Settled',
    wrap: 'bg-gold5/20 outline-gold2/50',
    accent: 'text-gold2',
    bar: 'bg-gold2/80',
  },
  provisional: {
    label: 'Early leader · needs votes',
    wrap: 'bg-blue5/30 outline-blue3/50',
    accent: 'text-blue1',
    bar: 'bg-blue2/80',
  },
  empty: {
    label: 'No battles yet',
    wrap: 'bg-hextech-black/40 outline-icon/25',
    accent: 'text-grey1',
    bar: 'bg-icon/40',
  },
}

function PreviewSkin({ skin }: { skin: VerdictTopSkin }) {
  const first = skin.rank === 1
  const layout = first
    ? 'relative block aspect-[16/9] ring-1 ring-gold2/60'
    : 'flex min-h-11 items-center gap-3 pr-2 text-sm'
  const content = (
    <>
      <img
        src={skin.splashUrl}
        alt=""
        fetchPriority={first ? 'high' : 'auto'}
        className={`object-cover object-[50%_28%] transition duration-200 group-hover:brightness-110 ${
          first ? 'absolute inset-0 h-full w-full' : 'h-11 w-16 shrink-0'
        }`}
      />
      <span
        className={`font-serif font-bold ${
          first ? 'absolute left-3 top-3 bg-gold2 px-2 py-1 text-hextech-black' : 'text-gold2'
        }`}
      >
        #{skin.rank}
      </span>
      <span
        className={`min-w-0 text-gold1 group-hover:text-gold2 ${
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
      className={`group bg-hextech-black/60 transition hover:ring-1 hover:ring-gold2 ${layout}`}
    >
      {content}
    </Link>
  ) : (
    <div className={`bg-hextech-black/60 ${layout}`}>{content}</div>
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

  return (
    <section
      aria-labelledby="verdict-heading"
      className={`animate-fade-up grid gap-3 p-4 outline -outline-offset-2 md:gap-x-6 md:p-6 ${tone.wrap} ${
        preview?.length ? 'lg:grid-cols-[1.15fr_0.85fr]' : ''
      }`}
    >
      <div className="min-w-0">
        <h2
          id="verdict-heading"
          className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-widest text-gold2"
        >
          <span className="inline-flex items-center gap-2">
            <FontAwesomeIcon
              icon={answer.confidence === 'confident' ? faRankingStar : faFlaskVial}
              className="h-3.5 shrink-0"
            />
            Community verdict
          </span>
          <span className={`border border-current/40 px-2 py-0.5 text-xs tracking-wide ${tone.accent}`}>
            {answer.confidence === 'provisional' ? provisionalLabel : tone.label}
          </span>
        </h2>
        <p className="mt-3 text-lg leading-snug text-gold1 md:text-xl">{answer.answer}</p>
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
        <p className="text-gold1">{summaryStats || answer.basis.split('. ')[0]}</p>
        <details className="mt-1 text-grey1">
          <summary className="cursor-pointer leading-6 text-gold2 hover:text-gold1">
            How this verdict is calculated
          </summary>
          <p className="mt-2">{answer.basis}</p>
        </details>
        <div className="mt-3 h-1 w-full bg-hextech-black/70 ring-1 ring-icon/25">
          <div className={`h-full ${tone.bar}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 text-xs uppercase tracking-widest text-grey1">
          {rated.toLocaleString('en-US')} of {total.toLocaleString('en-US')} rated
        </p>
        {children && (
          <div className="mt-4 flex flex-wrap items-center gap-3">{children}</div>
        )}
      </div>
    </section>
  )
}

export function LeaderBadge({ confidence }: { confidence: AnswerConfidence }) {
  return (
    <span className="bg-[#050a12]/90 px-2 py-2 text-center text-[11px] leading-tight font-extrabold text-[#ffe6a0] uppercase lg:px-3 lg:tracking-[0.07em]">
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
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 py-3 text-center text-sm text-(--ab-dim) [&>button]:min-h-11 [&>button]:gap-2 [&>button]:px-3 [&>button]:py-2 [&>button]:font-sans [&>button]:text-(--ab-gold)">
      <p className="tabular-nums">
        {summaryStats && `${summaryStats} · `}
        {rated.toLocaleString('en-US')} of {total.toLocaleString('en-US')} rated
      </p>
      {children}
      <details className="min-w-0 open:basis-full">
        <summary className="mx-auto w-fit cursor-pointer py-3 font-bold text-(--ab-gold) transition-colors hover:text-white">
          {label}
        </summary>
        <div className="mx-auto max-w-3xl space-y-3 border-y border-(--ab-line) py-4 text-left leading-relaxed">
          <p className="font-bold text-white">{answer.answer}</p>
          <p>{answer.basis}</p>
          {details}
          <Link
            to="/methodology"
            className="inline-block py-1 font-bold text-(--ab-gold) underline underline-offset-4 hover:text-white"
          >
            Read full methodology →
          </Link>
        </div>
      </details>
    </div>
  )
}
