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
import { navBarInner } from '~/lib/ui'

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
    <div className="mt-1.5 flex items-center gap-2 border-t border-white/[0.08] px-3 pt-2.5 pb-1.5 text-xs font-semibold text-(--ab-dim)">
      <span className="ab-live-dot" aria-hidden />
      Resets in{' '}
      <span className="font-bold tabular-nums text-(--ab-live)">{time}</span>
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
          className={`group/item flex min-h-12 min-w-11 items-center gap-3 rounded-md px-2.5 py-2 text-sm font-bold text-[#e2e7f0] transition-colors hover:bg-white/[0.05] hover:text-white focus-visible:outline-offset-[-3px]! aria-[current=page]:bg-(--ab-gold)/10 aria-[current=page]:text-(--ab-gold) aria-[current=page]:inset-ring aria-[current=page]:inset-ring-(--ab-gold)/25 ${
            door.id === 'daily' && index === door.items.length - 1
              ? 'mt-1.5 rounded-t-none border-t border-white/[0.08]'
              : ''
          }`}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-md border border-white/[0.08] bg-[#0e1729] text-(--ab-gold) transition-colors group-hover/item:border-(--ab-gold)/35">
            <FontAwesomeIcon icon={page.icon} className="h-3.5!" />
          </span>
          <span className="min-w-0">
            <span className="block leading-tight">{page.label}</span>
            <span className="mt-0.5 block text-xs leading-snug font-medium text-(--ab-dim)">
              {page.blurb}
            </span>
          </span>
        </Link>
      ))}
      {door.id === 'daily' && <ResetCountdown />}
    </>
  )
}

// Dropdown/sheet surface shared by the desktop menus and the mobile daily
// sheet: obsidian panel, hairline border, forged gold top accent.
export const navMenuPanel =
  "rounded-lg border border-white/12 bg-[#0a1220] shadow-[0_20px_50px_#000000cc] before:pointer-events-none before:absolute before:inset-x-6 before:top-0 before:h-px before:bg-linear-to-r before:from-transparent before:via-[#d6b66f]/70 before:to-transparent"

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
    <div className="hidden h-full shrink-0 items-center whitespace-nowrap text-[11px] font-bold tracking-[0.07em] md:flex lg:text-[12px] lg:tracking-[0.11em]">
      {PRIMARY_NAV.map((door) => {
        const open = menu?.id === door.id
        const panelId = `nav-${door.id}`
        const current = active === door.id
        const joined = Boolean(door.to) && door.items.length > 0
        return (
          <div
            key={door.id}
            ref={open ? openItem : undefined}
            // One door = one wrapper. Doors that are both a page and a menu
            // (Rankings, Champions) put the label link and the chevron button
            // side by side inside it, so the chevron sits on the label the
            // same way it does in "Daily Games".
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
                className={`flex h-full min-h-11 items-center uppercase focus-visible:outline-offset-[-3px]! ${doorPadStart} ${joined ? 'pr-0' : `min-w-11 justify-center ${doorPadEnd}`}`}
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
                className={`flex h-full min-h-11 cursor-pointer items-center gap-1.5 uppercase focus-visible:outline-offset-[-3px]! ${
                  joined
                    ? `min-w-8 justify-start pl-1 pr-2 ${doorTrail}`
                    : `min-w-11 justify-center ${doorPadStart} ${doorPadEnd}`
                }`}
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
                className={`${navMenuPanel} absolute top-full mt-px p-1.5 max-h-[calc(100dvh-var(--ab-nav-height)-8px)] w-72 overflow-y-auto overscroll-contain whitespace-normal tracking-normal motion-safe:animate-tooltip-in ${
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

// Door rhythm per breakpoint. 768px gets the tightest padding (plus 11px
// type) so Battle and Daily Games never touch; it opens up at lg and xl.
const doorPadStart = 'pl-2 lg:pl-3 xl:pl-4'
const doorPadEnd = 'pr-2 lg:pr-3 xl:pr-4'
// A joined chevron keeps its own 6px pads; the margin restores the gap to
// the next door so every door ends on the same beat.
const doorTrail = 'mr-0.5 lg:mr-1.5 xl:mr-2.5'

export default function NavBar() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 top-0 z-50 h-[var(--ab-nav-height)] bg-[#050a12]/94 font-sans shadow-[0_10px_30px_#00000070] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-linear-to-r after:from-transparent after:via-[#d6b66f]/45 after:to-transparent md:backdrop-blur-xl"
    >
      <div className={navBarInner}>
        <Link
          to={HOME.to}
          activeOptions={{ exact: true }}
          aria-label="SkinBattle home"
          className="flex min-h-11 min-w-11 shrink-0 items-center gap-1 whitespace-nowrap lg:gap-2"
        >
          <CrownMark className="h-7 w-7 sm:h-8 sm:w-8" />
          <Wordmark className="max-[400px]:[&>span]:text-base md:max-lg:[&>span]:text-[15px]" />
        </Link>
        <span aria-hidden className="hidden h-5 w-px shrink-0 bg-white/10 lg:mx-2.5 lg:block" />
        <DesktopNav />
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5 lg:gap-2">
          <button
            onClick={openCommandPalette}
            type="button"
            aria-label="Search pages, champions, and skins (Ctrl+K)"
            title="Search (Ctrl+K)"
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-white/12 bg-[#0a1220] text-xs font-semibold text-[#c5cedd] transition-colors duration-150 hover:border-(--ab-gold)/50 hover:bg-[#101c30] hover:text-white xl:px-3.5"
          >
            <FontAwesomeIcon icon={faMagnifyingGlass} className="h-4!" />
            <span className="hidden xl:inline">Search</span>
            <kbd className="hidden rounded-full border border-white/10 bg-[#050a12] px-2 py-0.5 font-sans text-[10px] font-bold text-(--ab-dim) xl:inline">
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
