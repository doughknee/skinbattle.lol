import { useEffect, useRef } from 'react'
import { Link } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { DAILY_ARCADE } from '~/lib/siteMap'
import { btnGoldChamferSm } from '~/lib/ui'

// Arena Hub provides the cut corners and animated sheen.
export const dailyCta = `${btnGoldChamferSm} cta-sheen bg-linear-to-b! from-gold1 via-(--ab-gold) to-(--ab-accent) py-2 text-center`

export default function GameBreadcrumb({ label }: { label: string }) {
  const strip = useRef<HTMLElement>(null)

  // Reveal the current pill on narrow screens without scrolling the page.
  useEffect(() => {
    const row = strip.current
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]')
    if (row && current) {
      row.scrollLeft =
        current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2
    }
  }, [label])

  return (
    <nav
      ref={strip}
      aria-label="Daily Arcade"
      className="no-scrollbar relative mb-5 flex w-full min-w-0 gap-1 overflow-x-auto overscroll-x-contain rounded-full border border-(--ab-line) bg-(--ab-base) p-1 font-sans [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {DAILY_ARCADE.map((page) => (
        <Link
          key={page.to}
          to={page.to}
          activeOptions={{ exact: true, includeSearch: false }}
          aria-current={page.label === label ? 'page' : undefined}
          className={`flex min-h-11 md:min-h-9 grow shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-colors focus-visible:outline-offset-[-3px]! ${
            page.label === label
              ? 'bg-(--ab-gold) text-(--ab-base) focus-visible:outline-black!'
              : 'text-[#d2d8e4] hover:bg-white/5 hover:text-(--ab-gold)'
          }`}
        >
          <FontAwesomeIcon icon={page.icon} className="h-3.5!" />
          {page.label}
        </Link>
      ))}
    </nav>
  )
}
