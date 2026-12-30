import type { DatabaseSync } from 'node:sqlite'
import type { PersonalTakeSkin, PersonalTakeState, CommunityTakeSkin } from '../takeCardFn'
import { getDb } from './db'
import { peekUser } from './guests'

export { buildTakeShareText } from '../takeCardFn'
export type {
  PersonalTakeSkin,
  CommunityTakeSkin,
  PersonalTakeHotTake,
  PersonalTakeState,
} from '../takeCardFn'

function existingUserId(db: DatabaseSync, restoreToken?: string | null) {
  // peekUser also touches last_seen_at for known guests. Keep its cookie-first
  // resolution but leave even that timestamp unchanged on a card read.
  db.exec('SAVEPOINT take_identity')
  try {
    return peekUser(db, restoreToken)?.user.id ?? null
  } finally {
    db.exec('ROLLBACK TO take_identity; RELEASE take_identity')
  }
}

function countPicks(db: DatabaseSync, userId: string | null, slug: string | null) {
  if (!userId) return 0
  // Match Battle's scopeBattles: either fighter counts, both still count once.
  const row = db
    .prepare(
      `
    WITH wardrobe AS (
      SELECT id FROM catalog_skins c WHERE LOWER(c.champion_id) = LOWER(?) AND c.num != 0
    )
    SELECT COUNT(*) AS picks FROM game_events
    WHERE user_id = ? AND game = 'quick-battle' AND type = 'battle_voted'
      AND (? IS NULL OR CASE WHEN json_valid(payload) THEN
        json_extract(payload, '$.winnerId') IN wardrobe OR
        json_extract(payload, '$.loserId') IN wardrobe
      END)
  `,
    )
    .get(slug, userId, slug)
  return Number(row!.picks)
}

export async function personalTakeState(
  restoreToken?: string | null,
  champion?: string | null,
): Promise<PersonalTakeState> {
  const db = getDb()
  const userId = existingUserId(db, restoreToken)
  const slug = typeof champion === 'string' ? champion.trim().toLowerCase() : ''
  // As in Quick Battle, a missing or single-skin wardrobe deals globally.
  const wardrobe = /^[a-z0-9]{1,32}$/.test(slug)
    ? db
        .prepare(
          `
        SELECT champion_name, COUNT(*) AS poolSize FROM catalog_skins c
        WHERE LOWER(c.champion_id) = LOWER(?) AND c.num != 0
        GROUP BY c.champion_id HAVING COUNT(*) >= 2
      `,
        )
        .get(slug)
    : undefined
  const championSlug = wardrobe ? slug : null
  const championName = wardrobe ? String(wardrobe.champion_name) : null
  const poolSize = Number(
    wardrobe?.poolSize ??
      db.prepare('SELECT COUNT(*) AS poolSize FROM catalog_skins WHERE num != 0').get()!.poolSize,
  )

  // Rank the whole field before slicing either podium. A personal pick can
  // have no community rating, so keep it even when the rank join misses.
  const rows = db
    .prepare(
      `
    WITH pool AS (
      SELECT * FROM catalog_skins c
      WHERE c.num != 0 AND (? IS NULL OR LOWER(c.champion_id) = LOWER(?))
    ), mine AS (
      SELECT c.id, ROW_NUMBER() OVER (
        ORDER BY u.rating DESC, u.battles DESC, c.champion_id, c.num
      ) AS yourRank
      FROM user_skin_ratings u JOIN pool c ON c.id = u.skin_id
      WHERE u.user_id = ? AND u.battles > 0
      ORDER BY yourRank LIMIT 3
    ), community AS (
      SELECT c.id, ROW_NUMBER() OVER (
        ORDER BY r.rating DESC, c.champion_id, c.num
      ) AS communityRank
      FROM skin_ratings r JOIN pool c ON c.id = r.skin_id
      WHERE r.battles > 0
    )
    SELECT c.id AS skinId, c.name AS skinName, c.splash_url AS splashUrl,
           m.yourRank, r.communityRank
    FROM pool c LEFT JOIN mine m ON m.id = c.id LEFT JOIN community r ON r.id = c.id
    WHERE m.yourRank IS NOT NULL OR r.communityRank <= 3
  `,
    )
    .all(championSlug, championSlug, userId) as unknown as Array<{
    skinId: string
    skinName: string
    splashUrl: string
    yourRank: number | null
    communityRank: number | null
  }>

  const yourTop3: PersonalTakeSkin[] = []
  const communityTop3: CommunityTakeSkin[] = []
  for (const { yourRank, communityRank, ...skin } of rows) {
    if (yourRank !== null) {
      const rankDiff = communityRank === null ? null : communityRank - yourRank
      yourTop3.push({ ...skin, yourRank, communityRank, rankDiff })
    }
    if (communityRank !== null && communityRank <= 3) {
      communityTop3.push({ ...skin, communityRank })
    }
  }
  yourTop3.sort((a, b) => a.yourRank - b.yourRank)
  communityTop3.sort((a, b) => a.communityRank - b.communityRank)
  const exactMatches = yourTop3.filter((s) => s.rankDiff === 0).length
  // With only two skins, inclusion is automatic. Compare positions instead.
  const top3Overlap = poolSize < 3
    ? exactMatches
    : yourTop3.filter((s) => s.communityRank !== null && s.communityRank <= 3).length
  let hotTake: PersonalTakeState['hotTake'] = null
  let largestGap = 1
  for (const { skinName, yourRank, communityRank, rankDiff } of yourTop3) {
    if (communityRank === null || rankDiff === null) continue
    const flippedLeader = poolSize < 3 && yourRank === 1 && rankDiff !== 0
    if (flippedLeader || Math.abs(rankDiff) > largestGap) {
      largestGap = Math.abs(rankDiff)
      hotTake = { skinName, yourRank, communityRank }
    }
  }
  return {
    championSlug,
    championName,
    poolSize,
    picksInScope: countPicks(db, userId, championSlug),
    yourTop3,
    communityTop3,
    top3Overlap,
    exactMatches,
    hotTake,
  }
}
