import { useAuth } from '~/lib/useAuth'
import { accountButton } from '~/components/SecuritySettings'

export default function LogoutButton() {
  const { logout } = useAuth()

  return (
    <button onClick={logout} className={`${accountButton} w-full`}>
      Logout
    </button>
  )
}
