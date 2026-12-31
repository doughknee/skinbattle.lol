import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { activeDoor, HOME, PRIMARY_NAV } from '~/lib/siteMap'
import { NavMenu } from './Navbar'

const tabs = [{ ...HOME, id: 'home' }, ...PRIMARY_NAV] as const

export default function MobileBottomBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const active = pathname === HOME.to ? 'home' : activeDoor(pathname)
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLDialogElement>(null)
  const dismiss = () => setOpen(false)

  useEffect(() => {
    dismiss()
  }, [pathname])

  useEffect(() => {
    const dialog = picker.current
    if (!open || !dialog) return
    const desktop = window.matchMedia('(min-width: 48rem)')
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    dialog.showModal()
    desktop.addEventListener('change', dismiss)
    return () => {
      desktop.removeEventListener('change', dismiss)
      dialog.close()
      root.style.overflow = previous
    }
  }, [open])

  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-50 bg-linear-to-t from-[#050a12] to-[#0b1524] pb-[env(safe-area-inset-bottom)] font-sans shadow-[0_-8px_24px_#00000090] md:hidden"
    >
      <div className="grid h-16 grid-cols-5 border-t border-(--ab-gold)/30">
        {tabs.map((tab) => {
          const current = active === tab.id
          const className = `flex min-h-12 min-w-11 cursor-pointer flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors focus-visible:outline-offset-[-3px]! ${
            current
              ? 'bg-linear-to-b from-(--ab-gold)/18 to-transparent text-(--ab-gold) shadow-[inset_0_2px_0_var(--ab-gold)]'
              : tab.id === 'daily' && open
                ? 'bg-(--ab-gold)/10 text-(--ab-gold) shadow-[inset_0_1px_0_var(--ab-gold)]'
                : 'text-(--ab-dim) hover:bg-white/[0.04] hover:text-white'
          }`
          const content = (
            <>
              <FontAwesomeIcon icon={tab.icon} className="h-5! text-lg" />
              {tab.id === 'daily' ? 'Dailies' : tab.label}
            </>
          )
          if (tab.id !== 'daily') {
            return (
              <Link
                key={tab.id}
                to={tab.to}
                activeOptions={{ exact: true, includeSearch: false }}
                aria-current={current ? 'location' : undefined}
                onClick={dismiss}
                className={className}
              >
                {content}
              </Link>
            )
          }
          return (
            <div key={tab.id} className="flex min-w-0">
              <button
                type="button"
                aria-expanded={open}
                aria-controls="daily-picker"
                aria-haspopup="dialog"
                aria-current={current ? 'location' : undefined}
                className={`${className} w-full`}
                onClick={() => setOpen(!open)}
              >
                {content}
              </button>
              <dialog
                ref={picker}
                id="daily-picker"
                aria-label="Daily Games"
                aria-modal="true"
                onCancel={dismiss}
                className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 backdrop:bg-transparent"
              >
                {open && (
                  <div className="absolute inset-x-3 bottom-[var(--ab-bottom-height)] z-10 mx-auto max-w-sm shadow-2xl motion-safe:animate-fade-up motion-safe:[animation-duration:180ms]">
                    <div className="ab-cut max-h-[calc(100dvh-var(--ab-bottom-height)-1rem)] overflow-y-auto overscroll-contain border border-(--ab-gold)/40 border-t-2 border-t-(--ab-gold) bg-linear-to-br from-[#101d33] to-[#060c16] p-2">
                      <NavMenu door={tab} dismiss={dismiss} />
                    </div>
                  </div>
                )}
                {/* Keep the route indicator visible beneath the tap-to-close area. */}
                <button
                  type="button"
                  aria-label="Close daily games"
                  className="absolute inset-0 h-full min-h-11 w-full min-w-11 touch-none overscroll-contain focus-visible:-outline-offset-4!"
                  onClick={dismiss}
                >
                  <span className="absolute inset-x-0 top-0 bottom-[var(--ab-bottom-height)] bg-black/50" />
                </button>
              </dialog>
            </div>
          )
        })}
      </div>
    </nav>
  )
}
