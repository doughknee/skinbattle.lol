import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faBars,
  faChevronRight,
  faRightToBracket,
  faUserGear,
  faXmark,
} from '@fortawesome/free-solid-svg-icons'
import { CrownMark, Wordmark } from './Brand'
import { ACCOUNT, HOME, MOBILE_GROUPS } from '~/lib/siteMap'
import { useAuth } from '~/lib/useAuth'
import { championIconUrl, useDDragonVersion } from '~/lib/ddragon'
import { readCachedProfile } from '~/lib/profileCache'
import { btnPrimarySm, navBarInner } from '~/lib/ui'

const menuButton =
  'flex size-11 min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-[#0a1220] text-(--ab-gold) transition-colors hover:border-(--ab-gold)/50 hover:bg-[#101c30]'

// The drawer's identity row: who you are (or a clear Sign in), first thing
// under the header. Mounted only while the drawer is open, so the cached
// profile read never runs during SSR.
function DrawerAccount({ close }: { close: () => void }) {
  const { isAuthenticated, isLoading, login } = useAuth()
  const version = useDDragonVersion()
  const profile = readCachedProfile()

  if (isLoading) {
    return (
      <div
        aria-hidden
        className="mt-4 h-[4.5rem] animate-pulse rounded-lg border border-white/10 bg-white/[0.04]"
      />
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="mt-4 rounded-lg border border-(--ab-gold)/40 bg-[#0a1220] p-4">
        <p className="text-sm font-bold text-white">Claim your profile</p>
        <p className="mt-1 text-sm text-(--ab-dim)">
          Keep your battles, streaks and tier list on every device.
        </p>
        <button
          type="button"
          onClick={() => {
            close()
            login()
          }}
          className={`${btnPrimarySm} mt-3 w-full gap-2`}
        >
          <FontAwesomeIcon icon={faRightToBracket} className="h-4" />
          Sign in
        </button>
      </div>
    )
  }

  return (
    <Link
      to={ACCOUNT.to}
      search={ACCOUNT.linkSearch}
      onClick={close}
      className="mt-4 flex min-h-[4.5rem] items-center gap-3 rounded-lg border border-white/12 bg-[#0a1220] px-4 py-3 transition-colors hover:border-(--ab-gold)/50 focus-visible:outline-offset-[-3px]!"
    >
      {profile.avatarChampionId && version ? (
        <img
          src={championIconUrl(profile.avatarChampionId, version)}
          alt=""
          className="size-11 shrink-0 rounded-full border border-(--ab-gold)/50 object-cover"
        />
      ) : (
        <span className="grid size-11 shrink-0 place-items-center rounded-full border border-(--ab-gold)/40 bg-(--ab-gold)/10 text-(--ab-gold)">
          <FontAwesomeIcon icon={faUserGear} className="h-4" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold text-white">
          {profile.username ?? 'Your account'}
        </span>
        <span className="block text-xs text-(--ab-dim)">
          Profile &amp; account settings
        </span>
      </span>
      <FontAwesomeIcon icon={faChevronRight} className="h-3 text-(--ab-gold)" />
    </Link>
  )
}

export default function MobileNav() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const close = () => dialog.current?.close()

  useEffect(() => {
    close()
  }, [pathname])

  useEffect(() => {
    if (!open) return
    const desktop = window.matchMedia('(min-width: 48rem)')
    desktop.addEventListener('change', close)
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      desktop.removeEventListener('change', close)
      root.style.overflow = previous
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => {
          dialog.current?.showModal()
          setOpen(true)
        }}
        aria-label="Open menu"
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`${menuButton} md:hidden`}
      >
        <FontAwesomeIcon icon={faBars} className="text-lg" />
      </button>

      <dialog
        ref={dialog}
        aria-label="Menu"
        onClose={() => setOpen(false)}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col bg-[#050a12] p-0 font-sans text-[#e2e7f0] open:flex backdrop:bg-(--ab-base)"
      >
        <div className="relative h-[var(--ab-nav-height)] shrink-0 bg-[#050a12] after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-linear-to-r after:from-transparent after:via-[#d6b66f]/45 after:to-transparent">
          <div className={`${navBarInner} justify-between`}>
            <Link
              to={HOME.to}
              activeOptions={{ exact: true }}
              aria-label="SkinBattle home"
              onClick={close}
              className="flex min-h-11 min-w-11 shrink-0 items-center gap-1 whitespace-nowrap"
            >
              <CrownMark className="h-7 w-7 sm:h-8 sm:w-8" />
              <Wordmark className="max-[400px]:[&>span]:text-base" />
            </Link>
            <button
              type="button"
              onClick={close}
              aria-label="Close menu"
              className={menuButton}
            >
              <FontAwesomeIcon icon={faXmark} className="text-lg" />
            </button>
          </div>
        </div>
        {open && (
          <nav
            aria-label="Explore"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[clamp(16px,4vw,68px)] pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
            <DrawerAccount close={close} />
            {MOBILE_GROUPS.map(({ title, pages }) => (
              <section
                key={title}
                className="border-b border-(--ab-line) py-4 last:border-0"
              >
                <h2 className="mb-2 font-serif text-lg font-bold text-(--ab-gold)">
                  {title}
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  {pages.map((page) => (
                    <Link
                      key={page.to}
                      to={page.to}
                      onClick={close}
                      activeOptions={{ exact: true, includeSearch: false }}
                      className="flex min-h-12 min-w-11 items-center gap-2.5 rounded-md border border-white/[0.08] bg-[#0a1220] px-3 text-sm font-bold text-[#e2e7f0] transition-colors hover:border-[#d6b66f]/45 hover:text-(--ab-gold) focus-visible:outline-offset-[-3px]! aria-[current=page]:border-(--ab-gold)/45 aria-[current=page]:bg-(--ab-gold)/10 aria-[current=page]:text-(--ab-gold)"
                    >
                      <FontAwesomeIcon
                        icon={page.icon}
                        className="w-5 shrink-0 text-(--ab-gold)"
                      />
                      <span className="min-w-0 [overflow-wrap:anywhere]">{page.label}</span>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </nav>
        )}
      </dialog>
    </>
  )
}
