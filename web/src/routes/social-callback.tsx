import { useEffect, useRef, useState } from 'react'
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { faLink, faLinkSlash } from '@fortawesome/free-solid-svg-icons'
import { StatePanel } from '~/components/EmptyState'
import { Spinner } from '~/components/Skeletons'
import { toast } from '~/components/Toaster'
import { useAuth } from '~/lib/useAuth'
import { accountApi, type AccountApiError } from '~/lib/accountApi'
import { clearSocialLinkStash, loadSocialLinkStash } from '~/lib/socialLink'
import { btnPrimarySm, btnSecondarySm } from '~/lib/ui'

// Where Discord/Google land after the user approves connecting their
// account (the redirectUri SecuritySettings registered with Logto's social
// verification). Finishes the link: verify the OAuth callback with Logto,
// then bind the identity using the proof stashed before the redirect.
// This exact URL must be registered in each provider's dev portal - see
// DEPLOY.md.
export const Route = createFileRoute('/social-callback')({
  ssr: false,
  component: SocialCallback,
})

function SocialCallback() {
  const navigate = useNavigate()
  const { isAuthenticated, isLoading, getAccountToken } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const ran = useRef(false)

  useEffect(() => {
    if (isLoading || ran.current) return
    ran.current = true

    const back = () => navigate({ to: '/profile', search: { tab: 'account' } })

    void (async () => {
      const stash = loadSocialLinkStash()
      if (!stash) {
        // Nothing in flight (deep link, double-visit after success) - just
        // go where the user manages connections.
        void back()
        return
      }

      const params = Object.fromEntries(
        new URLSearchParams(window.location.search),
      )

      // The provider reports denial/cancellation in the query string.
      if (params.error) {
        clearSocialLinkStash()
        toast(`${stash.name} connection was cancelled.`, 'error')
        void back()
        return
      }
      if (!params.state || params.state !== stash.state) {
        clearSocialLinkStash()
        setError('The sign-in state didn’t match. Please try again.')
        return
      }
      if (!isAuthenticated) {
        setError('Please sign in, then try connecting again.')
        return
      }

      try {
        const token = await getAccountToken()
        if (!token) throw new Error('Please sign in again.')
        const verified = await accountApi.verifySocialVerification(
          token,
          stash.verificationRecordId,
          { ...params, redirectUri: stash.redirectUri },
        )
        await accountApi.linkIdentity(
          token,
          stash.proofId,
          verified.verificationRecordId,
        )
        clearSocialLinkStash()
        toast(`${stash.name} connected`, 'success')
        void back()
      } catch (err) {
        clearSocialLinkStash()
        const apiErr = err as AccountApiError
        setError(
          apiErr.code === 'user.identity_already_in_use'
            ? `That ${stash.name} account is already connected to a different skinbattle.lol account.`
            : apiErr.status === 400 || apiErr.status === 401
              ? 'The connection attempt expired. Please try again.'
              : err instanceof Error && err.message
                ? err.message
                : "Couldn't finish connecting your account.",
        )
      }
    })()
  }, [isLoading, isAuthenticated, getAccountToken, navigate])

  const back = () => navigate({ to: '/profile', search: { tab: 'account' } })

  // __root already wraps every route in the page main element, so this is a
  // section.
  return (
    <section
      aria-live="polite"
      className="mx-auto flex min-h-[70vh] max-w-2xl items-center px-4 pt-28 pb-16 sm:px-6"
    >
      {error ? (
        <StatePanel icon={faLinkSlash} danger>
          <h1 className="ab-page-title">Connection failed</h1>
          <p className="mt-3 mb-8 max-w-md text-(--ab-dim) sm:text-lg">{error}</p>
          <div className="flex w-full flex-col justify-center gap-3 sm:flex-row">
            <button type="button" onClick={back} className={btnPrimarySm}>
              Back to Account settings
            </button>
            <Link to="/" className={btnSecondarySm}>
              Go home
            </Link>
          </div>
        </StatePanel>
      ) : (
        <StatePanel icon={faLink}>
          <div className="flex flex-col items-center gap-4" role="status">
            <Spinner className="h-8 w-8" />
            <p className="font-serif text-xl font-bold text-white">
              Connecting your account…
            </p>
            <p className="text-sm text-(--ab-dim)">
              Hang tight - this only takes a moment.
            </p>
          </div>
        </StatePanel>
      )}
    </section>
  )
}
