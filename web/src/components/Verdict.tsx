import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { AnswerBlock, AnswerConfidence } from '~/lib/games/answer'
import { panelCard } from '~/lib/ui'

// The verdict state as a leader badge prints it.
const TONE: Record<AnswerConfidence, { label: string }> = {
  confident: { label: 'Settled' },
  provisional: { label: 'Early leader · needs votes' },
  empty: { label: 'No battles yet' },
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
