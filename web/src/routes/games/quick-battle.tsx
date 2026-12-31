import { createFileRoute, redirect } from '@tanstack/react-router'

interface LegacySearch {
  champion?: string
  skin?: number
}

// Quick Battle was promoted to the /battle door itself - kept as a redirect
// so old links keep working. Only the known scoping params (?champion, ?skin)
// are carried over, shaped the same way /battle shapes them; anything else is
// dropped rather than echoed into the Location header. The manual refit
// trigger moved to POST /games-refit.
export const Route = createFileRoute('/games/quick-battle')({
  validateSearch: (s: Record<string, unknown>): LegacySearch => ({
    ...(typeof s.champion === 'string' && /^[a-z0-9]{1,32}$/i.test(s.champion)
      ? { champion: s.champion.toLowerCase() }
      : {}),
    ...((typeof s.skin === 'string' || typeof s.skin === 'number') &&
    /^\d{1,12}$/.test(String(s.skin))
      ? { skin: Number(s.skin) }
      : {}),
  }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/battle', search, statusCode: 301 })
  },
})
