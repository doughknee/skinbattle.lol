import { useLayoutEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faCheck } from '@fortawesome/free-solid-svg-icons'
import type { DailySweepGameId } from '~/lib/games/types'
import { DAILY_ARCADE } from '~/lib/siteMap'

const dailyButton =
  'inline-flex min-h-11 min-w-11 max-w-full cursor-pointer items-center justify-center gap-2 rounded-full px-5 py-2 text-center font-sans text-sm transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50'

export const dailyCta = `${dailyButton} cta-sheen bg-(--ab-gold) font-extrabold text-(--ab-base) hover:bg-[#e4c784]`
export const dailySecondary = `${dailyButton} border border-white/12 bg-white/[0.04] font-bold text-[#e2e7f0] hover:border-[#d6b66f]/45 hover:bg-white/[0.08] hover:text-white`

const edgeFade =
  'pointer-events-none absolute inset-y-0 w-10 from-[#0a1220] via-[#0a1220]/85 to-transparent motion-safe:transition-opacity motion-safe:duration-150'

export default function GameBreadcrumb({
  label,
  completedIds = [],
}: {
  label: string
  completedIds?: DailySweepGameId[]
}) {
  const completed = new Set(completedIds.map((id) =>
    id === 'price-check' ? '/battle/price-point' : `/battle/${id}`,
  ))
  const strip = useRef<HTMLElement>(null)
  const [fadeLeft, setFadeLeft] = useState(false)
  const [fadeRight, setFadeRight] = useState(false)

  useLayoutEffect(() => {
    const row = strip.current
    if (!row) return
    const current = row.querySelector<HTMLElement>('[aria-current="page"]')
    const updateEdges = () => {
      // scrollLeft can be fractional even though the widths are integers.
      setFadeLeft(row.scrollLeft > 1)
      setFadeRight(row.scrollWidth - row.clientWidth - row.scrollLeft > 1)
    }
    const center = () => {
      if (current) {
        const target = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2
        row.scrollLeft = Math.max(0, Math.min(target, row.scrollWidth - row.clientWidth))
      }
      updateEdges()
    }

    center()
    row.addEventListener('scroll', updateEdges, { passive: true })
    // A font swap can change the preceding pills without resizing the track.
    const observer = new ResizeObserver(center)
    observer.observe(row)
    for (const pill of row.children) observer.observe(pill)
    let disposed = false
    void document.fonts?.ready.then(() => {
      if (!disposed) center()
    })
    return () => {
      disposed = true
      observer.disconnect()
      row.removeEventListener('scroll', updateEdges)
    }
  }, [label])

  return (
    <div className="relative mb-5 min-w-0 overflow-hidden rounded-full border border-white/10 bg-[#0a1220]">
      <nav
        ref={strip}
        aria-label="Daily Arcade"
        className="no-scrollbar relative flex w-full min-w-0 gap-1 overflow-x-auto overscroll-x-contain scroll-px-2 p-1 font-sans [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {DAILY_ARCADE.map((page) => (
          <Link
            key={page.to}
            to={page.to}
            activeOptions={{ exact: true, includeSearch: false }}
            aria-current={page.label === label ? 'page' : undefined}
            className={`relative flex min-h-11 min-w-11 grow shrink-0 scroll-mx-8 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-colors focus-visible:outline-offset-[-3px]! ${
              page.label === label
                ? 'bg-[#d6b66f]/16 text-[#f3e6c8] inset-ring inset-ring-[#d6b66f]/50'
                : 'text-[#d2d8e4] hover:bg-white/5 hover:text-(--ab-gold)'
            }`}
          >
            <FontAwesomeIcon icon={page.icon} className="h-3.5!" />
            {page.label}
            {completed.has(page.to) && (
              <span className="absolute top-0.5 right-1.5 grid size-3 place-items-center rounded-full bg-(--ab-live) text-(--ab-base)">
                <FontAwesomeIcon icon={faCheck} className="h-2!" />
                <span className="sr-only">Completed</span>
              </span>
            )}
          </Link>
        ))}
      </nav>
      <span
        aria-hidden
        className={`${edgeFade} left-0 bg-linear-to-r ${fadeLeft ? 'opacity-100' : 'opacity-0'}`}
      />
      <span
        aria-hidden
        className={`${edgeFade} right-0 bg-linear-to-l ${fadeRight ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  )
}
