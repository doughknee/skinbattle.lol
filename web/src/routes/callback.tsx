import { useEffect, useState, type ReactNode } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useHandleSignInCallback, useLogto } from '@logto/react'
import { whenPostHogReady } from '~/lib/posthog'
import { useAuth, sessionExpiredStore } from '~/lib/useAuth'
import { Spinner } from '~/components/Skeletons'
import { CrownMark, Wordmark } from '~/components/Brand'
import { btnPrimarySm, btnSecondarySm, panelCardGold } from '~/lib/ui'

export const Route = createFileRoute('/callback')({
  // SSR is meaningless for an OIDC redirect handler - render only on the client.
  // The pendingComponent doubles as the SSR/pre-hydration fallback for
  // ssr: false routes, so the spinner paints immediately instead of a blank
  // shell while the bundle loads.
  ssr: false,
  component: CallbackPage,
  pendingComponent: Reconnecting,
})

// Full-screen Arena Hub frame for both callback states: obsidian backdrop,
// a low gold aura, the brand lockup, and one centered gold panel.
function CallbackFrame({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center overflow-y-auto bg-[#050a12] px-4 py-10 text-center">
      <div
        aria-hidden
        className="ab-aura absolute top-1/2 left-1/2 size-[min(90vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(214,182,111,0.28)_0%,transparent_65%)]"
      />
      <div className="relative flex w-full max-w-md flex-col items-center">
        <p className="mb-6 flex items-center gap-2.5" aria-label="SkinBattle">
          <CrownMark className="h-9 w-9" />
          <Wordmark />
        </p>
        <div className={`${panelCardGold} w-full px-6 py-9 shadow-[0_24px_70px_#000000aa] sm:px-9`}>
          {children}
        </div>
      </div>
    </div>
  )
}

function Reconnecting() {
  return (
    <CallbackFrame>
      <div className="flex flex-col items-center gap-5" role="status">
        <Spinner className="h-10 w-10" />
        <p className="font-serif text-2xl font-bold text-balance text-white motion-safe:animate-pulse">
          Reconnecting to the Rift...
        </p>
        <p className="text-sm text-(--ab-dim)">Finishing your sign-in.</p>
      </div>
    </CallbackFrame>
  )
}

function CallbackPage() {
  const navigate = useNavigate()
  const { login } = useAuth()
  const { getIdTokenClaims } = useLogto()
  const [stranded, setStranded] = useState(false)
  const { isAuthenticated, isLoading, error } = useHandleSignInCallback(async () => {
    // Successful sign-in → identify the user in PostHog, then go home.
    sessionExpiredStore.set(false)
    try {
      const claims = await getIdTokenClaims()
      if (claims?.sub) {
        // Only the opaque subject id and the tier. No email, no username:
        // nothing here reads them, and /privacy promises analytics holds
        // neither. Keep it that way - adding a person property means
        // changing that page in the same PR.
        whenPostHogReady((posthog) => {
          posthog?.identify(claims.sub, { player_tier: 'member' })
          // Flip the super-property immediately so events between here and the
          // next render carry 'member'. user_signed_in fires ONLY after a
          // successful identify - otherwise it would land on the anonymous id
          // and corrupt the sign-up conversion funnel.
          posthog?.register({ is_authenticated: true, player_tier: 'member' })
          posthog?.capture('user_signed_in')
        })
      }
    } catch {
      /* non-fatal: analytics shouldn't block navigation */
    }
    navigate({ to: '/' })
  })

  // Already signed in (e.g. revisiting /callback after the redirect was
  // consumed) - there's nothing to process, go home.
  useEffect(() => {
    if (!isLoading && isAuthenticated && !error) {
      navigate({ to: '/' })
    }
  }, [isLoading, isAuthenticated, error, navigate])

  // Landing here without a pending sign-in session (refreshed mid-login,
  // bookmarked URL, new tab) never triggers processing - no error, no
  // navigation, spinner forever. If nothing is happening, bail out.
  useEffect(() => {
    if (isLoading || isAuthenticated || error) return
    const timer = setTimeout(() => setStranded(true), 3000)
    return () => clearTimeout(timer)
  }, [isLoading, isAuthenticated, error])

  // A failed callback (refreshed mid-login, expired or reused link) used to
  // strand the user on the spinner forever - give them a way out.
  if (error || stranded) {
    return (
      <CallbackFrame>
        <h1 className="font-serif text-2xl font-bold text-balance text-white sm:text-3xl">
          Sign-in didn&apos;t complete
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-(--ab-dim)">
          This can happen if the page was refreshed mid-login or the link
          expired. Trying again usually fixes it.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <button type="button" onClick={login} className={btnPrimarySm}>
            Try again
          </button>
          <button
            type="button"
            onClick={() => navigate({ to: '/' })}
            className={btnSecondarySm}
          >
            Go home
          </button>
        </div>
      </CallbackFrame>
    )
  }

  return <Reconnecting />
}
