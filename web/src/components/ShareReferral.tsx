import { useEffect } from 'react'
import { whenPostHogReady } from '~/lib/posthog'
import {
  championOfPath,
  pageTypeOf,
  parseShareReferral,
  stripUtm,
} from '~/lib/games/settle'

// Records a visit that arrived through one of our own share links
// (utm_source=share, see settle.ts shareUrl), then takes the campaign
// parameters off the address bar. Mounted once in __root, next to
// GuestAttachment.
//
// Leave campaign parameters intact until the idle SDK has read the landing
// URL. Disabled analytics still resolves, so cleanup works without a token.
//
// Module-level guard: the root remounts under React's dev double-invoke, and
// an arrival is one event however many times the effect runs.
let handled = false

export default function ShareReferral() {
  useEffect(() => {
    if (handled) return
    const { pathname, search, hash } = window.location
    const ref = parseShareReferral(search)
    if (!ref) return
    handled = true
    whenPostHogReady((posthog) => {
      posthog?.capture('share_referred_visit', {
        utm_medium: ref.medium,
        page_type: pageTypeOf(pathname),
        champion: championOfPath(pathname),
        path: pathname,
      })
      // Never restore a stale landing page if the player already navigated.
      setTimeout(() => {
        const current = window.location
        if (current.pathname !== pathname || current.search !== search || current.hash !== hash) return
        history.replaceState(history.state, '', `${pathname}${stripUtm(search)}${hash}`)
      }, 0)
    })
  }, [])
  return null
}
