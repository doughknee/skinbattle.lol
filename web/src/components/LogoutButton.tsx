import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faRightFromBracket } from '@fortawesome/free-solid-svg-icons'
import { useAuth } from '~/lib/useAuth'
import { accountButton } from '~/components/SecuritySettings'

export default function LogoutButton() {
  const { logout } = useAuth()

  return (
    <button
      type="button"
      onClick={logout}
      className={`${accountButton} w-full sm:w-auto`}
    >
      <FontAwesomeIcon icon={faRightFromBracket} className="h-3.5" />
      Log out
    </button>
  )
}
