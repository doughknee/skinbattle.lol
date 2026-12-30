import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowRight, faCheck, faCopy, faTrophy } from '@fortawesome/free-solid-svg-icons'
import { toast } from '~/components/Toaster'
import { guestRestoreToken } from '~/lib/games/client'
import { msToNextReset, puzzleDay } from '~/lib/games/dailyTz'
import { fetchDailyHub } from '~/lib/games/serverFns'
import type { DailySweepGameId, DailySweepItem, DailySweepState } from '~/lib/games/types'
import { usePostHog } from '~/lib/posthog'
import { dailyCta } from './GameBreadcrumb'

export function completedDailyIds(sweep: DailySweepState | null) {
  return sweep?.items.filter((item) => item.done).map((item) => item.id) ?? []
}

export function nextUnplayedDaily(
  sweep: DailySweepState | null | undefined,
  currentId?: DailySweepGameId,
): DailySweepItem | null {
  if (!sweep || sweep.allDone) return null
  const { items } = sweep
  const start = items.findIndex((item) => item.id === currentId) + 1
  for (let offset = 0; offset < items.length; offset++) {
    const item = items[(start + offset) % items.length]
    if (!item.done && item.id !== currentId) return item
  }
  return null
}

export function buildDailySweepShareText(sweep: DailySweepState): string {
  return [
    `SkinBattle Daily Sweep ${sweep.completed}/${sweep.total} (${sweep.date})`,
    sweep.items.map(({ label, summary }) => `${label}: ${summary}`).join(' · '),
    'https://skinbattle.lol/battle/splashdle',
  ].join('\n')
}

const refreshEvent = 'sb:daily-sweep-refresh'

export function notifyDailyCompleted(id: DailySweepGameId) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(refreshEvent, { detail: { id } }))
  }
}

export function rolloverSweepIfStale(
  sweep: DailySweepState | null,
  currentDay: string,
): DailySweepState | null {
  if (!sweep || sweep.date >= currentDay) return sweep
  return {
    date: currentDay,
    completed: 0,
    total: 4,
    allDone: false,
    items: sweep.items.map((item) => ({ ...item, done: false, won: false, summary: 'Open' })),
  }
}

