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

  // Equal ratings share a rank. Only the three display slots use a tiebreaker,
  // so a personal pick outside the visible podium can still tie for third.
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
      SELECT c.id,
             RANK() OVER (ORDER BY r.rating DESC) AS communityRank,
             ROW_NUMBER() OVER (ORDER BY r.rating DESC, c.champion_id, c.num) AS communityPos,
             COUNT(*) OVER (PARTITION BY r.rating) > 1 AS communityTied
      FROM skin_ratings r JOIN pool c ON c.id = r.skin_id
      WHERE r.battles > 0
    )
    SELECT c.id AS skinId, c.name AS skinName, c.splash_url AS splashUrl,
           m.yourRank, r.communityRank, r.communityPos, r.communityTied
    FROM pool c LEFT JOIN mine m ON m.id = c.id LEFT JOIN community r ON r.id = c.id
    WHERE m.yourRank IS NOT NULL OR r.communityPos <= 3
    ORDER BY r.communityPos
  `,
    )
    .all(championSlug, championSlug, userId) as unknown as Array<{
    skinId: string
    skinName: string
    splashUrl: string
    yourRank: number | null
    communityRank: number | null
    communityPos: number | null
    communityTied: number | null
  }>

  const yourTop3: PersonalTakeSkin[] = []
  const communityTop3: CommunityTakeSkin[] = []
  for (const { yourRank, communityRank, communityPos, communityTied, ...art } of rows) {
    const skin = { ...art, communityTied: Boolean(communityTied) }
    if (yourRank !== null) {
      const rankDiff = communityRank === null ? null : communityRank - yourRank
      yourTop3.push({ ...skin, yourRank, communityRank, rankDiff })
    }
    if (communityRank !== null && communityPos !== null && communityPos <= 3) {
      communityTop3.push({ ...skin, communityRank })
    }
  }
  yourTop3.sort((a, b) => a.yourRank - b.yourRank)
  const exactMatches = yourTop3.filter((s) => s.rankDiff === 0).length
  // When the whole wardrobe fits on the podium, only the order matters.
  const top3Overlap = poolSize <= 3
    ? exactMatches
    : yourTop3.filter((s) => s.communityRank !== null && s.communityRank <= 3).length
  let hotTake: PersonalTakeState['hotTake'] = null
  let largestGap = 1
  for (const { skinName, yourRank, communityRank, communityTied, rankDiff } of yourTop3) {
    if (communityRank === null || rankDiff === null) continue
    const flippedLeader = poolSize < 3 && yourRank === 1 && rankDiff !== 0
    if (flippedLeader || Math.abs(rankDiff) > largestGap) {
      largestGap = Math.abs(rankDiff)
      hotTake = { skinName, yourRank, communityRank, communityTied }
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
