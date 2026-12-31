import { Link } from '@tanstack/react-router'
import { faLock } from '@fortawesome/free-solid-svg-icons'
import { useAuth } from '~/lib/useAuth'
import { btnPrimarySm } from '~/lib/ui'
import { StatePanel } from './EmptyState'

// Centered "sign in to continue" gate, shared by auth-only pages.
export default function AuthPrompt({
  title = 'Sign in required',
  message = 'Sign in to continue.',
}: {
  title?: string
  message?: string
}) {
  const { login } = useAuth()
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-2xl items-center px-4 pt-28 pb-16 sm:px-6">
      <StatePanel icon={faLock}>
        <h1 className="ab-page-title">{title}</h1>
        <p className="mt-3 mb-8 max-w-md text-(--ab-dim) sm:text-lg">{message}</p>
        <div className="flex w-full flex-col items-center gap-3">
          <button
            type="button"
            onClick={login}
            className={`${btnPrimarySm} w-full sm:w-auto sm:min-w-48`}
          >
            Sign in
          </button>
          <Link
            to="/"
            className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-(--ab-dim) transition-colors hover:text-white"
          >
            Back to Home
          </Link>
        </div>
      </StatePanel>
    </div>
  )
}
