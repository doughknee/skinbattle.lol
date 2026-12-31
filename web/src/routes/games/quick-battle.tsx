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
function legacySearch(s: Record<string, unknown>): LegacySearch {
  return {
    ...(typeof s.champion === 'string' && /^[a-z0-9]{1,32}$/i.test(s.champion)
      ? { champion: s.champion.toLowerCase() }
      : {}),
    ...((typeof s.skin === 'string' || typeof s.skin === 'number') &&
    /^\d{1,12}$/.test(String(s.skin))
      ? { skin: Number(s.skin) }
      : {}),
  }
}

export const Route = createFileRoute('/games/quick-battle')({
  validateSearch: legacySearch,
  // beforeLoad's search still carries raw keys inherited from __root, and a
  // `to` + `search` redirect merges them back in. Re-validate and build the
  // href by hand so Location can only ever hold ?champion and ?skin.
  beforeLoad: ({ search }) => {
    const { champion, skin } = legacySearch(search as Record<string, unknown>)
    const params = new URLSearchParams()
    if (champion) params.set('champion', champion)
    if (skin !== undefined) params.set('skin', String(skin))
    throw redirect({
      href: params.size ? `/battle?${params.toString()}` : '/battle',
      statusCode: 301,
    })
  },
})
