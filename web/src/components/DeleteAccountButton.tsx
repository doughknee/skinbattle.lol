import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTrashCan } from '@fortawesome/free-solid-svg-icons'
import { api } from '~/lib/api'
import { useAuth } from '~/lib/useAuth'
import { dangerButton, InlineConfirm } from '~/components/SecuritySettings'

// Two-step delete: the button opens an inline confirmation panel, and only
// its explicit confirm calls the API.
export default function DeleteAccountButton() {
  const { withApiToken, logout } = useAuth()
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const wasConfirming = useRef(false)

  // Cancel unmounts the confirm panel; hand focus back to the trigger once
  // it re-renders so keyboard users don't land on <body>.
  useEffect(() => {
    if (wasConfirming.current && !confirming) triggerRef.current?.focus()
    wasConfirming.current = confirming
  }, [confirming])

  const handleDelete = async () => {
    if (deleting) return
    setDeleting(true)
    setErrorMsg('')
    try {
      await withApiToken((token) => api.deleteAccount(token))
      // After successful deletion, sign out (clears the Logto session).
      logout()
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Failed to delete account')
      setDeleting(false)
    }
  }

  return (
    <div>
      {confirming ? (
        <InlineConfirm
          className=""
          title="Delete your account?"
          body="Your account and everything tied to it will be removed for good. This can't be undone."
          confirmLabel="Yes, delete my account"
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => {
            setConfirming(false)
            setErrorMsg('')
          }}
        />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setConfirming(true)}
          className={`${dangerButton} w-full rounded-full sm:w-auto`}
        >
          <FontAwesomeIcon icon={faTrashCan} className="h-3.5" />
          Delete account
        </button>
      )}
      {errorMsg && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {errorMsg}
        </p>
      )}
    </div>
  )
}
