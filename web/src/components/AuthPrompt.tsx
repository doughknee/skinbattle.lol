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
        <button onClick={login} className={`${btnPrimarySm} w-full sm:w-auto`}>
          Sign In
        </button>
      </StatePanel>
    </div>
  )
}
