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
          className={`ab-cut-sm flex min-h-12 min-w-11 items-center gap-3 px-3 text-sm font-bold text-[#e2e7f0] transition-colors hover:bg-[#c8aa6e]/12 hover:text-(--ab-gold) focus-visible:outline-offset-[-3px]! aria-[current=page]:bg-(--ab-gold)/16 aria-[current=page]:text-(--ab-gold) aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--ab-gold)/35 ${
            door.id === 'daily' && index === door.items.length - 1
              ? 'mt-1 border-t border-(--ab-line)'
              : ''
          }`}
        >
          <FontAwesomeIcon
            icon={page.icon}
            className="h-4! w-5 shrink-0 text-(--ab-gold)"
          />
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
    <div className="hidden h-full items-center whitespace-nowrap text-[13px] font-bold md:flex lg:text-sm">
      {PRIMARY_NAV.map((door) => {
        const open = menu?.id === door.id
        const panelId = `nav-${door.id}`
        const current = active === door.id
        const label = (
          <>
            <FontAwesomeIcon
              icon={door.icon}
              className="hidden! h-4! text-(--ab-gold) min-[1120px]:inline-block!"
            />
            {door.label}
          </>
        )
        return (
          <div
            key={door.id}
            ref={open ? openItem : undefined}
            className={`relative flex h-full items-center transition-colors hover:bg-white/[0.04] hover:text-(--ab-gold) ${
              current
                ? 'bg-linear-to-t from-(--ab-gold)/16 via-(--ab-gold)/5 to-transparent text-(--ab-gold) shadow-[inset_0_-2px_0_var(--ab-gold)]'
                : open
                  ? 'bg-white/[0.04] text-(--ab-gold)'
                  : 'text-[#d2d8e4]'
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
                className={`flex h-full min-h-11 min-w-11 items-center gap-2 pl-2 focus-visible:outline-offset-[-3px]! lg:pl-3 ${door.items.length ? '' : 'pr-2 lg:pr-3'}`}
              >
                {label}
              </Link>
            )}
            {door.items.length > 0 && (
              <button
                type="button"
                aria-label={door.to ? `${door.label} menu` : undefined}
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                aria-current={!door.to && current ? 'location' : undefined}
                className={`flex h-full min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 focus-visible:outline-offset-[-3px]! lg:gap-2 ${door.to ? 'hover:bg-white/5' : 'px-2 lg:px-3'}`}
                onClick={() => {
                  // A mouse click pins the hover preview. Touch and keyboard
                  // open directly, and another activation closes the menu.
                  setMenu(
                    open && menu?.pinned ? null : { id: door.id, pinned: true },
                  )
                }}
              >
                {!door.to && label}
                <FontAwesomeIcon
                  icon={faChevronDown}
                  className={`h-3! text-[10px] text-(--ab-gold) transition-transform ${open ? 'rotate-180' : ''}`}
                />
              </button>
            )}
            {open && (
              <div
                id={panelId}
                className={`absolute top-full w-64 whitespace-normal shadow-[0_18px_40px_#000000b3] motion-safe:animate-tooltip-in ${
                  door.id === 'champions' ? 'right-0' : 'left-0'
                }`}
              >
                <div className="ab-cut-sm max-h-[calc(100dvh-var(--ab-nav-height)-8px)] overflow-y-auto overscroll-contain border border-(--ab-gold)/35 border-t-2 border-t-(--ab-gold) bg-linear-to-br from-[#101d33] to-[#060c16] p-2">
                  <NavMenu door={door} dismiss={dismiss} />
                </div>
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
      className="fixed inset-x-0 top-0 z-50 h-[var(--ab-nav-height)] border-b border-(--ab-gold)/30 bg-linear-to-b from-[#0d182b] to-[#060c17] font-sans shadow-[inset_0_1px_0_rgba(240,210,122,0.14),0_8px_28px_#00000080] md:from-[#0d182b]/95 md:to-[#060c17]/95 md:backdrop-blur-md"
    >
      <div className="flex h-full items-center gap-1 px-2 sm:px-3 lg:gap-2 lg:px-5 xl:px-6">
        <Link
          to={HOME.to}
          activeOptions={{ exact: true }}
          aria-label="SkinBattle home"
          className="flex min-h-11 min-w-11 shrink-0 items-center gap-1 whitespace-nowrap lg:gap-2 xl:pr-4"
        >
          <CrownMark className="h-7 w-7 sm:h-8 sm:w-8" />
          <Wordmark className="text-sm max-[360px]:text-xs lg:text-base xl:text-lg" />
        </Link>
        <DesktopNav />
        <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
          <button
            onClick={openCommandPalette}
            type="button"
            aria-label="Search pages, champions, and skins (Ctrl+K)"
            title="Search (Ctrl+K)"
            className="ab-cut-sm flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 border border-[#c8aa6e]/30 bg-[#0b1524] text-sm font-bold text-gold1 transition-colors hover:border-(--ab-gold) hover:bg-[#101f36] focus-visible:outline-offset-[-3px]! min-[860px]:px-3"
          >
            <FontAwesomeIcon
              icon={faMagnifyingGlass}
              className="text-(--ab-gold)"
            />
            <span className="hidden min-[860px]:inline">Search</span>
            <kbd className="hidden border border-white/15 bg-[#050a12] px-1.5 py-0.5 font-sans text-[11px] font-bold text-(--ab-dim) lg:inline">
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
