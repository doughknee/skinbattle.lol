import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBars, faXmark } from '@fortawesome/free-solid-svg-icons'
import { CrownMark, Wordmark } from './Brand'
import { HOME, MOBILE_GROUPS } from '~/lib/siteMap'

const menuButton =
  'flex size-11 min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-(--ab-gold) transition-colors hover:border-[#d6b66f]/50 hover:bg-white/[0.08]'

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
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col bg-[#060b14] p-0 font-sans text-[#e2e7f0] open:flex backdrop:bg-(--ab-base)"
      >
        <div className="relative flex h-[var(--ab-nav-height)] shrink-0 items-center justify-between bg-[#060b14] px-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-linear-to-r after:from-transparent after:via-[#d6b66f]/40 after:to-transparent sm:px-3">
          <Link
            to={HOME.to}
            activeOptions={{ exact: true }}
            aria-label="SkinBattle home"
            onClick={close}
            className="flex min-h-11 min-w-11 items-center gap-1"
          >
            <CrownMark className="h-7 w-7 sm:h-8 sm:w-8" />
            <Wordmark className="text-sm" />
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
        {open && (
          <nav
            aria-label="Explore"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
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
                      className="flex min-h-12 min-w-11 items-center gap-2.5 rounded-md border border-white/[0.08] bg-white/[0.03] px-3 text-sm font-bold text-[#e2e7f0] transition-colors hover:border-[#d6b66f]/45 hover:text-(--ab-gold) focus-visible:outline-offset-[-3px]! aria-[current=page]:border-(--ab-gold)/45 aria-[current=page]:bg-(--ab-gold)/10 aria-[current=page]:text-(--ab-gold)"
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
