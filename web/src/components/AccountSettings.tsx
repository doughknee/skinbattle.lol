import { useState, type ReactNode } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPen, faUser } from '@fortawesome/free-solid-svg-icons'
import LogoutButton from '~/components/LogoutButton'
import DeleteAccountButton from '~/components/DeleteAccountButton'
import SecuritySettings, {
  accountButton,
  inputClass,
  settingsSection,
  SettingsHeader,
} from '~/components/SecuritySettings'
import { Spinner } from '~/components/Skeletons'
import { toast } from '~/components/Toaster'
import { api } from '~/lib/api'
import { btnPrimarySm } from '~/lib/ui'
import { useAuth } from '~/lib/useAuth'
import { championIconUrl, useDDragonVersion } from '~/lib/ddragon'
import { announceProfileUpdate } from '~/lib/profileCache'
import { championDisplayName } from '~/lib/skinName'
import type { Me, UpdateMeRequest } from '~/lib/types'

// Mirrors the server's rule (handlers.go usernamePattern): letters, numbers,
// underscores; no leading number; 3-30 characters.
const USERNAME_RE = /^[A-Za-z_][A-Za-z0-9_]{2,29}$/
const USERNAME_HINT =
  '3-30 characters: letters, numbers, underscores. Cannot start with a number.'

// The Account tab: three cards - Profile (avatar, username), Sign-in &
// security (email, password, connected accounts - native via the Account
// API), and Session (logout, then the danger zone last). `me` is null when
// /me failed - the Profile card then just doesn't render.
export default function AccountSettings({
  me,
  onChange,
}: {
  me: Me | null
  onChange: (me: Me) => void
}) {
  const { withApiToken } = useAuth()

  // Shared PATCH /api/me helper: updates the tab's state and the header
  // button's cache, leaves error handling (toasts vs inline) to the caller.
  const saveProfile = async (body: UpdateMeRequest): Promise<Me> => {
    const updated = await withApiToken((token) => api.updateMe(body, token))
    onChange(updated)
    announceProfileUpdate({
      username: updated.username,
      avatarChampionId: updated.avatar_champion_id,
    })
    return updated
  }

  return (
    <div className="animate-fade-up grid w-full max-w-3xl min-w-0 gap-5">
      {me && (
        <section aria-labelledby="settings-profile" className={settingsSection}>
          <SettingsHeader
            id="settings-profile"
            title="Profile"
            description="How you show up on leaderboards and across the site."
          />
          <div className="divide-y divide-white/[0.08]">
            <AvatarSection me={me} save={saveProfile} />
            {me.username && <UsernameSection me={me} save={saveProfile} />}
          </div>
        </section>
      )}

      <SecuritySettings />

      <section aria-labelledby="settings-session" className={settingsSection}>
        <SettingsHeader
          id="settings-session"
          title="Session"
          description="Sign out here, or remove your account for good."
        />
        <SettingsRow
          label="Sign out"
          hint="Ends your session on this device."
        >
          <LogoutButton />
        </SettingsRow>

        <div className="mt-6 rounded-lg border border-danger-border/40 bg-danger-surface/15 p-4 sm:p-5">
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-danger">
            Danger zone
          </p>
          <p className="mt-1 mb-4 text-sm text-(--ab-dim)">
            Deleting your account is permanent and can&apos;t be undone.
          </p>
          <DeleteAccountButton />
        </div>
      </section>
    </div>
  )
}

