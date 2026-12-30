import { useState } from 'react'
import { api } from '~/lib/api'
import { useAuth } from '~/lib/useAuth'

export default function DeleteAccountButton() {
  const { withApiToken, logout } = useAuth()
  const [errorMsg, setErrorMsg] = useState('')

  const handleDelete = async () => {
    if (
      !window.confirm(
        'Are you sure you want to delete your account? This action cannot be undone.',
      )
    ) {
      return
    }
    try {
      await withApiToken((token) => api.deleteAccount(token))
      // After successful deletion, sign out (clears the Logto session).
      logout()
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Failed to delete account')
    }
  }

  return (
    <div>
      <button
        onClick={handleDelete}
        className="min-h-11 w-full cursor-pointer border border-danger-border/60 bg-[#0b1524] px-3 py-2 text-sm font-bold text-danger transition-colors hover:border-danger-border hover:bg-danger-surface/60 focus-visible:border-(--ab-gold)"
      >
        Delete Account
      </button>
      {errorMsg && <p className="mt-3 text-sm text-danger">{errorMsg}</p>}
    </div>
  )
}