export function useDailySweep(initial?: DailySweepState | null, enabled = true) {
  const [sweep, setSweep] = useState(initial ?? null)
  useEffect(() => {
    if (!enabled) return
    let reset: number
    let retry: number | undefined
    let request = 0
    const sync = async (canRetry: boolean) => {
      const current = ++request
      try {
        const hub = await fetchDailyHub({ data: { restoreToken: guestRestoreToken() } })
        if (current !== request) return
        // Never put yesterday's trophy back while the server clock catches up.
        if (hub.dailySweep.date >= puzzleDay()) {
          setSweep(hub.dailySweep)
          return
        }
      } catch {
        // Keep the current day's local state if the phone is still reconnecting.
      }
      if (canRetry && current === request) {
        retry = window.setTimeout(() => void sync(false), 1500)
      }
    }
    function scheduleReset() {
      window.clearTimeout(reset)
      reset = window.setTimeout(refresh, msToNextReset(Date.now()))
    }
    function refresh() {
      const today = puzzleDay()
      setSweep((previous) => rolloverSweepIfStale(previous, today))
      window.clearTimeout(retry)
      scheduleReset()
      void sync(true)
    }
    // Tab switches can fire both events. Never throttle completions or midnight.
    let lastReturn = -Infinity
    function onReturn() {
      const now = performance.now()
      if (document.visibilityState !== 'visible' || now - lastReturn < 500) return
      lastReturn = now
      refresh()
    }
    const today = puzzleDay()
    setSweep(rolloverSweepIfStale(initial ?? null, today))
    scheduleReset()
    if (!initial || initial.date < today) void sync(true)
    window.addEventListener(refreshEvent, refresh)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      request++
      window.clearTimeout(reset)
      window.clearTimeout(retry)
      window.removeEventListener(refreshEvent, refresh)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [initial, enabled])
  return sweep
}

export function DailyResetTime() {
  const [time, setTime] = useState('--:--:--')
  useEffect(() => {
    function tick() {
      const seconds = Math.ceil(msToNextReset(Date.now()) / 1000)
      setTime(
        [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map((n) => String(n).padStart(2, '0'))
          .join(':'),
      )
    }
    tick()
    const interval = window.setInterval(tick, 1000)
    return () => window.clearInterval(interval)
  }, [])
  return <time className="tabular-nums text-[#6eeadd]">{time}</time>
}

export function DailySweepPips({ completed }: { completed: number }) {
  return (
    <span aria-hidden className="inline-flex shrink-0 gap-1">
      {[0, 1, 2, 3].map((i) => (
        <span
          key={i}
          className={`size-1.5 rotate-45 ${i < completed ? 'bg-(--ab-gold)' : 'bg-slate-600'}`}
        />
      ))}
    </span>
  )
}

export function DailySweepBanner({
  sweep,
  variant = 'full',
  currentId,
}: {
  sweep: DailySweepState | null | undefined
  variant?: 'full' | 'compact'
  currentId?: DailySweepGameId
}) {
  if (!sweep || !sweep.completed) return null
  if (sweep.allDone) return <ClearedSweep sweep={sweep} compact={variant === 'compact'} />
  if (variant === 'compact') return null
  // Wait for the completion read before offering a stale count or destination.
  if (currentId && !sweep.items.some((item) => item.id === currentId && item.done)) return null
  const next = nextUnplayedDaily(sweep, currentId)
  if (!next) return null
  return (
    <div className="ab-cut flex min-w-0 flex-wrap items-center justify-between gap-3 border border-(--ab-line) bg-[#080f1c] p-3">
      <p className="flex grow flex-wrap items-center justify-center gap-3 text-sm font-bold text-(--ab-gold)">
        <DailySweepPips completed={sweep.completed} />
        {sweep.completed} / {sweep.total} Dailies Cleared
      </p>
      <Link to={next.to} className={`${dailyCta} min-w-11 grow px-3! normal-case! tracking-normal!`}>
        Play {next.label} <FontAwesomeIcon icon={faArrowRight} />
      </Link>
    </div>
  )
}

function ClearedSweep({ sweep, compact }: { sweep: DailySweepState; compact: boolean }) {
  const posthog = usePostHog()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildDailySweepShareText(sweep))
    } catch {
      toast("Couldn't copy the sweep. Check clipboard access.", 'error')
      return
    }
    setCopied(true)
    toast('Daily Sweep copied!', 'success')
    posthog?.capture('daily_sweep_copied', {
      puzzle_date: sweep.date,
      completed: sweep.completed,
      variant: compact ? 'compact' : 'full',
    })
  }

  return (
    <section
      aria-label="Daily Sweep"
      className="ab-cut min-w-0 bg-linear-to-br from-(--ab-gold) via-[#745225] to-(--ab-gold) p-px"
    >
      <div className={`ab-cut relative bg-[#080f1c] text-center ${compact ? 'p-3' : 'p-4 sm:p-5'}`}>
        <div aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-linear-to-r from-transparent via-(--ab-live) to-(--ab-gold)" />
        <h3 className={`font-serif font-extrabold text-balance text-(--ab-gold) ${compact ? 'text-lg' : 'text-xl sm:text-2xl'}`}>
          <FontAwesomeIcon icon={faTrophy} className="mr-2 text-base" />
          All 4 Dailies Cleared
        </h3>
        <p className="mt-1 text-xs font-semibold text-(--ab-dim)">
          Next set in <DailyResetTime />
        </p>
        <dl className="my-3 grid grid-cols-2 gap-2">
          {sweep.items.map((item) => (
            <div key={item.id} className="ab-cut-sm bg-(--ab-base) px-1 py-2">
              <dt className="text-xs font-semibold text-[#d2d8e4]">{item.label}</dt>
              <dd className="font-bold text-(--ab-gold) tabular-nums">{item.summary}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-center gap-x-3">
          <button
            type="button"
            onClick={copy}
            className={`${dailyCta} min-w-11 grow basis-48 px-2! normal-case! tracking-normal!`}
          >
            <FontAwesomeIcon icon={copied ? faCheck : faCopy} />
            {copied ? 'Copied!' : 'Copy Daily Sweep'}
          </button>
          <Link
            to="/battle/leaderboards"
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 px-2 text-sm font-bold text-(--ab-gold) hover:text-white motion-safe:transition-colors"
          >
            Leaderboards <FontAwesomeIcon icon={faArrowRight} />
          </Link>
        </div>
      </div>
    </section>
  )
}
