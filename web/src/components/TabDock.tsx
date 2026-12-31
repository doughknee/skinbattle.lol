import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export const tabDockTrack =
  'inline-flex max-w-full items-center gap-1 rounded-full border border-white/10 bg-[#0a1220] p-1 font-sans'

const activePill = 'bg-(--ab-gold)/16 text-(--ab-gold) inset-ring inset-ring-(--ab-gold)/45'
const edgeFade =
  'pointer-events-none absolute inset-y-0 w-8 from-[#0a1220] to-transparent motion-safe:transition-opacity'

export function tabDockPill(active: boolean) {
  const base =
    'min-h-11 min-w-11 shrink-0 cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-xs sm:text-sm font-bold transition-colors focus-visible:-outline-offset-4!'
  const state = active
    ? activePill
    : 'text-[#c8d1e0] hover:bg-white/[0.04] hover:text-white'
  return `${base} ${state}`
}

export function TabDock({
  ariaLabel,
  className = '',
  children,
}: {
  ariaLabel: string
  className?: string
  children: ReactNode
}) {
  const track = useRef<HTMLElement>(null)
  const [fadeLeft, setFadeLeft] = useState(false)
  const [fadeRight, setFadeRight] = useState(false)

  useLayoutEffect(() => {
    const row = track.current
    if (!row) return

    const updateEdges = () => {
      // Allow a pixel for fractional scroll positions.
      setFadeLeft(row.scrollLeft > 1)
      setFadeRight(row.scrollWidth - row.clientWidth - row.scrollLeft > 1)
    }
    // Ranking menu triggers use aria-expanded for their open state only.
    const selectedPill = () =>
      row.querySelector<HTMLElement>(
        '[aria-current="page"], [aria-selected="true"], [aria-pressed="true"]',
      ) ?? row.getElementsByClassName(activePill)[0]
    let active = selectedPill()
    const center = () => {
      if (active instanceof HTMLElement && row.scrollWidth > row.clientWidth) {
        row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2
      }
      updateEdges()
    }

    const resize = new ResizeObserver(center)
    const observeSizes = () => {
      resize.disconnect()
      resize.observe(row)
      for (const pill of row.children) resize.observe(pill)
    }
    // Recenter on selection or layout changes, never on a manual scroll.
    const changes = new MutationObserver((records) => {
      if (records.some((record) => record.type === 'childList' && record.target === row)) {
        observeSizes()
      }
      const next = selectedPill()
      if (next !== active) {
        active = next
        center()
      }
    })
    changes.observe(row, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-current', 'aria-selected', 'aria-pressed', 'class'],
    })
    observeSizes()
    center()
    row.addEventListener('scroll', updateEdges, { passive: true })
    return () => {
      row.removeEventListener('scroll', updateEdges)
      changes.disconnect()
      resize.disconnect()
    }
  }, [])

  return (
    <div className={`relative inline-flex max-w-full min-w-0 overflow-hidden rounded-full border border-white/10 bg-[#0a1220] align-top ${className}`}>
      <nav
        ref={track}
        aria-label={ariaLabel}
        className="relative flex min-w-0 items-center gap-1 overflow-x-auto overscroll-x-contain scroll-px-8 p-1 font-sans [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </nav>
      <span aria-hidden className={`${edgeFade} left-0 bg-linear-to-r ${fadeLeft ? 'opacity-100' : 'opacity-0'}`} />
      <span aria-hidden className={`${edgeFade} right-0 bg-linear-to-l ${fadeRight ? 'opacity-100' : 'opacity-0'}`} />
    </div>
  )
}

export default TabDock
