import { useEffect, useRef, useState } from 'react'
import { Link, useRouter, useRouterState } from '@tanstack/react-router'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { activeDoor, HOME, PRIMARY_NAV } from '~/lib/siteMap'
import { NavMenu, navMenuPanel } from './Navbar'

const tabs = [{ ...HOME, id: 'home' }, ...PRIMARY_NAV] as const

export default function MobileBottomBar() {
  const router = useRouter()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const active = pathname === HOME.to ? 'home' : activeDoor(pathname)
  const [open, setOpen] = useState(false)
  const picker = useRef<HTMLDialogElement>(null)
  const dismiss = () => setOpen(false)

  useEffect(() => {
    // Index route IDs include a trailing slash. Load components only, without
    // invoking the server-backed data loaders used by preloadRoute.
    function warmRoutes() {
      for (const id of ['/battle/', '/champions/', '/rankings/$slice'] as const) {
        try {
          const route = router.routesById[id]
          if (route) void router.loadRouteChunk(route)?.catch(() => {})
        } catch {
          // A missing chunk shouldn't affect navigation.
        }
      }
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warmRoutes, { timeout: 2500 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = window.setTimeout(warmRoutes, 1500)
    return () => window.clearTimeout(timer)
  }, [router])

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
      className="fixed inset-x-0 bottom-0 z-50 bg-[#050a12] pb-[env(safe-area-inset-bottom)] font-sans shadow-[0_-10px_30px_#00000060] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-linear-to-r before:from-transparent before:via-[#d6b66f]/45 before:to-transparent md:hidden"
    >
      <div className="grid h-16 grid-cols-5">
        {tabs.map((tab) => {
          const current = active === tab.id
          const className = `flex min-h-12 min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-bold transition-colors focus-visible:outline-offset-[-3px]! ${
            current || (tab.id === 'daily' && open)
              ? 'text-(--ab-gold)'
              : 'text-(--ab-dim) hover:text-white'
          }`
          const content = (
            <>
              <span
                className={`grid place-items-center rounded-full px-4 py-1 transition-colors ${
                  current
                    ? 'bg-(--ab-gold)/16 inset-ring inset-ring-(--ab-gold)/30'
                    : ''
                }`}
              >
                <FontAwesomeIcon icon={tab.icon} className="h-5! text-lg" />
              </span>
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
                  <div className={`${navMenuPanel} absolute inset-x-3 bottom-[calc(var(--ab-bottom-height)+0.5rem)] z-10 mx-auto max-h-[calc(100dvh-var(--ab-bottom-height)-1.5rem)] max-w-sm overflow-y-auto overscroll-contain p-2 motion-safe:animate-fade-up motion-safe:[animation-duration:180ms]`}>
                    <NavMenu door={tab} dismiss={dismiss} />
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
