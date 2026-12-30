import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBars, faXmark } from '@fortawesome/free-solid-svg-icons'
import { CrownMark, Wordmark } from './Brand'
import { HOME, MOBILE_GROUPS } from '~/lib/siteMap'

const menuButton =
  'flex min-h-11 min-w-11 cursor-pointer items-center justify-center text-(--ab-gold) outline outline-(--ab-line) -outline-offset-1 transition-colors hover:bg-white/5 hover:outline-(--ab-gold)'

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
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col bg-[#050a12]/95 font-sans text-[#d2d8e4] backdrop-blur-xl open:flex backdrop:bg-[#050a12]/60"
      >
        <div className="flex h-[var(--ab-nav-height)] shrink-0 items-center justify-between border-b border-(--ab-line) px-3">
          <Link
            to={HOME.to}
            activeOptions={{ exact: true }}
            aria-label="SkinBattle home"
            onClick={close}
            className="flex min-h-11 items-center gap-1"
          >
            <CrownMark className="h-7 w-7" />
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
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  {pages.map((page) => (
                    <Link
                      key={page.to}
                      to={page.to}
                      onClick={close}
                      activeOptions={{ exact: true, includeSearch: false }}
                      className="flex min-h-12 items-center gap-2 px-1 text-sm font-bold transition-colors hover:bg-white/5 hover:text-(--ab-gold) aria-[current=page]:bg-[#d4af37]/10 aria-[current=page]:text-(--ab-gold)"
                    >
                      <FontAwesomeIcon
                        icon={page.icon}
                        className="w-5 shrink-0 text-(--ab-gold)"
                      />
                      {page.label}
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