// A labelled row inside a settings card: label + hint on the left from sm,
// controls on the right; stacked on phones.
function SettingsRow({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="grid min-w-0 gap-3 py-5 first:pt-0 last:pb-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
      <div>
        <p className="text-sm font-bold text-white">{label}</p>
        {hint && <p className="mt-0.5 text-xs leading-snug text-(--ab-dim)">{hint}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

// ─── username ───────────────────────────────────────────────────────────────

function UsernameSection({
  me,
  save,
}: {
  me: Me
  save: (body: UpdateMeRequest) => Promise<Me>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  const trimmed = draft.trim()
  const valid = USERNAME_RE.test(trimmed)
  const showHint = editing && trimmed !== '' && !valid

  const startEditing = () => {
    setDraft(me.username)
    setEditing(true)
  }

  const submit = async () => {
    if (!valid || saving) return
    if (trimmed === me.username) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await save({ username: trimmed })
      toast('Username updated', 'success')
      setEditing(false)
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Couldn't update your username",
        'error',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsRow label="Username" hint="Shown on leaderboards.">
      {editing ? (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit()
                if (e.key === 'Escape') setEditing(false)
              }}
              autoFocus
              disabled={saving}
              maxLength={30}
              aria-label="New username"
              className={`${inputClass} sm:flex-1`}
            />
            <button
              onClick={submit}
              disabled={!valid || saving}
              className={btnPrimarySm}
            >
              {saving ? <Spinner className="h-4 w-4" /> : 'Save'}
            </button>
            <button
              onClick={() => setEditing(false)}
              disabled={saving}
              className={accountButton}
            >
              Cancel
            </button>
          </div>
          <p
            className={`mt-2 text-xs ${showHint ? 'text-danger' : 'text-(--ab-dim)'}`}
          >
            {USERNAME_HINT}
          </p>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <div className="min-w-0 text-lg font-bold text-white">{me.username}</div>
          <button
            onClick={startEditing}
            aria-label="Change username"
            title="Change username"
            className={`${accountButton} w-11 px-0!`}
          >
            <FontAwesomeIcon icon={faPen} className="h-3.5" />
          </button>
        </div>
      )}
    </SettingsRow>
  )
}

// ─── avatar ─────────────────────────────────────────────────────────────────

interface PickerChampion {
  id: string
  name: string
}

function AvatarSection({
  me,
  save,
}: {
  me: Me
  save: (body: UpdateMeRequest) => Promise<Me>
}) {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [champions, setChampions] = useState<PickerChampion[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const ddVersion = useDDragonVersion()

  const openPicker = async () => {
    setPickerOpen(true)
    if (champions) return
    try {
      setLoadError(false)
      // The public champion list (same payload the catalog pages use); the
      // picker only needs id → display name.
      const champs = await api.champions()
      setChampions(
        champs
          .map((c) => ({ id: c.id, name: championDisplayName(c.id) }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      )
    } catch {
      setLoadError(true)
    }
  }

  const pick = async (championId: string | '') => {
    if (saving) return
    setSaving(true)
    try {
      await save({ avatarChampionId: championId })
      toast(championId === '' ? 'Avatar removed' : 'Avatar updated', 'success')
      setPickerOpen(false)
      setQuery('')
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Couldn't update your avatar",
        'error',
      )
    } finally {
      setSaving(false)
    }
  }

  const avatarUrl =
    me.avatar_champion_id && ddVersion
      ? championIconUrl(me.avatar_champion_id, ddVersion)
      : null
  const q = query.trim().toLowerCase()
  const filtered =
    champions?.filter((c) => !q || c.name.toLowerCase().includes(q)) ?? []

  return (
    <SettingsRow label="Avatar" hint="A champion icon for your profile.">
      <div className="flex items-center gap-4">
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={`${championDisplayName(me.avatar_champion_id!)} avatar`}
            className="size-16 shrink-0 rounded-md border border-(--ab-gold)/45 object-cover"
          />
        ) : (
          <div className="flex size-16 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#060b14]">
            <FontAwesomeIcon icon={faUser} className="h-6 text-(--ab-dim)" />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => (pickerOpen ? setPickerOpen(false) : openPicker())}
            className={accountButton}
          >
            {pickerOpen ? 'Close' : 'Change'}
          </button>
          {me.avatar_champion_id && (
            <button
              onClick={() => pick('')}
              disabled={saving}
              className={accountButton}
            >
              Remove
            </button>
          )}
        </div>
      </div>

      {pickerOpen && (
        <div className="mt-4 rounded-lg border border-white/10 bg-[#060b14] p-3 sm:p-4">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search champions…"
            aria-label="Search champions"
            className={`${inputClass} mb-3`}
          />
          {loadError ? (
            <p className="py-4 text-sm text-danger">
              Couldn't load the champion list. Try again in a moment.
            </p>
          ) : !champions || !ddVersion ? (
            <div className="flex items-center gap-3 py-4 text-sm text-(--ab-dim)">
              <Spinner className="h-4 w-4" />
              Loading champions…
            </div>
          ) : filtered.length === 0 ? (
            <p className="py-4 text-sm text-(--ab-dim)">No champions match.</p>
          ) : (
            <div className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2 overflow-y-auto sm:grid-cols-6">
              {filtered.map((c) => (
                <button
                  key={c.id}
                  onClick={() => pick(c.id)}
                  disabled={saving}
                  title={c.name}
                  aria-label={`Use ${c.name} as avatar`}
                  className={`aspect-square min-h-11 cursor-pointer overflow-hidden rounded-md bg-[#0a1220] outline -outline-offset-1 transition hover:outline-(--ab-gold) focus-visible:-outline-offset-2! disabled:cursor-not-allowed ${
                    c.id === me.avatar_champion_id
                      ? 'outline-(--ab-gold)'
                      : 'outline-icon/30'
                  }`}
                >
                  <img
                    src={championIconUrl(c.id, ddVersion)}
                    alt=""
                    loading="lazy"
                    className="h-full w-full rounded-md object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </SettingsRow>
  )
}
