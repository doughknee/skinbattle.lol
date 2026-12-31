import { useEffect, useState } from 'react'
import { LogtoProvider } from '@logto/react'
import * as RadixTooltip from '@radix-ui/react-tooltip'
import type { PostHog } from 'posthog-js'
import { PostHogContext, resolvePostHog, usePostHog } from '~/lib/posthog'
import type { ReactNode } from 'react'
import type { PublicConfig } from '~/lib/config'
import { makeLogtoConfig } from '~/lib/logto'
import { CrossTabLogtoClient } from '~/lib/logtoClient'
import { useAuth } from '~/lib/useAuth'

export default function ClientProviders({
  children,
  config,
}: {
  children: ReactNode
  config: PublicConfig
}) {
  // Build the Logto config exactly once: LogtoProvider memoizes its client on
  // the config OBJECT, so a fresh object on any re-render (root loader
  // re-runs on navigation) would construct a brand-new Logto client mid-flight
  // and drop the existing auth state.
  const [logtoConfig] = useState(() => makeLogtoConfig(config))
  const [posthog, setPostHog] = useState<PostHog | null>(null)
  const { posthogToken, posthogHost } = config

  useEffect(() => {
    if (!posthogToken) {
      resolvePostHog(null)
      return
    }
    let cancelled = false
    async function initialize() {
      let client: PostHog | null = null
      try {
        const { default: sdk } = await import('posthog-js')
        if (cancelled) return
        client = sdk.init(posthogToken, {
          // Same-origin proxy in both dev (vite.config.ts) and prod (server.mjs).
          api_host: '/ingest',
          ui_host: posthogHost || undefined,
          defaults: '2025-05-24',
          capture_exceptions: true,
          disable_session_recording: true,
          disable_surveys: true,
          debug: import.meta.env.DEV,
        })
      } catch {
        // An analytics outage must not interrupt the app.
      }
      if (cancelled) return
      setPostHog(client)
      resolvePostHog(client)
    }
    const idle = typeof window.requestIdleCallback === 'function'
    const id = idle
      ? window.requestIdleCallback(initialize, { timeout: 1200 })
      : window.setTimeout(initialize, 1200)
    return () => {
      cancelled = true
      if (idle) window.cancelIdleCallback(id)
      else window.clearTimeout(id)
    }
  }, [posthogToken, posthogHost])

  return (
    <PostHogContext.Provider value={posthog}>
      <LogtoProvider config={logtoConfig} LogtoClientClass={CrossTabLogtoClient}>
        <PostHogIdentitySync />
        {/* Share the hover delay across neighboring tooltips. */}
        <RadixTooltip.Provider delayDuration={200} skipDelayDuration={300}>
          {children}
        </RadixTooltip.Provider>
      </LogtoProvider>
    </PostHogContext.Provider>
  )
}

// Keep guest-vs-member context on EVERY event. register() persists the
// property and stamps it onto every subsequent capture, so funnels and
// retention can be split by player_tier without each call site
// re-specifying it. Mounted inside both providers so it can read auth state
// (useAuth) and the client (usePostHog); a no-op when PostHog is disabled.
function PostHogIdentitySync() {
  const posthog = usePostHog()
  const { isAuthenticated, isLoading } = useAuth()
  useEffect(() => {
    // Wait for the SDK to resolve real auth state before tagging, so a
    // returning member isn't briefly mislabeled 'guest' on first paint.
    if (isLoading) return
    posthog?.register({
      is_authenticated: isAuthenticated,
      player_tier: isAuthenticated ? 'member' : 'guest',
    })
  }, [posthog, isAuthenticated, isLoading])
  return null
}
