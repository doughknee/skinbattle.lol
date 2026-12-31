import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronDown,
  faMagnifyingGlass,
} from '@fortawesome/free-solid-svg-icons'
import AccountButton from './AccountButton'
import MobileNav from './MobileNav'
import { CrownMark, Wordmark } from './Brand'
import { openCommandPalette } from './CommandPalette'
import { msToNextReset } from '~/lib/games/dailyTz'
import { activeDoor, HOME, PRIMARY_NAV, type NavDoor } from '~/lib/siteMap'

function ResetCountdown() {
  const [time, setTime] = useState('--:--:--')
  useEffect(() => {
    const tick = () => {
      const seconds = Math.ceil(msToNextReset(Date.now()) / 1000)
      setTime(
        [
          Math.floor(seconds / 3600),
          Math.floor(seconds / 60) % 60,
          seconds % 60,
        ]
          .map((n) => String(n).padStart(2, '0'))
          .join(':'),
      )
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-(--ab-dim)">
      <span className="ab-live-dot" aria-hidden />
      Resets in <span className="tabular-nums text-(--ab-live)">{time}</span>
    </div>
  )
}

// Shared between desktop disclosures and the mobile daily picker.
export function NavMenu({
  door,
  dismiss,
}: {
  door: NavDoor
  dismiss: () => void
}) {
  return (
    <>
      {door.items.map((page, index) => (
        <Link
          key={page.to}
          to={page.to}
          onClick={dismiss}
          activeOptions={{ exact: true, includeSearch: false }}
          className={`flex min-h-12 min-w-11 items-center gap-2.5 rounded px-2.5 text-sm font-bold text-[#e2e7f0] transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-offset-[-3px]! aria-[current=page]:bg-(--ab-gold)/10 aria-[current=page]:text-(--ab-gold) aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--ab-gold)/20 ${
            door.id === 'daily' && index === door.items.length - 1
              ? 'mt-1 border-t border-(--ab-line)'
              : ''
          }`}
        >
          <span className="grid size-7 shrink-0 place-items-center rounded bg-white/[0.04] text-(--ab-gold)">
            <FontAwesomeIcon icon={page.icon} className="h-4!" />
          </span>
          <span>
            {page.label}
            {door.id === 'champions' && (
              <span className="block text-xs font-medium text-(--ab-dim)">
                {page.blurb}
              </span>
            )}
          </span>
        </Link>
      ))}
      {door.id === 'daily' && <ResetCountdown />}
    </>
  )
}

type OpenMenu = { id: NavDoor['id']; pinned: boolean }

function DesktopNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const active = activeDoor(pathname)
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const openItem = useRef<HTMLDivElement>(null)
  const dismiss = () => setMenu(null)

  useEffect(() => {
    dismiss()
  }, [pathname])

  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      if (!openItem.current?.contains(event.target as Node)) dismiss()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const item = openItem.current
      if (item?.contains(document.activeElement))
        item.querySelector('button')?.focus()
      dismiss()
    }
    const desktop = window.matchMedia('(min-width: 48rem)')
    desktop.addEventListener('change', dismiss)
    document.addEventListener('keydown', escape)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      desktop.removeEventListener('change', dismiss)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [menu])

  return (
    <div className="hidden h-full shrink-0 items-center whitespace-nowrap text-[12px] font-bold md:flex min-[1120px]:gap-2 xl:gap-4">
      {PRIMARY_NAV.map((door) => {
        const open = menu?.id === door.id
        const panelId = `nav-${door.id}`
        const current = active === door.id
        return (
          <div
            key={door.id}
            ref={open ? openItem : undefined}
            className={`relative flex h-full items-center transition-colors ${
              current
                ? 'text-(--ab-gold) after:pointer-events-none after:absolute after:bottom-0 after:left-1/2 after:h-[2px] after:w-7 after:-translate-x-1/2 after:rounded-full after:bg-(--ab-gold) after:shadow-[0_0_10px_rgba(214,182,111,0.7)]'
                : open
                  ? 'text-white'
                  : 'text-[#b9c3d4] hover:text-white focus-within:text-white'
            }`}
            onPointerEnter={(event) => {
              if (
                event.pointerType !== 'mouse' ||
                open ||
                menu?.pinned ||
                openItem.current?.contains(document.activeElement)
              )
                return
              setMenu(door.items.length ? { id: door.id, pinned: false } : null)
            }}
            onPointerLeave={(event) => {
              if (
                event.pointerType === 'mouse' &&
                open &&
                !menu?.pinned &&
                !event.currentTarget.contains(document.activeElement)
              )
                dismiss()
            }}
          >
            {door.to && (
              <Link
                to={door.to}
                activeOptions={{ exact: true, includeSearch: false }}
                aria-current={current ? 'location' : undefined}
                onClick={dismiss}
                className={`flex h-full min-h-11 min-w-11 items-center pl-1 uppercase tracking-[0.11em] focus-visible:outline-offset-[-3px]! min-[860px]:pl-3 xl:pl-4 ${door.items.length ? '' : 'pr-1 min-[860px]:pr-3 xl:pr-4'}`}
              >
                {door.label}
              </Link>
            )}
            {door.items.length > 0 && (
              <button
                type="button"
                aria-label={door.to ? `${door.label} menu` : undefined}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                aria-current={!door.to && current ? 'location' : undefined}
                className={`flex h-full min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 uppercase tracking-[0.11em] focus-visible:outline-offset-[-3px]! lg:gap-2 ${door.to ? 'hover:text-(--ab-gold)' : 'px-1 min-[860px]:px-3 xl:px-4'}`}
                onClick={() => {
                  // A mouse click pins the hover preview. Touch and keyboard
                  // open directly, and another activation closes the menu.
                  setMenu(
                    open && menu?.pinned ? null : { id: door.id, pinned: true },
                  )
                }}
              >
                {!door.to && door.label}
                <FontAwesomeIcon
                  icon={faChevronDown}
                  className={`h-2.5! opacity-75 transition-transform ${open ? 'rotate-180' : ''}`}
                />
              </button>
            )}
            {open && (
              <div
                id={panelId}
                className={`absolute top-full max-h-[calc(100dvh-var(--ab-nav-height)-8px)] w-64 overflow-y-auto overscroll-contain whitespace-normal rounded-md border border-white/12 bg-[#0b1322] p-1.5 shadow-[0_20px_50px_#000000cc] motion-safe:animate-tooltip-in ${
                  door.id === 'champions' ? 'right-0' : 'left-0'
                }`}
              >
                <NavMenu door={door} dismiss={dismiss} />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default function NavBar() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 top-0 z-50 h-[var(--ab-nav-height)] bg-[#060b14] font-sans shadow-[0_10px_30px_#00000070] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-linear-to-r after:from-transparent after:via-[#d6b66f]/40 after:to-transparent md:bg-[#060b14]/92 md:backdrop-blur-xl"
    >
      <div className="flex h-full items-center gap-1 px-2 sm:max-md:px-3 md:gap-0 min-[860px]:px-3 lg:gap-2 xl:px-6">
        <Link
          to={HOME.to}
          activeOptions={{ exact: true }}
          aria-label="SkinBattle home"
          className="flex min-h-11 min-w-11 shrink-0 items-center gap-1 whitespace-nowrap lg:gap-2"
        >
          <CrownMark className="h-7 w-7 sm:h-8 sm:w-8" />
          <Wordmark className="text-sm max-[360px]:text-xs md:max-[860px]:[&>span]:text-base lg:text-base xl:text-lg" />
        </Link>
        <span aria-hidden className="hidden h-5 w-px shrink-0 bg-white/10 md:mx-1.5 md:block lg:mx-2.5" />
        <DesktopNav />
        <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
          <button
            onClick={openCommandPalette}
            type="button"
            aria-label="Search pages, champions, and skins (Ctrl+K)"
            title="Search (Ctrl+K)"
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/12 bg-white/[0.045] text-xs font-semibold text-[#c5cedd] transition-all hover:border-[#d6b66f]/45 hover:bg-white/[0.08] hover:text-white min-[860px]:px-3.5"
          >
            <FontAwesomeIcon icon={faMagnifyingGlass} className="h-4!" />
            <span className="hidden min-[860px]:inline">Search</span>
            <kbd className="hidden rounded-full border border-white/10 bg-black/45 px-2 py-0.5 font-sans text-[10px] font-bold text-(--ab-dim) lg:inline">
              Ctrl K
            </kbd>
          </button>
          <AccountButton />
          <MobileNav />
        </div>
      </div>
    </nav>
  )
}
