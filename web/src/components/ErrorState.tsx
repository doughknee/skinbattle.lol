import { Link } from '@tanstack/react-router'
import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons'
import { btnPrimarySm, btnSecondarySm } from '~/lib/ui'
import { StatePanel } from './EmptyState'

// Designed error state shared by route errorComponents, so a failed fetch
// looks intentional instead of a bare red string.
export default function ErrorState({
  title = 'Something went wrong',
  message,
  retry = true,
  back,
}: {
  title?: string
  message?: string
  retry?: boolean
  back?: { to: string; label: string }
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 pt-28 pb-20 sm:px-6 md:pt-36">
      <StatePanel icon={faTriangleExclamation} danger>
        <h1 className="font-serif text-3xl font-bold text-balance text-gold1">{title}</h1>
        {message && <p className="mt-3 max-w-md leading-relaxed text-(--ab-dim)">{message}</p>}
        {(retry || back) && (
          <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:flex-row sm:flex-wrap">
            {retry && (
              <button
                onClick={() => window.location.reload()}
                className={btnPrimarySm}
              >
                Try again
              </button>
            )}
            {back && (
              <Link to={back.to} className={btnSecondarySm}>
                {back.label}
              </Link>
            )}
          </div>
        )}
      </StatePanel>
    </div>
  )
}
